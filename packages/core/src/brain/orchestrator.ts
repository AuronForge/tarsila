import path from "node:path";
import type {
  DesignDocumentIR,
  ExportFormat,
  NodeIR,
  PinComment,
  PlatformTarget,
  ProductBlueprint,
  ProjectSession,
  ScreenIR,
  TarsilaLens,
  ThemeTokens,
  VisualAttachment,
} from "@tarsila/shared-schema";
import { FigCraftMcpClient } from "@tarsila/figcraft-adapter";
import { renderDocumentIR, renderFlowBoard } from "../compiler/ir-compiler.js";
import {
  applyHeuristicScopedEdit,
  findNodeByRef,
  replaceNodeByRef,
} from "../compiler/scoped-diff.js";
import { hitTestNormalizedPoint } from "../mapping/visual-mapping.js";
import { WorkspaceStorage } from "../storage/snapshot-manager.js";
import { detectLlmProvider, type LlmProvider } from "../llm/provider.js";
import { composeThemeFromDirection, elevateScreensToHiFi } from "../theme/theme-composer.js";
import { buildDesignSystemBoard } from "../design-system/ds-board-builder.js";
import { parseCssDesignTokens, parseJsonDesignTokens } from "../design-system/parsers.js";
import {
  applyCritiquePatchToScreens,
  runCritiqueAudit,
  type CritiqueReport,
} from "../critique/critique-engine.js";
import { buildABVariations } from "./ab-variations.js";
import { createHandoffBundle, type HandoffBundleResult } from "../handoff/handoff-bundler.js";
import { ensureRealStates } from "./states-generator.js";
import {
  PD_SYSTEM_PROMPT,
  UI_HIFI_SYSTEM_PROMPT,
  UX_WIREFRAME_SYSTEM_PROMPT,
} from "./prompts.js";

export interface OrchestratorEvent {
  type: "status" | "preview-updated" | "flow-updated";
  lens?: TarsilaLens;
  message: string;
  previewFiles?: string[];
  version?: number;
}

export interface TurnResult {
  lens: TarsilaLens;
  message: string;
  stage: ProjectSession["stage"];
  version: number;
  previewFiles: string[];
  flowPreviewFile?: string;
}

interface PdResponse {
  action: "clarify" | "blueprint";
  message: string;
  questions?: string[];
  blueprint?: ProductBlueprint;
}

interface UxResponse {
  message: string;
  decisions?: string[];
  screens: ScreenIR[];
}

function inferPlatform(prompt: string): PlatformTarget {
  const lower = prompt.toLowerCase();
  if (/\b(mobile|celular|ios|android|app)\b/.test(lower)) return "mobile";
  if (/\b(desktop|electron|mac|windows)\b/.test(lower)) return "desktop";
  return "web";
}

function buildHeuristicBlueprint(prompt: string): ProductBlueprint {
  const platform = inferPlatform(prompt);
  const cleanTitle = prompt.trim().slice(0, 60);
  return {
    goal: cleanTitle,
    platform,
    screens: [
      {
        id: "overview",
        name: "Visao Geral",
        purpose: "Tela principal com resumo e acao primaria",
        priority: "primary",
      },
      {
        id: "empty_state",
        name: "Estado Vazio",
        purpose: "Onboarding inicial quando ainda nao ha dados cadastrados",
        priority: "secondary",
      },
    ],
    mermaidFlow:
      "flowchart LR\n  A[Entrada] --> B[Visao Geral]\n  B --> C[Nova Acao]\n  B --> D[Estado Vazio]",
    assumptions: [
      `Plataforma inferida: ${platform}`,
      "Fluxo inicial enxuto com tela principal + estado vazio para validacao rapida",
    ],
  };
}

