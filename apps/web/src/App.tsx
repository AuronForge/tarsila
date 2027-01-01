import React, { useEffect, useRef, useState } from "react";
import {
  tarsilaApi,
  type BoundsIndex,
  type CritiqueReportPayload,
  type ExportFormat,
  type NodeBoundsEntry,
  type ProjectSummary,
  type SessionPayload,
  type ThemePreset,
  type VisualAttachment,
} from "./api";
import { DocsView } from "./DocsView";

function AtelierNibMark() {
  return (
    <svg width="28" height="28" viewBox="0 0 128 128" fill="none" aria-label="Tarsila">
      <path d="M 64 10 L 18 64 L 32 76 L 64 38 Z" fill="#006B95" />
      <path d="M 64 10 L 110 64 L 96 76 L 64 38 Z" fill="#0F4C68" />
      <path d="M 62 24 L 36 66 L 48 96 L 64 96 L 64 60 L 62 60 Z" fill="#71D1F6" />
      <path d="M 66 24 L 92 66 L 80 96 L 64 96 L 64 60 L 66 60 Z" fill="#00A6E2" />
      <path d="M 64 53 L 77 66 L 64 79 L 51 66 Z" fill="#FFC400" />
      <path d="M 42 102 L 64 102 L 64 114 L 46 114 Z" fill="#006B95" />
      <path d="M 64 102 L 86 102 L 82 114 L 64 114 Z" fill="#0F4C68" />
    </svg>
  );
}

function hitTestClient(
  index: BoundsIndex | null | undefined,
  nx: number,
  ny: number
): NodeBoundsEntry | null {
  if (!index || index.nodes.length === 0) return null;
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
  hits.sort((a, b) => {
    if (b.depth !== a.depth) return b.depth - a.depth;
    return a.bounds.width * a.bounds.height - b.bounds.width * b.bounds.height;
  });
  return hits[0];
}

