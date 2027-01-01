import crypto from "node:crypto";
import http, { type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { ExportFormat, ProjectSession, ThemeTokens, VisualAttachment } from "@tarsila/shared-schema";
import {
  buildOAuthProtectedResourceMetadata,
  globalMetrics,
  HeimdallAuthError,
  HeimdallAuthGuard,
  PresetLibrary,
  StructuredLogger,
  TarsilaOrchestrator,
  TokenBucketRateLimiter,
  WorkspaceStorage,
  type HeimdallConfig,
  type OrchestratorEvent,
} from "@tarsila/core";

export interface GatewayOptions {
  /** Base folder where Hub project workspaces are stored */
  projectsRoot: string;
  /** Optional static dist directory of @tarsila/web */
  webDistDir?: string;
  /** Optional repository root where README/docs/CHANGELOG/LICENSE live */
  docsRoot?: string;
  /** Optional Heimdall auth overrides (defaults to env vars) */
  heimdall?: Partial<HeimdallConfig>;
  /** Optional logger overrides */
  silentLogs?: boolean;
  /** Optional rate limit capacity per IP/subject (default 120) */
  rateLimitCapacity?: number;
}

interface DocCatalogItem {
  id: string;
  title: string;
  category: string;
  relPath: string;
}

const DOCS_CATALOG: DocCatalogItem[] = [
  { id: "overview", title: "Visão Geral (README)", category: "Início", relPath: "README.md" },
  { id: "local-dev", title: "Rodar Localmente (Quickstart)", category: "Início", relPath: "docs/LOCAL_DEV.md" },
  { id: "installation", title: "Instalação & Setup", category: "Guias", relPath: "docs/INSTALLATION.md" },
  { id: "usage", title: "Guia de Uso (3 Canais)", category: "Guias", relPath: "docs/USAGE.md" },
  { id: "faq", title: "Dúvidas Frequentes (FAQ)", category: "Suporte", relPath: "docs/FAQ.md" },
  { id: "troubleshooting", title: "Troubleshooting", category: "Suporte", relPath: "docs/TROUBLESHOOTING.md" },
  { id: "contributing", title: "Contribuindo", category: "Projeto", relPath: "CONTRIBUTING.md" },
  { id: "changelog", title: "Changelog", category: "Projeto", relPath: "CHANGELOG.md" },
  { id: "license", title: "Licença (MIT)", category: "Projeto", relPath: "LICENSE" },
];

interface ProjectSummary {
  id: string;
  projectName: string;
  stage: ProjectSession["stage"];
  currentVersion: number;
  updatedAt: string;
  themeName?: string;
}

function slugify(name: string): string {
  const cleaned = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return cleaned || `projeto-${Date.now()}`;
}

const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB

async function readJsonBody<T = Record<string, unknown>>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error("Payload excede o limite maximo de 10MB.");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {} as T;
  return JSON.parse(raw) as T;
}

function sendJson(
  res: ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {}
): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Request-Id",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

export class TarsilaApiGateway {
  private readonly projectsRoot: string;
  private readonly webDistDir?: string;
  private readonly docsRoot: string;
  private readonly authGuard: HeimdallAuthGuard;
  private readonly logger: StructuredLogger;
  private readonly rateLimiter: TokenBucketRateLimiter;
  private server: Server | null = null;
  private orchestrators = new Map<string, TarsilaOrchestrator>();
  private sseClients = new Map<string, Set<ServerResponse>>();

  constructor(options: GatewayOptions) {
    this.projectsRoot = path.resolve(options.projectsRoot);
    this.webDistDir = options.webDistDir ? path.resolve(options.webDistDir) : undefined;
    this.docsRoot = options.docsRoot
      ? path.resolve(options.docsRoot)
      : path.resolve(process.cwd());
    this.authGuard = new HeimdallAuthGuard(options.heimdall);
    this.logger = new StructuredLogger({
      service: "tarsila-api-gateway",
      silent: options.silentLogs ?? process.env.NODE_ENV === "test",
    });
    this.rateLimiter = new TokenBucketRateLimiter(options.rateLimitCapacity ?? 120, 5);
  }

