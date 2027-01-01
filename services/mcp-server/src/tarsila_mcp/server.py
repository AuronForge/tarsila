from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Allow importing sibling tarsila_rag when running directly from the monorepo
_RAG_SRC = Path(__file__).resolve().parents[3] / "rag-service" / "src"
if _RAG_SRC.exists() and str(_RAG_SRC) not in sys.path:
    sys.path.insert(0, str(_RAG_SRC))

from tarsila_rag.store import DesignRagStore  # noqa: E402


TOOLS_SCHEMA: list[dict[str, Any]] = [
    {
        "name": "list_projects",
        "description": "List all Tarsila prototyping projects in the AuronForge Hub (shared with Web App and CLI).",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "create_prototype",
        "description": "Create a project (or reuse projectId) and generate User Flow + initial Wireframes from a prompt or PRD.",
        "inputSchema": {
            "type": "object",
            "required": ["projectName", "prompt"],
            "properties": {
                "projectName": {"type": "string", "description": "Human name of the project"},
                "prompt": {"type": "string", "description": "Idea, feature brief, or full PRD"},
            },
        },
    },
    {
        "name": "iterate_screen",
        "description": "Iterate on an existing project prototype via chat instruction or surgical Pin-to-Prompt targeting a specific node ref.",
        "inputSchema": {
            "type": "object",
            "required": ["projectId", "prompt"],
            "properties": {
                "projectId": {"type": "string"},
                "prompt": {"type": "string"},
                "targetRef": {
                    "type": "string",
                    "description": "Optional NodeIR.ref for surgical Pin-to-Prompt edit",
                },
            },
        },
    },
    {
        "name": "promote_hifi",
        "description": "Elevate an existing wireframe prototype to High-Fidelity ([UI]) with an optional visual direction.",
        "inputSchema": {
            "type": "object",
            "required": ["projectId"],
            "properties": {
                "projectId": {"type": "string"},
                "direction": {
                    "type": "string",
                    "description": "Optional style direction, e.g. 'dark mode fintech esmeralda'",
                },
            },
        },
    },
    {
        "name": "manage_design_system",
        "description": "List presets, create a Design System board first (mode='create'), or import CSS/JSON tokens (mode='import').",
        "inputSchema": {
            "type": "object",
            "required": ["mode"],
            "properties": {
                "mode": {"type": "string", "enum": ["list_presets", "create", "import"]},
                "projectId": {"type": "string"},
                "presetId": {"type": "string"},
                "direction": {"type": "string"},
                "format": {"type": "string", "enum": ["css", "json"]},
                "content": {"type": "string"},
                "name": {"type": "string"},
            },
        },
    },
    {
        "name": "critique_prototype",
        "description": "Run a 4-axis Design Critique (WCAG contrast, missing states, UX heuristics, DS consistency) and optionally apply a 1-click fix.",
        "inputSchema": {
            "type": "object",
            "required": ["projectId"],
            "properties": {
                "projectId": {"type": "string"},
                "applyIssueId": {
                    "type": "string",
                    "description": "Optional issue ID (e.g. CRIT-01) to apply its 1-click fix immediately",
                },
            },
        },
    },
    {
        "name": "export_handoff",
        "description": "Build a complete developer Handoff bundle (.figcraft, .fig, previews, tokens.css, tokens.json, design-ir.json, HANDOFF.md).",
        "inputSchema": {
            "type": "object",
            "required": ["projectId"],
            "properties": {"projectId": {"type": "string"}},
        },
    },
    {
        "name": "search_design_knowledge",
        "description": "Query the Tarsila Python RAG knowledge base for AuronForge Design System tokens, Nielsen UX heuristics, and WCAG rules.",
        "inputSchema": {
            "type": "object",
            "required": ["query"],
            "properties": {
                "query": {"type": "string"},
                "kind": {
                    "type": "string",
                    "enum": ["design-system", "component", "ux-heuristic", "wcag", "project-memory"],
                },
                "limit": {"type": "integer", "default": 5},
            },
        },
    },
]


