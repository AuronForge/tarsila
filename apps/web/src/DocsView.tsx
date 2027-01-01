import React, { useEffect, useState } from "react";
import { tarsilaApi, type DocCatalogEntry, type DocContentPayload } from "./api";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInline(text: string): string {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
}

function markdownToHtml(md: string): string {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let inList = false;
  let inTable = false;

  const closeList = () => {
    if (inList) {
      out.push("</ul>");
      inList = false;
    }
  };
  const closeTable = () => {
    if (inTable) {
      out.push("</tbody></table>");
      inTable = false;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.trim().startsWith("```")) {
      closeList();
      closeTable();
      if (!inCode) {
        inCode = true;
        codeLines = [];
      } else {
        out.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        inCode = false;
      }
      continue;
    }

    if (inCode) {
      codeLines.push(line);
      continue;
    }

    // Skip raw HTML center header blocks in README
    if (/^\s*<\/?(p|img|h3)\b/i.test(line)) {
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      closeTable();
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      closeList();
      closeTable();
      out.push("<hr />");
      continue;
    }

    // Markdown table
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      closeList();
      const cells = trimmed
        .slice(1, -1)
        .split("|")
        .map((c) => c.trim());
      if (cells.every((c) => /^:?-+:?$/.test(c))) {
        continue;
      }
      if (!inTable) {
        inTable = true;
        out.push(
          `<table><thead><tr>${cells.map((c) => `<th>${renderInline(c)}</th>`).join("")}</tr></thead><tbody>`
        );
      } else {
        out.push(`<tr>${cells.map((c) => `<td>${renderInline(c)}</td>`).join("")}</tr>`);
      }
      continue;
    }
    closeTable();

    const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      closeList();
      const lvl = heading[1].length;
      out.push(`<h${lvl}>${renderInline(heading[2])}</h${lvl}>`);
      continue;
    }

    if (trimmed.startsWith("> ")) {
      closeList();
      out.push(`<blockquote>${renderInline(trimmed.slice(2))}</blockquote>`);
      continue;
    }

    if (/^[-*]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      if (!inList) {
        out.push("<ul>");
        inList = true;
      }
      const itemText = trimmed.replace(/^([-*]|\d+\.)\s+/, "");
      out.push(`<li>${renderInline(itemText)}</li>`);
      continue;
    }

    closeList();
    out.push(`<p>${renderInline(trimmed)}</p>`);
  }

  closeList();
  closeTable();
  if (inCode) {
    out.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
  }

  return out.join("\n");
}

export function DocsView() {
  const [docs, setDocs] = useState<DocCatalogEntry[]>([]);
  const [activeId, setActiveId] = useState<string>("overview");
  const [doc, setDoc] = useState<DocContentPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    tarsilaApi
      .listDocs()
      .then((res) => {
        setDocs(res.docs);
        if (res.docs.length > 0) setActiveId(res.docs[0].id);
      })
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    if (!activeId) return;
    setLoading(true);
    setError("");
    tarsilaApi
      .getDoc(activeId)
      .then((payload) => setDoc(payload))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [activeId]);

  const categories = Array.from(new Set(docs.map((d) => d.category)));

  return (
    <div className="docs-layout">
      <aside className="docs-sidebar">
        <div className="panel-header">
          <h2>Central de Documentação</h2>
        </div>
        <div className="docs-nav">
          {categories.map((cat) => (
            <div key={cat} className="docs-group">
              <div className="docs-group-title">{cat}</div>
              {docs
                .filter((d) => d.category === cat)
                .map((item) => (
                  <button
                    key={item.id}
                    className={`docs-nav-btn ${item.id === activeId ? "active" : ""}`}
                    onClick={() => setActiveId(item.id)}
                  >
                    <span>{item.title}</span>
                    <small>{item.file}</small>
                  </button>
                ))}
            </div>
          ))}
        </div>
      </aside>

      <main className="docs-content">
        {error && <div className="status-banner">✕ {error}</div>}
        {loading && <div className="docs-article">Carregando documento...</div>}
        {!loading && doc && (
          <article className="docs-article">
            <div className="docs-meta">
              <span className="pill">{doc.category}</span>
              <span className="pill pill-gold">{doc.file}</span>
            </div>
            {doc.id === "license" ? (
              <pre>
                <code>{doc.content}</code>
              </pre>
            ) : (
              <div
                className="markdown-body"
                dangerouslySetInnerHTML={{ __html: markdownToHtml(doc.content) }}
              />
            )}
          </article>
        )}
      </main>
    </div>
  );
}
