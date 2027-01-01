#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import type { ExportFormat, ProjectSession } from "@tarsila/shared-schema";
import {
  checkFigCraftHealth,
  resolveFigCraftAppBinary,
} from "@tarsila/figcraft-adapter";
import {
  TarsilaOrchestrator,
  WorkspaceStorage,
  detectLlmProvider,
} from "@tarsila/core";
import { formatLensBadge, renderTarsilaBanner, TARSILA_ANSI } from "./banner.js";
import { LocalPreviewServer } from "./preview-server.js";

const VALID_EXPORT_FORMATS: ExportFormat[] = ["svg", "png", "pdf", "fig", "figcraft"];

function printHelp(): void {
  console.log(renderTarsilaBanner({ stage: "discovery" }));
  console.log(`Uso:
  tarsila [chat]                             Inicia TUI interativa + preview local ao vivo
  tarsila init [nome]                        Inicializa workspace .tarsila/ na pasta atual
  tarsila doctor                             Valida Node, figcraft-cli mcp e provedor de LLM
  tarsila history                            Lista snapshots salvos do projeto
  tarsila rollback <versao>                  Restaura um snapshot anterior sem perder historico
  tarsila open                               Abre .tarsila/current.figcraft no FigCraft desktop
  tarsila sync [--hub http://127.0.0.1:4307] Sincroniza projeto local com o Hub AuronForge
  tarsila export [--format svg|png|pdf|fig|figcraft]
  tarsila --help                             Exibe esta ajuda

Comandos dentro da TUI:
  /hifi [orientacao]   Eleva para Alta Fidelidade ([UI]) com tema padrao ou orientacao textual
  /states              Gera estados reais faltantes (loading, error, success)
  /history             Exibe linha do tempo de snapshots
  /rollback <v>        Volta para uma versao anterior (ex.: /rollback 1)
  /decisions           Exibe o Design Decision Log da sessao
  /export [formato]    Exporta svg, png, pdf, fig ou figcraft
  /open                Abre o arquivo atual no FigCraft desktop
  /clear               Redesenha o cabecalho da TUI
  /exit                Encerra a sessao
`);
}

function renderHistory(session: ProjectSession): void {
  const { bold, reset, gold, sky, muted } = TARSILA_ANSI;
  if (session.snapshots.length === 0) {
    console.log(`${muted}Nenhum snapshot registrado ainda.${reset}`);
    return;
  }
  console.log(`\n${bold}Linha do Tempo — ${session.projectName}:${reset}`);
  for (const snap of session.snapshots) {
    const active = snap.version === session.currentVersion ? ` ${gold}◀ atual${reset}` : "";
    console.log(
      `  ${gold}v${snap.version}${reset}  ${sky}[${snap.stage}]${reset}  ${snap.summary}${active} ${muted}(${snap.createdAt})${reset}`
    );
  }
  console.log("");
}

function renderDecisions(session: ProjectSession): void {
  const { bold, reset, muted } = TARSILA_ANSI;
  if (session.decisionLog.length === 0) {
    console.log(`${muted}Nenhuma decisao registrada ainda.${reset}`);
    return;
  }
  console.log(`\n${bold}Design Decision Log:${reset}`);
  for (const d of session.decisionLog) {
    console.log(`  ${muted}${d.id}${reset} ${formatLensBadge(d.lens)} ${d.summary}`);
  }
  console.log("");
}

