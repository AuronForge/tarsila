import type { BoundsIndex, DesignDocumentIR, NodeIR, ScreenIR } from "@tarsila/shared-schema";
import type { BatchStep, FigCraftMcpClient } from "@tarsila/figcraft-adapter";
import { buildBoundsIndex } from "../mapping/visual-mapping.js";

export interface CompiledBatch {
  steps: BatchStep[];
  refOrder: string[];
}

function mapNodeType(type: NodeIR["type"]): "frame" | "text" | "rectangle" {
  if (type === "rect") return "rectangle";
  return type;
}

function compileNodeSteps(
  node: NodeIR,
  steps: BatchStep[],
  refOrder: string[],
  parentRef?: string,
  rootCoords?: { x: number; y: number }
): void {
  const createParams: Record<string, unknown> = {
    type: mapNodeType(node.type),
    name: node.name,
  };

  if (parentRef) {
    createParams.parent = { $ref: parentRef };
  } else if (rootCoords) {
    createParams.x = rootCoords.x;
    createParams.y = rootCoords.y;
  }

  if (typeof node.width === "number") createParams.width = node.width;
  if (typeof node.height === "number") createParams.height = node.height;
  if (node.type === "text") {
    createParams.text = node.characters ?? node.name;
  }

  steps.push({
    command: "node.create",
    as: node.ref,
    params: createParams,
  });
  refOrder.push(node.ref);

  const setParams: Record<string, unknown> = {
    ids: [{ $ref: node.ref }],
  };
  let hasProps = false;

  if (node.type === "text") {
    if (node.textColor) {
      setParams.fill = node.textColor;
      hasProps = true;
    }
    if (typeof node.fontSize === "number") {
      setParams.fontSize = node.fontSize;
      hasProps = true;
    }
    if (node.fontFamily) {
      setParams.fontFamily = node.fontFamily;
      hasProps = true;
    }
    if (node.fontWeight) {
      setParams.fontStyle = node.fontWeight;
      hasProps = true;
    }
    if (node.textAlign) {
      setParams.textAlign = node.textAlign;
      hasProps = true;
    }
  } else {
    if (node.fill) {
      setParams.fill = node.fill;
      hasProps = true;
    }
    if (node.stroke) {
      setParams.stroke = node.stroke;
      hasProps = true;
    }
    if (typeof node.strokeWeight === "number") {
      setParams.strokeWeight = node.strokeWeight;
      hasProps = true;
    }
    if (typeof node.cornerRadius === "number") {
      setParams.cornerRadius = node.cornerRadius;
      hasProps = true;
    }
    if (node.effects && node.effects.length > 0) {
      setParams.effects = node.effects;
      hasProps = true;
    }
  }

  if (typeof node.opacity === "number") {
    setParams.opacity = node.opacity;
    hasProps = true;
  }

  if (node.type === "frame") {
    if (node.layout) {
      setParams.layout = node.layout;
      hasProps = true;
    }
    if (typeof node.gap === "number") {
      setParams.gap = node.gap;
      hasProps = true;
    }
    if (node.padding !== undefined) {
      setParams.padding = node.padding;
      hasProps = true;
    }
    if (node.mainAlign) {
      setParams.mainAlign = node.mainAlign;
      hasProps = true;
    }
    if (node.crossAlign) {
      setParams.crossAlign = node.crossAlign;
      hasProps = true;
    }
  }

  if (parentRef) {
    if (node.sizingH) {
      setParams.sizingH = node.sizingH;
      hasProps = true;
    }
    if (node.sizingV) {
      setParams.sizingV = node.sizingV;
      hasProps = true;
    }
  }

  if (hasProps) {
    steps.push({
      command: "node.set",
      params: setParams,
    });
  }

  if (node.children && node.children.length > 0) {
    for (const child of node.children) {
      compileNodeSteps(child, steps, refOrder, node.ref);
    }
  }
}

export function compileScreensToBatch(screens: ScreenIR[], screenGap = 80): CompiledBatch {
  const steps: BatchStep[] = [];
  const refOrder: string[] = [];
  let cursorX = 0;

  for (const screen of screens) {
    const rootNode: NodeIR = {
      ...screen.root,
      type: "frame",
      name: screen.root.name || `${screen.name} [${screen.state}]`,
      width: screen.width,
      height: screen.height,
    };

    compileNodeSteps(rootNode, steps, refOrder, undefined, { x: cursorX, y: 0 });
    cursorX += screen.width + screenGap;
  }

  return { steps, refOrder };
}

export async function renderDocumentIR(
  client: FigCraftMcpClient,
  doc: DesignDocumentIR,
  outputPaths: { figcraftPath: string; previewSvgPath: string; previewPngPath: string }
): Promise<{
  nodeIdMap: Record<string, number>;
  screenIds: number[];
  boundsIndex: BoundsIndex;
}> {
  // Start with a fresh canvas document for deterministic full-doc render
  await client.runCommand("file.new", {});

  const { steps } = compileScreensToBatch(doc.screens);
  const results = await client.batch<Array<{ id?: number }>>(steps, "abort");

  const nodeIdMap: Record<string, number> = {};
  const screenIds: number[] = [];

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const res = results[i];
    if (step.as && typeof res?.id === "number") {
      nodeIdMap[step.as] = res.id;
      if (doc.screens.some((s) => s.root.ref === step.as)) {
        screenIds.push(res.id);
      }
    }
  }

  let boundsIndex: BoundsIndex = {
    pageBounds: { x: 0, y: 0, width: 1280, height: 800 },
    nodes: [],
  };
  try {
    const inspected = await client.inspectDocument(6);
    boundsIndex = buildBoundsIndex(inspected, { ...doc, nodeIdMap });
  } catch {
    // Non-fatal fallback if inspect_document depth fails on very large trees
  }

  await client.saveFile(outputPaths.figcraftPath);
  await client.exportDesign({
    format: "svg",
    path: outputPaths.previewSvgPath,
    ids: screenIds.length > 0 ? screenIds : undefined,
    svgIdAttribute: true,
  });
  await client.exportDesign({
    format: "png",
    path: outputPaths.previewPngPath,
    ids: screenIds.length > 0 ? screenIds : undefined,
    scale: 1,
  });

  return { nodeIdMap, screenIds, boundsIndex };
}

export async function renderFlowBoard(
  client: FigCraftMcpClient,
  mermaidFlow: string,
  outputPaths: { boardPath: string; previewSvgPath: string }
): Promise<void> {
  await client.runCommand("file.newBoard", {});
  await client.mermaidToBoard(mermaidFlow);
  await client.saveFile(outputPaths.boardPath);
  await client.exportDesign({
    format: "svg",
    path: outputPaths.previewSvgPath,
    svgIdAttribute: true,
  });
}