function buildHeuristicWireframes(
  prompt: string,
  blueprint: ProductBlueprint,
  existing?: DesignDocumentIR | null
): ScreenIR[] {
  const isMobile = blueprint.platform === "mobile";
  const width = isMobile ? 390 : 1280;
  const height = isMobile ? 844 : 800;
  const useSidebar = /\b(sidebar|menu lateral|barra lateral)\b/i.test(prompt);
  const titleText = blueprint.goal.slice(0, 42) || "Prototipo Tarsila";

  const mainContent: ScreenIR["root"]["children"] = [
    {
      ref: "hero_header",
      type: "frame",
      name: "Header",
      layout: "horizontal",
      mainAlign: "spaceBetween",
      crossAlign: "center",
      sizingH: "fill",
      height: 64,
      padding: [12, 20, 12, 20],
      fill: "#FFFFFF",
      stroke: "#D8DEE6",
      strokeWeight: 1,
      cornerRadius: 10,
      children: [
        {
          ref: "header_title",
          type: "text",
          name: "App Title",
          characters: titleText,
          fontSize: isMobile ? 16 : 20,
          fontWeight: "Bold",
          textColor: "#101419",
        },
        {
          ref: "header_cta",
          type: "frame",
          name: "Primary Action",
          layout: "horizontal",
          padding: [10, 16, 10, 16],
          fill: "#006B95",
          cornerRadius: 8,
          children: [
            {
              ref: "header_cta_label",
              type: "text",
              name: "CTA Label",
              characters: "+ Criar Novo",
              fontSize: 13,
              fontWeight: "SemiBold",
              textColor: "#FFFFFF",
            },
          ],
        },
      ],
    },
    {
      ref: "kpi_row",
      type: "frame",
      name: "Metric Cards",
      layout: isMobile ? "vertical" : "horizontal",
      gap: 16,
      sizingH: "fill",
      children: [1, 2, 3].map((idx) => ({
        ref: `kpi_card_${idx}`,
        type: "frame" as const,
        name: `Card ${idx}`,
        layout: "vertical" as const,
        gap: 8,
        padding: 20,
        sizingH: "fill" as const,
        height: 112,
        fill: "#FFFFFF",
        stroke: "#D8DEE6",
        strokeWeight: 1,
        cornerRadius: 10,
        children: [
          {
            ref: `kpi_label_${idx}`,
            type: "text" as const,
            name: "Metric Label",
            characters: idx === 1 ? "Ativos" : idx === 2 ? "Em Progresso" : "Concluidos",
            fontSize: 12,
            fontWeight: "Medium" as const,
            textColor: "#4B586A",
          },
          {
            ref: `kpi_val_${idx}`,
            type: "text" as const,
            name: "Metric Value",
            characters: idx === 1 ? "24" : idx === 2 ? "08" : "142",
            fontSize: 28,
            fontWeight: "Bold" as const,
            textColor: "#101419",
          },
        ],
      })),
    },
    {
      ref: "list_panel",
      type: "frame",
      name: "Main List Panel",
      layout: "vertical",
      gap: 12,
      padding: 20,
      sizingH: "fill",
      sizingV: "fill",
      fill: "#FFFFFF",
      stroke: "#D8DEE6",
      strokeWeight: 1,
      cornerRadius: 10,
      children: [
        {
          ref: "list_heading",
          type: "text",
          name: "Section Title",
          characters: existing
            ? `Atualizado: ${prompt.slice(0, 48)}`
            : "Itens Recentes (Wireframe)",
          fontSize: 16,
          fontWeight: "SemiBold",
          textColor: "#101419",
        },
        {
          ref: "list_row_1",
          type: "rect",
          name: "Row Placeholder 1",
          sizingH: "fill",
          height: 52,
          fill: "#F5F6F8",
          stroke: "#D8DEE6",
          strokeWeight: 1,
          cornerRadius: 8,
        },
        {
          ref: "list_row_2",
          type: "rect",
          name: "Row Placeholder 2",
          sizingH: "fill",
          height: 52,
          fill: "#F5F6F8",
          stroke: "#D8DEE6",
          strokeWeight: 1,
          cornerRadius: 8,
        },
      ],
    },
  ];

  const primaryRoot: ScreenIR["root"] =
    useSidebar && !isMobile
      ? {
          ref: "screen_overview",
          type: "frame",
          name: "Visao Geral [default]",
          layout: "horizontal",
          gap: 24,
          padding: 24,
          fill: "#F5F6F8",
          children: [
            {
              ref: "sidebar_nav",
              type: "frame",
              name: "Sidebar Navigation",
              layout: "vertical",
              gap: 12,
              padding: 20,
              width: 240,
              sizingV: "fill",
              fill: "#101419",
              cornerRadius: 12,
              children: [
                {
                  ref: "sidebar_brand",
                  type: "text",
                  name: "Brand",
                  characters: "Navegacao",
                  fontSize: 16,
                  fontWeight: "Bold",
                  textColor: "#F5F6F8",
                },
                {
                  ref: "sidebar_item_1",
                  type: "text",
                  name: "Nav Item 1",
                  characters: "• Visao Geral",
                  fontSize: 14,
                  fontWeight: "Medium",
                  textColor: "#71D1F6",
                },
                {
                  ref: "sidebar_item_2",
                  type: "text",
                  name: "Nav Item 2",
                  characters: "• Atividades",
                  fontSize: 14,
                  fontWeight: "Regular",
                  textColor: "#8B98A8",
                },
              ],
            },
            {
              ref: "main_column",
              type: "frame",
              name: "Main Column",
              layout: "vertical",
              gap: 20,
              sizingH: "fill",
              sizingV: "fill",
              children: mainContent,
            },
          ],
        }
      : {
          ref: "screen_overview",
          type: "frame",
          name: "Visao Geral [default]",
          layout: "vertical",
          gap: 20,
          padding: isMobile ? 20 : 32,
          fill: "#F5F6F8",
          children: mainContent,
        };

  const emptyScreen: ScreenIR = {
    id: "empty_state",
    name: "Estado Vazio",
    width,
    height,
    state: "empty",
    root: {
      ref: "screen_empty",
      type: "frame",
      name: "Estado Vazio [empty]",
      layout: "vertical",
      mainAlign: "center",
      crossAlign: "center",
      gap: 16,
      padding: 32,
      fill: "#F5F6F8",
      children: [
        {
          ref: "empty_card",
          type: "frame",
          name: "Empty State Card",
          layout: "vertical",
          crossAlign: "center",
          gap: 14,
          padding: 32,
          width: isMobile ? 320 : 480,
          fill: "#FFFFFF",
          stroke: "#D8DEE6",
          strokeWeight: 1,
          cornerRadius: 14,
          children: [
            {
              ref: "empty_title",
              type: "text",
              name: "Empty Title",
              characters: "Nenhum item por aqui ainda",
              fontSize: 18,
              fontWeight: "Bold",
              textColor: "#101419",
              textAlign: "center",
            },
            {
              ref: "empty_desc",
              type: "text",
              name: "Empty Description",
              characters: "Comece criando o primeiro registro para dar vida ao seu painel.",
              fontSize: 14,
              fontWeight: "Regular",
              textColor: "#4B586A",
              textAlign: "center",
            },
            {
              ref: "empty_cta",
              type: "frame",
              name: "Empty CTA",
              layout: "horizontal",
              padding: [12, 20, 12, 20],
              fill: "#006B95",
              cornerRadius: 8,
              children: [
                {
                  ref: "empty_cta_label",
                  type: "text",
                  name: "Empty CTA Label",
                  characters: "+ Criar Primeiro Item",
                  fontSize: 14,
                  fontWeight: "SemiBold",
                  textColor: "#FFFFFF",
                },
              ],
            },
          ],
        },
      ],
    },
  };

  return [
    {
      id: "overview",
      name: "Visao Geral",
      width,
      height,
      state: "default",
      root: primaryRoot,
    },
    emptyScreen,
  ];
}

