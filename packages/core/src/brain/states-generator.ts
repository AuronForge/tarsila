import type { ScreenIR, ScreenState, ThemeTokens } from "@tarsila/shared-schema";
import { AURONFORGE_LIGHT_THEME, elevateScreensToHiFi } from "../theme/theme-composer.js";

export function ensureRealStates(
  screens: ScreenIR[],
  options: { isHiFi: boolean; theme?: ThemeTokens }
): { screens: ScreenIR[]; addedStates: ScreenState[] } {
  const base = screens[0];
  if (!base) return { screens, addedStates: [] };

  const width = base.width;
  const height = base.height;
  const isMobile = width <= 480;
  const existingStates = new Set(screens.map((s) => s.state));
  const newScreens: ScreenIR[] = [];
  const addedStates: ScreenState[] = [];

  if (!existingStates.has("loading")) {
    addedStates.push("loading");
    newScreens.push({
      id: `${base.id}_loading`,
      name: `${base.name} — Carregando`,
      width,
      height,
      state: "loading",
      root: {
        ref: `screen_${base.id}_loading`,
        type: "frame",
        name: `${base.name} [loading]`,
        layout: "vertical",
        gap: 20,
        padding: isMobile ? 20 : 32,
        fill: "#F5F6F8",
        children: [
          {
            ref: "loading_header_skel",
            type: "rect",
            name: "Header Skeleton",
            sizingH: "fill",
            height: 60,
            fill: "#EBEEF3",
            stroke: "#D8DEE6",
            strokeWeight: 1,
            cornerRadius: 10,
          },
          {
            ref: "loading_kpi_row",
            type: "frame",
            name: "KPI Skeleton Row",
            layout: isMobile ? "vertical" : "horizontal",
            gap: 16,
            sizingH: "fill",
            children: [1, 2, 3].map((i) => ({
              ref: `loading_card_skel_${i}`,
              type: "rect" as const,
              name: `Card Skeleton ${i}`,
              sizingH: "fill" as const,
              height: 108,
              fill: "#EBEEF3",
              stroke: "#D8DEE6",
              strokeWeight: 1,
              cornerRadius: 10,
            })),
          },
          {
            ref: "loading_body_panel",
            type: "frame",
            name: "List Skeleton Panel",
            layout: "vertical",
            gap: 12,
            padding: 20,
            sizingH: "fill",
            sizingV: "fill",
            fill: "#FFFFFF",
            stroke: "#D8DEE6",
            strokeWeight: 1,
            cornerRadius: 10,
            children: [1, 2, 3].map((i) => ({
              ref: `loading_row_skel_${i}`,
              type: "rect" as const,
              name: `Row Skeleton ${i}`,
              sizingH: "fill" as const,
              height: 48,
              fill: "#EBEEF3",
              cornerRadius: 8,
            })),
          },
        ],
      },
    });
  }

  if (!existingStates.has("error")) {
    addedStates.push("error");
    newScreens.push({
      id: `${base.id}_error`,
      name: `${base.name} — Erro`,
      width,
      height,
      state: "error",
      root: {
        ref: `screen_${base.id}_error`,
        type: "frame",
        name: `${base.name} [error]`,
        layout: "vertical",
        mainAlign: "center",
        crossAlign: "center",
        padding: 32,
        fill: "#F5F6F8",
        children: [
          {
            ref: "error_state_card",
            type: "frame",
            name: "Error Card",
            layout: "vertical",
            crossAlign: "center",
            gap: 14,
            padding: 32,
            width: isMobile ? 320 : 480,
            fill: "#FFFFFF",
            stroke: "#EF4444",
            strokeWeight: 1.5,
            cornerRadius: 14,
            children: [
              {
                ref: "error_title",
                type: "text",
                name: "Error Title",
                characters: "Nao foi possivel carregar os dados",
                fontSize: 18,
                fontWeight: "Bold",
                textColor: "#B91C1C",
                textAlign: "center",
              },
              {
                ref: "error_desc",
                type: "text",
                name: "Error Description",
                characters:
                  "Ocorreu uma falha temporaria de conexao. Seus dados estao seguros — tente novamente.",
                fontSize: 14,
                fontWeight: "Regular",
                textColor: "#4B586A",
                textAlign: "center",
              },
              {
                ref: "error_retry_cta",
                type: "frame",
                name: "Retry CTA",
                layout: "horizontal",
                padding: [12, 20, 12, 20],
                fill: "#006B95",
                cornerRadius: 8,
                children: [
                  {
                    ref: "error_retry_label",
                    type: "text",
                    name: "Retry Label",
                    characters: "Tentar Novamente",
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
    });
  }

  if (!existingStates.has("success")) {
    addedStates.push("success");
    newScreens.push({
      id: `${base.id}_success`,
      name: `${base.name} — Sucesso`,
      width,
      height,
      state: "success",
      root: {
        ref: `screen_${base.id}_success`,
        type: "frame",
        name: `${base.name} [success]`,
        layout: "vertical",
        mainAlign: "center",
        crossAlign: "center",
        padding: 32,
        fill: "#F5F6F8",
        children: [
          {
            ref: "success_state_card",
            type: "frame",
            name: "Success Card",
            layout: "vertical",
            crossAlign: "center",
            gap: 14,
            padding: 32,
            width: isMobile ? 320 : 480,
            fill: "#FFFFFF",
            stroke: "#10B981",
            strokeWeight: 1.5,
            cornerRadius: 14,
            children: [
              {
                ref: "success_title",
                type: "text",
                name: "Success Title",
                characters: "Acao concluida com sucesso",
                fontSize: 18,
                fontWeight: "Bold",
                textColor: "#047857",
                textAlign: "center",
              },
              {
                ref: "success_desc",
                type: "text",
                name: "Success Description",
                characters:
                  "Tudo salvo e sincronizado. Voce ja pode seguir para o proximo passo.",
                fontSize: 14,
                fontWeight: "Regular",
                textColor: "#4B586A",
                textAlign: "center",
              },
              {
                ref: "success_continue_cta",
                type: "frame",
                name: "Continue CTA",
                layout: "horizontal",
                padding: [12, 20, 12, 20],
                fill: "#006B95",
                cornerRadius: 8,
                children: [
                  {
                    ref: "success_continue_label",
                    type: "text",
                    name: "Continue Label",
                    characters: "Voltar ao Painel",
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
    });
  }

  const styledNew =
    options.isHiFi && newScreens.length > 0
      ? elevateScreensToHiFi(newScreens, options.theme ?? AURONFORGE_LIGHT_THEME)
      : newScreens;

  return {
    screens: [...screens, ...styledNew],
    addedStates,
  };
}