async function cmdDoctor(cwd: string): Promise<void> {
  const { pass, fail, warn, muted, reset, bold } = TARSILA_ANSI;
  console.log(renderTarsilaBanner({ stage: "discovery", project: "doctor" }));

  console.log(`${bold}1. Node.js:${reset} ${pass}✓ ${process.version}${reset}`);

  const storage = new WorkspaceStorage(cwd);
  await storage.ensureLayout();
  const fc = await checkFigCraftHealth(storage.tarsilaDir);
  if (fc.ok) {
    console.log(
      `${bold}2. FigCraft MCP:${reset} ${pass}✓ OK${reset} ${muted}(${fc.toolCount} tools em ${fc.binaryPath})${reset}`
    );
  } else {
    console.log(`${bold}2. FigCraft MCP:${reset} ${fail}✕ FALHOU${reset} — ${fc.error}`);
    process.exitCode = 1;
  }

  const appBin = resolveFigCraftAppBinary();
  console.log(
    `${bold}3. FigCraft Desktop:${reset} ${appBin ? `${pass}✓ ${appBin}${reset}` : `${warn}▲ nao encontrado no caminho padrao${reset}`}`
  );

  const llm = detectLlmProvider();
  if (llm) {
    console.log(`${bold}4. Provedor LLM:${reset} ${pass}✓ ${llm.name} (${llm.model})${reset}`);
  } else {
    console.log(
      `${bold}4. Provedor LLM:${reset} ${warn}▲ modo offline-heuristic${reset} ${muted}(defina GEMINI_API_KEY, ANTHROPIC_API_KEY ou OPENAI_API_KEY para IA completa)${reset}`
    );
  }
}

async function cmdInit(cwd: string, name?: string): Promise<void> {
  const storage = new WorkspaceStorage(cwd);
  const session = await storage.loadOrCreateSession(name);
  console.log(
    `${TARSILA_ANSI.pass}✓${TARSILA_ANSI.reset} Workspace Tarsila inicializado para "${session.projectName}" em ${storage.tarsilaDir}`
  );
}

async function cmdHistory(cwd: string): Promise<void> {
  const storage = new WorkspaceStorage(cwd);
  const session = await storage.loadOrCreateSession();
  renderHistory(session);
}

async function cmdRollback(cwd: string, rawVersion?: string): Promise<void> {
  const target = Number(rawVersion?.replace(/^v/i, ""));
  if (!Number.isInteger(target) || target <= 0) {
    console.error("Informe o numero da versao. Exemplo: tarsila rollback 1");
    process.exitCode = 1;
    return;
  }
  const orchestrator = new TarsilaOrchestrator({ workspaceDir: cwd });
  try {
    const res = await orchestrator.rollback(target);
    console.log(`${formatLensBadge(res.lens)} ${res.message}`);
  } finally {
    await orchestrator.close();
  }
}

async function cmdOpen(cwd: string): Promise<void> {
  const storage = new WorkspaceStorage(cwd);
  if (!existsSync(storage.currentFigcraftPath)) {
    console.error(
      `${TARSILA_ANSI.fail}✕${TARSILA_ANSI.reset} Nenhum arquivo em ${storage.currentFigcraftPath}. Gere um prototipo primeiro com 'tarsila'.`
    );
    process.exitCode = 1;
    return;
  }
  const appBin = resolveFigCraftAppBinary();
  if (!appBin) {
    console.error("FigCraft desktop nao encontrado. Defina FIGCRAFT_APP_PATH.");
    process.exitCode = 1;
    return;
  }
  const child = spawn(appBin, [storage.currentFigcraftPath], {
    detached: true,
    stdio: "ignore",
  });
  child.unref();
  console.log(`${TARSILA_ANSI.pass}✓${TARSILA_ANSI.reset} Abrindo ${storage.currentFigcraftPath} no FigCraft...`);
}

