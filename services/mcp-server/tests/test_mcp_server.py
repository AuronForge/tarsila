import json
import os
import subprocess
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path

from tarsila_mcp.server import TarsilaMcpServer


REPO_ROOT = Path(__file__).resolve().parents[3]


class TestTarsilaMcpServerPolyglotE2E(unittest.TestCase):
    def test_full_mcp_flow_against_live_gateway_and_figcraft(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            projects_dir = tmp_path / "projects"
            rag_db = tmp_path / "rag.db"
            port = 4397

            env = os.environ.copy()
            env["PORT"] = str(port)
            env["TARSILA_HUB_DIR"] = str(projects_dir)
            env["TARSILA_PROVIDER"] = "offline"

            gateway_proc = subprocess.Popen(
                ["node", str(REPO_ROOT / "apps" / "api-gateway" / "dist" / "server.js")],
                cwd=str(REPO_ROOT),
                env=env,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )

            try:
                api_url = f"http://127.0.0.1:{port}"
                # Wait for Node API Gateway health
                ready = False
                for _ in range(30):
                    try:
                        with urllib.request.urlopen(f"{api_url}/api/health", timeout=1) as resp:
                            if resp.status == 200:
                                ready = True
                                break
                    except Exception:
                        time.sleep(0.2)
                self.assertTrue(ready, "Tarsila API Gateway did not start in time")

                mcp = TarsilaMcpServer(api_base_url=api_url, rag_db_path=rag_db)

                # 1. MCP Handshake & tools/list
                init_res = mcp.handle_jsonrpc({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}})
                self.assertIsNotNone(init_res)
                self.assertEqual(init_res["result"]["serverInfo"]["name"], "tarsila-mcp-server")

                list_res = mcp.handle_jsonrpc({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}})
                tool_names = [t["name"] for t in list_res["result"]["tools"]]
                self.assertEqual(len(tool_names), 8)
                self.assertIn("create_prototype", tool_names)
                self.assertIn("export_handoff", tool_names)

                # 2. create_prototype -> creates project + User Flow + Wireframe in FigCraft
                create_res = mcp.handle_jsonrpc(
                    {
                        "jsonrpc": "2.0",
                        "id": 3,
                        "method": "tools/call",
                        "params": {
                            "name": "create_prototype",
                            "arguments": {
                                "projectName": "Agent Hub Portal",
                                "prompt": "Dashboard web para monitorar agentes de IA e pipelines do Hub AuronForge",
                            },
                        },
                    }
                )
                self.assertFalse(create_res["result"]["isError"])
                created = json.loads(create_res["result"]["content"][0]["text"])
                pid = created["projectId"]
                self.assertEqual(created["result"]["version"], 1)

                # 3. iterate_screen with Pin-to-Prompt targetRef
                pin_res = mcp.handle_jsonrpc(
                    {
                        "jsonrpc": "2.0",
                        "id": 4,
                        "method": "tools/call",
                        "params": {
                            "name": "iterate_screen",
                            "arguments": {
                                "projectId": pid,
                                "targetRef": "header_cta",
                                "prompt": "Destaca esse CTA em ouro",
                            },
                        },
                    }
                )
                self.assertFalse(pin_res["result"]["isError"])

                # 4. promote_hifi
                hifi_res = mcp.handle_jsonrpc(
                    {
                        "jsonrpc": "2.0",
                        "id": 5,
                        "method": "tools/call",
                        "params": {
                            "name": "promote_hifi",
                            "arguments": {"projectId": pid, "direction": "dark mode auronforge"},
                        },
                    }
                )
                self.assertFalse(hifi_res["result"]["isError"])

                # 5. critique_prototype + export_handoff
                crit_res = mcp.handle_jsonrpc(
                    {
                        "jsonrpc": "2.0",
                        "id": 6,
                        "method": "tools/call",
                        "params": {"name": "critique_prototype", "arguments": {"projectId": pid}},
                    }
                )
                self.assertFalse(crit_res["result"]["isError"])

                handoff_res = mcp.handle_jsonrpc(
                    {
                        "jsonrpc": "2.0",
                        "id": 7,
                        "method": "tools/call",
                        "params": {"name": "export_handoff", "arguments": {"projectId": pid}},
                    }
                )
                self.assertFalse(handoff_res["result"]["isError"])
                handoff = json.loads(handoff_res["result"]["content"][0]["text"])
                self.assertIn("HANDOFF.md", handoff["bundle"]["files"])
                self.assertIn("tokens.css", handoff["bundle"]["files"])

                # 6. search_design_knowledge (Python RAG)
                rag_res = mcp.handle_jsonrpc(
                    {
                        "jsonrpc": "2.0",
                        "id": 8,
                        "method": "tools/call",
                        "params": {
                            "name": "search_design_knowledge",
                            "arguments": {"query": "AuronForge paleta", "kind": "design-system"},
                        },
                    }
                )
                self.assertFalse(rag_res["result"]["isError"])
                rag_data = json.loads(rag_res["result"]["content"][0]["text"])
                self.assertGreaterEqual(rag_data["count"], 1)
            finally:
                gateway_proc.terminate()
                try:
                    gateway_proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    gateway_proc.kill()


if __name__ == "__main__":
    unittest.main()