export class TarsilaOrchestrator {
  readonly storage: WorkspaceStorage;
  private readonly llm: LlmProvider | null;
  private readonly onEvent?: (event: OrchestratorEvent) => void;
  private fcClient: FigCraftMcpClient | null = null;

  constructor(options: {
    workspaceDir: string;
    llm?: LlmProvider | null;
    onEvent?: (event: OrchestratorEvent) => void;
  }) {
    this.storage = new WorkspaceStorage(options.workspaceDir);
    this.llm = options.llm !== undefined ? options.llm : detectLlmProvider();
    this.onEvent = options.onEvent;
  }

  get providerInfo(): string {
    return this.llm ? `${this.llm.name} (${this.llm.model})` : "offline-heuristic";
  }

  private emit(event: OrchestratorEvent): void {
    this.onEvent?.(event);
  }

  private async ensureFigCraft(): Promise<FigCraftMcpClient> {
    if (!this.fcClient) {
      await this.storage.ensureLayout();
      this.fcClient = new FigCraftMcpClient({
        rootDir: this.storage.tarsilaDir,
        noSystemFonts: true,
      });
      await this.fcClient.connect();
    }
    return this.fcClient;
  }

  async handleUserPrompt(prompt: string, projectName?: string): Promise<TurnResult> {
    const session = await this.storage.loadOrCreateSession(projectName);
    session.history.push({
      role: "user",
      content: prompt,
      timestamp: new Date().toISOString(),
    });

    const latestIr = await this.storage.loadLatestIR(session);

    // Phase 1: If no blueprint yet, run [PD] Product Designer lens
    if (!session.blueprint) {
      this.emit({ type: "status", lens: "PD", message: "Mapeando objetivo e jornada..." });
      const pd = await this.runProductDesigner(prompt, session);

      if (pd.action === "clarify") {
        const formatted =
          pd.questions && pd.questions.length > 0
            ? `${pd.message}\n\n${pd.questions.map((q, i) => `${i + 1}. ${q}`).join("\n")}`
            : pd.message;
        session.history.push({
          role: "assistant",
          lens: "PD",
          content: formatted,
          timestamp: new Date().toISOString(),
        });
        await this.storage.saveSession(session);
        return {
          lens: "PD",
          message: formatted,
          stage: "discovery",
          version: session.currentVersion,
          previewFiles: [],
        };
      }

      session.blueprint = pd.blueprint!;
      session.platform = pd.blueprint!.platform;
      session.stage = "flow";

      // Render editable flow board in FigCraft via mermaid_to_board
      const fc = await this.ensureFigCraft();
      const flowSvgPath = path.join(this.storage.previewsDir, "flow.svg");
      this.emit({ type: "status", lens: "PD", message: "Desenhando mapa de fluxo no FigCraft..." });
      try {
        await renderFlowBoard(fc, session.blueprint.mermaidFlow, {
          boardPath: this.storage.flowBoardPath,
          previewSvgPath: flowSvgPath,
        });
        this.emit({
          type: "flow-updated",
          lens: "PD",
          message: "Mapa de fluxo renderizado.",
          previewFiles: [flowSvgPath],
        });
      } catch {
        // Non-fatal if Mermaid syntax has an unsupported edge case; continue to wireframes
      }

      // Immediately progress to [UX] Wireframes for fast visual feedback
      this.emit({
        type: "status",
        lens: "UX",
        message: "Esboçando wireframes com Auto-Layout no FigCraft...",
      });
      return this.generateAndRenderWireframes(prompt, session, latestIr, flowSvgPath);
    }

    // Phase 2: Route natural language intents on existing prototypes
    if (latestIr && /\b(alta fidelidade|hi-?fi|estiliz|aplica(?:r)? tema|dark mode|light mode|modo escuro|modo claro)\b/i.test(prompt)) {
      return this.promoteToHiFi(prompt);
    }

    if (latestIr && /\b(estados?|loading|carregando|erro|error|sucesso|success)\b/i.test(prompt)) {
      return this.generateRealStates(prompt);
    }

    // Phase 3: Iterative refinement on existing wireframes
    this.emit({
      type: "status",
      lens: "UX",
      message: "Refinando estrutura dos wireframes no FigCraft...",
    });
    return this.generateAndRenderWireframes(prompt, session, latestIr);
  }

