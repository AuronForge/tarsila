import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { createInterface, type Interface } from "node:readline";
import path from "node:path";

export interface FigCraftClientOptions {
  /** Root folder confined for both read & write access by figcraft-cli mcp */
  rootDir: string;
  /** Optional explicit path to figcraft-cli binary */
  binaryPath?: string;
  /** Use built-in FigCraft fonts only for deterministic cross-machine renders */
  noSystemFonts?: boolean;
  /** Default request timeout in milliseconds (default: 30000) */
  timeoutMs?: number;
}

export interface BatchStep {
  command: string;
  as?: string;
  params?: Record<string, unknown>;
}

export interface McpContentItem {
  type: "text" | "image";
  text?: string;
  data?: string;
  mimeType?: string;
}

export interface McpToolCallResult {
  content: McpContentItem[];
  isError?: boolean;
}

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id?: number;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

const DEFAULT_WINDOWS_CLI = "C:\\Program Files\\ArtCraft\\FigCraft\\figcraft-cli.exe";
const DEFAULT_WINDOWS_APP = "C:\\Program Files\\ArtCraft\\FigCraft\\figcraft.exe";

export function resolveFigCraftBinary(explicitPath?: string): string {
  if (explicitPath && existsSync(explicitPath)) return explicitPath;
  if (process.env.FIGCRAFT_CLI_PATH && existsSync(process.env.FIGCRAFT_CLI_PATH)) {
    return process.env.FIGCRAFT_CLI_PATH;
  }
  if (process.platform === "win32" && existsSync(DEFAULT_WINDOWS_CLI)) {
    return DEFAULT_WINDOWS_CLI;
  }
  return "figcraft-cli";
}

export function resolveFigCraftAppBinary(): string | null {
  if (process.env.FIGCRAFT_APP_PATH && existsSync(process.env.FIGCRAFT_APP_PATH)) {
    return process.env.FIGCRAFT_APP_PATH;
  }
  if (process.platform === "win32" && existsSync(DEFAULT_WINDOWS_APP)) {
    return DEFAULT_WINDOWS_APP;
  }
  return process.platform === "win32" ? null : "figcraft";
}

export class FigCraftMcpClient {
  private readonly rootDir: string;
  private readonly binaryPath: string;
  private readonly noSystemFonts: boolean;
  private readonly timeoutMs: number;

  private proc: ChildProcessWithoutNullStreams | null = null;
  private rl: Interface | null = null;
  private nextId = 1;
  private pending = new Map<
    number,
    {
      resolve: (val: unknown) => void;
      reject: (err: Error) => void;
      timer: NodeJS.Timeout;
    }
  >();
  private stderrBuffer: string[] = [];

