import type { NodeIR, ScreenIR } from "@tarsila/shared-schema";

export interface ScopedPatchResult {
  screens: ScreenIR[];
  applied: boolean;
  targetName: string;
  changeSummary: string;
}

export function findNodeByRef(screens: ScreenIR[], targetRef: string): NodeIR | null {
  const walk = (node: NodeIR): NodeIR | null => {
    if (node.ref === targetRef) return node;
    for (const child of node.children ?? []) {
      const found = walk(child);
      if (found) return found;
    }
    return null;
  };
  for (const s of screens) {
    const found = walk(s.root);
    if (found) return found;
  }
  return null;
}

export function replaceNodeByRef(
  screens: ScreenIR[],
  targetRef: string,
  updater: (node: NodeIR) => NodeIR
): { screens: ScreenIR[]; replaced: boolean; targetName: string } {
  let replaced = false;
  let targetName = targetRef;

  const walk = (node: NodeIR): NodeIR => {
    if (node.ref === targetRef) {
      replaced = true;
      targetName = node.name;
      return updater({ ...node });
    }
    if (!node.children) return node;
    return {
      ...node,
      children: node.children.map(walk),
    };
  };

  const nextScreens = screens.map((s) => ({
    ...s,
    root: walk(s.root),
  }));

  return { screens: nextScreens, replaced, targetName };
}

/**
 * Deterministic surgical edit for offline-heuristic mode or quick Pin-to-Prompt adjustments.
 * Only mutates the targetRef subtree, preserving the rest of the screen untouched.
 */
export function applyHeuristicScopedEdit(
  screens: ScreenIR[],
  targetRef: string,
  instruction: string
): ScopedPatchResult {
  const lower = instruction.toLowerCase();
  const changes: string[] = [];

  const { screens: nextScreens, replaced, targetName } = replaceNodeByRef(
    screens,
    targetRef,
    (node) => {
      const updated: NodeIR = { ...node };

      // 1. Explicit text replacement ("texto para X", "muda para 'X'", "renomeia para X")
      const textMatch =
        instruction.match(/["'“”]([^"'“”]+)["'“”]/) ??
        instruction.match(/(?:texto|label|titulo|para)\s+([A-Za-z0-9À-ÿ+\s!?-]{2,40})$/i);

      if (textMatch?.[1]) {
        const newText = textMatch[1].trim();
        if (updated.type === "text") {
          updated.characters = newText;
          changes.push(`texto alterado para "${newText}"`);
        } else if (updated.children?.some((c) => c.type === "text")) {
          updated.children = updated.children.map((c, idx) =>
            idx === 0 && c.type === "text" ? { ...c, characters: newText } : c
          );
          changes.push(`rótulo interno alterado para "${newText}"`);
        }
      }

      // 2. Highlight / Color / Gold / Cyan / Emerald / Danger
      if (/\b(ouro|dourado|gold|destaca|destaque)\b/.test(lower)) {
        if (updated.type === "text") {
          updated.textColor = "#FFC400";
        } else {
          updated.fill = "#FFC400";
          updated.children = updated.children?.map((c) =>
            c.type === "text" ? { ...c, textColor: "#101419" } : c
          );
        }
        changes.push("destaque em AuronForge Gold (#FFC400)");
      } else if (/\b(ciano|azul|cyan|blue)\b/.test(lower)) {
        if (updated.type === "text") updated.textColor = "#00A6E2";
        else updated.fill = "#00A6E2";
        changes.push("cor alterada para Electric Cyan (#00A6E2)");
      } else if (/\b(verde|esmeralda|emerald|green|sucesso)\b/.test(lower)) {
        if (updated.type === "text") updated.textColor = "#10B981";
        else updated.fill = "#10B981";
        changes.push("cor alterada para Esmeralda (#10B981)");
      } else if (/\b(vermelho|perigo|danger|erro|red)\b/.test(lower)) {
        if (updated.type === "text") updated.textColor = "#EF4444";
        else updated.fill = "#EF4444";
        changes.push("cor alterada para Alerta (#EF4444)");
      }

      // 3. Size / Rounding / Emphasis
      if (/\b(maior|aumenta|grande|bold)\b/.test(lower)) {
        if (updated.type === "text") {
          updated.fontSize = Math.min(48, (updated.fontSize ?? 14) + 4);
          updated.fontWeight = "Bold";
        } else {
          updated.padding = 24;
          updated.effects = [
            { type: "dropShadow", color: "#00000055", offset: [0, 6], radius: 16 },
          ];
        }
        changes.push("ênfase e escala ampliadas");
      }

      if (/\b(arredonda|pill|redondo|radius)\b/.test(lower)) {
        updated.cornerRadius = 999;
        changes.push("bordas arredondadas (pill)");
      }

      // Fallback visual mark so any instruction yields a visible surgical refinement
      if (changes.length === 0) {
        if (updated.type === "text") {
          updated.fontWeight = "Bold";
          updated.textColor = "#00A6E2";
        } else {
          updated.stroke = "#FFC400";
          updated.strokeWeight = 2;
        }
        changes.push(`ajuste cirúrgico aplicado (${instruction.slice(0, 40)})`);
      }

      return updated;
    }
  );

  return {
    screens: nextScreens,
    applied: replaced,
    targetName,
    changeSummary: changes.join("; "),
  };
}