  async promoteToHiFi(styleDirection?: string): Promise<TurnResult> {
    const session = await this.storage.loadOrCreateSession();
    const latestIr = await this.storage.loadLatestIR(session);
    if (!latestIr) {
      throw new Error("Nenhum wireframe encontrado ainda. Crie o primeiro fluxo/wireframe antes de elevar para alta fidelidade.");
    }

    const theme: ThemeTokens = composeThemeFromDirection(styleDirection);
    this.emit({
      type: "status",
      lens: "UI",
      message: `Elevando prototipo para Alta Fidelidade (${theme.name}) no FigCraft...`,
    });

    let screens: ScreenIR[];
    let message: string;
    let decisions: string[];

    if (this.llm) {
      const ui = await this.llm.completeJson<UxResponse>([
        { role: "system", content: UI_HIFI_SYSTEM_PROMPT },
        {
          role: "user",
          content: JSON.stringify({
            theme,
            styleDirection: styleDirection ?? theme.name,
            decisionLog: session.decisionLog,
            currentScreens: latestIr.screens,
          }),
        },
      ]);
      screens = ui.screens;
      message = ui.message;
      decisions = ui.decisions ?? [`Tema aplicado: ${theme.name}`];
    } else {
      screens = elevateScreensToHiFi(latestIr.screens, theme);
      message = `Elevei todas as ${screens.length} telas para **Alta Fidelidade** com a direção **${theme.name}** (${theme.mode}, acento \`${theme.accentPrimary}\`, sombras e hierarquia tipográfica preservando todos os estados). Quer gerar os estados reais faltantes (\`/states\`) ou explorar outra direção de tema?`;
      decisions = [`Direção visual aplicada: ${theme.name} (${theme.accentPrimary})`];
    }

    for (const dec of decisions) {
      session.decisionLog.push({
        id: `DEC-${String(session.decisionLog.length + 1).padStart(2, "0")}`,
        lens: "UI",
        summary: dec,
        createdAt: new Date().toISOString(),
      });
    }

    return this.commitAndRender(session, {
      stage: "hi-fi",
      lens: "UI",
      screens,
      theme,
      summary: `Alta Fidelidade (${theme.name})`,
      message,
    });
  }

  async generateRealStates(triggerPrompt?: string): Promise<TurnResult> {
    const session = await this.storage.loadOrCreateSession();
    const latestIr = await this.storage.loadLatestIR(session);
    if (!latestIr) {
      throw new Error("Crie um wireframe primeiro antes de gerar os estados reais.");
    }

    const isHiFi = session.stage === "hi-fi" || latestIr.stage === "hi-fi";
    this.emit({
      type: "status",
      lens: "UX",
      message: "Gerando estados reais (loading, error, success) no FigCraft...",
    });

    const { screens, addedStates } = ensureRealStates(latestIr.screens, {
      isHiFi,
      theme: latestIr.theme ?? session.theme,
    });

    if (addedStates.length === 0) {
      const msg =
        "Todas as telas ja cobrem os estados reais (default, empty, loading, error e success). Quer refinar algum estado especifico?";
      return {
        lens: "UX",
        message: msg,
        stage: session.stage,
        version: session.currentVersion,
        previewFiles: [],
      };
    }

    session.decisionLog.push({
      id: `DEC-${String(session.decisionLog.length + 1).padStart(2, "0")}`,
      lens: "UX",
      summary: `Estados reais adicionados: ${addedStates.join(", ")}`,
      createdAt: new Date().toISOString(),
    });

    const message = `Cobri os estados reais faltantes (**${addedStates.join(", ")}**), totalizando ${screens.length} telas sincronizadas no FigCraft. ${
      isHiFi
        ? "Todos os novos estados ja herdaram o tema de Alta Fidelidade ativo."
        : "Quando a estrutura estiver redonda, use `/hifi` para elevar tudo para Alta Fidelidade."
    }`;

    return this.commitAndRender(session, {
      stage: isHiFi ? "hi-fi" : "wireframe",
      lens: "UX",
      screens,
      theme: latestIr.theme ?? session.theme,
      summary: triggerPrompt?.slice(0, 80) || `Estados reais: ${addedStates.join(", ")}`,
      message,
    });
  }

  async rollback(targetVersion: number): Promise<TurnResult> {
    const session = await this.storage.loadOrCreateSession();
    const { restoredMeta } = await this.storage.rollbackToVersion(session, targetVersion);

    const msg = `Voltei a prancheta para o estado de **v${targetVersion}** (gravado como novo snapshot **v${restoredMeta.version}** sem perder o historico anterior).`;
    session.history.push({
      role: "assistant",
      lens: restoredMeta.stage === "hi-fi" ? "UI" : "UX",
      content: msg,
      timestamp: new Date().toISOString(),
      snapshotVersion: restoredMeta.version,
    });
    await this.storage.saveSession(session);

    this.emit({
      type: "preview-updated",
      lens: restoredMeta.stage === "hi-fi" ? "UI" : "UX",
      message: `Rollback para v${targetVersion} aplicado (v${restoredMeta.version}).`,
      previewFiles: restoredMeta.previews,
      version: restoredMeta.version,
    });

    return {
      lens: restoredMeta.stage === "hi-fi" ? "UI" : "UX",
      message: msg,
      stage: restoredMeta.stage,
      version: restoredMeta.version,
      previewFiles: restoredMeta.previews,
    };
  }