  constructor(options: FigCraftClientOptions) {
    this.rootDir = path.resolve(options.rootDir);
    this.binaryPath = resolveFigCraftBinary(options.binaryPath);
    this.noSystemFonts = options.noSystemFonts ?? false;
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  async connect(): Promise<void> {
    if (this.proc) return;
    await mkdir(this.rootDir, { recursive: true });

    const args = [
      "mcp",
      "--headless",
      "--automation-read-root",
      this.rootDir,
      "--automation-write-root",
      this.rootDir,
    ];
    if (this.noSystemFonts) {
      args.push("--no-system-fonts");
    }

    const proc = spawn(this.binaryPath, args, {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.proc = proc;

    proc.stderr.setEncoding("utf8");
    proc.stderr.on("data", (chunk: string) => {
      this.stderrBuffer.push(chunk);
      if (this.stderrBuffer.length > 50) this.stderrBuffer.shift();
    });

    proc.on("exit", (code, signal) => {
      const msg = `figcraft-cli mcp exited (code=${code}, signal=${signal}). stderr: ${this.stderrBuffer.join("").trim()}`;
      for (const [, entry] of this.pending) {
        clearTimeout(entry.timer);
        entry.reject(new Error(msg));
      }
      this.pending.clear();
      this.proc = null;
    });

    this.rl = createInterface({ input: proc.stdout });
    this.rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith("{")) return;
      let parsed: JsonRpcResponse;
      try {
        parsed = JSON.parse(trimmed) as JsonRpcResponse;
      } catch {
        return;
      }
      if (typeof parsed.id === "number" && this.pending.has(parsed.id)) {
        const entry = this.pending.get(parsed.id)!;
        this.pending.delete(parsed.id);
        clearTimeout(entry.timer);
        if (parsed.error) {
          entry.reject(
            new Error(`FigCraft MCP error ${parsed.error.code}: ${parsed.error.message}`)
          );
        } else {
          entry.resolve(parsed.result);
        }
      }
    });

    await this.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "tarsila-core", version: "0.1.0" },
    });
    this.notify("notifications/initialized");
  }

  private notify(method: string, params?: Record<string, unknown>): void {
    if (!this.proc) throw new Error("FigCraftMcpClient is not connected");
    const payload = params
      ? { jsonrpc: "2.0", method, params }
      : { jsonrpc: "2.0", method };
    this.proc.stdin.write(JSON.stringify(payload) + "\n");
  }

  private request<T = unknown>(method: string, params: Record<string, unknown>): Promise<T> {
    if (!this.proc) return Promise.reject(new Error("FigCraftMcpClient is not connected"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`FigCraft MCP request '${method}' timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);

      this.pending.set(id, {
        resolve: (v) => resolve(v as T),
        reject,
        timer,
      });

      const payload = { jsonrpc: "2.0", id, method, params };
      this.proc!.stdin.write(JSON.stringify(payload) + "\n");
    });
  }

  async listTools(): Promise<Array<{ name: string; description?: string }>> {
    const res = await this.request<{ tools: Array<{ name: string; description?: string }> }>(
      "tools/list",
      {}
    );
    return res.tools ?? [];
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<McpToolCallResult> {
    if (!this.proc) {
      await this.connect();
    }
    let res: McpToolCallResult;
    try {
      res = await this.request<McpToolCallResult>("tools/call", {
        name,
        arguments: args,
      });
    } catch (err) {
      // Auto-recover once if the headless figcraft-cli process crashed mid-session
      if (!this.proc) {
        await this.connect();
        res = await this.request<McpToolCallResult>("tools/call", {
          name,
          arguments: args,
        });
      } else {
        throw err;
      }
    }
    if (res.isError) {
      const errText = res.content?.map((c) => c.text ?? "").join("\n").trim();
      throw new Error(`FigCraft tool '${name}' failed: ${errText || "unknown error"}`);
    }
    return res;
  }

  parseJsonContent<T = unknown>(result: McpToolCallResult): T {
    const text = result.content
      .filter((c) => c.type === "text" && typeof c.text === "string")
      .map((c) => c.text!)
      .join("\n")
      .trim();
    return JSON.parse(text) as T;
  }

  async runCommand<T = unknown>(
    command: string,
    params: Record<string, unknown> = {}
  ): Promise<T> {
    const res = await this.callTool("run_command", { command, params });
    return this.parseJsonContent<T>(res);
  }

  async batch<T = unknown[]>(
    commands: BatchStep[],
    onError: "abort" | "continue" = "abort"
  ): Promise<T> {
    const res = await this.callTool("batch", { commands, onError });
    return this.parseJsonContent<T>(res);
  }

  async mermaidToBoard(source: string): Promise<Record<string, unknown>> {
    const res = await this.callTool("mermaid_to_board", { source });
    return this.parseJsonContent<Record<string, unknown>>(res);
  }

  async inspectDocument(depth = 3): Promise<Record<string, unknown>> {
    const res = await this.callTool("inspect_document", { depth });
    return this.parseJsonContent<Record<string, unknown>>(res);
  }

  async exportDesign(options: {
    format: "svg" | "png" | "jpg" | "webp" | "pdf" | "fig";
    path?: string;
    ids?: number[];
    scale?: number;
    svgIdAttribute?: boolean;
  }): Promise<McpToolCallResult> {
    return this.callTool("export", options as Record<string, unknown>);
  }

  async screenshot(options: { ids?: number[]; maxSize?: number } = {}): Promise<McpToolCallResult> {
    return this.callTool("screenshot", options as Record<string, unknown>);
  }

  async saveFile(filePath: string): Promise<McpToolCallResult> {
    return this.callTool("save_file", { path: path.resolve(filePath) });
  }

  async openFile(filePath: string): Promise<McpToolCallResult> {
    return this.callTool("open_file", { path: path.resolve(filePath) });
  }

  async undo(): Promise<McpToolCallResult> {
    return this.callTool("undo", {});
  }

  async close(): Promise<void> {
    this.rl?.close();
    this.rl = null;
    if (this.proc) {
      this.proc.stdin.end();
      this.proc.kill();
      this.proc = null;
    }
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
    }
    this.pending.clear();
  }
}

export async function checkFigCraftHealth(workDir: string): Promise<{
  ok: boolean;
  binaryPath: string;
  toolCount: number;
  error?: string;
}> {
  const binaryPath = resolveFigCraftBinary();
  const client = new FigCraftMcpClient({ rootDir: workDir, timeoutMs: 15_000 });
  try {
    await client.connect();
    const tools = await client.listTools();
    await client.close();
    return { ok: true, binaryPath, toolCount: tools.length };
  } catch (err) {
    await client.close().catch(() => {});
    return {
      ok: false,
      binaryPath,
      toolCount: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
