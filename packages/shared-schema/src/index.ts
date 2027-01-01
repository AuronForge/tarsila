export type TarsilaStage =
  | "discovery"
  | "flow"
  | "wireframe"
  | "design-system"
  | "hi-fi"
  | "critique";

export type TarsilaLens = "PD" | "UX" | "UI" | "CRITIQUE";

export type PlatformTarget = "web" | "mobile" | "desktop";

export type ScreenState = "default" | "empty" | "loading" | "error" | "success";

export interface ScreenSummary {
  id: string;
  name: string;
  purpose: string;
  priority: "primary" | "secondary";
}

export interface ProductBlueprint {
  goal: string;
  platform: PlatformTarget;
  screens: ScreenSummary[];
  mermaidFlow: string;
  assumptions: string[];
}

export type ExportFormat = "svg" | "png" | "pdf" | "fig" | "figcraft";

export interface ThemeTokens {
  name: string;
  mode: "dark" | "light";
  bgCanvas: string;
  bgSurface: string;
  bgElevated: string;
  borderSubtle: string;
  textPrimary: string;
  textSecondary: string;
  accentPrimary: string;
  accentText: string;
  accentSoft: string;
  sparkGold: string;
  pass: string;
  warn: string;
  fail: string;
  radiusSm: number;
  radiusMd: number;
  radiusLg: number;
  fontFamily: string;
}

export interface DropShadowEffect {
  type: "dropShadow";
  color: string;
  offset: [number, number];
  radius: number;
}

export interface NodeIR {
  /** Stable semantic identifier used for $ref in batch and scoped edits */
  ref: string;
  type: "frame" | "text" | "rect";
  name: string;
  /** Auto-layout direction for frames */
  layout?: "vertical" | "horizontal" | "grid" | null;
  gap?: number;
  padding?: number | [number, number, number, number];
  mainAlign?: "min" | "center" | "max" | "spaceBetween" | "spaceAround" | "spaceEvenly";
  crossAlign?: "min" | "center" | "max";
  sizingH?: "fixed" | "hug" | "fill";
  sizingV?: "fixed" | "hug" | "fill";
  width?: number;
  height?: number;
  fill?: string;
  stroke?: string;
  strokeWeight?: number;
  cornerRadius?: number;
  opacity?: number;
  effects?: DropShadowEffect[];
  /** Text properties (when type === "text") */
  characters?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: "Regular" | "Medium" | "SemiBold" | "Bold";
  textColor?: string;
  textAlign?: "left" | "center" | "right";
  children?: NodeIR[];
}

export interface ScreenIR {
  id: string;
  name: string;
  width: number;
  height: number;
  state: ScreenState;
  root: NodeIR;
}

export interface RectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NodeBoundsEntry {
  ref: string;
  figcraftId: number;
  name: string;
  type: string;
  screenId: string;
  bounds: RectBounds;
  depth: number;
}

export interface BoundsIndex {
  pageBounds: RectBounds;
  nodes: NodeBoundsEntry[];
}

export interface PinComment {
  id: string;
  targetRef: string;
  targetName: string;
  nx: number; // 0..1 normalized X on preview
  ny: number; // 0..1 normalized Y on preview
  prompt: string;
  version: number;
  createdAt: string;
}

export interface VisualAttachment {
  name: string;
  mimeType: string;
  dataBase64: string;
  kind: "sketch" | "reference";
}

export interface DesignDocumentIR {
  version: number;
  stage: TarsilaStage;
  platform: PlatformTarget;
  theme?: ThemeTokens;
  blueprint?: ProductBlueprint;
  screens: ScreenIR[];
  /** Maps semantic NodeIR.ref -> actual FigCraft numeric node id */
  nodeIdMap: Record<string, number>;
  /** Extracted absolute bounds from FigCraft inspect_document for Pin-to-Prompt */
  boundsIndex?: BoundsIndex;
}

export interface DesignDecision {
  id: string;
  lens: TarsilaLens;
  summary: string;
  createdAt: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  lens?: TarsilaLens;
  content: string;
  timestamp: string;
  snapshotVersion?: number;
}

export interface SnapshotMeta {
  version: number;
  stage: TarsilaStage;
  summary: string;
  createdAt: string;
  figcraftFile: string;
  irFile: string;
  previews: string[];
}

export interface ProjectSession {
  projectName: string;
  createdAt: string;
  updatedAt: string;
  stage: TarsilaStage;
  platform: PlatformTarget;
  theme?: ThemeTokens;
  blueprint?: ProductBlueprint;
  decisionLog: DesignDecision[];
  pins: PinComment[];
  history: ChatTurn[];
  snapshots: SnapshotMeta[];
  currentVersion: number;
}

export interface CritiqueIssue {
  id: string;
  severity: "critical" | "warning" | "suggestion";
  category:
    | "ux-heuristic"
    | "accessibility-wcag"
    | "missing-state"
    | "ds-consistency"
    | "visual-hierarchy";
  lens: "PD" | "UX" | "UI";
  screenId: string;
  targetNodeId?: string;
  title: string;
  rationale: string;
  autoFixable: boolean;
}