class TarsilaMcpServer:
    def __init__(
        self,
        api_base_url: str,
        rag_db_path: str | Path,
        heimdall_token: str | None = None,
    ) -> None:
        self.api_base_url = api_base_url.rstrip("/")
        self.heimdall_token = heimdall_token or os.environ.get("TARSILA_HEIMDALL_TOKEN")
        self.rag = DesignRagStore(rag_db_path)
        self.rag.seed_builtin_knowledge()

    def _log(self, level: str, event: str, **fields: Any) -> None:
        if os.environ.get("TARSILA_LOG_SILENT") == "1":
            return
        record = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": level,
            "service": "tarsila-mcp-server",
            "event": event,
            **fields,
        }
        sys.stderr.write(json.dumps(record, ensure_ascii=False) + "\n")
        sys.stderr.flush()

    def _http(self, method: str, endpoint: str, body: dict[str, Any] | None = None) -> Any:
        url = f"{self.api_base_url}{endpoint}"
        data = json.dumps(body).encode("utf-8") if body is not None else None
        headers: dict[str, str] = {"X-Request-Id": str(uuid.uuid4())}
        if data is not None:
            headers["Content-Type"] = "application/json"
        if self.heimdall_token:
            headers["Authorization"] = f"Bearer {self.heimdall_token}"

        last_err: Exception | None = None
        for attempt in range(1, 4):
            req = urllib.request.Request(url, data=data, method=method, headers=headers)
            try:
                with urllib.request.urlopen(req, timeout=45) as resp:
                    return json.loads(resp.read().decode("utf-8"))
            except urllib.error.HTTPError as exc:
                detail = exc.read().decode("utf-8", errors="replace")
                if exc.code >= 500 and attempt < 3:
                    time.sleep(0.2 * attempt)
                    last_err = RuntimeError(f"Tarsila API {method} {endpoint} failed ({exc.code}): {detail}")
                    continue
                raise RuntimeError(f"Tarsila API {method} {endpoint} failed ({exc.code}): {detail}") from exc
            except Exception as exc:
                last_err = exc
                if attempt < 3:
                    time.sleep(0.2 * attempt)
                    continue
                raise
        raise last_err or RuntimeError("Unexpected HTTP retry failure")

    def call_tool(self, name: str, args: dict[str, Any]) -> Any:
        if name == "list_projects":
            return self._http("GET", "/api/projects")

        if name == "create_prototype":
            created = self._http("POST", "/api/projects", {"name": args["projectName"]})
            project_id = created["id"]
            chat = self._http("POST", f"/api/projects/{project_id}/chat", {"prompt": args["prompt"]})
            return {"projectId": project_id, **chat}

        if name == "iterate_screen":
            pid = args["projectId"]
            if args.get("targetRef"):
                return self._http(
                    "POST",
                    f"/api/projects/{pid}/pin",
                    {"targetRef": args["targetRef"], "nx": 0.5, "ny": 0.5, "prompt": args["prompt"]},
                )
            return self._http("POST", f"/api/projects/{pid}/chat", {"prompt": args["prompt"]})

        if name == "promote_hifi":
            pid = args["projectId"]
            return self._http("POST", f"/api/projects/{pid}/hifi", {"direction": args.get("direction")})

        if name == "manage_design_system":
            mode = args["mode"]
            if mode == "list_presets":
                return self._http("GET", "/api/presets")
            pid = args.get("projectId")
            if not pid:
                raise ValueError("projectId is required for mode='create' or 'import'")
            if mode == "create":
                return self._http(
                    "POST",
                    f"/api/projects/{pid}/design-system/create",
                    {"direction": args.get("direction"), "presetId": args.get("presetId")},
                )
            if mode == "import":
                return self._http(
                    "POST",
                    f"/api/projects/{pid}/design-system/import",
                    {
                        "format": args.get("format", "css"),
                        "content": args.get("content", ""),
                        "name": args.get("name"),
                    },
                )
            raise ValueError(f"Unsupported mode: {mode}")

        if name == "critique_prototype":
            pid = args["projectId"]
            if args.get("applyIssueId"):
                return self._http(
                    "POST",
                    f"/api/projects/{pid}/critique/fix",
                    {"issueId": args["applyIssueId"]},
                )
            return self._http("POST", f"/api/projects/{pid}/critique", {})

        if name == "export_handoff":
            pid = args["projectId"]
            return self._http("POST", f"/api/projects/{pid}/handoff", {})

        if name == "search_design_knowledge":
            results = self.rag.search(
                query=args["query"],
                kind=args.get("kind"),
                limit=int(args.get("limit", 5)),
            )
            return {"query": args["query"], "count": len(results), "results": results}

        raise ValueError(f"Unknown tool: {name}")

    def handle_jsonrpc(self, msg: dict[str, Any]) -> dict[str, Any] | None:
        method = msg.get("method")
        req_id = msg.get("id")
        params = msg.get("params") or {}

        if method == "notifications/initialized":
            return None

        if method == "initialize":
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "tarsila-mcp-server", "version": "0.1.0"},
                },
            }

        if method == "tools/list":
            return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS_SCHEMA}}

        if method == "tools/call":
            tool_name = params.get("name", "")
            tool_args = params.get("arguments") or {}
            started = time.perf_counter()
            try:
                result = self.call_tool(tool_name, tool_args)
                self._log(
                    "info",
                    "mcp_tool_call",
                    tool=tool_name,
                    ok=True,
                    duration_ms=round((time.perf_counter() - started) * 1000, 2),
                )
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [
                            {"type": "text", "text": json.dumps(result, ensure_ascii=False, indent=2)}
                        ],
                        "isError": False,
                    },
                }
            except Exception as exc:
                self._log(
                    "error",
                    "mcp_tool_error",
                    tool=tool_name,
                    error=str(exc),
                    duration_ms=round((time.perf_counter() - started) * 1000, 2),
                )
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [{"type": "text", "text": str(exc)}],
                        "isError": True,
                    },
                }

        if req_id is not None:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32601, "message": f"Method not found: {method}"},
            }
        return None

    def serve_stdio(self) -> None:
        for raw_line in sys.stdin:
            line = raw_line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
            except json.JSONDecodeError:
                continue
            response = self.handle_jsonrpc(msg)
            if response is not None:
                sys.stdout.write(json.dumps(response, ensure_ascii=False) + "\n")
                sys.stdout.flush()


def main() -> None:
    api_url = os.environ.get("TARSILA_API_URL", "http://127.0.0.1:4307")
    rag_db = os.environ.get("TARSILA_RAG_DB", ".tarsila-hub/tarsila_rag.db")
    server = TarsilaMcpServer(api_base_url=api_url, rag_db_path=rag_db)
    server.serve_stdio()


if __name__ == "__main__":
    main()
