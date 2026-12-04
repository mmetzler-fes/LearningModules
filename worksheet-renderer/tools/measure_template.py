#!/usr/bin/env python3
"""Maße einer Vorlage, gemessen am gedruckten Probeblatt (für die Seitenrechnung der App).

Die Vorlage selbst nennt nur Mindestmaße – die Kopfzeile wächst in LibreOffice mit ihrem
Inhalt, und der Renderer legt eigene Formate darüber. Darum wird ein Probeblatt mit der
Vorlage gedruckt und im PDF abgelesen. Bezugslinie aller Lagen ist die Oberkante der Zeile
(Schriftgröße, mittig in der Zeilenhöhe) – so wie der Browser eine Zeile setzt.

- ``bodyTopCm`` / ``bodyBottomCm``: Beginn des Textes (oberste Textzeile einer Folgeseite) und
  Unterkante der tiefsten Zeile, ab der oberen Blattkante,
- ``styles``: je Art (``text``, ``h1``–``h3``) Schriftgröße (``pt``), fett (``bold``), Zeilenhöhe
  (``lineCm``, Abstand zweier Zeilen im selben Absatz), Abstand oben auf einer Seite (``aboveCm``)
  und Abstand nach unten bis zur nächsten Textzeile (``belowCm``),
- ``textLeftCm`` / ``textWidthCm``: linker Rand und Breite des Textes (Zeilenumbrüche wie im Druck),
- ``pageWidthCm`` / ``pageHeightCm``: Blattgröße; ``rotated`` (vom Renderer-Dienst): dieselben Maße für
  Seiten eines Bereichs im anderen Format (``orientation``),
- ``lineCm`` / ``blocks``: Abstände wie im Fluss (Kontrolle), ``linesPerPage``, ``pages``.

    python3 tools/measure_template.py blatt.pdf      # misst ein bereits gedrucktes Probeblatt
"""

from __future__ import annotations

import io
import sys
from typing import Any

CM_PER_PT = 2.54 / 72
FILL = 120  # einzeilige Textbausteine – reicht für zwei volle Seiten
LONG = " ".join(["LMW"] * 70)  # Absatz über mehrere Zeilen
# Satzbreite: Wörter verschiedener Länge (Schritt ein „i“) – das rechte Ende der längsten Zeile liegt
# auf wenige Punkt genau am rechten Rand des Textes.
WIDE = " ".join(f"LMV{'i' * (k % 11)}" for k in range(260))

HEADS = {"h1": "section", "h2": "task", "h3": "subtask"}


def probe_spec() -> dict[str, Any]:
    """Probeblatt: Überschriften (ein- und mehrzeilig, auch oben auf einer Seite), Text, Füllzeilen."""
    c: list[dict[str, Any]] = [
        {"type": "section", "title": "LMS"}, {"type": "text", "text": "LMA"},
        {"type": "task", "title": "LMT"}, {"type": "text", "text": "LMB"},
        {"type": "subtask", "title": "LMU"}, {"type": "text", "text": "LMC"},
        # Schreibfeld zwischen Text und zwischen Überschriften: Abstand, den der Druck darum lässt
        # (vor den langen Absätzen – so bleibt es auch auf einer Querseite auf Seite 1).
        {"type": "text", "text": "LMK1"}, {"type": "karo", "lines": 2}, {"type": "text", "text": "LMK2"},
        {"type": "subtask", "title": "LMKH1"}, {"type": "karo", "lines": 2}, {"type": "subtask", "title": "LMKH2"},
        {"type": "text", "text": LONG}, {"type": "text", "text": WIDE},
    ]
    c += [{"type": "text", "text": f"LMZ{i:03d}"} for i in range(FILL)]
    # Text gleich nach einem manuellen Seitenumbruch (der Druck setzt dort einen leeren Absatz).
    c += [{"type": "pagebreak"}, {"type": "text", "text": "LMP"}]
    # Jede Überschrift einmal oben auf einer Seite, zweizeilig (Zeilenhöhe der Überschrift).
    for key, typ in HEADS.items():
        words = " ".join([f"LMQ{key}"] * 30)
        c += [{"type": "pagebreak"}, {"type": typ, "title": words}, {"type": "text", "text": f"LMR{key}"}]
    return {"title": "", "content": c}


def _cm(pt: float) -> float:
    return round(pt * CM_PER_PT, 3)


