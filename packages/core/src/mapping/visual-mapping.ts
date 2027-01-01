import type {
  BoundsIndex,
  DesignDocumentIR,
  NodeBoundsEntry,
  NodeIR,
  RectBounds,
} from "@tarsila/shared-schema";

interface InspectedNode {
  id?: number;
  name?: string;
  type?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  absoluteBounds?: { x: number; y: number; width: number; height: number };
  children?: InspectedNode[];
}

function collectRefToScreen(screens: DesignDocumentIR["screens"]): Map<string, string> {
  const map = new Map<string, string>();
  const walk = (node: NodeIR, screenId: string) => {
    map.set(node.ref, screenId);
    for (const child of node.children ?? []) {
      walk(child, screenId);
    }
  };
  for (const s of screens) {
    walk(s.root, s.id);
  }
  return map;
}

export function buildBoundsIndex(
  inspectedDoc: Record<string, unknown>,
  ir: DesignDocumentIR
): BoundsIndex {
  const idToRef = new Map<number, string>();
  for (const [ref, id] of Object.entries(ir.nodeIdMap)) {
    idToRef.set(id, ref);
  }
  const refToScreen = collectRefToScreen(ir.screens);

  const nodes: NodeBoundsEntry[] = [];
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const visit = (raw: InspectedNode, depth: number, parentX: number, parentY: number) => {
    const abs = raw.absoluteBounds ?? {
      x: parentX + (raw.x ?? 0),
      y: parentY + (raw.y ?? 0),
      width: raw.width ?? 0,
      height: raw.height ?? 0,
    };

    if (typeof raw.id === "number" && idToRef.has(raw.id) && abs.width > 0 && abs.height > 0) {
      const ref = idToRef.get(raw.id)!;
      nodes.push({
        ref,
        figcraftId: raw.id,
        name: raw.name || ref,
        type: raw.type || "frame",
        screenId: refToScreen.get(ref) ?? ir.screens[0]?.id ?? "unknown",
        bounds: { x: abs.x, y: abs.y, width: abs.width, height: abs.height },
        depth,
      });

      if (depth === 0) {
        minX = Math.min(minX, abs.x);
        minY = Math.min(minY, abs.y);
        maxX = Math.max(maxX, abs.x + abs.width);
        maxY = Math.max(maxY, abs.y + abs.height);
      }
    }

    for (const child of raw.children ?? []) {
      visit(child, depth + 1, abs.x, abs.y);
    }
  };

  // FigCraft inspect_document returns `currentPage` (numeric id) and `pages: [{ id, children }]`
  const pages = inspectedDoc.pages as
    | Array<{ id?: number; children?: InspectedNode[]; layers?: InspectedNode[] }>
    | undefined;
  const currentPageId = inspectedDoc.currentPage;
  const activePage =
    pages?.find((p) => p.id === currentPageId) ??
    pages?.[0] ??
    (inspectedDoc.currentPage as { children?: InspectedNode[]; layers?: InspectedNode[] } | undefined) ??
    (inspectedDoc as { children?: InspectedNode[]; layers?: InspectedNode[] });
  const roots = activePage?.children ?? activePage?.layers ?? [];
  for (const r of roots) {
    visit(r, 0, 0, 0);
  }

  // Fallback pageBounds from screens if inspect_document didn't expose absoluteBounds at depth 0
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
    const totalW = ir.screens.reduce((acc, s, i) => acc + s.width + (i > 0 ? 80 : 0), 0);
    const maxH = ir.screens.reduce((acc, s) => Math.max(acc, s.height), 800);
    minX = 0;
    minY = 0;
    maxX = Math.max(totalW, 1);
    maxY = Math.max(maxH, 1);
  }

  const pageBounds: RectBounds = {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };

  return { pageBounds, nodes };
}

/**
 * Resolves a normalized (0..1, 0..1) click on the preview SVG into the deepest matching NodeBoundsEntry.
 */
export function hitTestNormalizedPoint(
  index: BoundsIndex,
  nx: number,
  ny: number
): NodeBoundsEntry | null {
  const px = index.pageBounds.x + nx * index.pageBounds.width;
  const py = index.pageBounds.y + ny * index.pageBounds.height;

  const hits = index.nodes.filter(
    (n) =>
      px >= n.bounds.x &&
      px <= n.bounds.x + n.bounds.width &&
      py >= n.bounds.y &&
      py <= n.bounds.y + n.bounds.height
  );

  if (hits.length === 0) return null;

  // Prefer deepest node; tie-break by smallest bounding area for highest precision
  hits.sort((a, b) => {
    if (b.depth !== a.depth) return b.depth - a.depth;
    return a.bounds.width * a.bounds.height - b.bounds.width * b.bounds.height;
  });

  return hits[0];
}
