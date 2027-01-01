import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type {
  DesignDocumentIR,
  ProjectSession,
  SnapshotMeta,
  TarsilaStage,
  VisualAttachment,
} from "@tarsila/shared-schema";

export class WorkspaceStorage {
  readonly workspaceDir: string;
  readonly tarsilaDir: string;
  readonly previewsDir: string;
  readonly snapshotsDir: string;
  readonly exportsDir: string;
  readonly uploadsDir: string;
  readonly sessionPath: string;
  readonly currentFigcraftPath: string;
  readonly flowBoardPath: string;

  constructor(workspaceDir: string) {
    this.workspaceDir = path.resolve(workspaceDir);
    this.tarsilaDir = path.join(this.workspaceDir, ".tarsila");
    this.previewsDir = path.join(this.tarsilaDir, "previews");
    this.snapshotsDir = path.join(this.tarsilaDir, "snapshots");
    this.exportsDir = path.join(this.tarsilaDir, "exports");
    this.uploadsDir = path.join(this.tarsilaDir, "uploads");
    this.sessionPath = path.join(this.tarsilaDir, "session.json");
    this.currentFigcraftPath = path.join(this.tarsilaDir, "current.figcraft");
    this.flowBoardPath = path.join(this.tarsilaDir, "flow-board.figcraft");
  }

  async ensureLayout(): Promise<void> {
    await mkdir(this.previewsDir, { recursive: true });
    await mkdir(this.snapshotsDir, { recursive: true });
    await mkdir(this.exportsDir, { recursive: true });
    await mkdir(this.uploadsDir, { recursive: true });
  }

  async saveUpload(attachment: VisualAttachment): Promise<string> {
    await this.ensureLayout();
    const safeName = attachment.name.replace(/[^a-zA-Z0-9._-]/g, "_") || "sketch.png";
    const outPath = path.join(this.uploadsDir, `${Date.now()}-${safeName}`);
    await writeFile(outPath, Buffer.from(attachment.dataBase64, "base64"));
    return outPath;
  }

  async loadOrCreateSession(projectName?: string): Promise<ProjectSession> {
    await this.ensureLayout();
    if (existsSync(this.sessionPath)) {
      const raw = await readFile(this.sessionPath, "utf8");
      const parsed = JSON.parse(raw) as ProjectSession;
      if (!Array.isArray(parsed.pins)) parsed.pins = [];
      return parsed;
    }

    const now = new Date().toISOString();
    const session: ProjectSession = {
      projectName: projectName || path.basename(this.workspaceDir),
      createdAt: now,
      updatedAt: now,
      stage: "discovery",
      platform: "web",
      decisionLog: [],
      pins: [],
      history: [],
      snapshots: [],
      currentVersion: 0,
    };
    await this.saveSession(session);
    return session;
  }

  async saveSession(session: ProjectSession): Promise<void> {
    await this.ensureLayout();
    session.updatedAt = new Date().toISOString();
    await writeFile(this.sessionPath, JSON.stringify(session, null, 2), "utf8");
  }

  async createSnapshot(
    session: ProjectSession,
    ir: DesignDocumentIR,
    options: { stage: TarsilaStage; summary: string; previews: string[] }
  ): Promise<SnapshotMeta> {
    const version = session.currentVersion + 1;
    const tag = `v${String(version).padStart(3, "0")}`;
    const snapDir = path.join(this.snapshotsDir, tag);
    await mkdir(snapDir, { recursive: true });

    const snapFigcraft = path.join(snapDir, "doc.figcraft");
    const snapIr = path.join(snapDir, "ir.json");
    const snapMetaPath = path.join(snapDir, "meta.json");

    if (existsSync(this.currentFigcraftPath)) {
      await copyFile(this.currentFigcraftPath, snapFigcraft);
    }

    const archivedPreviews: string[] = [];
    for (const previewPath of options.previews) {
      if (existsSync(previewPath)) {
        const dest = path.join(snapDir, path.basename(previewPath));
        await copyFile(previewPath, dest);
        archivedPreviews.push(dest);
      }
    }

    ir.version = version;
    await writeFile(snapIr, JSON.stringify(ir, null, 2), "utf8");

    const meta: SnapshotMeta = {
      version,
      stage: options.stage,
      summary: options.summary,
      createdAt: new Date().toISOString(),
      figcraftFile: snapFigcraft,
      irFile: snapIr,
      previews: archivedPreviews.length > 0 ? archivedPreviews : options.previews,
    };
    await writeFile(snapMetaPath, JSON.stringify(meta, null, 2), "utf8");

    session.snapshots.push(meta);
    session.currentVersion = version;
    session.stage = options.stage;
    if (ir.theme) {
      session.theme = ir.theme;
    }
    await this.saveSession(session);

    return meta;
  }

  getSnapshot(session: ProjectSession, version: number): SnapshotMeta | null {
    return session.snapshots.find((s) => s.version === version) ?? null;
  }

  async loadIRForVersion(
    session: ProjectSession,
    version: number
  ): Promise<DesignDocumentIR | null> {
    const snap = this.getSnapshot(session, version);
    if (!snap || !existsSync(snap.irFile)) return null;
    const raw = await readFile(snap.irFile, "utf8");
    return JSON.parse(raw) as DesignDocumentIR;
  }

  async loadLatestIR(session: ProjectSession): Promise<DesignDocumentIR | null> {
    if (session.currentVersion <= 0) return null;
    return this.loadIRForVersion(session, session.currentVersion);
  }

  /**
   * Non-destructive rollback: restores .figcraft, IR and previews from targetVersion
   * and records a new snapshot so previous history is never lost.
   */
  async rollbackToVersion(
    session: ProjectSession,
    targetVersion: number
  ): Promise<{ restoredMeta: SnapshotMeta; ir: DesignDocumentIR }> {
    const target = this.getSnapshot(session, targetVersion);
    if (!target) {
      throw new Error(`Snapshot v${targetVersion} nao encontrado.`);
    }
    const targetIr = await this.loadIRForVersion(session, targetVersion);
    if (!targetIr) {
      throw new Error(`IR do snapshot v${targetVersion} nao encontrado.`);
    }

    if (existsSync(target.figcraftFile)) {
      await copyFile(target.figcraftFile, this.currentFigcraftPath);
    }

    const restoredPreviews: string[] = [];
    for (const archived of target.previews) {
      if (existsSync(archived)) {
        const liveDest = path.join(this.previewsDir, path.basename(archived));
        await copyFile(archived, liveDest);
        restoredPreviews.push(liveDest);
      }
    }

    session.decisionLog.push({
      id: `DEC-${String(session.decisionLog.length + 1).padStart(2, "0")}`,
      lens: target.stage === "hi-fi" ? "UI" : "UX",
      summary: `Rollback restaurado a partir de v${targetVersion} (${target.stage})`,
      createdAt: new Date().toISOString(),
    });

    const restoredMeta = await this.createSnapshot(
      session,
      { ...targetIr },
      {
        stage: target.stage,
        summary: `Rollback para v${targetVersion}: ${target.summary}`,
        previews: restoredPreviews,
      }
    );

    return { restoredMeta, ir: targetIr };
  }
}