  private async commitAndRender(
    session: ProjectSession,
    opts: {
      stage: ProjectSession["stage"];
      lens: TarsilaLens;
      screens: ScreenIR[];
      theme?: ThemeTokens;
      summary: string;
      message: string;
      flowSvgPath?: string;
    }
  ): Promise<TurnResult> {
    const nextVersion = session.currentVersion + 1;
    const nextIr: DesignDocumentIR = {
      version: nextVersion,
      stage: opts.stage,
      platform: session.platform,
      theme: opts.theme,
      blueprint: session.blueprint,
      screens: opts.screens,
      nodeIdMap: {},
    };

    const fc = await this.ensureFigCraft();
    const previewSvg = path.join(this.storage.previewsDir, "wireframe.svg");
    const previewPng = path.join(this.storage.previewsDir, "wireframe.png");
    const versionedFigcraft = path.join(
      this.storage.snapshotsDir,
      `v${String(nextVersion).padStart(3, "0")}.figcraft`
    );

    const { nodeIdMap, boundsIndex } = await renderDocumentIR(fc, nextIr, {
      figcraftPath: versionedFigcraft,
      previewSvgPath: previewSvg,
      previewPngPath: previewPng,
    });
    nextIr.nodeIdMap = nodeIdMap;
    nextIr.boundsIndex = boundsIndex;

    const { copyFile } = await import("node:fs/promises");
    await copyFile(versionedFigcraft, this.storage.currentFigcraftPath);

    const previews = [previewSvg, previewPng];
    const snap = await this.storage.createSnapshot(session, nextIr, {
      stage: opts.stage,
      summary: opts.summary,
      previews,
    });

    session.history.push({
      role: "assistant",
      lens: opts.lens,
      content: opts.message,
      timestamp: new Date().toISOString(),
      snapshotVersion: snap.version,
    });
    await this.storage.saveSession(session);

    this.emit({
      type: "preview-updated",
      lens: opts.lens,
      message: `Snapshot v${snap.version} (${opts.stage}) renderizado.`,
      previewFiles: previews,
      version: snap.version,
    });

    return {
      lens: opts.lens,
      message: opts.message,
      stage: opts.stage,
      version: snap.version,
      previewFiles: previews,
      flowPreviewFile: opts.flowSvgPath,
    };
  }

  private async runProductDesigner(prompt: string, session: ProjectSession): Promise<PdResponse> {
    if (this.llm) {
      const historyText = session.history
        .slice(-6)
        .map((h) => `${h.role}: ${h.content}`)
        .join("\n");
      return this.llm.completeJson<PdResponse>([
        { role: "system", content: PD_SYSTEM_PROMPT },
        { role: "user", content: `Histórico:\n${historyText}\n\nPedido atual:\n${prompt}` },
      ]);
    }

    // Offline heuristic adaptive posture: ask 2 quick questions only if extremely vague on turn 1
    const words = prompt.trim().split(/\s+/).filter(Boolean);
    if (words.length < 5 && session.history.length === 1) {
      return {
        action: "clarify",
        message:
          "Adorei a faísca! Antes do primeiro traço, duas bússolas rápidas (ou me diga 'pode seguir' para eu propor uma base):",
        questions: [
          "Essa experiência nasce focada em **Web/Desktop** ou **Mobile**?",
          "Qual é a **ação principal** que o usuário precisa concluir na primeira tela?",
        ],
      };
    }

    const blueprint = buildHeuristicBlueprint(prompt);
    return {
      action: "blueprint",
      message: `Estruturei o mapa inicial para "${blueprint.goal}" em ${blueprint.platform} com ${blueprint.screens.length} telas.`,
      blueprint,
    };
  }

  private async generateAndRenderWireframes(
    prompt: string,
    session: ProjectSession,
    latestIr: DesignDocumentIR | null,
    flowSvgPath?: string
  ): Promise<TurnResult> {
    let ux: UxResponse;

    if (this.llm) {
      ux = await this.llm.completeJson<UxResponse>([
        { role: "system", content: UX_WIREFRAME_SYSTEM_PROMPT },
        {
          role: "user",
          content: JSON.stringify({
            blueprint: session.blueprint,
            decisionLog: session.decisionLog,
            currentScreens: latestIr?.screens ?? null,
            userRequest: prompt,
          }),
        },
      ]);
    } else {
      const screens = buildHeuristicWireframes(prompt, session.blueprint!, latestIr);
      ux = {
        message: latestIr
          ? `Apliquei o ajuste nos wireframes (${screens.length} telas) mantendo a estrutura de estados. Quer evoluir alguma seção específica ou trocar o layout de navegação?`
          : `Montei o primeiro esqueleto em wireframe (${screens.length} telas, já incluindo o estado vazio para o primeiro acesso). O que achou da hierarquia — quer testar uma sidebar lateral ou ajustar algum bloco?`,
        decisions: latestIr
          ? [`Iteração aplicada: ${prompt.slice(0, 80)}`]
          : ["Incluído estado vazio (empty state) desde o wireframe v1"],
        screens,
      };
    }

    if (ux.decisions) {
      for (const dec of ux.decisions) {
        session.decisionLog.push({
          id: `DEC-${String(session.decisionLog.length + 1).padStart(2, "0")}`,
          lens: "UX",
          summary: dec,
          createdAt: new Date().toISOString(),
        });
      }
    }

    const nextVersion = session.currentVersion + 1;
    const nextIr: DesignDocumentIR = {
      version: nextVersion,
      stage: "wireframe",
      platform: session.platform,
      blueprint: session.blueprint,
      screens: ux.screens,
      nodeIdMap: {},
    };

    const fc = await this.ensureFigCraft();
    const previewSvg = path.join(this.storage.previewsDir, "wireframe.svg");
    const previewPng = path.join(this.storage.previewsDir, "wireframe.png");
    const versionedFigcraft = path.join(
      this.storage.snapshotsDir,
      `v${String(nextVersion).padStart(3, "0")}.figcraft`
    );

    const { nodeIdMap, boundsIndex } = await renderDocumentIR(fc, nextIr, {
      figcraftPath: versionedFigcraft,
      previewSvgPath: previewSvg,
      previewPngPath: previewPng,
    });
    nextIr.nodeIdMap = nodeIdMap;
    nextIr.boundsIndex = boundsIndex;

    const { copyFile } = await import("node:fs/promises");
    await copyFile(versionedFigcraft, this.storage.currentFigcraftPath);

    const previews = [previewSvg, previewPng];
    const snap = await this.storage.createSnapshot(session, nextIr, {
      stage: "wireframe",
      summary: prompt.slice(0, 100),
      previews,
    });

    session.history.push({
      role: "assistant",
      lens: "UX",
      content: ux.message,
      timestamp: new Date().toISOString(),
      snapshotVersion: snap.version,
    });
    await this.storage.saveSession(session);

    this.emit({
      type: "preview-updated",
      lens: "UX",
      message: `Snapshot v${snap.version} renderizado.`,
      previewFiles: previews,
      version: snap.version,
    });

    return {
      lens: "UX",
      message: ux.message,
      stage: "wireframe",
      version: snap.version,
      previewFiles: previews,
      flowPreviewFile: flowSvgPath,
    };
  }

