"""Lösungen im Arbeitsblatt bleiben verborgen – auch mit einer eigenen Vorlage ohne „Lösung“."""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

GEN = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(GEN / "tools"))

import make_worksheet as mw  # noqa: E402
from odf.namespaces import STYLENS, TEXTNS  # noqa: E402
from odf.opendocument import OpenDocumentText  # noqa: E402


class SolutionStyles(unittest.TestCase):
    def test_fehlende_loesungsvorlage_wird_ausgeblendet_angelegt(self):
        doc = OpenDocumentText()  # Vorlage ohne „Lösung“ und „LösungQuelltext“
        styles = mw.resolve_styles(doc, {})
        found = {}
        for st in doc.styles.childNodes:
            if getattr(st, "qname", None) == (STYLENS, "style"):
                found[str(st.getAttribute("name"))] = st
        for key in ("solution_text", "solution_code"):
            st = found[styles[key]]
            props = [c for c in st.childNodes if getattr(c, "qname", ("", ""))[1] == "text-properties"]
            self.assertTrue(props, key)
            self.assertEqual(props[0].getAttrNS(TEXTNS, "display"), "none", key)


if __name__ == "__main__":
    unittest.main()
