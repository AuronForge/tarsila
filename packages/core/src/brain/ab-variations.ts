import type { NodeIR, ScreenIR, ThemeTokens } from "@tarsila/shared-schema";
import { AURONFORGE_DARK_THEME } from "../theme/theme-composer.js";

function prefixRefs(node: NodeIR, prefix: string): NodeIR {
  return {
    ...node,
    ref: `${prefix}_${node.ref}`,
    children: node.children?.map((c) => prefixRefs(c, prefix)),
  };
}

/**
 * Generates side-by-side A/B variants of the primary screen:
 * - Variant A: Clean editorial top-down hierarchy (preserves current layout)
 * - Variant B: Bold Studio exploration with AuronForge Gold accent & compact sidebar navigation
 */
export function buildABVariations(
  screens: ScreenIR[],
  theme?: ThemeTokens
): ScreenIR[] {
  const primary = screens[0];
  if (!primary) return screens;

  const activeTheme = theme ?? AURONFORGE_DARK_THEME;

  const variantA: ScreenIR = {
    ...primary,
    id: `${primary.id}_var_a`,
    name: `${primary.name} · Variante A (Foco Limpo)`,
    root: {
      ...prefixRefs(primary.root, "var_a"),
      name: `${primary.name} — Variante A`,
    },
  };

  const clonedInner = prefixRefs(primary.root, "var_b");
  const isMobile = primary.width <= 480;

  const variantB: ScreenIR = {
    ...primary,
    id: `${primary.id}_var_b`,
    name: `${primary.name} · Variante B (Exploratória)`,
    root: isMobile
      ? {
          ...clonedInner,
          name: `${primary.name} — Variante B`,
          fill: activeTheme.bgCanvas,
          stroke: activeTheme.sparkGold,
          strokeWeight: 2,
        }
      : {
          ref: "var_b_shell",
          type: "frame",
          name: `${primary.name} — Variante B`,
          layout: "horizontal",
          gap: 20,
          padding: 24,
          fill: activeTheme.bgCanvas,
          children: [
            {
              ref: "var_b_rail",
              type: "frame",
              name: "Explorer Rail",
              layout: "vertical",
              gap: 14,
              padding: 20,
              width: 220,
              sizingV: "fill",
              fill: "#0B3A50",
              cornerRadius: activeTheme.radiusLg,
              children: [
                {
                  ref: "var_b_badge",
                  type: "text",
                  name: "Variant Badge",
                  characters: "✦ VARIANTE B",
                  fontSize: 12,
                  fontWeight: "Bold",
                  fontFamily: activeTheme.fontFamily,
                  textColor: activeTheme.sparkGold,
                },
                {
                  ref: "var_b_nav_1",
                  type: "text",
                  name: "Nav Primary",
                  characters: "• Painel Principal",
                  fontSize: 14,
                  fontWeight: "SemiBold",
                  fontFamily: activeTheme.fontFamily,
                  textColor: "#F5F6F8",
                },
                {
                  ref: "var_b_nav_2",
                  type: "text",
                  name: "Nav Secondary",
                  characters: "• Relatórios",
                  fontSize: 14,
                  fontWeight: "Regular",
                  fontFamily: activeTheme.fontFamily,
                  textColor: "#71D1F6",
                },
              ],
            },
            {
              ...clonedInner,
              sizingH: "fill",
              sizingV: "fill",
              padding: 0,
              fill: undefined,
            },
          ],
        },
  };

  return [variantA, variantB];
}