  async applyPinEdit(input: {
    nx: number;
    ny: number;
    targetRef?: string;
    prompt: string;
  }): Promise<TurnResult & { pin: PinComment }> {
    const session = await this.storage.loadOrCreateSession();
    const latestIr = await this.storage.loadLatestIR(session);
    if (!latestIr) {
      throw new Error("Nenhum prototipo renderizado para aplicar Pin-to-Prompt.");
    }

    let resolvedRef = input.targetRef;
    let resolvedName = input.targetRef ?? "canvas";

    if (!resolvedRef && latestIr.boundsIndex) {
      const hit = hitTestNormalizedPoint(latestIr.boundsIndex, input.nx, input.ny);
      if (hit) {
        resolvedRef = hit.ref;
        resolvedName = hit.name;
      }
    }

    if (!resolvedRef) {
      resolvedRef = latestIr.screens[0]?.root.ref;
      resolvedName = latestIr.screens[0]?.name ?? "Tela";
    }

    const targetNode = findNodeByRef(latestIr.screens, resolvedRef);
    if (!targetNode) {
      throw new Error(`Elemento '${resolvedRef}' nao encontrado no IR atual.`);
    }
    resolvedName = targetNode.name;

    const lens: TarsilaLens = session.stage === "hi-fi" ? "UI" : "UX";
    this.emit({
      type: "status",
      lens,
      message: `Editando cirurgicamente '${resolvedName}' (${resolvedRef})...`,
    });

    session.history.push({
      role: "user",
      content: `📍 [Pin em ${resolvedName}] ${input.prompt}`,
      timestamp: new Date().toISOString(),
    });

    let nextScreens: ScreenIR[];
    let summaryText: string;

    if (this.llm) {
      const scoped = await this.llm.completeJson<{ message: string; updatedNode: NodeIR }>([
        {
          role: "system",
          content: `Voce e a Tarsila (${lens}). Edite APENAS o NodeIR fornecido mantendo o mesmo ref "${resolvedRef}". Retorne JSON: { "message": "string", "updatedNode": NodeIR }.`,
        },
        {
          role: "user",
          content: JSON.stringify({
            targetNode,
            theme: latestIr.theme ?? session.theme ?? null,
            instruction: input.prompt,
          }),
        },
      ]);
      const replaced = replaceNodeByRef(latestIr.screens, resolvedRef, () => ({
        ...scoped.updatedNode,
        ref: resolvedRef!,
      }));
      nextScreens = replaced.screens;
      summaryText = scoped.message;
    } else {
      const res = applyHeuristicScopedEdit(latestIr.screens, resolvedRef, input.prompt);
      nextScreens = res.screens;
      summaryText = `Ajuste cirúrgico aplicado em **${res.targetName}** (\`${resolvedRef}\`): ${res.changeSummary}. O restante da tela foi preservado intacto.`;
    }

    const pin: PinComment = {
      id: `PIN-${String(session.pins.length + 1).padStart(2, "0")}`,
      targetRef: resolvedRef,
      targetName: resolvedName,
      nx: input.nx,
      ny: input.ny,
      prompt: input.prompt,
      version: session.currentVersion + 1,
      createdAt: new Date().toISOString(),
    };
    session.pins.push(pin);

    session.decisionLog.push({
      id: `DEC-${String(session.decisionLog.length + 1).padStart(2, "0")}`,
      lens,
      summary: `Pin em ${resolvedName}: ${input.prompt.slice(0, 72)}`,
      createdAt: new Date().toISOString(),
    });

    const turn = await this.commitAndRender(session, {
      stage: session.stage === "hi-fi" ? "hi-fi" : "wireframe",
      lens,
      screens: nextScreens,
      theme: latestIr.theme ?? session.theme,
      summary: `Pin (${resolvedName}): ${input.prompt.slice(0, 60)}`,
      message: summaryText,
    });

    return { ...turn, pin };
  }

