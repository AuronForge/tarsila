import type { ThemeTokens } from "@tarsila/shared-schema";
import { AURONFORGE_DARK_THEME, AURONFORGE_LIGHT_THEME } from "../theme/theme-composer.js";

const HEX_RE = /#[0-9a-fA-F]{6}\b/;

function isDarkHex(hex: string): boolean {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return true;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance < 128;
}

/**
 * Parses CSS custom properties (including Tailwind v4 @theme blocks, tarsila-tokens.css, etc.)
 * into a coherent ThemeTokens object.
 */
export function parseCssDesignTokens(cssSource: string, name = "CSS Importado"): ThemeTokens {
  const vars = new Map<string, string>();
  const regex = /(--[a-zA-Z0-9_-]+)\s*:\s*([^;]+);/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(cssSource)) !== null) {
    vars.set(match[1].toLowerCase(), match[2].trim());
  }

  const findColor = (patterns: RegExp[]): string | undefined => {
    for (const pat of patterns) {
      for (const [k, v] of vars) {
        if (pat.test(k)) {
          const hex = v.match(HEX_RE)?.[0];
          if (hex) return hex.toUpperCase();
        }
      }
    }
    return undefined;
  };

  const findPx = (patterns: RegExp[]): number | undefined => {
    for (const pat of patterns) {
      for (const [k, v] of vars) {
        if (pat.test(k)) {
          const num = parseInt(v, 10);
          if (!Number.isNaN(num)) return num;
        }
      }
    }
    return undefined;
  };

  const bgCandidate = findColor([/bg-canvas/, /-bg$/, /--ink/, /background/]);
  const isDark = bgCandidate ? isDarkHex(bgCandidate) : true;
  const base: ThemeTokens = isDark
    ? { ...AURONFORGE_DARK_THEME, name }
    : { ...AURONFORGE_LIGHT_THEME, name };

  base.bgCanvas = bgCandidate ?? base.bgCanvas;
  base.bgSurface = findColor([/surface$/, /panel/, /card/]) ?? base.bgSurface;
  base.bgElevated = findColor([/elevated/, /neutral-800/, /neutral-100/]) ?? base.bgElevated;
  base.borderSubtle = findColor([/border/, /line/]) ?? base.borderSubtle;
  base.textPrimary = findColor([/text-primary/, /foreground$/, /--paper/]) ?? base.textPrimary;
  base.textSecondary = findColor([/text-secondary/, /muted/]) ?? base.textSecondary;
  base.accentPrimary =
    findColor([/accent-primary/, /primary/, /cyan-500/, /action$/, /brand/]) ?? base.accentPrimary;
  base.sparkGold = findColor([/gold/, /spark/]) ?? base.sparkGold;
  base.pass = findColor([/pass/, /success/, /emerald/]) ?? base.pass;
  base.warn = findColor([/warn/, /warning/, /amber/]) ?? base.warn;
  base.fail = findColor([/fail/, /error/, /danger/]) ?? base.fail;

  base.radiusSm = findPx([/radius-sm/]) ?? base.radiusSm;
  base.radiusMd = findPx([/radius-md/]) ?? base.radiusMd;
  base.radiusLg = findPx([/radius-lg/]) ?? base.radiusLg;

  const fontRaw = vars.get("--font-sans") ?? vars.get("--tarsila-font-sans");
  if (fontRaw) {
    const firstFont = fontRaw.split(",")[0]?.replace(/['"]/g, "").trim();
    if (firstFont && !firstFont.startsWith("var(")) {
      base.fontFamily = firstFont;
    }
  }

  return base;
}

function flattenJsonTokens(
  obj: Record<string, unknown>,
  prefix = "",
  out = new Map<string, string>()
): Map<string, string> {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}`.toLowerCase() : k.toLowerCase();
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const rec = v as Record<string, unknown>;
      if (typeof rec.$value === "string" || typeof rec.$value === "number") {
        out.set(key, String(rec.$value));
      } else if (typeof rec.value === "string" || typeof rec.value === "number") {
        out.set(key, String(rec.value));
      } else {
        flattenJsonTokens(rec, key, out);
      }
    } else if (typeof v === "string" || typeof v === "number") {
      out.set(key, String(v));
    }
  }
  return out;
}

/**
 * Parses flat ThemeTokens JSON or W3C DTCG / Style Dictionary nested JSON tokens.
 */
export function parseJsonDesignTokens(jsonSource: string, fallbackName = "JSON Importado"): ThemeTokens {
  const parsed = JSON.parse(jsonSource) as Record<string, unknown>;
  const flat = flattenJsonTokens(parsed);

  const name =
    (typeof parsed.name === "string" && parsed.name) ||
    flat.get("meta.name") ||
    fallbackName;

  const findColor = (patterns: RegExp[]): string | undefined => {
    for (const pat of patterns) {
      for (const [k, v] of flat) {
        if (pat.test(k)) {
          const hex = v.match(HEX_RE)?.[0];
          if (hex) return hex.toUpperCase();
        }
      }
    }
    return undefined;
  };

  const bgCandidate = findColor([/bgcanvas/, /bg\.canvas/, /background/, /canvas/]);
  const explicitMode = flat.get("mode");
  const isDark =
    explicitMode === "light" ? false : explicitMode === "dark" ? true : bgCandidate ? isDarkHex(bgCandidate) : true;

  const base: ThemeTokens = isDark
    ? { ...AURONFORGE_DARK_THEME, name }
    : { ...AURONFORGE_LIGHT_THEME, name };

  base.bgCanvas = bgCandidate ?? base.bgCanvas;
  base.bgSurface = findColor([/bgsurface/, /surface/, /panel/]) ?? base.bgSurface;
  base.bgElevated = findColor([/bgelevated/, /elevated/]) ?? base.bgElevated;
  base.borderSubtle = findColor([/border/, /line/]) ?? base.borderSubtle;
  base.textPrimary = findColor([/textprimary/, /text\.primary/, /foreground/]) ?? base.textPrimary;
  base.textSecondary = findColor([/textsecondary/, /text\.secondary/, /muted/]) ?? base.textSecondary;
  base.accentPrimary = findColor([/accentprimary/, /accent\.primary/, /primary/, /brand/]) ?? base.accentPrimary;
  base.sparkGold = findColor([/gold/, /spark/]) ?? base.sparkGold;
  base.pass = findColor([/pass/, /success/]) ?? base.pass;
  base.warn = findColor([/warn/, /warning/]) ?? base.warn;
  base.fail = findColor([/fail/, /error/, /danger/]) ?? base.fail;

  const font = flat.get("fontfamily") ?? flat.get("font.sans") ?? flat.get("typography.fontfamily");
  if (font) base.fontFamily = font;

  return base;
}
