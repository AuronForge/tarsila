import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { DesignDocumentIR } from "@tarsila/shared-schema";
import { FigCraftMcpClient } from "@tarsila/figcraft-adapter";
import { compileScreensToBatch, renderDocumentIR, renderFlowBoard } from "./ir-compiler.js";

test("compileScreensToBatch builds deterministic $ref auto-layout batch and renders real .figcraft + flow board", async () => {
  const doc: DesignDocumentIR = {
    version: 1,
    stage: "wireframe",
    platform: "web",
    nodeIdMap: {},
    screens: [
      {
        id: "dashboard",
        name: "Dashboard",
        width: 1280,
        height: 800,
        state: "default",
        root: {
          ref: "screen_dashboard",
          type: "frame",
          name: "Dashboard",
          layout: "vertical",
          gap: 24,
          padding: 32,
          fill: "#F5F6F8",
          children: [
            {
              ref: "header",
              type: "frame",
              name: "Topbar",
              layout: "horizontal",
              mainAlign: "spaceBetween",
              crossAlign: "center",
              sizingH: "fill",
              height: 64,
              padding: [12, 20, 12, 20],
              fill: "#FFFFFF",
              stroke: "#D8DEE6",
              strokeWeight: 1,
              cornerRadius: 10,
              children: [
                {
                  ref: "brand_title",
                  type: "text",
                  name: "Title",
                  characters: "Painel Financeiro",
                  fontSize: 20,
                  fontWeight: "Bold",
                  textColor: "#101419",
                },
                {
                  ref: "cta_btn",
                  type: "frame",
                  name: "Primary CTA",
                  layout: "horizontal",
                  padding: [10, 18, 10, 18],
                  fill: "#006B95",
                  cornerRadius: 8,
                  children: [
                    {
                      ref: "cta_label",
                      type: "text",
                      name: "CTA Label",
                      characters: "+ Nova Transacao",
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
      },
    ],
  };

  const compiled = compileScreensToBatch(doc.screens);
  assert.ok(compiled.steps.length >= 6);
  assert.equal(compiled.steps[0].as, "screen_dashboard");

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "tarsila-core-test-"));
  const client = new FigCraftMcpClient({ rootDir: tmpDir, noSystemFonts: true });

  try {
    await client.connect();

    const boardPath = path.join(tmpDir, "flow.figcraft");
    const flowSvg = path.join(tmpDir, "flow.svg");
    await renderFlowBoard(
      client,
      "flowchart LR\n  A[Login] --> B[Dashboard]\n  B --> C[Nova Transacao]",
      { boardPath, previewSvgPath: flowSvg }
    );
    assert.ok((await stat(boardPath)).size > 0);
    assert.ok((await stat(flowSvg)).size > 0);

    const figPath = path.join(tmpDir, "current.figcraft");
    const svgPath = path.join(tmpDir, "preview.svg");
    const pngPath = path.join(tmpDir, "preview.png");
    const { nodeIdMap, screenIds } = await renderDocumentIR(client, doc, {
      figcraftPath: figPath,
      previewSvgPath: svgPath,
      previewPngPath: pngPath,
    });

    assert.equal(screenIds.length, 1);
    assert.ok(typeof nodeIdMap["screen_dashboard"] === "number");
    assert.ok(typeof nodeIdMap["cta_btn"] === "number");
    assert.ok((await stat(figPath)).size > 0);
    assert.ok((await stat(svgPath)).size > 0);
    assert.ok((await stat(pngPath)).size > 0);
  } finally {
    await client.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});
