import type { TarsilaLens, TarsilaStage } from "@tarsila/shared-schema";

const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";

const rgb = (r: number, g: number, b: number) => `\x1b[38;2;${r};${g};${b}m`;

export const TARSILA_ANSI = {
  reset: RESET,
  bold: BOLD,
  dim: DIM,
  cyan: rgb(0, 166, 226),       // #00A6E2
  sky: rgb(113, 209, 246),      // #71D1F6
  action: rgb(0, 107, 149),     // #006B95
  gold: rgb(255, 196, 0),       // #FFC400
  paper: rgb(245, 246, 248),    // #F5F6F8
  muted: rgb(139, 152, 168),    // #8B98A8
  border: rgb(52, 65, 82),      // #344152
  pass: rgb(16, 185, 129),      // #10B981
  warn: rgb(245, 158, 11),      // #F59E0B
  fail: rgb(239, 68, 68),       // #EF4444
} as const;

export interface TarsilaBannerOptions {
  version?: string;
  stage?: TarsilaStage;
  project?: string;
  provider?: string;
  previewUrl?: string;
}

export function renderTarsilaBanner(opts: TarsilaBannerOptions = {}): string {
  const {
    version = "0.1.0",
    stage = "discovery",
    project,
    provider = "offline-heuristic",
    previewUrl,
  } = opts;

  const { cyan, sky, action, gold, paper, muted, border } = TARSILA_ANSI;

  const markLines = [
    `   ${action}╱${sky}▲${cyan}╲${RESET}   `,
    `  ${sky}╱${RESET} ${gold}◆${RESET} ${cyan}╲${RESET}  `,
    `  ${action}╰───╯${RESET}  `,
  ];

  const textLines = [
    `${BOLD}${paper}TARSILA${RESET}  ${muted}v${version}${RESET}  ${border}│${RESET}  ${sky}${stage}${RESET}`,
    `${muted}by AuronForge${RESET} ${gold}·${RESET} ${DIM}${paper}Onde ideias ganham forma.${RESET}`,
    `${muted}llm:${RESET} ${cyan}${provider}${RESET}${project ? `  ${border}│${RESET}  ${muted}project:${RESET} ${paper}${project}${RESET}` : ""}`,
  ];

  const rows = markLines.map((mark, i) => `${mark}  ${textLines[i]}`);
  if (previewUrl) {
    rows.push(`           ${muted}preview:${RESET} ${gold}${previewUrl}${RESET}`);
  }
  const rule = `${border}${"─".repeat(66)}${RESET}`;

  return ["", ...rows, rule, ""].join("\n");
}

export function formatLensBadge(lens: TarsilaLens): string {
  const { cyan, sky, gold, paper } = TARSILA_ANSI;
  switch (lens) {
    case "PD":
      return `${BOLD}${gold}[PD]${RESET}`;
    case "UX":
      return `${BOLD}${sky}[UX]${RESET}`;
    case "UI":
      return `${BOLD}${cyan}[UI]${RESET}`;
    case "CRITIQUE":
      return `${BOLD}${paper}[CRITIQUE]${RESET}`;
  }
}