async function cmdSync(cwd: string, args: string[]): Promise<void> {
  const hubIdx = args.indexOf("--hub");
  const hubUrl = (hubIdx !== -1 ? args[hubIdx + 1] : process.env.TARSILA_API_URL || "http://127.0.0.1:4307").replace(/\/+$/, "");
  const storage = new WorkspaceStorage(cwd);
  const session = await storage.loadOrCreateSession();

  const health = await fetch(`${hubUrl}/api/health`).catch(() => null);
  if (!health || !health.ok) {
    console.error(
      `${TARSILA_ANSI.fail}✕${TARSILA_ANSI.reset} Hub AuronForge indisponivel em ${hubUrl}. Inicie com 'npm run dev:api'.`
    );
    process.exitCode = 1;
    return;
  }

  const createRes = await fetch(`${hubUrl}/api/projects`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: session.projectName }),
  });
  const created = (await createRes.json()) as { id: string };
  if (session.blueprint?.goal) {
    await fetch(`${hubUrl}/api/projects/${created.id}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: session.blueprint.goal }),
    });
  }
  console.log(
    `${TARSILA_ANSI.pass}✓${TARSILA_ANSI.reset} Projeto "${session.projectName}" sincronizado com o Hub (${created.id}).`
  );
  console.log(`${TARSILA_ANSI.muted}  ↳ Continue visualmente no Studio: ${hubUrl}${TARSILA_ANSI.reset}`);
}

async function cmdExport(cwd: string, args: string[]): Promise<void> {
  const fmtIdx = args.indexOf("--format");
  const format = (fmtIdx !== -1 ? args[fmtIdx + 1] : "svg") as ExportFormat;
  if (!VALID_EXPORT_FORMATS.includes(format)) {
    console.error(`Formato invalido '${format}'. Use: ${VALID_EXPORT_FORMATS.join(", ")}.`);
    process.exitCode = 1;
    return;
  }

  const orchestrator = new TarsilaOrchestrator({ workspaceDir: cwd });
  try {
    const outPath = await orchestrator.exportArtifacts(format);
    console.log(`${TARSILA_ANSI.pass}✓${TARSILA_ANSI.reset} Exportado com sucesso: ${outPath}`);
  } finally {
    await orchestrator.close();
  }
}

async function cmdChat(cwd: string): Promise<void> {
  const storage = new WorkspaceStorage(cwd);
  let session = await storage.loadOrCreateSession();

  const previewServer = new LocalPreviewServer(
    storage.previewsDir,
    session.projectName,
    storage.sessionPath
  );
  const previewUrl = await previewServer.start(0);

  const orchestrator = new TarsilaOrchestrator({
    workspaceDir: cwd,
    onEvent: (ev) => {
      if (ev.type === "status") {
        const badge = ev.lens ? `${formatLensBadge(ev.lens)} ` : "";
        console.log(`${TARSILA_ANSI.muted}  ✦ ${badge}${ev.message}${TARSILA_ANSI.reset}`);
      } else if (ev.type === "preview-updated" && typeof ev.version === "number") {
        previewServer.notifyUpdate(ev.version, ev.message);
      }
    },
  });

  const drawHeader = () => {
    console.log(
      renderTarsilaBanner({
        stage: session.stage,
        project: session.projectName,
        provider: orchestrator.providerInfo,
        previewUrl,
      })
    );
    console.log(
      `${TARSILA_ANSI.paper}A prancheta esta aberta. Traga uma ideia, um PRD ou um comando — vamos dar forma juntos.${TARSILA_ANSI.reset}`
    );
    console.log(
      `${TARSILA_ANSI.muted}Atalhos: /hifi [tema] · /states · /history · /rollback <v> · /decisions · /export [fmt] · /open · /exit${TARSILA_ANSI.reset}\n`
    );
  };

  drawHeader();

  const rl = createInterface({ input, output });
  try {
    while (true) {
      session = await storage.loadOrCreateSession();
      const statusTag = `${TARSILA_ANSI.muted}[v${session.currentVersion} · ${session.stage}${
        session.theme ? ` · ${session.theme.name}` : ""
      }]${TARSILA_ANSI.reset}`;
      const line = (
        await rl.question(`${statusTag} ${TARSILA_ANSI.gold}voce › ${TARSILA_ANSI.reset}`)
      ).trim();
      if (!line) continue;

      if (line === "/exit" || line === "exit" || line === "quit") break;
      if (line === "/clear") {
        console.clear();
        drawHeader();
        continue;
      }
      if (line === "/open") {
        await cmdOpen(cwd);
        continue;
      }
      if (line === "/history") {
        renderHistory(session);
        continue;
      }
      if (line === "/decisions") {
        renderDecisions(session);
        continue;
      }
      if (line.startsWith("/rollback")) {
        const rawVer = line.split(/\s+/)[1];
        const target = Number(rawVer?.replace(/^v/i, ""));
        if (!Number.isInteger(target) || target <= 0) {
          console.log(`${TARSILA_ANSI.warn}Uso: /rollback <numero_da_versao> (ex.: /rollback 1)${TARSILA_ANSI.reset}`);
          continue;
        }
        const res = await orchestrator.rollback(target);
        console.log(`\n${formatLensBadge(res.lens)} ${res.message}\n`);
        continue;
      }
      if (line.startsWith("/hifi")) {
        const direction = line.slice(5).trim() || undefined;
        const res = await orchestrator.promoteToHiFi(direction);
        console.log(`\n${formatLensBadge(res.lens)} ${res.message}`);
        console.log(
          `${TARSILA_ANSI.muted}  ↳ snapshot v${res.version} (${res.stage}) · preview em ${previewUrl}${TARSILA_ANSI.reset}\n`
        );
        continue;
      }
      if (line === "/states") {
        const res = await orchestrator.generateRealStates();
        console.log(`\n${formatLensBadge(res.lens)} ${res.message}`);
        if (res.version > 0) {
          console.log(
            `${TARSILA_ANSI.muted}  ↳ snapshot v${res.version} · preview em ${previewUrl}${TARSILA_ANSI.reset}\n`
          );
        }
        continue;
      }
      if (line.startsWith("/export")) {
        const fmt = (line.split(/\s+/)[1] || "svg") as ExportFormat;
        if (!VALID_EXPORT_FORMATS.includes(fmt)) {
          console.log(
            `${TARSILA_ANSI.warn}Formatos aceitos: ${VALID_EXPORT_FORMATS.join(", ")}${TARSILA_ANSI.reset}`
          );
          continue;
        }
        const outPath = await orchestrator.exportArtifacts(fmt);
        console.log(`${TARSILA_ANSI.pass}✓${TARSILA_ANSI.reset} Exportado: ${outPath}\n`);
        continue;
      }

      const result = await orchestrator.handleUserPrompt(line);
      console.log(`\n${formatLensBadge(result.lens)} ${result.message}`);
      if (result.version > 0) {
        console.log(
          `${TARSILA_ANSI.muted}  ↳ snapshot v${result.version} (${result.stage}) · preview ao vivo em ${previewUrl}${TARSILA_ANSI.reset}\n`
        );
      } else {
        console.log("");
      }
    }
  } finally {
    rl.close();
    await orchestrator.close();
    await previewServer.close();
  }
}

async function main(): Promise<void> {
  const [, , cmd, ...rest] = process.argv;
  const cwd = process.cwd();

  if (cmd === "--help" || cmd === "-h" || cmd === "help") {
    printHelp();
    return;
  }
  if (cmd === "doctor") {
    await cmdDoctor(cwd);
    return;
  }
  if (cmd === "init") {
    await cmdInit(cwd, rest[0]);
    return;
  }
  if (cmd === "history") {
    await cmdHistory(cwd);
    return;
  }
  if (cmd === "rollback") {
    await cmdRollback(cwd, rest[0]);
    return;
  }
  if (cmd === "open") {
    await cmdOpen(cwd);
    return;
  }
  if (cmd === "sync") {
    await cmdSync(cwd, rest);
    return;
  }
  if (cmd === "export") {
    await cmdExport(cwd, rest);
    return;
  }

  await cmdChat(cwd);
}

main().catch((err) => {
  console.error(
    `${TARSILA_ANSI.fail}Erro:${TARSILA_ANSI.reset}`,
    err instanceof Error ? err.message : err
  );
  process.exit(1);
});