def _median(xs: list[float]) -> float:
    xs = sorted(xs)
    return xs[len(xs) // 2] if xs else 0.0


def measure_pdf(pdf_bytes: bytes) -> dict[str, Any]:
    import pdfplumber

    pages: list[list[dict[str, Any]]] = []
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        height_pt = float(pdf.pages[0].height)
        width_pt = float(pdf.pages[0].width)
        for page in pdf.pages:
            pages.append([w for w in page.extract_words(extra_attrs=["size", "fontname"]) if str(w["text"]).startswith("LM")])
    if not pages or not pages[0]:
        raise ValueError("Probeblatt ohne Marken")

    def find(prefix: str) -> list[tuple[int, dict[str, Any]]]:
        return [(i, w) for i, p in enumerate(pages) for w in p if str(w["text"]).startswith(prefix)]

    def one(prefix: str) -> dict[str, Any]:
        hit = find(prefix)
        if not hit:
            raise ValueError(f"Marke {prefix} fehlt im Probeblatt")
        return hit[0][1]

    def line_tops(prefix: str) -> list[float]:
        return sorted({round(w["top"], 1) for _, w in find(prefix)})

    def pitch(prefix: str) -> float:
        tops = line_tops(prefix)
        return _median([b - a for a, b in zip(tops, tops[1:])])

    # Text: Zeilenhöhe im Absatz, Schritt von Baustein zu Baustein (Füllzeilen).
    text_line = pitch("LMW")
    text_size = float(one("LMW")["size"])
    lead = lambda line, size: max(0.0, (line - size) / 2)  # noqa: E731 – Zeile über der Schrift
    text_lead = lead(text_line, text_size)
    fill = [[w for w in p if str(w["text"]).startswith("LMZ")] for p in pages]
    full = next((p for p in fill[1:] if len(p) > 3), None) or fill[0]
    step = _median([b["top"] - a["top"] for a, b in zip(full, full[1:])])
    # Textbeginn: eine Folgeseite, die mit einer Füllzeile beginnt (quer passt weniger auf Seite 1 – dort
    # steht oben auf Seite 2 noch der Rest der Probe).
    later = next((f for f, p in zip(fill[1:], pages[1:]) if f and min(w["top"] for w in p) >= f[0]["top"] - 0.5), None) \
        or next((p for p in fill[1:] if p), None)
    top_pt = (later[0]["top"] if later else pages[0][0]["top"]) - text_lead
    bottoms = [max(w["bottom"] for w in p) for p in fill[:-1] if p] or [max(w["bottom"] for w in pages[0])]
    bottom_pt = max(bottoms) + text_lead

    # Nach einem manuellen Seitenumbruch beginnt der Text um so viel tiefer.
    after_break = max(0.0, (one("LMP")["top"] - text_lead) - top_pt)
    styles: dict[str, Any] = {"text": {"pt": text_size, "bold": "Bold" in str(one("LMW")["fontname"]),
                                       "lineCm": _cm(text_line), "aboveCm": 0.0, "belowCm": _cm(step - text_line)}}
    marks = {"h1": ("LMS", "LMA"), "h2": ("LMT", "LMB"), "h3": ("LMU", "LMC")}
    for key, (mark, after) in marks.items():
        w = one(f"LMQ{key}")
        size = float(w["size"])
        line = pitch(f"LMQ{key}") or size * 1.15
        hl = lead(line, size)
        # oben auf einer Seite (hier nach einem Seitenumbruch, dessen Leerzeile abgezogen)
        above = (w["top"] - hl) - top_pt - after_break
        # einzeilig im Fluss: Zeile der Überschrift → Zeile des folgenden Texts
        h, t = one(mark), one(after)
        below = (t["top"] - text_lead) - (h["top"] - hl) - line
        styles[key] = {"pt": size, "bold": "Bold" in str(w["fontname"]), "lineCm": _cm(line),
                       "aboveCm": _cm(max(0.0, above)), "belowCm": _cm(max(0.0, below))}

    # Schreibfeld (1 cm hoch): Abstand darum zwischen Text bzw. zwischen Überschriften (Ebene 3).
    karo_pt = 1 / CM_PER_PT
    k_text = one("LMK2")["top"] - one("LMK1")["top"] - text_line - karo_pt
    h3 = styles["h3"]
    k_head = one("LMKH2")["top"] - one("LMKH1")["top"] - h3["lineCm"] / CM_PER_PT - karo_pt
    karo = {"betweenTextCm": _cm(max(0.0, k_text)),
            "betweenHeadingsCm": _cm(max(0.0, k_head))}
    by = {k: one(k) for k in ("LMS", "LMA", "LMT", "LMB", "LMU", "LMC")}
    gap = lambda a, b: _cm(by[b]["top"] - by[a]["top"])  # noqa: E731
    # Satzbreite des Textes (links Beginn der Zeilen, rechts das Ende der längsten)
    wide = [w for _, w in find("LMV")]
    text_left = min(float(w["x0"]) for w in wide + [w for _, w in find("LMW")])
    text_right = max(float(w["x1"]) for w in wide)
    return {
        "bodyTopCm": _cm(top_pt),
        "textLeftCm": _cm(text_left),
        "textWidthCm": _cm(text_right - text_left),
        "bodyBottomCm": _cm(bottom_pt),
        "pageHeightCm": _cm(height_pt),
        "pageWidthCm": _cm(width_pt),
        "styles": styles,
        "afterBreakCm": _cm(after_break),
        "karo": karo,
        "lineCm": _cm(step),
        "blocks": {"h1": gap("LMS", "LMA"), "h2": gap("LMT", "LMB"), "h3": gap("LMU", "LMC"),
                   "textBeforeH2": gap("LMA", "LMT"), "textBeforeH3": gap("LMB", "LMU")},
        "pages": len(pages),
        "linesPerPage": len(full),
    }


if __name__ == "__main__":
    import json

    print(json.dumps(measure_pdf(open(sys.argv[1], "rb").read()), indent=2))
