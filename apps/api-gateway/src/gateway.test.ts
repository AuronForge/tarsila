import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { TarsilaApiGateway } from "./index.js";

test("TarsilaApiGateway creates project, runs chat -> states -> hi-fi -> rollback and serves SVG preview", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "tarsila-gw-test-"));
  const gateway = new TarsilaApiGateway({ projectsRoot: tmpDir });

  try {
    const baseUrl = await gateway.start(0);

    // 1. Create project
    const createRes = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Hub Demo" }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: string };
    assert.equal(created.id, "hub-demo");

    // 2. Send detailed prompt -> wireframe v1
    const chatRes = await fetch(`${baseUrl}/api/projects/${created.id}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: "Dashboard web para acompanhar metas de equipe e entregas semanais",
      }),
    });
    assert.equal(chatRes.status, 200);
    const chatData = (await chatRes.json()) as { result: { version: number; stage: string } };
    assert.equal(chatData.result.version, 1);
    assert.equal(chatData.result.stage, "wireframe");

    // 3. Preview SVG is served
    const svgRes = await fetch(`${baseUrl}/api/projects/${created.id}/preview/wireframe.svg`);
    assert.equal(svgRes.status, 200);
    const svgText = await svgRes.text();
    assert.ok(svgText.includes("<svg"));

    // 4. Promote to Hi-Fi -> v2
    const hifiRes = await fetch(`${baseUrl}/api/projects/${created.id}/hifi`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ direction: "dark mode ouro premium" }),
    });
    assert.equal(hifiRes.status, 200);
    const hifiData = (await hifiRes.json()) as { result: { version: number; stage: string } };
    assert.equal(hifiData.result.version, 2);
    assert.equal(hifiData.result.stage, "hi-fi");

    // 5. Rollback to v1 -> v3
    const rbRes = await fetch(`${baseUrl}/api/projects/${created.id}/rollback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version: 1 }),
    });
    assert.equal(rbRes.status, 200);
    const rbData = (await rbRes.json()) as { result: { version: number; stage: string } };
    assert.equal(rbData.result.version, 3);
    assert.equal(rbData.result.stage, "wireframe");
  } finally {
    await gateway.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("Wave 4 E2E: boundsIndex extraction -> Pin-to-Prompt surgical edit -> Multimodal sketch upload", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "tarsila-w4-test-"));
  const gateway = new TarsilaApiGateway({ projectsRoot: tmpDir });

  try {
    const baseUrl = await gateway.start(0);
    const created = (await (
      await fetch(`${baseUrl}/api/projects`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Pin Studio" }),
      })
    ).json()) as { id: string };

    // v1: Wireframe
    const chatRes = await fetch(`${baseUrl}/api/projects/${created.id}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: "Painel web de operacoes com cards de KPI e lista de tarefas",
      }),
    });
    assert.equal(chatRes.status, 200);

    // Verify boundsIndex populated from real FigCraft inspect_document
    const sess1 = (await (
      await fetch(`${baseUrl}/api/projects/${created.id}/session`)
    ).json()) as {
      boundsIndex: { nodes: Array<{ ref: string }> } | null;
    };
    assert.ok(sess1.boundsIndex, "Expected boundsIndex to be present");
    assert.ok(
      sess1.boundsIndex.nodes.some((n) => n.ref === "header_cta"),
      "Expected header_cta in boundsIndex"
    );

    // v2: Pin-to-Prompt surgical edit on header_cta
    const pinRes = await fetch(`${baseUrl}/api/projects/${created.id}/pin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nx: 0.42,
        ny: 0.08,
        targetRef: "header_cta",
        prompt: "Destaca esse CTA em ouro e muda texto para 'Comecar Agora'",
      }),
    });
    assert.equal(pinRes.status, 200);
    const pinData = (await pinRes.json()) as {
      result: { version: number; pin: { id: string; targetRef: string } };
    };
    assert.equal(pinData.result.version, 2);
    assert.equal(pinData.result.pin.targetRef, "header_cta");

    // v3: Multimodal sketch upload (1x1 transparent PNG)
    const png1x1 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
    const sketchRes = await fetch(`${baseUrl}/api/projects/${created.id}/sketch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: "Transforma esse esboco em wireframe web com sidebar",
        attachment: {
          name: "rascunho-dashboard.png",
          mimeType: "image/png",
          dataBase64: png1x1,
          kind: "sketch",
        },
      }),
    });
    assert.equal(sketchRes.status, 200);
    const sketchData = (await sketchRes.json()) as {
      result: { version: number; savedUploadPath: string };
    };
    assert.equal(sketchData.result.version, 3);
    assert.ok(sketchData.result.savedUploadPath.includes("rascunho-dashboard.png"));
  } finally {
    await gateway.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("Wave 5 E2E: curated presets -> Create Design System First board -> CSS & W3C JSON import", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "tarsila-w5-test-"));
  const gateway = new TarsilaApiGateway({ projectsRoot: tmpDir });

  try {
    const baseUrl = await gateway.start(0);

    // 1. List presets
    const presetsRes = await fetch(`${baseUrl}/api/presets`);
    assert.equal(presetsRes.status, 200);
    const presetsData = (await presetsRes.json()) as { presets: Array<{ id: string }> };
    assert.ok(presetsData.presets.some((p) => p.id === "auronforge-dark"));

    // 2. Create project & run "Create Design System First"
    const created = (await (
      await fetch(`${baseUrl}/api/projects`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "DS First App" }),
      })
    ).json()) as { id: string };

    const dsRes = await fetch(`${baseUrl}/api/projects/${created.id}/design-system/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ presetId: "fintech-emerald-dark" }),
    });
    assert.equal(dsRes.status, 200);
    const dsData = (await dsRes.json()) as {
      result: { version: number; stage: string; theme: { accentPrimary: string } };
    };
    assert.equal(dsData.result.stage, "design-system");
    assert.equal(dsData.result.theme.accentPrimary, "#10B981");

    // 3. Import W3C JSON Design Tokens
    const importRes = await fetch(`${baseUrl}/api/projects/${created.id}/design-system/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        format: "json",
        name: "Brand Indigo",
        content: JSON.stringify({
          color: {
            background: { $value: "#0F172A" },
            accent: { primary: { $value: "#818CF8" } },
          },
        }),
      }),
    });
    assert.equal(importRes.status, 200);
    const impData = (await importRes.json()) as {
      result: { version: number; theme: { name: string; accentPrimary: string } };
    };
    assert.equal(impData.result.version, 2);
    assert.equal(impData.result.theme.accentPrimary, "#818CF8");
  } finally {
    await gateway.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("Wave 6 E2E: Design Critique -> 1-click fix improves score -> A/B Variations -> Handoff Bundle", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "tarsila-w6-test-"));
  const gateway = new TarsilaApiGateway({ projectsRoot: tmpDir });

  try {
    const baseUrl = await gateway.start(0);
    const created = (await (
      await fetch(`${baseUrl}/api/projects`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Critique Studio" }),
      })
    ).json()) as { id: string };

    // v1: Wireframe (has default + empty, missing loading/error/success)
    await fetch(`${baseUrl}/api/projects/${created.id}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: "Dashboard web de vendas B2B com funil de oportunidades e metricas",
      }),
    });

    // 1. Run Design Critique -> detects missing states
    const crit1 = (await (
      await fetch(`${baseUrl}/api/projects/${created.id}/critique`, { method: "POST" })
    ).json()) as {
      report: { score: number; issues: Array<{ id: string; category: string; autoFixable: boolean }> };
    };
    assert.ok(crit1.report.issues.some((i) => i.category === "missing-state"));
    const stateIssue = crit1.report.issues.find((i) => i.category === "missing-state")!;

    // 2. Apply 1-click fix -> generates missing states and improves score
    const fixRes = await fetch(`${baseUrl}/api/projects/${created.id}/critique/fix`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ issueId: stateIssue.id }),
    });
    assert.equal(fixRes.status, 200);

    const crit2 = (await (
      await fetch(`${baseUrl}/api/projects/${created.id}/critique`, { method: "POST" })
    ).json()) as { report: { score: number; issues: Array<{ category: string }> } };
    assert.ok(crit2.report.score >= crit1.report.score);
    assert.ok(!crit2.report.issues.some((i) => i.category === "missing-state"));

    // 3. Generate A/B Variations side-by-side
    const abRes = await fetch(`${baseUrl}/api/projects/${created.id}/ab`, { method: "POST" });
    assert.equal(abRes.status, 200);

    // 4. Build Handoff Bundle
    const handoffRes = await fetch(`${baseUrl}/api/projects/${created.id}/handoff`, {
      method: "POST",
    });
    assert.equal(handoffRes.status, 200);
    const handoff = (await handoffRes.json()) as {
      bundle: { bundleDir: string; files: string[] };
    };
    assert.ok(handoff.bundle.files.includes("prototype.figcraft"));
    assert.ok(handoff.bundle.files.includes("tokens.css"));
    assert.ok(handoff.bundle.files.includes("tokens.json"));
    assert.ok(handoff.bundle.files.includes("HANDOFF.md"));
  } finally {
    await gateway.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});
