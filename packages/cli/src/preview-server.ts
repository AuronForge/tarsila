import http, { type Server, type ServerResponse } from "node:http";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

export class LocalPreviewServer {
  private server: Server | null = null;
  private clients = new Set<ServerResponse>();
  private readonly previewsDir: string;
  private readonly sessionPath: string;
  private readonly projectName: string;
  private version = 0;

  constructor(previewsDir: string, projectName: string, sessionPath?: string) {
    this.previewsDir = path.resolve(previewsDir);
    this.projectName = projectName;
    this.sessionPath =
      sessionPath ?? path.join(path.dirname(this.previewsDir), "session.json");
  }

  async start(port = 0): Promise<string> {
    if (this.server) return this.getUrl();

    this.server = http.createServer(async (req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");

      if (url.pathname === "/events") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        res.write(`data: ${JSON.stringify({ type: "connected", version: this.version })}\n\n`);
        this.clients.add(res);
        req.on("close", () => this.clients.delete(res));
        return;
      }

      if (url.pathname === "/api/session") {
        if (!existsSync(this.sessionPath)) {
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ projectName: this.projectName, stage: "discovery", currentVersion: 0, snapshots: [], decisionLog: [] }));
          return;
        }
        const raw = await readFile(this.sessionPath, "utf8");
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(raw);
        return;
      }

      if (url.pathname === "/preview/wireframe.svg" || url.pathname === "/preview/flow.svg") {
        const fileName = path.basename(url.pathname);
        const filePath = path.join(this.previewsDir, fileName);
        if (!existsSync(filePath)) {
          res.writeHead(404, { "Content-Type": "text/plain" });
          res.end("Preview not generated yet.");
          return;
        }
        const svg = await readFile(filePath, "utf8");
        res.writeHead(200, {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(svg);
        return;
      }

      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(this.renderHtml());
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

  notifyUpdate(version: number, message: string): void {
    this.version = version;
    const payload = `data: ${JSON.stringify({ type: "update", version, message })}\n\n`;
    for (const client of this.clients) {
      client.write(payload);
    }
  }

  async close(): Promise<void> {
    for (const client of this.clients) {
      client.end();
    }
    this.clients.clear();
    if (this.server) {
      await new Promise<void>((resolve) => this.server!.close(() => resolve()));
      this.server = null;
    }
  }

  private renderHtml(): string {
    return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Tarsila by AuronForge — Studio Preview (${this.projectName})</title>
  <style>
    :root {
      --ink: #101419; --surface: #171E26; --elevated: #202C3B; --border: #344152;
      --paper: #F5F6F8; --muted: #8B98A8; --cyan: #00A6E2; --sky: #71D1F6; --gold: #FFC400;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Inter', system-ui, -apple-system, sans-serif;
      background-color: var(--ink);
      background-image: linear-gradient(rgba(52,65,82,0.22) 1px, transparent 1px),
                        linear-gradient(90deg, rgba(52,65,82,0.22) 1px, transparent 1px);
      background-size: 44px 44px;
      color: var(--paper);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
    }
    header {
      display: flex; align-items: center; justify-content: space-between;
      padding: 14px 24px; background: var(--surface); border-bottom: 1px solid var(--border);
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand h1 { font-size: 18px; letter-spacing: -0.03em; }
    .brand span { font-size: 12px; color: var(--muted); }
    .tabs { display: flex; gap: 8px; }
    button {
      background: transparent; color: var(--muted); border: 1px solid var(--border);
      padding: 7px 14px; border-radius: 8px; cursor: pointer; font-weight: 600; font-size: 13px;
    }
    button.active { background: rgba(0,166,226,0.16); color: var(--sky); border-color: var(--cyan); }
    .meta { display: flex; align-items: center; gap: 10px; }
    .badge {
      font-family: 'JetBrains Mono', monospace; font-size: 12px;
      color: var(--gold); background: rgba(255,196,0,0.12); padding: 5px 10px; border-radius: 999px;
    }
    .stage-pill {
      font-family: 'JetBrains Mono', monospace; font-size: 12px;
      color: var(--sky); background: rgba(0,166,226,0.14); padding: 5px 10px; border-radius: 999px;
    }
    .workspace { flex: 1; display: grid; grid-template-columns: 1fr 300px; min-height: 0; }
    main { display: grid; place-items: center; padding: 28px; overflow: auto; }
    .canvas-box {
      background: rgba(23,30,38,0.75); border: 1px solid var(--border); border-radius: 14px;
      padding: 20px; max-width: 100%; box-shadow: 0 24px 60px rgba(0,0,0,0.45);
    }
    .canvas-box img { max-width: 100%; height: auto; display: block; border-radius: 8px; }
    aside {
      background: var(--surface); border-left: 1px solid var(--border);
      padding: 18px; overflow-y: auto; display: flex; flex-direction: column; gap: 20px;
    }
    aside h2 {
      font-family: 'JetBrains Mono', monospace; font-size: 11px; letter-spacing: 0.08em;
      text-transform: uppercase; color: var(--sky); margin-bottom: 10px;
    }
    .list { display: flex; flex-direction: column; gap: 8px; }
    .item {
      background: var(--elevated); border: 1px solid var(--border); border-radius: 8px;
      padding: 10px 12px; font-size: 12px; line-height: 1.4;
    }
    .item .top { display: flex; justify-content: space-between; margin-bottom: 4px; font-family: 'JetBrains Mono', monospace; font-size: 11px; color: var(--gold); }
    .item p { color: var(--paper); }
    .empty { text-align: center; padding: 64px 32px; color: var(--muted); }
    .empty strong { color: var(--paper); display: block; margin-bottom: 8px; font-size: 16px; }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <svg width="28" height="28" viewBox="0 0 128 128" fill="none">
        <path d="M 64 10 L 18 64 L 32 76 L 64 38 Z" fill="#006B95" />
        <path d="M 64 10 L 110 64 L 96 76 L 64 38 Z" fill="#0F4C68" />
        <path d="M 62 24 L 36 66 L 48 96 L 64 96 L 64 60 L 62 60 Z" fill="#71D1F6" />
        <path d="M 66 24 L 92 66 L 80 96 L 64 96 L 64 60 L 66 60 Z" fill="#00A6E2" />
        <path d="M 64 53 L 77 66 L 64 79 L 51 66 Z" fill="#FFC400" />
        <path d="M 42 102 L 64 102 L 64 114 L 46 114 Z" fill="#006B95" />
        <path d="M 64 102 L 86 102 L 82 114 L 64 114 Z" fill="#0F4C68" />
      </svg>
      <div>
        <h1>Tarsila <span style="font-weight:400">by AuronForge</span></h1>
        <span>Projeto: ${this.projectName}</span>
      </div>
    </div>
    <div class="tabs">
      <button id="tab-wireframe" class="active" onclick="setTab('wireframe')">Telas & Estados</button>
      <button id="tab-flow" onclick="setTab('flow')">User Flow</button>
    </div>
    <div class="meta">
      <span id="stage-badge" class="stage-pill">discovery</span>
      <span id="version-badge" class="badge">v${this.version} · live</span>
    </div>
  </header>
  <div class="workspace">
    <main>
      <div class="canvas-box" id="stage">
        <div class="empty">
          <strong>A prancheta está aberta.</strong>
          Envie um prompt na TUI da Tarsila para ver o protótipo surgir aqui em tempo real.
        </div>
      </div>
    </main>
    <aside>
      <div>
        <h2>Snapshots</h2>
        <div class="list" id="snapshots-list"><div class="item">Nenhum snapshot ainda.</div></div>
      </div>
      <div>
        <h2>Decision Log</h2>
        <div class="list" id="decisions-list"><div class="item">Nenhuma decisão registrada.</div></div>
      </div>
    </aside>
  </div>
  <script>
    let currentTab = 'wireframe';
    function setTab(tab) {
      currentTab = tab;
      document.getElementById('tab-wireframe').classList.toggle('active', tab === 'wireframe');
      document.getElementById('tab-flow').classList.toggle('active', tab === 'flow');
      refreshImage();
    }
    async function refreshSession() {
      const res = await fetch('/api/session');
      if (!res.ok) return;
      const s = await res.json();
      document.getElementById('stage-badge').textContent = s.theme ? s.stage + ' · ' + s.theme.name : s.stage;
      document.getElementById('version-badge').textContent = 'v' + s.currentVersion + ' · live';
      const snaps = document.getElementById('snapshots-list');
      snaps.innerHTML = (s.snapshots && s.snapshots.length)
        ? s.snapshots.slice().reverse().map(sn => '<div class="item"><div class="top"><span>v' + sn.version + '</span><span>' + sn.stage + '</span></div><p>' + sn.summary + '</p></div>').join('')
        : '<div class="item">Nenhum snapshot ainda.</div>';
      const decs = document.getElementById('decisions-list');
      decs.innerHTML = (s.decisionLog && s.decisionLog.length)
        ? s.decisionLog.slice().reverse().map(d => '<div class="item"><div class="top"><span>' + d.id + '</span><span>[' + d.lens + ']</span></div><p>' + d.summary + '</p></div>').join('')
        : '<div class="item">Nenhuma decisão registrada.</div>';
    }
    async function refreshImage() {
      const url = '/preview/' + currentTab + '.svg?t=' + Date.now();
      const res = await fetch(url);
      const stage = document.getElementById('stage');
      if (!res.ok) {
        stage.innerHTML = '<div class="empty"><strong>Ainda sem artefato nesta aba.</strong>Envie um prompt na TUI da Tarsila.</div>';
        return;
      }
      stage.innerHTML = '<img src="' + url + '" alt="Tarsila Preview" />';
    }
    const es = new EventSource('/events');
    es.onmessage = () => { refreshImage(); refreshSession(); };
    refreshImage();
    refreshSession();
  </script>
</body>
</html>`;
  }
}
