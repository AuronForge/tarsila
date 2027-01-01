from __future__ import annotations

import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlparse

from .store import DesignRagStore, RagDocument


def create_server(db_path: str, host: str = "127.0.0.1", port: int = 4320) -> HTTPServer:
    store = DesignRagStore(db_path)
    store.seed_builtin_knowledge()

    class RagHandler(BaseHTTPRequestHandler):
        def _send_json(self, status: int, payload: object) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path == "/health":
                self._send_json(200, {"ok": True, "service": "tarsila-rag-service"})
                return
            if parsed.path == "/search":
                qs = parse_qs(parsed.query)
                query = qs.get("q", [""])[0]
                kind = qs.get("kind", [None])[0]
                limit = int(qs.get("limit", ["5"])[0])
                results = store.search(query, kind=kind, limit=limit)
                self._send_json(200, {"query": query, "count": len(results), "results": results})
                return
            self._send_json(404, {"error": "Not found"})

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path == "/index":
                length = int(self.headers.get("Content-Length", "0"))
                raw = self.rfile.read(length).decode("utf-8")
                data = json.loads(raw)
                doc = RagDocument(
                    doc_id=data["doc_id"],
                    kind=data.get("kind", "design-system"),
                    title=data["title"],
                    content=data["content"],
                    tags=data.get("tags", []),
                    metadata=data.get("metadata", {}),
                )
                store.index_document(doc)
                self._send_json(201, {"ok": True, "doc_id": doc.doc_id})
                return
            self._send_json(404, {"error": "Not found"})

        def log_message(self, format: str, *args: object) -> None:
            return

    return HTTPServer((host, port), RagHandler)


if __name__ == "__main__":
    db = os.environ.get("TARSILA_RAG_DB", ".tarsila-hub/tarsila_rag.db")
    port = int(os.environ.get("TARSILA_RAG_PORT", "4320"))
    srv = create_server(db, port=port)
    print(f"Tarsila Design RAG Service rodando em http://127.0.0.1:{port}")
    srv.serve_forever()
