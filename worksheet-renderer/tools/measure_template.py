#!/usr/bin/env python3
"""Maße einer Vorlage, gemessen am gedruckten Probeblatt (für die Seitenrechnung der App).

Die Vorlage selbst nennt nur Mindestmaße – die Kopfzeile wächst in LibreOffice mit ihrem
Inhalt. Darum wird ein Probeblatt mit der Vorlage gedruckt und im PDF abgelesen:

- ``bodyTopCm`` / ``bodyBottomCm``: wo auf einer Seite der Text beginnt bzw. spätestens endet
  (ab der oberen Blattkante, Oberkante der ersten bzw. Unterkante der letzten Zeile),
- ``lineCm``: Abstand zweier einzeiliger Textbausteine (Zeile + Absatzabstand),
- ``blocks``: Höhe je Bausteinart (Überschrift Ebene 1–3, Text) samt Abstand bis zum nächsten,
- ``pages``: Seiten des Probeblatts, ``linesPerPage``: einzeilige Textbausteine auf Seite 2.

    python3 tools/measure_template.py blatt.pdf      # misst ein bereits gedrucktes Probeblatt
"""

from __future__ import annotations

import io
import sys
from typing import Any

CM_PER_PT = 2.54 / 72
FILL = 120  # einzeilige Textbausteine – reicht für zwei volle Seiten


def probe_spec() -> dict[str, Any]:
    """Probeblatt: Überschriften und Text mit Marken, dann viele einzeilige Textbausteine."""
    content: list[dict[str, Any]] = [
        {"type": "section", "title": "LMS"},
        {"type": "text", "text": "LMA"},
        {"type": "task", "title": "LMT"},
        {"type": "text", "text": "LMB"},
        {"type": "subtask", "title": "LMU"},
        {"type": "text", "text": "LMC"},
    ]
    content += [{"type": "text", "text": f"LMZ{i:03d}"} for i in range(FILL)]
    return {"title": "", "content": content}


def _words(pdf_bytes: bytes) -> tuple[list[list[dict[str, Any]]], float]:
    import pdfplumber

    pages = []
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        height = float(pdf.pages[0].height)
        for page in pdf.pages:
            pages.append([w for w in page.extract_words() if str(w["text"]).startswith("LM")])
    return pages, height


def _cm(pt: float) -> float:
    return round(pt * CM_PER_PT, 3)


def measure_pdf(pdf_bytes: bytes) -> dict[str, Any]:
    pages, height_pt = _words(pdf_bytes)
    if not pages or not pages[0]:
        raise ValueError("Probeblatt ohne Marken")
    first = pages[0]
    by = {}
    for w in first:
        key = "".join(ch for ch in w["text"] if ch.isalpha())
        by.setdefault(w["text"] if key == "LMZ" else key, w)
    for k in ("LMS", "LMA", "LMT", "LMB", "LMU", "LMC"):
        if k not in by:
            raise ValueError(f"Marke {k} fehlt im Probeblatt")
    # Zeilen der Füllbausteine (je Seite), oben → unten.
    fill = [[w for w in p if str(w["text"]).startswith("LMZ")] for p in pages]
    full = next((p for p in fill[1:] if len(p) > 3), None) or fill[0]
    pitches = [b["top"] - a["top"] for a, b in zip(full, full[1:])]
    pitch = sorted(pitches)[len(pitches) // 2] if pitches else 0
    glyph = sorted(w["bottom"] - w["top"] for w in full)[len(full) // 2] if full else 0
    # Oberkante der Zeile: Glyphenkasten liegt mittig in der Zeile (ohne Absatzabstand nur geschätzt) –
    # gleiche Annahme oben und unten, darum heben sich Fehler bei der Satzhöhe weitgehend auf.
    lead = max(0.0, (pitch - glyph) / 2) if pitch else 0
    # Beginn des Textes: erste Zeile einer Folgeseite (ein Textbaustein, ohne Abstand einer Überschrift).
    later = next((p for p in fill[1:] if p), None)
    top_pt = (later[0]["top"] if later else min(w["top"] for w in first)) - lead
    # Unterkante: tiefste Zeile auf einer vollen Seite (nicht der letzten).
    bottoms = [max(w["bottom"] for w in p) for p in fill[:-1] if p] or [max(w["bottom"] for w in first)]
    bottom_pt = max(bottoms) + lead
    step = lambda a, b: _cm(by[b]["top"] - by[a]["top"])  # noqa: E731
    return {
        "bodyTopCm": _cm(top_pt),
        "bodyBottomCm": _cm(bottom_pt),
        "pageHeightCm": _cm(height_pt),
        "lineCm": _cm(pitch),
        "glyphCm": _cm(glyph),
        "blocks": {"h1": step("LMS", "LMA"), "h2": step("LMT", "LMB"), "h3": step("LMU", "LMC"),
                   "text": _cm(pitch), "textBeforeH2": step("LMA", "LMT"), "textBeforeH3": step("LMB", "LMU")},
        # Überschrift Ebene 1 ganz oben: so viel tiefer als ein Textbaustein (Abstand davor).
        "h1AboveCm": _cm(by["LMS"]["top"] - lead - top_pt),
        "pages": len(pages),
        "linesPerPage": len(full),
    }


if __name__ == "__main__":
    import json

    print(json.dumps(measure_pdf(open(sys.argv[1], "rb").read()), indent=2))
