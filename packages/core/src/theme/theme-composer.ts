import type { NodeIR, ScreenIR, ThemeTokens } from "@tarsila/shared-schema";

export const AURONFORGE_DARK_THEME: ThemeTokens = {
  name: "AuronForge Dark",
  mode: "dark",
  bgCanvas: "#101419",
  bgSurface: "#171E26",
  bgElevated: "#202C3B",
  borderSubtle: "#344152",
  textPrimary: "#F5F6F8",
  textSecondary: "#8B98A8",
  accentPrimary: "#00A6E2",
  accentText: "#101419",
  accentSoft: "#0B3A50",
  sparkGold: "#FFC400",
  pass: "#10B981",
  warn: "#F59E0B",
  fail: "#EF4444",
  radiusSm: 6,
  radiusMd: 10,
  radiusLg: 14,
  fontFamily: "Inter",
};

export const AURONFORGE_LIGHT_THEME: ThemeTokens = {
  name: "AuronForge Light",
  mode: "light",
  bgCanvas: "#F5F6F8",
  bgSurface: "#FFFFFF",
  bgElevated: "#EBEEF3",
  borderSubtle: "#D8DEE6",
  textPrimary: "#101419",
  textSecondary: "#4B586A",
  accentPrimary: "#006B95",
  accentText: "#FFFFFF",
  accentSoft: "#EAF8FF",
  sparkGold: "#FFC400",
  pass: "#10B981",
  warn: "#F59E0B",
  fail: "#EF4444",
  radiusSm: 6,
  radiusMd: 10,
  radiusLg: 14,
  fontFamily: "Inter",
};

export function composeThemeFromDirection(direction?: string): ThemeTokens {
  const lower = (direction ?? "").toLowerCase();
  const wantsLight = /\b(light|claro|branco|editorial|minimalista claro)\b/.test(lower);
  const base: ThemeTokens = wantsLight
    ? { ...AURONFORGE_LIGHT_THEME }
    : { ...AURONFORGE_DARK_THEME };

  if (/\b(esmeralda|verde|emerald|green|fintech)\b/.test(lower)) {
    base.name = wantsLight ? "Fintech Emerald Light" : "Fintech Emerald Dark";
    base.accentPrimary = wantsLight ? "#059669" : "#10B981";
    base.accentText = wantsLight ? "#FFFFFF" : "#101419";
    base.accentSoft = wantsLight ? "#D1FAE5" : "#064E3B";
  } else if (/\b(roxo|violeta|purple|indigo|saas)\b/.test(lower)) {
    base.name = wantsLight ? "Modern Indigo Light" : "Modern Indigo Dark";
    base.accentPrimary = wantsLight ? "#4F46E5" : "#818CF8";
    base.accentText = wantsLight ? "#FFFFFF" : "#101419";
    base.accentSoft = wantsLight ? "#E0E7FF" : "#312E81";
  } else if (/\b(ouro|dourado|gold|premium)\b/.test(lower)) {
    base.name = wantsLight ? "Auron Gold Light" : "Auron Gold Dark";
    base.accentPrimary = "#FFC400";
    base.accentText = "#101419";
    base.accentSoft = wantsLight ? "#FEF3C7" : "#3B2F00";
  } else if (direction && direction.trim().length > 0) {
    base.name = `${base.name} (${direction.trim().slice(0, 28)})`;
  }

  return base;
}

function styleNodeWithTheme(node: NodeIR, theme: ThemeTokens, depth: number): NodeIR {
  const next: NodeIR = { ...node };
  const refLower = `${node.ref} ${node.name}`.toLowerCase();

  if (node.type === "text") {
    next.fontFamily = theme.fontFamily;
    if (/(cta|button|btn|badge)/.test(refLower) && node.textColor === "#FFFFFF") {
      next.textColor = theme.accentText;
    } else if (/(error|erro|fail)/.test(refLower)) {
      next.textColor = theme.fail;
    } else if (/(success|sucesso|ok)/.test(refLower)) {
      next.textColor = theme.pass;
    } else if (node.fontWeight === "Bold" || node.fontWeight === "SemiBold" || (node.fontSize ?? 14) >= 16) {
      next.textColor = theme.textPrimary;
    } else {
      next.textColor = theme.textSecondary;
    }
    return next;
  }

  if (depth === 0) {
    next.fill = theme.bgCanvas;
  } else if (/(cta|primary|action|retry|btn)/.test(refLower)) {
    next.fill = theme.accentPrimary;
    next.stroke = undefined;
    next.cornerRadius = theme.radiusMd;
    next.effects = [
      {
        type: "dropShadow",
        color: theme.mode === "dark" ? "#00000055" : "#10141926",
        offset: [0, 4],
        radius: 12,
      },
    ];
  } else if (/(sidebar|nav)/.test(refLower)) {
    next.fill = theme.mode === "dark" ? "#0B3A50" : "#101419";
    next.cornerRadius = theme.radiusLg;
  } else if (/(error|erro)/.test(refLower) && node.type === "frame") {
    next.fill = theme.bgSurface;
    next.stroke = theme.fail;
    next.strokeWeight = 1.5;
    next.cornerRadius = theme.radiusLg;
  } else if (/(success|sucesso)/.test(refLower) && node.type === "frame") {
    next.fill = theme.bgSurface;
    next.stroke = theme.pass;
    next.strokeWeight = 1.5;
    next.cornerRadius = theme.radiusLg;
  } else if (/(skeleton|shimmer|placeholder|row)/.test(refLower)) {
    next.fill = theme.bgElevated;
    next.stroke = theme.borderSubtle;
    next.strokeWeight = 1;
    next.cornerRadius = theme.radiusSm;
  } else if (node.type === "frame") {
    next.fill = theme.bgSurface;
    next.stroke = theme.borderSubtle;
    next.strokeWeight = 1;
    next.cornerRadius = theme.radiusLg;
    if (depth === 1 || /(card|panel|header)/.test(refLower)) {
      next.effects = [
        {
          type: "dropShadow",
          color: theme.mode === "dark" ? "#00000040" : "#10141914",
          offset: [0, 6],
          radius: 18,
        },
      ];
    }
  }

  if (node.children) {
    next.children = node.children.map((child) => styleNodeWithTheme(child, theme, depth + 1));
  }

  return next;
}

export function elevateScreensToHiFi(screens: ScreenIR[], theme: ThemeTokens): ScreenIR[] {
  return screens.map((screen) => ({
    ...screen,
    root: styleNodeWithTheme(screen.root, theme, 0),
  }));
}
