import type { CritiqueIssue, DesignDocumentIR, NodeIR, ScreenIR } from "@tarsila/shared-schema";
import { replaceNodeByRef } from "../compiler/scoped-diff.js";

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace("#", "");
  if (clean.length !== 6) return null;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return null;
  return [r, g, b];
}

function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Exact WCAG 2.1 contrast ratio between two 6-digit hex colors (returns 1..21).
 */
export function contrastRatio(hexA: string, hexB: string): number {
  const rgbA = parseHexRgb(hexA);
  const rgbB = parseHexRgb(hexB);
  if (!rgbA || !rgbB) return 21;
  const l1 = relativeLuminance(rgbA);
  const l2 = relativeLuminance(rgbB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function pickAccessibleTextColor(bgHex: string): "#101419" | "#F5F6F8" {
  const ratioDark = contrastRatio("#101419", bgHex);
  const ratioLight = contrastRatio("#F5F6F8", bgHex);
  return ratioLight >= ratioDark ? "#F5F6F8" : "#101419";
}

export interface ActionableCritiqueIssue extends CritiqueIssue {
  fixAction?:
    | { type: "fix-contrast"; targetRef: string; recommendedColor: string }
    | { type: "generate-states" }
    | { type: "fix-touch-target"; targetRef: string; minHeight: number }
    | { type: "apply-font"; fontFamily: string };
}

export interface CritiqueReport {
  score: number; // 0..100
  summary: string;
  issues: ActionableCritiqueIssue[];
}

export function runCritiqueAudit(ir: DesignDocumentIR): CritiqueReport {
  const issues: ActionableCritiqueIssue[] = [];
  let counter = 1;
  const nextId = () => `CRIT-${String(counter++).padStart(2, "0")}`;

  // Axis 1: Missing Real States (UX)
  const statesPresent = new Set(ir.screens.map((s) => s.state));
  const missingStates = (["empty", "loading", "error", "success"] as const).filter(
    (st) => !statesPresent.has(st)
  );
  if (ir.stage !== "design-system" && missingStates.length > 0) {
    issues.push({
      id: nextId(),
      severity: missingStates.includes("error") || missingStates.includes("loading") ? "warning" : "suggestion",
      category: "missing-state",
      lens: "UX",
      screenId: ir.screens[0]?.id ?? "overview",
      title: `Estados reais ausentes: ${missingStates.join(", ")}`,
      rationale:
        "Interfaces de produção precisam orientar o usuário durante carregamentos, falhas e estados vazios. Posso gerar esses estados sincronizados em 1 clique.",
      autoFixable: true,
      fixAction: { type: "generate-states" },
    });
  }

  // Axis 2 & 3: WCAG Contrast + Touch Targets + DS Consistency per node
  for (const screen of ir.screens) {
    const isMobile = screen.width <= 480;

    const walk = (node: NodeIR, inheritedBg: string) => {
      const currentBg = node.fill && parseHexRgb(node.fill) ? node.fill : inheritedBg;

      if (node.type === "text" && node.textColor) {
        const ratio = contrastRatio(node.textColor, currentBg);
        const isLarge = (node.fontSize ?? 14) >= 18;
        const threshold = isLarge ? 3.0 : 4.5;
        if (ratio < threshold) {
          const recommended = pickAccessibleTextColor(currentBg);
          issues.push({
            id: nextId(),
            severity: "critical",
            category: "accessibility-wcag",
            lens: "UI",
            screenId: screen.id,
            targetNodeId: node.ref,
            title: `Contraste WCAG abaixo de AA em "${node.name}" (${ratio.toFixed(2)}:1)`,
            rationale: `O texto ${node.textColor} sobre o fundo ${currentBg} tem razão ${ratio.toFixed(2)}:1 (mínimo ${threshold}:1). Ajustar para ${recommended} garante leitura imediata.`,
            autoFixable: true,
            fixAction: {
              type: "fix-contrast",
              targetRef: node.ref,
              recommendedColor: recommended,
            },
          });
        }
      }

      if (
        isMobile &&
        node.type === "frame" &&
        /(cta|btn|button|action)/i.test(`${node.ref} ${node.name}`) &&
        typeof node.height === "number" &&
        node.height < 44
      ) {
        issues.push({
          id: nextId(),
          severity: "warning",
          category: "ux-heuristic",
          lens: "UX",
          screenId: screen.id,
          targetNodeId: node.ref,
          title: `Alvo de toque reduzido em "${node.name}" (${node.height}px)`,
          rationale:
            "Em telas mobile, botões menores que 44px aumentam erros de toque. Recomendo elevar a altura mínima para 44px.",
          autoFixable: true,
          fixAction: { type: "fix-touch-target", targetRef: node.ref, minHeight: 44 },
        });
      }

      for (const child of node.children ?? []) {
        walk(child, currentBg);
      }
    };

    walk(screen.root, screen.root.fill ?? "#F5F6F8");
  }

  // Axis 4: Design System consistency
  if (ir.stage === "hi-fi" && ir.theme) {
    let mismatchedFonts = 0;
    const checkFonts = (n: NodeIR) => {
      if (n.type === "text" && n.fontFamily && n.fontFamily !== ir.theme!.fontFamily) {
        mismatchedFonts++;
      }
      for (const c of n.children ?? []) checkFonts(c);
    };
    for (const s of ir.screens) checkFonts(s.root);
    if (mismatchedFonts > 0) {
      issues.push({
        id: nextId(),
        severity: "suggestion",
        category: "ds-consistency",
        lens: "UI",
        screenId: ir.screens[0]?.id ?? "overview",
        title: `${mismatchedFonts} textos fora da tipografia do Design System (${ir.theme.fontFamily})`,
        rationale: `Unificar todas as camadas de texto em "${ir.theme.fontFamily}" reforça a coerência visual do sistema.`,
        autoFixable: true,
        fixAction: { type: "apply-font", fontFamily: ir.theme.fontFamily },
      });
    }
  }

  const penalty = issues.reduce(
    (acc, it) => acc + (it.severity === "critical" ? 18 : it.severity === "warning" ? 8 : 4),
    0
  );
  const score = Math.max(20, 100 - penalty);

  const summary =
    issues.length === 0
      ? "Excelente equilíbrio! Nenhum problema de contraste WCAG, estados ou consistência foi detectado."
      : `Auditoria concluída (score ${score}/100): encontrei ${issues.length} ponto(s) acionáveis — todos prontos para aplicar em 1 clique.`;

  return { score, summary, issues };
}

export function applyCritiquePatchToScreens(
  screens: ScreenIR[],
  issue: ActionableCritiqueIssue
): ScreenIR[] {
  const action = issue.fixAction;
  if (!action) return screens;

  if (action.type === "fix-contrast") {
    return replaceNodeByRef(screens, action.targetRef, (node) => ({
      ...node,
      textColor: action.recommendedColor,
    })).screens;
  }

  if (action.type === "fix-touch-target") {
    return replaceNodeByRef(screens, action.targetRef, (node) => ({
      ...node,
      height: Math.max(action.minHeight, node.height ?? action.minHeight),
    })).screens;
  }

  if (action.type === "apply-font") {
    const walk = (n: NodeIR): NodeIR => ({
      ...n,
      ...(n.type === "text" ? { fontFamily: action.fontFamily } : {}),
      children: n.children?.map(walk),
    });
    return screens.map((s) => ({ ...s, root: walk(s.root) }));
  }

  return screens;
}