export function App() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>("");
  const [data, setData] = useState<SessionPayload | null>(null);
  const [prompt, setPrompt] = useState("");
  const [themeDirection, setThemeDirection] = useState("");
  const [busy, setBusy] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string>("");
  const [tab, setTab] = useState<"wireframe" | "flow" | "docs">("wireframe");
  const [inspectorTab, setInspectorTab] = useState<"timeline" | "decisions" | "ds" | "critique">(
    "timeline"
  );
  const [critiqueReport, setCritiqueReport] = useState<CritiqueReportPayload | null>(null);
  const [presets, setPresets] = useState<ThemePreset[]>([]);
  const [dsFormat, setDsFormat] = useState<"css" | "json">("css");
  const [dsContent, setDsContent] = useState("");
  const [dsName, setDsName] = useState("");
  const [previewNonce, setPreviewNonce] = useState(Date.now());
  const [toast, setToast] = useState<string>("");

  // Interactive Zoom & Pan state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragOrigin = useRef({ x: 0, y: 0 });
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Wave 4: Pin-to-Prompt state
  const [pinMode, setPinMode] = useState(false);
  const [showPins, setShowPins] = useState(true);
  const [hoveredNode, setHoveredNode] = useState<NodeBoundsEntry | null>(null);
  const [draftPin, setDraftPin] = useState<{
    nx: number;
    ny: number;
    node: NodeBoundsEntry | null;
    text: string;
  } | null>(null);

  // Wave 4: Multimodal Sketch/Reference upload state
  const [pendingAttachment, setPendingAttachment] = useState<VisualAttachment | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadProjects = async (selectId?: string) => {
    const res = await tarsilaApi.listProjects();
    if (res.projects.length === 0) {
      const created = await tarsilaApi.createProject("Meu Primeiro Prototipo");
      const refreshed = await tarsilaApi.listProjects();
      setProjects(refreshed.projects);
      setActiveProjectId(created.id);
      return;
    }
    setProjects(res.projects);
    setActiveProjectId(selectId || activeProjectId || res.projects[0].id);
  };

  const refreshSession = async (projectId: string) => {
    if (!projectId) return;
    const payload = await tarsilaApi.getSession(projectId);
    setData(payload);
    setPreviewNonce(Date.now());
  };

  useEffect(() => {
    loadProjects().catch((err) => setToast(err.message));
    tarsilaApi
      .listPresets()
      .then((res) => setPresets(res.presets))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!activeProjectId) return;
    refreshSession(activeProjectId).catch((err) => setToast(err.message));
    setDraftPin(null);

    const es = new EventSource(tarsilaApi.eventsUrl(activeProjectId));
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as { type: string; lens?: string; message?: string };
        if (msg.type === "status" && msg.message) {
          setLiveStatus(msg.lens ? `[${msg.lens}] ${msg.message}` : msg.message);
        } else if (msg.type === "preview-updated" || msg.type === "flow-updated") {
          setLiveStatus("");
          refreshSession(activeProjectId).catch(() => {});
        }
      } catch {
        // ignore heartbeat
      }
    };
    return () => es.close();
  }, [activeProjectId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [data?.session.history.length]);

  const handleCreateProject = async () => {
    const name = window.prompt("Nome do novo projeto no Hub AuronForge:");
    if (!name?.trim()) return;
    const created = await tarsilaApi.createProject(name.trim());
    await loadProjects(created.id);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
      setPendingAttachment({
        name: file.name,
        mimeType: file.type || "image/png",
        dataBase64: base64,
        kind: "sketch",
      });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!prompt.trim() && !pendingAttachment) || !activeProjectId || busy) return;
    const text = prompt.trim();
    const attachment = pendingAttachment;
    setPrompt("");
    setPendingAttachment(null);
    setBusy(true);
    try {
      if (attachment) {
        await tarsilaApi.uploadSketch(activeProjectId, text, attachment);
      } else {
        await tarsilaApi.sendChat(activeProjectId, text);
      }
      await refreshSession(activeProjectId);
      await loadProjects(activeProjectId);
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setLiveStatus("");
    }
  };

  const handleSubmitPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftPin || !draftPin.text.trim() || !activeProjectId || busy) return;
    setBusy(true);
    try {
      await tarsilaApi.applyPin(activeProjectId, {
        nx: draftPin.nx,
        ny: draftPin.ny,
        targetRef: draftPin.node?.ref,
        prompt: draftPin.text.trim(),
      });
      setDraftPin(null);
      await refreshSession(activeProjectId);
      await loadProjects(activeProjectId);
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setLiveStatus("");
    }
  };

  const handleStates = async () => {
    if (!activeProjectId || busy) return;
    setBusy(true);
    try {
      await tarsilaApi.generateStates(activeProjectId);
      await refreshSession(activeProjectId);
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setLiveStatus("");
    }
  };

  const handleHiFi = async () => {
    if (!activeProjectId || busy) return;
    setBusy(true);
    try {
      await tarsilaApi.promoteHiFi(activeProjectId, themeDirection.trim() || undefined);
      setThemeDirection("");
      await refreshSession(activeProjectId);
      await loadProjects(activeProjectId);
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setLiveStatus("");
    }
  };

  const handleRollback = async (version: number) => {
    if (!activeProjectId || busy) return;
    setBusy(true);
    try {
      await tarsilaApi.rollback(activeProjectId, version);
      await refreshSession(activeProjectId);
      setToast(`Rollback para v${version} aplicado!`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    if (!activeProjectId || busy) return;
    setBusy(true);
    try {
      const res = await tarsilaApi.exportArtifact(activeProjectId, format);
      setToast(`Exportado (${res.format.toUpperCase()}): ${res.fileName}`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDS = async (payload: { direction?: string; presetId?: string }) => {
    if (!activeProjectId || busy) return;
    setBusy(true);
    try {
      await tarsilaApi.createDesignSystem(activeProjectId, payload);
      await refreshSession(activeProjectId);
      await loadProjects(activeProjectId);
      setToast("Prancha de Design System gerada!");
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setLiveStatus("");
    }
  };

  const handleImportDS = async () => {
    if (!activeProjectId || !dsContent.trim() || busy) return;
    setBusy(true);
    try {
      await tarsilaApi.importDesignSystem(activeProjectId, {
        format: dsFormat,
        content: dsContent,
        name: dsName.trim() || undefined,
      });
      setDsContent("");
      setDsName("");
      await refreshSession(activeProjectId);
      await loadProjects(activeProjectId);
      setToast("Design System importado e aplicado!");
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setLiveStatus("");
    }
  };

  const handleRunCritique = async () => {
    if (!activeProjectId || busy) return;
    setBusy(true);
    try {
      const res = await tarsilaApi.runCritique(activeProjectId);
      setCritiqueReport(res.report);
      setInspectorTab("critique");
      await refreshSession(activeProjectId);
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setLiveStatus("");
    }
  };

  const handleApplyFix = async (issueId: string) => {
    if (!activeProjectId || busy) return;
    setBusy(true);
    try {
      await tarsilaApi.applyCritiqueFix(activeProjectId, issueId);
      const updated = await tarsilaApi.runCritique(activeProjectId);
      setCritiqueReport(updated.report);
      await refreshSession(activeProjectId);
      setToast(`Fix ${issueId} aplicado! Novo score: ${updated.report.score}/100`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setLiveStatus("");
    }
  };

  const handleAB = async () => {
    if (!activeProjectId || busy) return;
    setBusy(true);
    try {
      await tarsilaApi.generateAB(activeProjectId);
      await refreshSession(activeProjectId);
      setToast("Variações A/B geradas lado a lado!");
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setLiveStatus("");
    }
  };

  const handleHandoff = async () => {
    if (!activeProjectId || busy) return;
    setBusy(true);
    try {
      const res = await tarsilaApi.buildHandoff(activeProjectId);
      setToast(`Pacote de Handoff (${res.bundle.files.length} arquivos) gerado!`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setLiveStatus("");
    }
  };

  const hasPreview =
    tab === "wireframe" ? Boolean(data?.hasWireframePreview) : Boolean(data?.hasFlowPreview);

  const highlightStyle = (node: NodeBoundsEntry | null) => {
    const pb = data?.boundsIndex?.pageBounds;
    if (!node || !pb) return undefined;
    return {
      left: `${((node.bounds.x - pb.x) / pb.width) * 100}%`,
      top: `${((node.bounds.y - pb.y) / pb.height) * 100}%`,
      width: `${(node.bounds.width / pb.width) * 100}%`,
      height: `${(node.bounds.height / pb.height) * 100}%`,
    };
  };

  return (
    <div className="studio">
      <header className="topbar">
        <div className="brand-group">
          <AtelierNibMark />
          <div className="brand-title">
            <strong>Tarsila</strong>
            <span>by AuronForge · Studio</span>
          </div>
          <div className="project-bar">
            <select
              className="select"
              value={activeProjectId}
              onChange={(e) => setActiveProjectId(e.target.value)}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.projectName} (v{p.currentVersion})
                </option>
              ))}
            </select>
            <button className="btn" onClick={handleCreateProject}>
              + Projeto
            </button>
          </div>
        </div>

        <div className="toolbar-group">
          <button
            className={`btn ${tab === "wireframe" ? "active" : ""}`}
            onClick={() => setTab("wireframe")}
          >
            Telas & Estados
          </button>
          <button
            className={`btn ${tab === "flow" ? "active" : ""}`}
            onClick={() => {
              setTab("flow");
              setPinMode(false);
              setDraftPin(null);
            }}
          >
            User Flow
          </button>
          <button
            className={`btn ${tab === "docs" ? "active" : ""}`}
            onClick={() => {
              setTab("docs");
              setPinMode(false);
              setDraftPin(null);
            }}
          >
            📚 Docs
          </button>
        </div>

        <div className="toolbar-group">
          {data && (
            <>
              <span className="pill">
                {data.session.stage}
                {data.session.theme ? ` · ${data.session.theme.name}` : ""}
              </span>
              <span className="pill pill-gold">v{data.session.currentVersion}</span>
            </>
          )}
          <select
            className="select"
            defaultValue=""
            disabled={!data?.hasWireframePreview || busy}
            onChange={(e) => {
              const fmt = e.target.value as ExportFormat;
              if (fmt) handleExport(fmt);
              e.target.value = "";
            }}
          >
            <option value="" disabled>
              Exportar...
            </option>
            <option value="svg">SVG</option>
            <option value="png">PNG (2x)</option>
            <option value="pdf">PDF</option>
            <option value="fig">Figma (.fig)</option>
            <option value="figcraft">FigCraft (.figcraft)</option>
          </select>
        </div>
      </header>

      {toast && (
        <div
          className="status-banner"
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
        >
          <span>✦ {toast}</span>
          <button className="btn" style={{ padding: "2px 8px" }} onClick={() => setToast("")}>
            ✕
          </button>
        </div>
      )}

      {tab === "docs" ? (
        <DocsView />
      ) : (
      <div className="workspace">
        {/* Chat Panel */}
        <section className="chat-panel">
          <div className="panel-header">
            <h2>Cocriação</h2>
            <span style={{ fontSize: 11, color: "var(--tarsila-text-muted)" }}>
              {data?.provider || "..."}
            </span>
          </div>

          {liveStatus && <div className="status-banner">✦ {liveStatus}</div>}

          <div className="chat-messages">
            {(!data || data.session.history.length === 0) && (
              <div className="bubble assistant">
                <div className="bubble-meta">
                  <span className="lens-badge lens-PD">[PD]</span>
                </div>
                A prancheta está aberta. Traga uma ideia, um PRD ou suba um esboço — vamos dar
                forma juntos.
              </div>
            )}
            {data?.session.history.map((turn, idx) => (
              <div key={idx} className={`bubble ${turn.role}`}>
                {turn.role === "assistant" && turn.lens && (
                  <div className="bubble-meta">
                    <span className={`lens-badge lens-${turn.lens}`}>[{turn.lens}]</span>
                    {turn.snapshotVersion ? (
                      <span style={{ color: "var(--tarsila-spark-gold)" }}>
                        v{turn.snapshotVersion}
                      </span>
                    ) : null}
                  </div>
                )}
                {turn.content}
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          <div className="quick-actions">
            <div className="quick-row">
              <button
                className="btn"
                style={{ flex: 1 }}
                disabled={!data?.hasWireframePreview || busy}
                onClick={handleStates}
              >
                + Estados
              </button>
              <button
                className="btn"
                disabled={!data?.hasWireframePreview || busy}
                onClick={handleAB}
              >
                A/B
              </button>
              <button
                className="btn"
                disabled={!data?.hasWireframePreview || busy}
                onClick={handleHandoff}
              >
                📦 Handoff
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                📎
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                style={{ display: "none" }}
                onChange={handleFileChange}
              />
            </div>
            <div className="quick-row">
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="Direção visual (ex: dark fintech esmeralda)"
                value={themeDirection}
                onChange={(e) => setThemeDirection(e.target.value)}
                disabled={!data?.hasWireframePreview || busy}
              />
              <button
                className="btn btn-gold"
                disabled={!data?.hasWireframePreview || busy}
                onClick={handleHiFi}
              >
                Hi-Fi (UI)
              </button>
            </div>
          </div>

          {pendingAttachment && (
            <div className="attachment-chip">
              <span>📎 {pendingAttachment.name}</span>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <select
                  className="select"
                  style={{ padding: "2px 6px", fontSize: 11 }}
                  value={pendingAttachment.kind}
                  onChange={(e) =>
                    setPendingAttachment({
                      ...pendingAttachment,
                      kind: e.target.value as "sketch" | "reference",
                    })
                  }
                >
                  <option value="sketch">Esboço (UX)</option>
                  <option value="reference">Referência (UI)</option>
                </select>
                <button
                  className="btn"
                  style={{ padding: "2px 6px" }}
                  onClick={() => setPendingAttachment(null)}
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          <form className="chat-form" onSubmit={handleSend}>
            <textarea
              placeholder={
                pendingAttachment
                  ? "Descreva como interpretar essa imagem..."
                  : "Descreva sua ideia ou peça um ajuste..."
              }
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend(e);
                }
              }}
              disabled={busy}
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || (!prompt.trim() && !pendingAttachment)}
            >
              Enviar
            </button>
          </form>
        </section>

        {/* Interactive Canvas + Pin-to-Prompt */}
        <section className="canvas-panel">
          <div className="canvas-bar">
            <div className="toolbar-group">
              <button
                className={`btn ${pinMode ? "btn-gold" : ""}`}
                disabled={!hasPreview || tab !== "wireframe"}
                onClick={() => {
                  setPinMode((p) => !p);
                  setDraftPin(null);
                  setHoveredNode(null);
                }}
              >
                {pinMode ? "📍 Pin Ativo (Clique no elemento)" : "📍 Pin-to-Prompt"}
              </button>
              {data?.session.pins && data.session.pins.length > 0 && (
                <button
                  className={`btn ${showPins ? "active" : ""}`}
                  onClick={() => setShowPins((s) => !s)}
                >
                  Pins ({data.session.pins.length})
                </button>
              )}
            </div>
            <div className="toolbar-group">
              <span style={{ fontSize: 12, color: "var(--tarsila-text-muted)" }}>
                {Math.round(zoom * 100)}%
              </span>
              <button className="btn" onClick={() => setZoom((z) => Math.max(0.3, z - 0.15))}>
                −
              </button>
              <button
                className="btn"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
              >
                100%
              </button>
              <button className="btn" onClick={() => setZoom((z) => Math.min(2.5, z + 0.15))}>
                +
              </button>
            </div>
          </div>

          <div
            className={`canvas-viewport ${dragging ? "dragging" : ""}`}
            onMouseDown={(e) => {
              if (pinMode) return;
              setDragging(true);
              dragOrigin.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
            }}
            onMouseMove={(e) => {
              if (!dragging || pinMode) return;
              setPan({
                x: e.clientX - dragOrigin.current.x,
                y: e.clientY - dragOrigin.current.y,
              });
            }}
            onMouseUp={() => setDragging(false)}
            onMouseLeave={() => setDragging(false)}
          >
            {hasPreview && activeProjectId ? (
              <div
                className="canvas-stage"
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                }}
              >
                <div
                  className={`preview-wrap ${pinMode ? "pin-cursor" : ""}`}
                  onMouseMove={(e) => {
                    if (!pinMode || tab !== "wireframe") return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const nx = (e.clientX - rect.left) / rect.width;
                    const ny = (e.clientY - rect.top) / rect.height;
                    setHoveredNode(hitTestClient(data?.boundsIndex, nx, ny));
                  }}
                  onMouseLeave={() => setHoveredNode(null)}
                  onClick={(e) => {
                    if (!pinMode || tab !== "wireframe") return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
                    const node = hitTestClient(data?.boundsIndex, nx, ny);
                    setDraftPin({ nx, ny, node, text: "" });
                  }}
                >
                  <img
                    src={tarsilaApi.previewUrl(
                      activeProjectId,
                      tab === "flow" ? "flow" : "wireframe",
                      previewNonce
                    )}
                    alt="Tarsila Preview"
                  />

                  {pinMode && hoveredNode && (
                    <div className="pin-highlight" style={highlightStyle(hoveredNode)}>
                      <span className="pin-highlight-label">
                        {hoveredNode.name} · {hoveredNode.ref}
                      </span>
                    </div>
                  )}

                  {tab === "wireframe" &&
                    showPins &&
                    data?.session.pins.map((pin, idx) => (
                      <div
                        key={pin.id}
                        className="pin-dot"
                        style={{ left: `${pin.nx * 100}%`, top: `${pin.ny * 100}%` }}
                        title={`${pin.id} (${pin.targetName}): ${pin.prompt}`}
                      >
                        {idx + 1}
                      </div>
                    ))}

                  {draftPin && (
                    <form
                      className="pin-popover"
                      style={{
                        left: `${Math.min(72, draftPin.nx * 100)}%`,
                        top: `${Math.min(75, draftPin.ny * 100)}%`,
                      }}
                      onClick={(e) => e.stopPropagation()}
                      onSubmit={handleSubmitPin}
                    >
                      <div className="pin-popover-head">
                        <span>📍 {draftPin.node?.name || "Elemento"}</span>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: "1px 6px" }}
                          onClick={() => setDraftPin(null)}
                        >
                          ✕
                        </button>
                      </div>
                      <input
                        className="input"
                        autoFocus
                        placeholder="Ex: destaca esse CTA em ouro..."
                        value={draftPin.text}
                        onChange={(e) => setDraftPin({ ...draftPin, text: e.target.value })}
                      />
                      <button
                        type="submit"
                        className="btn btn-gold"
                        disabled={busy || !draftPin.text.trim()}
                      >
                        Aplicar Ajuste Cirúrgico
                      </button>
                    </form>
                  )}
                </div>
              </div>
            ) : (
              <div className="empty-canvas">
                <h3>A prancheta está aberta</h3>
                <p>
                  Envie um prompt ou suba um esboço no chat à esquerda para a Tarsila mapear o User
                  Flow e desenhar os primeiros wireframes no FigCraft.
                </p>
              </div>
            )}
          </div>

          <div className="screen-strip">
            <span style={{ color: "var(--tarsila-text-muted)", fontWeight: 600 }}>Telas:</span>
            {data?.screens.length ? (
              data.screens.map((s) => (
                <span key={s.id} className="screen-chip">
                  {s.name} · {s.state} ({s.width}×{s.height})
                </span>
              ))
            ) : (
              <span style={{ color: "var(--tarsila-text-muted)" }}>Nenhuma tela gerada</span>
            )}
          </div>
        </section>

        {/* Right Inspector: Timeline, Decision Log & Design System */}
        <aside className="inspector-panel">
          <div className="panel-header">
            <div className="toolbar-group">
              <button
                className={`btn ${inspectorTab === "timeline" ? "active" : ""}`}
                onClick={() => setInspectorTab("timeline")}
              >
                Versões
              </button>
              <button
                className={`btn ${inspectorTab === "decisions" ? "active" : ""}`}
                onClick={() => setInspectorTab("decisions")}
              >
                Decisões
              </button>
              <button
                className={`btn ${inspectorTab === "ds" ? "active" : ""}`}
                onClick={() => setInspectorTab("ds")}
              >
                DS
              </button>
              <button
                className={`btn ${inspectorTab === "critique" ? "active" : ""}`}
                onClick={() => setInspectorTab("critique")}
              >
                Critique
              </button>
            </div>
          </div>

          <div className="inspector-body">
            {inspectorTab === "critique" ? (
              <>
                <div className="timeline-card">
                  <div className="timeline-top">
                    <span style={{ color: "var(--tarsila-spark-gold)" }}>DESIGN CRITIQUE</span>
                    {critiqueReport && (
                      <span
                        style={{
                          color:
                            critiqueReport.score >= 80
                              ? "var(--tarsila-pass)"
                              : critiqueReport.score >= 60
                                ? "var(--tarsila-warn)"
                                : "var(--tarsila-fail)",
                          fontWeight: 700,
                        }}
                      >
                        {critiqueReport.score}/100
                      </span>
                    )}
                  </div>
                  <p style={{ marginBottom: 8, color: "var(--tarsila-text-muted)" }}>
                    {critiqueReport
                      ? critiqueReport.summary
                      : "Auditoria de contraste WCAG, estados faltantes, heurísticas de UX e consistência."}
                  </p>
                  <button
                    className="btn btn-gold"
                    style={{ width: "100%" }}
                    disabled={!data?.hasWireframePreview || busy}
                    onClick={handleRunCritique}
                  >
                    Rodar Design Critique
                  </button>
                </div>

                {critiqueReport?.issues.map((issue) => (
                  <div key={issue.id} className="timeline-card">
                    <div className="timeline-top">
                      <span
                        style={{
                          color:
                            issue.severity === "critical"
                              ? "var(--tarsila-fail)"
                              : issue.severity === "warning"
                                ? "var(--tarsila-warn)"
                                : "var(--tarsila-cyan-300)",
                        }}
                      >
                        {issue.id} · {issue.severity.toUpperCase()}
                      </span>
                      <span className={`lens-badge lens-${issue.lens}`}>[{issue.lens}]</span>
                    </div>
                    <p style={{ fontWeight: 600, marginBottom: 4 }}>{issue.title}</p>
                    <p style={{ color: "var(--tarsila-text-muted)", marginBottom: 8 }}>
                      {issue.rationale}
                    </p>
                    {issue.autoFixable && (
                      <button
                        className="btn btn-primary"
                        style={{ width: "100%", padding: "4px 8px", fontSize: 11.5 }}
                        disabled={busy}
                        onClick={() => handleApplyFix(issue.id)}
                      >
                        Aplicar Fix (1 clique)
                      </button>
                    )}
                  </div>
                ))}
              </>
            ) : inspectorTab === "ds" ? (
              <>
                <div className="timeline-card">
                  <div className="timeline-top">
                    <span style={{ color: "var(--tarsila-spark-gold)" }}>MODO DS FIRST</span>
                  </div>
                  <p style={{ marginBottom: 8, color: "var(--tarsila-text-muted)" }}>
                    Crie e valide a prancha de tokens e componentes antes das telas.
                  </p>
                  <button
                    className="btn btn-gold"
                    style={{ width: "100%" }}
                    disabled={busy}
                    onClick={() =>
                      handleCreateDS({ direction: themeDirection.trim() || undefined })
                    }
                  >
                    Criar Design System Primeiro
                  </button>
                </div>

                <div className="timeline-card">
                  <div className="timeline-top">
                    <span style={{ color: "var(--tarsila-cyan-300)" }}>PRESETS AURONFORGE</span>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {presets.map((p) => (
                      <button
                        key={p.id}
                        className="btn"
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                        disabled={busy}
                        onClick={() => handleCreateDS({ presetId: p.id })}
                      >
                        <span>{p.tokens.name}</span>
                        <span
                          style={{
                            width: 12,
                            height: 12,
                            borderRadius: 999,
                            background: p.tokens.accentPrimary,
                            border: "1px solid #fff3",
                          }}
                        />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="timeline-card">
                  <div className="timeline-top">
                    <span style={{ color: "var(--tarsila-cyan-300)" }}>IMPORTAR TOKENS</span>
                    <select
                      className="select"
                      style={{ padding: "2px 6px", fontSize: 11 }}
                      value={dsFormat}
                      onChange={(e) => setDsFormat(e.target.value as "css" | "json")}
                    >
                      <option value="css">CSS / Tailwind</option>
                      <option value="json">JSON (W3C)</option>
                    </select>
                  </div>
                  <input
                    className="input"
                    style={{ width: "100%", marginBottom: 6 }}
                    placeholder="Nome do tema (opcional)"
                    value={dsName}
                    onChange={(e) => setDsName(e.target.value)}
                  />
                  <textarea
                    className="input"
                    style={{ width: "100%", height: 84, marginBottom: 6, resize: "vertical" }}
                    placeholder={
                      dsFormat === "css"
                        ? ":root { --bg: #101419; --accent: #00A6E2; }"
                        : '{ "name": "Meu DS", "accentPrimary": "#10B981" }'
                    }
                    value={dsContent}
                    onChange={(e) => setDsContent(e.target.value)}
                  />
                  <button
                    className="btn btn-primary"
                    style={{ width: "100%" }}
                    disabled={busy || !dsContent.trim()}
                    onClick={handleImportDS}
                  >
                    Importar & Aplicar
                  </button>
                </div>
              </>
            ) : inspectorTab === "timeline" ? (
              data?.session.snapshots.length ? (
                data.session.snapshots
                  .slice()
                  .reverse()
                  .map((snap) => {
                    const isCurrent = snap.version === data.session.currentVersion;
                    return (
                      <div
                        key={snap.version}
                        className={`timeline-card ${isCurrent ? "active" : ""}`}
                      >
                        <div className="timeline-top">
                          <span style={{ color: "var(--tarsila-spark-gold)", fontWeight: 700 }}>
                            v{snap.version} {isCurrent ? "· atual" : ""}
                          </span>
                          <span style={{ color: "var(--tarsila-cyan-300)" }}>{snap.stage}</span>
                        </div>
                        <p style={{ marginBottom: isCurrent ? 0 : 8 }}>{snap.summary}</p>
                        {!isCurrent && (
                          <button
                            className="btn"
                            style={{ width: "100%", padding: "4px 8px", fontSize: 11.5 }}
                            disabled={busy}
                            onClick={() => handleRollback(snap.version)}
                          >
                            Restaurar v{snap.version}
                          </button>
                        )}
                      </div>
                    );
                  })
              ) : (
                <div className="timeline-card">Nenhum snapshot ainda.</div>
              )
            ) : data?.session.decisionLog.length ? (
              data.session.decisionLog
                .slice()
                .reverse()
                .map((dec) => (
                  <div key={dec.id} className="timeline-card">
                    <div className="timeline-top">
                      <span>{dec.id}</span>
                      <span className={`lens-badge lens-${dec.lens}`}>[{dec.lens}]</span>
                    </div>
                    <p>{dec.summary}</p>
                  </div>
                ))
            ) : (
              <div className="timeline-card">Nenhuma decisão registrada ainda.</div>
            )}
          </div>
        </aside>
      </div>
      )}
    </div>
  );
}