  async handleVisualInput(
    prompt: string,
    attachment: VisualAttachment,
    projectName?: string
  ): Promise<TurnResult & { savedUploadPath: string }> {
    const session = await this.storage.loadOrCreateSession(projectName);
    const savedUploadPath = await this.storage.saveUpload(attachment);
    const latestIr = await this.storage.loadLatestIR(session);

    const isReference = attachment.kind === "reference";
    const lens: TarsilaLens = isReference ? "UI" : "UX";

    this.emit({
      type: "status",
      lens,
      message: isReference
        ? `Analisando referencia visual '${attachment.name}'...`
        : `Interpretando esboco '${attachment.name}' para wireframe...`,
    });

    session.history.push({
      role: "user",
      content: `📎 [${isReference ? "Referencia" : "Esboco"}: ${attachment.name}] ${prompt || "Interpretar imagem enviada"}`,
      timestamp: new Date().toISOString(),
    });

    if (!session.blueprint) {
      session.blueprint = buildHeuristicBlueprint(
        prompt || `Prototipo baseado em ${attachment.name}`
      );
      session.platform = session.blueprint.platform;
    }

    let screens: ScreenIR[];
    let message: string;

    if (this.llm) {
      const multimodal = await this.llm.completeJson<UxResponse>([
        {
          role: "system",
          content: isReference ? UI_HIFI_SYSTEM_PROMPT : UX_WIREFRAME_SYSTEM_PROMPT,
        },
        {
          role: "user",
          content: `Interprete a imagem anexada (${attachment.kind}: ${attachment.name}) e ${prompt || "construa as telas correspondentes em Design IR"}.`,
          attachments: [attachment],
        },
      ]);
      screens = multimodal.screens;
      message = multimodal.message;
    } else if (isReference && latestIr) {
      const theme = composeThemeFromDirection(prompt || "dark mode");
      screens = elevateScreensToHiFi(latestIr.screens, theme);
      message = `Analisei a referência visual **${attachment.name}** e apliquei a direção **${theme.name}** nas ${screens.length} telas preservando a estrutura.`;
    } else {
      screens = buildHeuristicWireframes(
        prompt || `Estrutura interpretada do esboco ${attachment.name}`,
        session.blueprint,
        latestIr
      );
      message = `Interpretei o esboço **${attachment.name}** e traduzi a estrutura para ${screens.length} telas em wireframe editável no FigCraft. Use o **Pin-to-Prompt** para ajustar qualquer bloco diretamente no canvas!`;
    }

    session.decisionLog.push({
      id: `DEC-${String(session.decisionLog.length + 1).padStart(2, "0")}`,
      lens,
      summary: `${isReference ? "Referência" : "Esboço"} importado: ${attachment.name}`,
      createdAt: new Date().toISOString(),
    });

    const turn = await this.commitAndRender(session, {
      stage: isReference && latestIr ? "hi-fi" : "wireframe",
      lens,
      screens,
      theme: isReference ? composeThemeFromDirection(prompt) : latestIr?.theme,
      summary: `${isReference ? "Referência" : "Esboço"}: ${attachment.name}`,
      message,
    });

    return { ...turn, savedUploadPath };
  }

  async createDesignSystemFirst(input: {
    direction?: string;
    tokens?: ThemeTokens;
  }): Promise<TurnResult & { theme: ThemeTokens }> {
    const session = await this.storage.loadOrCreateSession();
    const theme = input.tokens ?? composeThemeFromDirection(input.direction);

    this.emit({
      type: "status",
      lens: "UI",
      message: `Criando prancha de Design System (${theme.name}) no FigCraft...`,
    });

    const dsBoard = buildDesignSystemBoard(theme);
    session.theme = theme;
    session.decisionLog.push({
      id: `DEC-${String(session.decisionLog.length + 1).padStart(2, "0")}`,
      lens: "UI",
      summary: `Design System criado primeiro: ${theme.name} (${theme.accentPrimary})`,
      createdAt: new Date().toISOString(),
    });

    const message = `Criei a prancha do **Design System — ${theme.name}** (paleta semântica, escala tipográfica em \`${theme.fontFamily}\` e componentes-base). Valide os tokens no canvas — todas as próximas telas já vão herdar essa identidade automaticamente!`;

    const turn = await this.commitAndRender(session, {
      stage: "design-system",
      lens: "UI",
      screens: [dsBoard],
      theme,
      summary: `Design System: ${theme.name}`,
      message,
    });

    return { ...turn, theme };
  }

  async importDesignSystem(input: {
    format: "css" | "json";
    content: string;
    name?: string;
  }): Promise<TurnResult & { theme: ThemeTokens }> {
    const session = await this.storage.loadOrCreateSession();
    const theme =
      input.format === "css"
        ? parseCssDesignTokens(input.content, input.name)
        : parseJsonDesignTokens(input.content, input.name);

    const latestIr = await this.storage.loadLatestIR(session);
    session.theme = theme;
    session.decisionLog.push({
      id: `DEC-${String(session.decisionLog.length + 1).padStart(2, "0")}`,
      lens: "UI",
      summary: `Design System importado (${input.format.toUpperCase()}): ${theme.name}`,
      createdAt: new Date().toISOString(),
    });

    // If screens already exist, apply the imported DS immediately; otherwise render the DS board!
    if (latestIr && latestIr.screens.length > 0 && latestIr.stage !== "design-system") {
      this.emit({
        type: "status",
        lens: "UI",
        message: `Aplicando Design System importado (${theme.name}) às telas existentes...`,
      });
      const styled = elevateScreensToHiFi(latestIr.screens, theme);
      const turn = await this.commitAndRender(session, {
        stage: "hi-fi",
        lens: "UI",
        screens: styled,
        theme,
        summary: `DS Importado (${theme.name})`,
        message: `Importei o Design System **${theme.name}** (${input.format.toUpperCase()}) e apliquei os tokens nas ${styled.length} telas existentes.`,
      });
      return { ...turn, theme };
    }

    return this.createDesignSystemFirst({ tokens: theme });
  }