  private getTenantRoot(orgId: string, authenticated: boolean): string {
    if (!authenticated || orgId === "local") return this.projectsRoot;
    const safeOrg = path.basename(orgId.replace(/[^a-zA-Z0-9._-]/g, "_"));
    return path.join(this.projectsRoot, safeOrg);
  }

  private getProjectDir(orgId: string, authenticated: boolean, projectId: string): string {
    const safeId = path.basename(projectId);
    return path.join(this.getTenantRoot(orgId, authenticated), safeId);
  }

  private projectKey(orgId: string, projectId: string): string {
    return `${orgId}:${projectId}`;
  }

  private broadcast(key: string, event: OrchestratorEvent): void {
    const clients = this.sseClients.get(key);
    if (!clients) return;
    const payload = `data: ${JSON.stringify(event)}\n\n`;
    for (const client of clients) {
      client.write(payload);
    }
  }

  private getOrchestrator(orgId: string, authenticated: boolean, projectId: string): TarsilaOrchestrator {
    const key = this.projectKey(orgId, projectId);
    let orch = this.orchestrators.get(key);
    if (!orch) {
      orch = new TarsilaOrchestrator({
        workspaceDir: this.getProjectDir(orgId, authenticated, projectId),
        onEvent: (ev) => this.broadcast(key, ev),
      });
      this.orchestrators.set(key, orch);
    }
    return orch;
  }

