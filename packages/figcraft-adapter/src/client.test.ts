import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { FigCraftMcpClient } from "./index.js";

test("FigCraftMcpClient connects headless, runs atomic batch, saves .figcraft and exports SVG/PNG", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "tarsila-fc-test-"));
  const client = new FigCraftMcpClient({ rootDir: tmpDir, noSystemFonts: true });

  try {
    await client.connect();
    const tools = await client.listTools();
    assert.ok(tools.length >= 20, `Expected >= 20 tools, got ${tools.length}`);
    assert.ok(tools.some((t) => t.name === "batch"));
    assert.ok(tools.some((t) => t.name === "mermaid_to_board"));

    const results = await client.batch<Array<{ id?: number }>>([
      {
        command: "node.create",
        as: "screen",
        params: { type: "frame", name: "Login Wireframe", x: 0, y: 0, width: 390, height: 844 },
      },
      {
        command: "node.set",
        params: {
          ids: [{ $ref: "screen" }],
          fill: "#F5F6F8",
          layout: "vertical",
          gap: 16,
          padding: 24,
        },
      },
      {
        command: "node.create",
        as: "title",
        params: {
          type: "text",
          name: "Heading",
          text: "Tarsila Wireframe",
          parent: { $ref: "screen" },
        },
      },
    ]);

    assert.ok(Array.isArray(results));
    assert.ok(typeof results[0]?.id === "number");

    const figcraftPath = path.join(tmpDir, "test.figcraft");
    const svgPath = path.join(tmpDir, "test.svg");
    const pngPath = path.join(tmpDir, "test.png");

    await client.saveFile(figcraftPath);
    await client.exportDesign({ format: "svg", path: svgPath, svgIdAttribute: true });
    await client.exportDesign({ format: "png", path: pngPath, scale: 1 });

    assert.ok((await stat(figcraftPath)).size > 0);
    assert.ok((await stat(svgPath)).size > 0);
    assert.ok((await stat(pngPath)).size > 0);
  } finally {
    await client.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});