  async runDesignCritique(): Promise<CritiqueReport> {
    const session = await this.storage.loadOrCreateSession();
    const latestIr = await this.storage.loadLatestIR(session);
    if (!latestIr) {
      throw new Error("Nenhum prototipo disponivel para rodar Design Critique.");
    }

    this.emit({
      type: "status",
      lens: "CRITIQUE",
      message: "Auditando heurísticas de UX, contraste WCAG e consistência de DS...",
    });

    const report = runCritiqueAudit(latestIr);
    session.history.push({
      role: "assistant",
      lens: "CRITIQUE",
      content: `${report.summary}${
        report.issues.length > 0
          ? "\n\n" + report.issues.map((i) => `• [${i.id}] ${i.title}`).join("\n")
          : ""
      }`,
      timestamp: new Date().toISOString(),
      snapshotVersion: session.currentVersion,
    });
    await this.storage.saveSession(session);
    return report;
  }

  async applyCritiqueFix(issueId: string): Promise<TurnResult & { appliedIssueId: string }> {
    const session = await this.storage.loadOrCreateSession();
    const latestIr = await this.storage.loadLatestIR(session);
    if (!latestIr) {
      throw new Error("Nenhum prototipo disponivel para aplicar fix.");
    }

    const report = runCritiqueAudit(latestIr);
    const issue = report.issues.find((i) => i.id === issueId);
    if (!issue || !issue.fixAction) {
      throw new Error(`Issue '${issueId}' nao encontrado ou nao possui fix automatico.`);
    }

    if (issue.fixAction.type === "generate-states") {
      const turn = await this.generateRealStates(`Critique Fix ${issueId}: estados reais`);
      return { ...turn, appliedIssueId: issueId };
    }

    this.emit({
      type: "status",
      lens: "CRITIQUE",
      message: `Aplicando fix automático para ${issue.id}: ${issue.title}...`,
    });

    const patchedScreens = applyCritiquePatchToScreens(latestIr.screens, issue);
    session.decisionLog.push({
      id: `DEC-${String(session.decisionLog.length + 1).padStart(2, "0")}`,
      lens: "CRITIQUE",
      summary: `Fix aplicado (${issue.id}): ${issue.title}`,
      createdAt: new Date().toISOString(),
    });

    const turn = await this.commitAndRender(session, {
      stage: session.stage === "hi-fi" ? "hi-fi" : "wireframe",
      lens: "CRITIQUE",
      screens: patchedScreens,
      theme: latestIr.theme ?? session.theme,
      summary: `Critique Fix (${issue.id})`,
      message: `Apliquei a correção para **${issue.title}** (\`${issue.id}\`). Pode rodar o Design Critique novamente para ver o novo score!`,
    });

    return { ...turn, appliedIssueId: issueId };
  }

  async generateABComparison(): Promise<TurnResult> {
    const session = await this.storage.loadOrCreateSession();
    const latestIr = await this.storage.loadLatestIR(session);
    if (!latestIr || latestIr.screens.length === 0) {
      throw new Error("Crie uma tela primeiro antes de gerar variações A/B.");
    }

    this.emit({
      type: "status",
      lens: "UI",
      message: "Explorando Variações A/B lado a lado no FigCraft...",
    });

    const variants = buildABVariations(latestIr.screens, latestIr.theme ?? session.theme);
    session.decisionLog.push({
      id: `DEC-${String(session.decisionLog.length + 1).padStart(2, "0")}`,
      lens: "UI",
      summary: "Variações A/B geradas lado a lado para comparação",
      createdAt: new Date().toISOString(),
    });

    return this.commitAndRender(session, {
      stage: session.stage === "hi-fi" ? "hi-fi" : "wireframe",
      lens: "UI",
      screens: variants,
      theme: latestIr.theme ?? session.theme,
      summary: "Variações A/B lado a lado",
      message:
        "Explorei dois caminhos lado a lado no canvas: a **Variante A** mantém o foco editorial limpo; a **Variante B** traz navegação lateral em Petrol com destaque em Ouro Forja. Qual conversa melhor com o seu produto?",
    });
  }

  async buildHandoffBundle(): Promise<HandoffBundleResult> {
    const session = await this.storage.loadOrCreateSession();
    const latestIr = await this.storage.loadLatestIR(session);
    if (!latestIr) {
      throw new Error("Nenhum prototipo disponivel para gerar pacote de Handoff.");
    }

    this.emit({
      type: "status",
      lens: "UI",
      message: "Empacotando Handoff (FigCraft, .fig, previews, tokens CSS/JSON e HANDOFF.md)...",
    });

    let figExportPath: string | undefined;
    try {
      figExportPath = await this.exportArtifacts("fig");
    } catch {
      // .fig export is experimental; continue bundle creation even if skipped
    }

    const critique = runCritiqueAudit(latestIr);
    return createHandoffBundle({
      exportsDir: this.storage.exportsDir,
      session,
      ir: latestIr,
      critique,
      currentFigcraftPath: this.storage.currentFigcraftPath,
      previewsDir: this.storage.previewsDir,
      figExportPath,
    });
  }

  async exportArtifacts(format: ExportFormat): Promise<string> {
    await this.storage.ensureLayout();
    const outPath = path.join(
      this.storage.exportsDir,
      `tarsila-export-${Date.now()}.${format}`
    );

    if (format === "figcraft") {
      const { copyFile } = await import("node:fs/promises");
      await copyFile(this.storage.currentFigcraftPath, outPath);
      return outPath;
    }

    const fc = await this.ensureFigCraft();
    await fc.openFile(this.storage.currentFigcraftPath);
    if (format === "fig") {
      await fc.saveFile(outPath);
      return outPath;
    }
    await fc.exportDesign({
      format,
      path: outPath,
      svgIdAttribute: format === "svg",
      scale: format === "png" ? 2 : undefined,
    });
    return outPath;
  }

  async close(): Promise<void> {
    if (this.fcClient) {
      await this.fcClient.close();
      this.fcClient = null;
    }
  }
}