  private async listProjects(orgId: string, authenticated: boolean): Promise<ProjectSummary[]> {
    const root = this.getTenantRoot(orgId, authenticated);
    await mkdir(root, { recursive: true });
    const entries = await readdir(root, { withFileTypes: true });
    const projects: ProjectSummary[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const storage = new WorkspaceStorage(path.join(root, entry.name));
      if (!existsSync(storage.sessionPath)) continue;
      const session = await storage.loadOrCreateSession();
      projects.push({
        id: entry.name,
        projectName: session.projectName,
        stage: session.stage,
        currentVersion: session.currentVersion,
        updatedAt: session.updatedAt,
        themeName: session.theme?.name,
      });
    }

    return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async start(port = 4307): Promise<string> {
    if (this.server) return this.getUrl();
    await mkdir(this.projectsRoot, { recursive: true });

    this.server = http.createServer(async (req, res) => {
      const startMs = Date.now();
      const correlationId =
        (typeof req.headers["x-request-id"] === "string" && req.headers["x-request-id"]) ||
        crypto.randomUUID();
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const pathname = url.pathname;
      const method = req.method || "GET";
      let statusCode = 200;
      let orgIdForLog = "local";
      let subForLog = "anonymous";

      globalMetrics.inc("tarsila_http_requests_total");

      const finish = (code: number) => {
        statusCode = code;
        const durationMs = Date.now() - startMs;
        globalMetrics.observeDuration("tarsila_http_request_duration_ms", durationMs);
        this.logger.info("http_request", {
          correlationId,
          method,
          path: pathname,
          status: statusCode,
          durationMs,
          orgId: orgIdForLog,
          sub: subForLog,
        });
      };

      try {
        if (method === "OPTIONS") {
          res.writeHead(204, {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Request-Id",
            "X-Request-Id": correlationId,
          });
          res.end();
          return;
        }

        // Public observability & OAuth 2.1 discovery endpoints
        if (method === "GET" && pathname === "/api/health") {
          sendJson(
            res,
            200,
            {
              ok: true,
              service: "tarsila-api-gateway",
              version: "0.1.0",
              heimdallMode: this.authGuard.config.mode,
            },
            { "X-Request-Id": correlationId }
          );
          finish(200);
          return;
        }

        if (method === "GET" && pathname === "/api/ready") {
          const mem = process.memoryUsage();
          sendJson(
            res,
            200,
            {
              ready: true,
              heimdall: {
                mode: this.authGuard.config.mode,
                issuer: this.authGuard.config.issuer,
                entitlementRole: this.authGuard.config.entitlementRole,
              },
              activeSessions: this.orchestrators.size,
              memoryMb: Math.round(mem.rss / 1024 / 1024),
              metrics: globalMetrics.toJson(),
            },
            { "X-Request-Id": correlationId }
          );
          finish(200);
          return;
        }

        if (method === "GET" && pathname === "/api/metrics") {
          sendJson(res, 200, globalMetrics.toJson(), { "X-Request-Id": correlationId });
          finish(200);
          return;
        }

        if (method === "GET" && pathname === "/metrics") {
          res.writeHead(200, {
            "Content-Type": "text/plain; version=0.0.4; charset=utf-8",
            "X-Request-Id": correlationId,
          });
          res.end(globalMetrics.toPrometheus());
          finish(200);
          return;
        }

        if (method === "GET" && pathname === "/.well-known/oauth-protected-resource") {
          sendJson(
            res,
            200,
            buildOAuthProtectedResourceMetadata(this.getUrl(), this.authGuard.config.issuer),
            { "X-Request-Id": correlationId }
          );
          finish(200);
          return;
        }

        // Public documentation endpoints (read directly from repository markdown files)
        if (method === "GET" && pathname === "/api/docs") {
          const docs = DOCS_CATALOG.filter((d) =>
            existsSync(path.join(this.docsRoot, d.relPath))
          ).map(({ id, title, category, relPath }) => ({ id, title, category, file: relPath }));
          sendJson(res, 200, { docs }, { "X-Request-Id": correlationId });
          finish(200);
          return;
        }

        const docMatch = pathname.match(/^\/api\/docs\/([^/]+)$/);
        if (method === "GET" && docMatch) {
          const docId = decodeURIComponent(docMatch[1]);
          const item = DOCS_CATALOG.find((d) => d.id === docId);
          if (!item) {
            sendJson(res, 404, { error: `Documento '${docId}' nao encontrado.` }, { "X-Request-Id": correlationId });
            finish(404);
            return;
          }
          const absPath = path.join(this.docsRoot, item.relPath);
          if (!existsSync(absPath)) {
            sendJson(res, 404, { error: `Arquivo '${item.relPath}' nao encontrado.` }, { "X-Request-Id": correlationId });
            finish(404);
            return;
          }
          const content = await readFile(absPath, "utf8");
          sendJson(
            res,
            200,
            { id: item.id, title: item.title, category: item.category, file: item.relPath, content },
            { "X-Request-Id": correlationId }
          );
          finish(200);
          return;
        }

        // Rate limiting per client IP for API calls
        if (pathname.startsWith("/api/")) {
          const clientIp = req.socket.remoteAddress || "127.0.0.1";
          if (!this.rateLimiter.allow(clientIp)) {
            globalMetrics.inc("tarsila_rate_limited_total");
            sendJson(
              res,
              429,
              { error: "Rate limit excedido. Tente novamente em instantes." },
              { "X-Request-Id": correlationId }
            );
            finish(429);
            return;
          }

          // Heimdall authentication & authorization enforcement
          const requiredRole = method === "POST" ? "tarsila:operator" : "tarsila:viewer";
          const identity = await this.authGuard.authenticate(
            typeof req.headers.authorization === "string" ? req.headers.authorization : undefined,
            requiredRole
          );
          orgIdForLog = identity.orgId;
          subForLog = identity.sub;

          if (method === "GET" && pathname === "/api/presets") {
            const lib = new PresetLibrary(this.getTenantRoot(identity.orgId, identity.authenticated));
            const presets = await lib.listPresets();
            sendJson(res, 200, { presets }, { "X-Request-Id": correlationId });
            finish(200);
            return;
          }

          if (method === "POST" && pathname === "/api/presets") {
            const body = await readJsonBody<{ tokens?: ThemeTokens }>(req);
            if (!body.tokens?.name) {
              sendJson(res, 400, { error: "Campo 'tokens' obrigatorio." }, { "X-Request-Id": correlationId });
              finish(400);
              return;
            }
            const lib = new PresetLibrary(this.getTenantRoot(identity.orgId, identity.authenticated));
            const preset = await lib.saveUserPreset(body.tokens);
            sendJson(res, 201, { preset }, { "X-Request-Id": correlationId });
            finish(201);
            return;
          }

          if (method === "GET" && pathname === "/api/projects") {
            const projects = await this.listProjects(identity.orgId, identity.authenticated);
            sendJson(res, 200, { projects, orgId: identity.orgId }, { "X-Request-Id": correlationId });
            finish(200);
            return;
          }

          if (method === "POST" && pathname === "/api/projects") {
            const body = await readJsonBody<{ name?: string }>(req);
            const name = (body.name || "Novo Projeto").trim();
            let id = slugify(name);
            if (existsSync(this.getProjectDir(identity.orgId, identity.authenticated, id))) {
              id = `${id}-${Date.now().toString().slice(-4)}`;
            }
            const storage = new WorkspaceStorage(
              this.getProjectDir(identity.orgId, identity.authenticated, id)
            );
            const session = await storage.loadOrCreateSession(name);
            sendJson(res, 201, { id, orgId: identity.orgId, session }, { "X-Request-Id": correlationId });
            finish(201);
            return;
          }

          const projectMatch = pathname.match(/^\/api\/projects\/([^/]+)\/(.+)$/);
          if (projectMatch) {
            const projectId = decodeURIComponent(projectMatch[1]);
            const action = projectMatch[2];
            const storage = new WorkspaceStorage(
              this.getProjectDir(identity.orgId, identity.authenticated, projectId)
            );
            const sseKey = this.projectKey(identity.orgId, projectId);

            if (method === "GET" && action === "session") {
              const session = await storage.loadOrCreateSession(projectId);
              const ir = await storage.loadLatestIR(session);
              const orch = this.getOrchestrator(identity.orgId, identity.authenticated, projectId);
              sendJson(
                res,
                200,
                {
                  id: projectId,
                  orgId: identity.orgId,
                  provider: orch.providerInfo,
                  session,
                  screens:
                    ir?.screens.map((s) => ({
                      id: s.id,
                      name: s.name,
                      state: s.state,
                      width: s.width,
                      height: s.height,
                    })) ?? [],
                  boundsIndex: ir?.boundsIndex ?? null,
                  hasWireframePreview: existsSync(path.join(storage.previewsDir, "wireframe.svg")),
                  hasFlowPreview: existsSync(path.join(storage.previewsDir, "flow.svg")),
                },
                { "X-Request-Id": correlationId }
              );
              finish(200);
              return;
            }

            if (method === "GET" && action === "events") {
              res.writeHead(200, {
                "Content-Type": "text/event-stream",
                "Cache-Control": "no-cache",
                Connection: "keep-alive",
                "Access-Control-Allow-Origin": "*",
                "X-Request-Id": correlationId,
              });
              res.write(`data: ${JSON.stringify({ type: "connected", projectId })}\n\n`);
              if (!this.sseClients.has(sseKey)) {
                this.sseClients.set(sseKey, new Set());
              }
              this.sseClients.get(sseKey)!.add(res);
              req.on("close", () => this.sseClients.get(sseKey)?.delete(res));
              return;
            }

            if (method === "GET" && action.startsWith("preview/")) {
              const fileName = path.basename(action.slice("preview/".length));
              if (!["wireframe.svg", "flow.svg", "wireframe.png"].includes(fileName)) {
                sendJson(res, 400, { error: "Preview invalido" }, { "X-Request-Id": correlationId });
                finish(400);
                return;
              }
              const filePath = path.join(storage.previewsDir, fileName);
              if (!existsSync(filePath)) {
                sendJson(res, 404, { error: "Preview ainda nao gerado" }, { "X-Request-Id": correlationId });
                finish(404);
                return;
              }
              const data = await readFile(filePath);
              const mime = fileName.endsWith(".png") ? "image/png" : "image/svg+xml; charset=utf-8";
              res.writeHead(200, {
                "Content-Type": mime,
                "Access-Control-Allow-Origin": "*",
                "Cache-Control": "no-store",
                "X-Request-Id": correlationId,
              });
              res.end(data);
              finish(200);
              return;
            }

            const orch = this.getOrchestrator(identity.orgId, identity.authenticated, projectId);

            if (method === "POST" && action === "chat") {
              const body = await readJsonBody<{ prompt?: string }>(req);
              if (!body.prompt?.trim()) {
                sendJson(res, 400, { error: "Campo 'prompt' obrigatorio." }, { "X-Request-Id": correlationId });
                finish(400);
                return;
              }
              const result = await orch.handleUserPrompt(body.prompt.trim(), projectId);
              sendJson(res, 200, { result }, { "X-Request-Id": correlationId });
              finish(200);
              return;
            }

            if (method === "POST" && action === "hifi") {
              const body = await readJsonBody<{ direction?: string }>(req);
              const result = await orch.promoteToHiFi(body.direction);
              sendJson(res, 200, { result }, { "X-Request-Id": correlationId });
              finish(200);
              return;
            }

            if (method === "POST" && action === "states") {
              const result = await orch.generateRealStates();
              sendJson(res, 200, { result }, { "X-Request-Id": correlationId });
              finish(200);
              return;
            }

            if (method === "POST" && action === "rollback") {
              const body = await readJsonBody<{ version?: number }>(req);
              if (typeof body.version !== "number" || body.version <= 0) {
                sendJson(res, 400, { error: "Campo 'version' numerico obrigatorio." }, { "X-Request-Id": correlationId });
                finish(400);
                return;
              }
              const result = await orch.rollback(body.version);
              sendJson(res, 200, { result }, { "X-Request-Id": correlationId });
              finish(200);
              return;
            }

            if (method === "POST" && action === "pin") {
              const body = await readJsonBody<{
                nx?: number;
                ny?: number;
                targetRef?: string;
                prompt?: string;
              }>(req);
              if (!body.prompt?.trim()) {
                sendJson(res, 400, { error: "Campo 'prompt' obrigatorio." }, { "X-Request-Id": correlationId });
                finish(400);
                return;
              }
              const result = await orch.applyPinEdit({
                nx: typeof body.nx === "number" ? body.nx : 0.5,
                ny: typeof body.ny === "number" ? body.ny : 0.5,
                targetRef: body.targetRef,
                prompt: body.prompt.trim(),
              });
              sendJson(res, 200, { result }, { "X-Request-Id": correlationId });
              finish(200);
              return;
            }

            if (method === "POST" && action === "sketch") {
              const body = await readJsonBody<{
                prompt?: string;
                attachment?: VisualAttachment;
              }>(req);
              if (!body.attachment?.dataBase64) {
                sendJson(res, 400, { error: "Campo 'attachment.dataBase64' obrigatorio." }, { "X-Request-Id": correlationId });
                finish(400);
                return;
              }
              const result = await orch.handleVisualInput(
                body.prompt?.trim() ?? "",
                body.attachment,
                projectId
              );
              sendJson(res, 200, { result }, { "X-Request-Id": correlationId });
              finish(200);
              return;
            }

            if (method === "POST" && action === "design-system/create") {
              const body = await readJsonBody<{ direction?: string; presetId?: string }>(req);
              const lib = new PresetLibrary(this.getTenantRoot(identity.orgId, identity.authenticated));
              const preset = body.presetId ? await lib.getPreset(body.presetId) : null;
              const result = await orch.createDesignSystemFirst({
                direction: body.direction,
                tokens: preset?.tokens,
              });
              sendJson(res, 200, { result }, { "X-Request-Id": correlationId });
              finish(200);
              return;
            }

            if (method === "POST" && action === "design-system/import") {
              const body = await readJsonBody<{
                format?: "css" | "json";
                content?: string;
                name?: string;
              }>(req);
              if (!body.content?.trim() || (body.format !== "css" && body.format !== "json")) {
                sendJson(res, 400, { error: "Informe format ('css' ou 'json') e content." }, { "X-Request-Id": correlationId });
                finish(400);
                return;
              }
              const result = await orch.importDesignSystem({
                format: body.format,
                content: body.content,
                name: body.name,
              });
              sendJson(res, 200, { result }, { "X-Request-Id": correlationId });
              finish(200);
              return;
            }

            if (method === "POST" && action === "critique") {
              const report = await orch.runDesignCritique();
              sendJson(res, 200, { report }, { "X-Request-Id": correlationId });
              finish(200);
              return;
            }

            if (method === "POST" && action === "critique/fix") {
              const body = await readJsonBody<{ issueId?: string }>(req);
              if (!body.issueId) {
                sendJson(res, 400, { error: "Campo 'issueId' obrigatorio." }, { "X-Request-Id": correlationId });
                finish(400);
                return;
              }
              const result = await orch.applyCritiqueFix(body.issueId);
              sendJson(res, 200, { result }, { "X-Request-Id": correlationId });
              finish(200);
              return;
            }

            if (method === "POST" && action === "ab") {
              const result = await orch.generateABComparison();
              sendJson(res, 200, { result }, { "X-Request-Id": correlationId });
              finish(200);
              return;
            }

            if (method === "POST" && action === "handoff") {
              const bundle = await orch.buildHandoffBundle();
              sendJson(res, 200, { bundle }, { "X-Request-Id": correlationId });
              finish(200);
              return;
            }

            if (method === "POST" && action === "export") {
              const body = await readJsonBody<{ format?: ExportFormat }>(req);
              const format = body.format || "svg";
              if (!["svg", "png", "pdf", "fig", "figcraft"].includes(format)) {
                sendJson(res, 400, { error: "Formato invalido." }, { "X-Request-Id": correlationId });
                finish(400);
                return;
              }
              const outPath = await orch.exportArtifacts(format);
              sendJson(res, 200, { format, path: outPath, fileName: path.basename(outPath) }, { "X-Request-Id": correlationId });
              finish(200);
              return;
            }
          }
        }

        // Optional static SPA hosting if webDistDir exists
        if (this.webDistDir && existsSync(this.webDistDir) && method === "GET") {
          const safeRel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
          const target = path.join(this.webDistDir, safeRel);
          const resolved = existsSync(target) ? target : path.join(this.webDistDir, "index.html");
          if (existsSync(resolved)) {
            const ext = path.extname(resolved);
            const mime =
              ext === ".js"
                ? "application/javascript"
                : ext === ".css"
                  ? "text/css"
                  : ext === ".svg"
                    ? "image/svg+xml"
                    : "text/html; charset=utf-8";
            res.writeHead(200, { "Content-Type": mime, "X-Request-Id": correlationId });
            res.end(await readFile(resolved));
            finish(200);
            return;
          }
        }

        sendJson(res, 404, { error: "Rota nao encontrada" }, { "X-Request-Id": correlationId });
        finish(404);
      } catch (err) {
        if (err instanceof HeimdallAuthError) {
          globalMetrics.inc("tarsila_auth_rejections_total");
          sendJson(
            res,
            err.statusCode,
            { error: err.message },
            {
              "X-Request-Id": correlationId,
              ...(err.statusCode === 401
                ? {
                    "WWW-Authenticate": `Bearer resource_metadata="${this.getUrl()}/.well-known/oauth-protected-resource"`,
                  }
                : {}),
            }
          );
          finish(err.statusCode);
          return;
        }
        globalMetrics.inc("tarsila_http_errors_total");
        this.logger.error("http_error", {
          correlationId,
          method,
          path: pathname,
          error: err instanceof Error ? err.message : String(err),
        });
        sendJson(
          res,
          500,
          { error: err instanceof Error ? err.message : String(err) },
          { "X-Request-Id": correlationId }
        );
        finish(500);
      }
    });

    await new Promise<void>((resolve) => {
      this.server!.listen(port, "127.0.0.1", () => resolve());
    });
    return this.getUrl();
  }

  getUrl(): string {
    const addr = this.server?.address();
    if (!addr || typeof addr === "string") return "http://127.0.0.1:0";
    return `http://127.0.0.1:${addr.port}`;
  }

  async close(): Promise<void> {
    for (const [, clients] of this.sseClients) {
      for (const client of clients) client.end();
    }
    this.sseClients.clear();
    for (const [, orch] of this.orchestrators) {
      await orch.close();
    }
    this.orchestrators.clear();
    if (this.server) {
      await new Promise<void>((resolve) => this.server!.close(() => resolve()));
      this.server = null;
    }
  }
}
