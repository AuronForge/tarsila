import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { TarsilaOrchestrator } from "./orchestrator.js";

test("TarsilaOrchestrator runs adaptive PD clarification -> flow board -> wireframe v1 -> sidebar iteration v2", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "tarsila-e2e-"));
  const orchestrator = new TarsilaOrchestrator({
    workspaceDir: tmpDir,
    llm: null, // deterministic offline-heuristic mode
  });

  try {
    // Turn 1: vague prompt -> [PD] asks clarifying questions
    const t1 = await orchestrator.handleUserPrompt("App de financas", "FinFlow");
    assert.equal(t1.lens, "PD");
    assert.equal(t1.stage, "discovery");
    assert.equal(t1.version, 0);

    // Turn 2: detailed answer -> [PD] flow board + [UX] wireframe v1
    const t2 = await orchestrator.handleUserPrompt(
      "Web dashboard para gestao de despesas mensais com resumo e lancamentos"
    );
    assert.equal(t2.lens, "UX");
    assert.equal(t2.stage, "wireframe");
    assert.equal(t2.version, 1);
    assert.ok(t2.previewFiles.length === 2);
    assert.ok((await stat(orchestrator.storage.currentFigcraftPath)).size > 0);
    assert.ok((await stat(orchestrator.storage.flowBoardPath)).size > 0);

    // Turn 3: iterative edit -> wireframe v2 with sidebar
    const t3 = await orchestrator.handleUserPrompt(
      "Adiciona uma sidebar lateral escura para navegacao"
    );
    assert.equal(t3.lens, "UX");
    assert.equal(t3.version, 2);

    const session = await orchestrator.storage.loadOrCreateSession();
    assert.equal(session.snapshots.length, 2);
    assert.ok(session.decisionLog.length >= 2);
  } finally {
    await orchestrator.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("Wave 2 E2E: real states (loading/error/success) -> Hi-Fi UI elevation -> non-destructive rollback -> PDF & FIG export", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "tarsila-w2-e2e-"));
  const orchestrator = new TarsilaOrchestrator({
    workspaceDir: tmpDir,
    llm: null,
  });

  try {
    // v1: Direct detailed prompt -> wireframe (default + empty)
    const v1 = await orchestrator.handleUserPrompt(
      "Painel web para gestao de assinaturas SaaS com metricas e cobrancas",
      "SubPulse"
    );
    assert.equal(v1.version, 1);
    assert.equal(v1.stage, "wireframe");

    // v2: Generate real UI states (loading, error, success) -> 5 screens total
    const v2 = await orchestrator.generateRealStates();
    assert.equal(v2.version, 2);
    assert.equal(v2.lens, "UX");
    const sessionAfterStates = await orchestrator.storage.loadOrCreateSession();
    const irV2 = await orchestrator.storage.loadLatestIR(sessionAfterStates);
    assert.equal(irV2?.screens.length, 5);

    // v3: Promote to Hi-Fi via [UI] with style direction
    const v3 = await orchestrator.promoteToHiFi("dark mode fintech esmeralda");
    assert.equal(v3.version, 3);
    assert.equal(v3.lens, "UI");
    assert.equal(v3.stage, "hi-fi");
    const sessionAfterHiFi = await orchestrator.storage.loadOrCreateSession();
    assert.equal(sessionAfterHiFi.theme?.mode, "dark");
    assert.equal(sessionAfterHiFi.theme?.accentPrimary, "#10B981");
    const irV3 = await orchestrator.storage.loadLatestIR(sessionAfterHiFi);
    assert.equal(irV3?.screens.length, 5); // Anti-regression: preserves all 5 states

    // Export PDF and .fig from Hi-Fi prototype
    const pdfPath = await orchestrator.exportArtifacts("pdf");
    const figPath = await orchestrator.exportArtifacts("fig");
    assert.ok((await stat(pdfPath)).size > 0);
    assert.ok((await stat(figPath)).size > 0);

    // v4: Non-destructive rollback back to v1
    const v4 = await orchestrator.rollback(1);
    assert.equal(v4.version, 4);
    assert.equal(v4.stage, "wireframe");
    const finalSession = await orchestrator.storage.loadOrCreateSession();
    assert.equal(finalSession.snapshots.length, 4);
  } finally {
    await orchestrator.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});
