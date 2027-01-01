import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ThemeTokens } from "@tarsila/shared-schema";
import { AURONFORGE_DARK_THEME, AURONFORGE_LIGHT_THEME } from "../theme/theme-composer.js";

export interface ThemePreset {
  id: string;
  source: "auronforge" | "user";
  tokens: ThemeTokens;
}

export const CURATED_PRESETS: ThemePreset[] = [
  { id: "auronforge-dark", source: "auronforge", tokens: AURONFORGE_DARK_THEME },
  { id: "auronforge-light", source: "auronforge", tokens: AURONFORGE_LIGHT_THEME },
  {
    id: "fintech-emerald-dark",
    source: "auronforge",
    tokens: {
      ...AURONFORGE_DARK_THEME,
      name: "Fintech Emerald Dark",
      accentPrimary: "#10B981",
      accentSoft: "#064E3B",
    },
  },
  {
    id: "editorial-paper",
    source: "auronforge",
    tokens: {
      ...AURONFORGE_LIGHT_THEME,
      name: "Editorial Paper",
      bgCanvas: "#F8F6F1",
      bgSurface: "#FFFFFF",
      borderSubtle: "#E2DDD2",
      accentPrimary: "#0B3A50",
      accentText: "#FFFFFF",
    },
  },
];

export class PresetLibrary {
  private readonly storePath: string;

  constructor(baseDir: string) {
    this.storePath = path.join(path.resolve(baseDir), "presets.json");
  }

  async listPresets(): Promise<ThemePreset[]> {
    const userPresets = await this.loadUserPresets();
    return [...CURATED_PRESETS, ...userPresets];
  }

  async getPreset(id: string): Promise<ThemePreset | null> {
    const all = await this.listPresets();
    return all.find((p) => p.id === id) ?? null;
  }

  async saveUserPreset(tokens: ThemeTokens): Promise<ThemePreset> {
    const userPresets = await this.loadUserPresets();
    const id =
      tokens.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || `preset-${Date.now()}`;

    const entry: ThemePreset = { id, source: "user", tokens };
    const filtered = userPresets.filter((p) => p.id !== id);
    filtered.push(entry);

    await mkdir(path.dirname(this.storePath), { recursive: true });
    await writeFile(this.storePath, JSON.stringify(filtered, null, 2), "utf8");
    return entry;
  }

  private async loadUserPresets(): Promise<ThemePreset[]> {
    if (!existsSync(this.storePath)) return [];
    const raw = await readFile(this.storePath, "utf8");
    return JSON.parse(raw) as ThemePreset[];
  }
}
