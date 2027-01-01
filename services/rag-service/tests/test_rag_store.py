import tempfile
import unittest
from pathlib import Path

from tarsila_rag.store import DesignRagStore, RagDocument


class TestDesignRagStore(unittest.TestCase):
    def test_seed_index_and_search(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            store = DesignRagStore(Path(tmp) / "rag.db")
            seeded = store.seed_builtin_knowledge()
            self.assertGreaterEqual(seeded, 5)

            wcag_hits = store.search("contraste WCAG", kind="wcag")
            self.assertGreaterEqual(len(wcag_hits), 1)
            self.assertEqual(wcag_hits[0]["doc_id"], "wcag-contrast-aa")

            store.index_document(
                RagDocument(
                    doc_id="ds-client-fintech",
                    kind="design-system",
                    title="Fintech Client Tokens",
                    content="Primary emerald #10B981, canvas #0D1117, button radius 10px.",
                    tags=["fintech", "emerald", "tokens"],
                    metadata={"accentPrimary": "#10B981"},
                )
            )
            ds_hits = store.search("fintech emerald", kind="design-system")
            self.assertEqual(ds_hits[0]["doc_id"], "ds-client-fintech")


if __name__ == "__main__":
    unittest.main()
