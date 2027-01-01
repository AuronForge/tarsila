export type TarsilaLens = "PD" | "UX" | "UI" | "CRITIQUE";
export type ExportFormat = "svg" | "png" | "pdf" | "fig" | "figcraft";

export interface ProjectSummary {
  id: string;
  projectName: string;
  stage: string;
  currentVersion: number;
  updatedAt: string;
  themeName?: string;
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
  stage: string;
  summary: string;
  createdAt: string;
}

export interface DesignDecision {
  id: string;
  lens: TarsilaLens;
  summary: string;
  createdAt: string;
}

export interface ScreenSummaryItem {
  id: string;
  name: string;
  state: string;
  width: number;
  height: number;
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
  nx: number;
  ny: number;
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

export interface SessionPayload {
  id: string;
  provider: string;
  session: {
    projectName: string;
    stage: string;
    platform: string;
    currentVersion: number;
    theme?: { name: string; mode: string; accentPrimary: string };
    history: ChatTurn[];
    snapshots: SnapshotMeta[];
    decisionLog: DesignDecision[];
    pins: PinComment[];
  };
  screens: ScreenSummaryItem[];
  boundsIndex: BoundsIndex | null;
  hasWireframePreview: boolean;
  hasFlowPreview: boolean;
}

const API_BASE = import.meta.env.VITE_API_URL || "";

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${url}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export interface ThemePreset {
  id: string;
  source: "auronforge" | "user";
  tokens: {
    name: string;
    mode: "dark" | "light";
    bgCanvas: string;
    bgSurface: string;
    accentPrimary: string;
    sparkGold: string;
    fontFamily: string;
  };
}

export interface CritiqueIssueItem {
  id: string;
  severity: "critical" | "warning" | "suggestion";
  category: string;
  lens: "PD" | "UX" | "UI";
  title: string;
  rationale: string;
  autoFixable: boolean;
}

export interface CritiqueReportPayload {
  score: number;
  summary: string;
  issues: CritiqueIssueItem[];
}

export interface DocCatalogEntry {
  id: string;
  title: string;
  category: string;
  file: string;
}

export interface DocContentPayload extends DocCatalogEntry {
  content: string;
}

export const tarsilaApi = {
  listDocs: () => apiJson<{ docs: DocCatalogEntry[] }>("/api/docs"),
  getDoc: (id: string) => apiJson<DocContentPayload>(`/api/docs/${encodeURIComponent(id)}`),
  runCritique: (id: string) =>
    apiJson<{ report: CritiqueReportPayload }>(`/api/projects/${id}/critique`, {
      method: "POST",
    }),
  applyCritiqueFix: (id: string, issueId: string) =>
    apiJson<{ result: { version: number; appliedIssueId: string } }>(
      `/api/projects/${id}/critique/fix`,
      { method: "POST", body: JSON.stringify({ issueId }) }
    ),
  generateAB: (id: string) =>
    apiJson<{ result: { version: number } }>(`/api/projects/${id}/ab`, {
      method: "POST",
    }),
  buildHandoff: (id: string) =>
    apiJson<{ bundle: { bundleDir: string; files: string[] } }>(
      `/api/projects/${id}/handoff`,
      { method: "POST" }
    ),
  listPresets: () => apiJson<{ presets: ThemePreset[] }>("/api/presets"),
  createDesignSystem: (id: string, payload: { direction?: string; presetId?: string }) =>
    apiJson<{ result: { version: number; stage: string } }>(
      `/api/projects/${id}/design-system/create`,
      { method: "POST", body: JSON.stringify(payload) }
    ),
  importDesignSystem: (
    id: string,
    payload: { format: "css" | "json"; content: string; name?: string }
  ) =>
    apiJson<{ result: { version: number; stage: string } }>(
      `/api/projects/${id}/design-system/import`,
      { method: "POST", body: JSON.stringify(payload) }
    ),
  listProjects: () => apiJson<{ projects: ProjectSummary[] }>("/api/projects"),
  createProject: (name: string) =>
    apiJson<{ id: string }>("/api/projects", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  getSession: (id: string) => apiJson<SessionPayload>(`/api/projects/${id}/session`),
  sendChat: (id: string, prompt: string) =>
    apiJson<{ result: { version: number; stage: string } }>(`/api/projects/${id}/chat`, {
      method: "POST",
      body: JSON.stringify({ prompt }),
    }),
  promoteHiFi: (id: string, direction?: string) =>
    apiJson<{ result: { version: number; stage: string } }>(`/api/projects/${id}/hifi`, {
      method: "POST",
      body: JSON.stringify({ direction }),
    }),
  generateStates: (id: string) =>
    apiJson<{ result: { version: number; stage: string } }>(`/api/projects/${id}/states`, {
      method: "POST",
    }),
  rollback: (id: string, version: number) =>
    apiJson<{ result: { version: number; stage: string } }>(`/api/projects/${id}/rollback`, {
      method: "POST",
      body: JSON.stringify({ version }),
    }),
  applyPin: (
    id: string,
    payload: { nx: number; ny: number; targetRef?: string; prompt: string }
  ) =>
    apiJson<{ result: { version: number; stage: string; pin: PinComment } }>(
      `/api/projects/${id}/pin`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),
  uploadSketch: (id: string, prompt: string, attachment: VisualAttachment) =>
    apiJson<{ result: { version: number; stage: string } }>(`/api/projects/${id}/sketch`, {
      method: "POST",
      body: JSON.stringify({ prompt, attachment }),
    }),
  exportArtifact: (id: string, format: ExportFormat) =>
    apiJson<{ format: ExportFormat; path: string; fileName: string }>(
      `/api/projects/${id}/export`,
      {
        method: "POST",
        body: JSON.stringify({ format }),
      }
    ),
  previewUrl: (id: string, tab: "wireframe" | "flow", nonce: number) =>
    `${API_BASE}/api/projects/${id}/preview/${tab}.svg?t=${nonce}`,
  eventsUrl: (id: string) => `${API_BASE}/api/projects/${id}/events`,
};
