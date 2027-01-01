from __future__ import annotations

import json
import sqlite3
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass
class RagDocument:
    doc_id: str
    kind: str  # "design-system" | "component" | "ux-heuristic" | "wcag" | "project-memory"
    title: str
    content: str
    tags: list[str]
    metadata: dict[str, Any]


BUILTIN_KNOWLEDGE: list[RagDocument] = [
    RagDocument(
        doc_id="af-ds-core",
        kind="design-system",
        title="AuronForge Core Design System",
        content=(
            "Paleta oficial AuronForge: Carvao #101419, Surface #171E26, Elevated #202C3B, "
            "Border #344152, Paper #F5F6F8, Sky Cyan #71D1F6, Electric Cyan #00A6E2, "
            "Action Blue #006B95, Petrol #0F4C68, AuronForge Gold #FFC400 como nucleo focal. "
            "Tipografia Inter e JetBrains Mono. Grid blueprint 44px."
        ),
        tags=["auronforge", "tokens", "dark-mode", "colors"],
        metadata={"family": "AuronForge"},
    ),
    RagDocument(
        doc_id="ux-nielsen-visibility",
        kind="ux-heuristic",
        title="Heuristica de Nielsen #1 — Visibilidade do Status do Sistema",
        content=(
            "Toda tela com carregamento assincrono precisa exibir estado loading (skeleton ou spinner), "
            "feedback de sucesso apos mutacoes e mensagens de erro claras com acao de recuperacao (Tentar Novamente)."
        ),
        tags=["nielsen", "loading", "error", "feedback", "states"],
        metadata={"heuristic": 1},
    ),
    RagDocument(
        doc_id="ux-empty-state",
        kind="ux-heuristic",
        title="Padrao UX — Empty State Acionavel",
        content=(
            "Listas, tabelas e dashboards vazios nunca devem ficar em branco. "
            "Sempre incluir titulo claro, explicacao curta e um CTA primario convidando a criar o primeiro item."
        ),
        tags=["empty-state", "onboarding", "cta", "ux"],
        metadata={"category": "missing-state"},
    ),
    RagDocument(
        doc_id="wcag-contrast-aa",
        kind="wcag",
        title="WCAG 2.1 AA — Contraste Minimo de Texto e Componentes",
        content=(
            "Texto normal exige razao de contraste minima de 4.5:1. Texto grande (>=18pt ou 14pt bold) "
            "e componentes de interface exigem minimo de 3:1. Em fundos escuros #101419 use #F5F6F8, #71D1F6 ou #FFC400."
        ),
        tags=["wcag", "accessibility", "contrast", "aa", "ui"],
        metadata={"standard": "WCAG 2.1 AA"},
    ),
    RagDocument(
        doc_id="wcag-touch-target",
        kind="wcag",
        title="WCAG / Mobile UX — Alvo de Toque Minimo",
        content=(
            "Botoes e elementos interativos em interfaces mobile devem ter area minima de 44x44px "
            "com espacamento minimo de 8px entre acoes adjacentes para evitar toques acidentais."
        ),
        tags=["wcag", "mobile", "touch", "buttons"],
        metadata={"minSizePx": 44},
    ),
]


class DesignRagStore:
    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path))
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        conn = self._connect()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS documents (
                    doc_id TEXT PRIMARY KEY,
                    kind TEXT NOT NULL,
                    title TEXT NOT NULL,
                    content TEXT NOT NULL,
                    tags_json TEXT NOT NULL,
                    metadata_json TEXT NOT NULL
                );
                CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(
                    doc_id UNINDEXED,
                    kind UNINDEXED,
                    title,
                    content,
                    tags
                );
                """
            )
            conn.commit()
        finally:
            conn.close()

    def index_document(self, doc: RagDocument) -> None:
        conn = self._connect()
        try:
            conn.execute(
                """
                INSERT INTO documents (doc_id, kind, title, content, tags_json, metadata_json)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(doc_id) DO UPDATE SET
                    kind = excluded.kind,
                    title = excluded.title,
                    content = excluded.content,
                    tags_json = excluded.tags_json,
                    metadata_json = excluded.metadata_json
                """,
                (
                    doc.doc_id,
                    doc.kind,
                    doc.title,
                    doc.content,
                    json.dumps(doc.tags),
                    json.dumps(doc.metadata),
                ),
            )
            conn.execute("DELETE FROM documents_fts WHERE doc_id = ?", (doc.doc_id,))
            conn.execute(
                "INSERT INTO documents_fts (doc_id, kind, title, content, tags) VALUES (?, ?, ?, ?, ?)",
                (doc.doc_id, doc.kind, doc.title, doc.content, " ".join(doc.tags)),
            )
            conn.commit()
        finally:
            conn.close()

    def seed_builtin_knowledge(self) -> int:
        for doc in BUILTIN_KNOWLEDGE:
            self.index_document(doc)
        return len(BUILTIN_KNOWLEDGE)

    def search(self, query: str, kind: str | None = None, limit: int = 5) -> list[dict[str, Any]]:
        tokens = [t.strip().strip('"') for t in query.split() if len(t.strip()) >= 2]
        if not tokens:
            return []
        fts_query = " OR ".join(f'"{t}"*' for t in tokens)

        conn = self._connect()
        try:
            if kind:
                rows = conn.execute(
                    """
                    SELECT d.doc_id, d.kind, d.title, d.content, d.tags_json, d.metadata_json,
                           bm25(documents_fts) AS rank
                    FROM documents_fts
                    JOIN documents d ON d.doc_id = documents_fts.doc_id
                    WHERE documents_fts MATCH ? AND d.kind = ?
                    ORDER BY rank
                    LIMIT ?
                    """,
                    (fts_query, kind, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT d.doc_id, d.kind, d.title, d.content, d.tags_json, d.metadata_json,
                           bm25(documents_fts) AS rank
                    FROM documents_fts
                    JOIN documents d ON d.doc_id = documents_fts.doc_id
                    WHERE documents_fts MATCH ?
                    ORDER BY rank
                    LIMIT ?
                    """,
                    (fts_query, limit),
                ).fetchall()

            return [
                {
                    "doc_id": r["doc_id"],
                    "kind": r["kind"],
                    "title": r["title"],
                    "content": r["content"],
                    "tags": json.loads(r["tags_json"]),
                    "metadata": json.loads(r["metadata_json"]),
                }
                for r in rows
            ]
        finally:
            conn.close()
