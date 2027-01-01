import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_RE = /(api[-_]?key|token|secret|password|authorization|cookie|\bpat\b)/i;

export function redactSensitive(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (value.startsWith("Bearer ") && value.length > 16) {
      return "Bearer [REDACTED]";
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(redactSensitive);
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY_RE.test(k) ? "[REDACTED]" : redactSensitive(v);
    }
    return out;
  }
  return value;
}

export interface LoggerOptions {
  service: string;
  level?: LogLevel;
  filePath?: string;
  silent?: boolean;
}

export class StructuredLogger {
  private readonly service: string;
  private readonly minWeight: number;
  private readonly filePath?: string;
  private readonly silent: boolean;

  constructor(options: LoggerOptions) {
    this.service = options.service;
    const envLevel = (process.env.TARSILA_LOG_LEVEL?.toLowerCase() as LogLevel | undefined);
    const level = options.level ?? envLevel ?? "info";
    this.minWeight = LEVEL_WEIGHT[level] ?? LEVEL_WEIGHT.info;
    this.filePath = options.filePath ?? process.env.TARSILA_LOG_FILE;
    this.silent = options.silent ?? process.env.TARSILA_LOG_SILENT === "1";

    if (this.filePath) {
      mkdirSync(path.dirname(path.resolve(this.filePath)), { recursive: true });
    }
  }

  log(level: LogLevel, event: string, context: Record<string, unknown> = {}): void {
    if (LEVEL_WEIGHT[level] < this.minWeight) return;

    const record = {
      timestamp: new Date().toISOString(),
      level,
      service: this.service,
      event,
      ...(redactSensitive(context) as Record<string, unknown>),
    };
    const line = JSON.stringify(record);

    if (this.filePath) {
      try {
        appendFileSync(this.filePath, line + "\n", "utf8");
      } catch {
        // Never crash app due to log sink failure
      }
    }

    if (!this.silent) {
      if (level === "error") {
        process.stderr.write(line + "\n");
      } else {
        process.stdout.write(line + "\n");
      }
    }
  }

  debug(event: string, ctx?: Record<string, unknown>): void {
    this.log("debug", event, ctx);
  }
  info(event: string, ctx?: Record<string, unknown>): void {
    this.log("info", event, ctx);
  }
  warn(event: string, ctx?: Record<string, unknown>): void {
    this.log("warn", event, ctx);
  }
  error(event: string, ctx?: Record<string, unknown>): void {
    this.log("error", event, ctx);
  }
}
