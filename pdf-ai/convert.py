"""PDF -> Spec (Dokument-Format von LearningModules) mit docling.

docling erkennt mit trainierten Modellen, die hier im Container laufen, das
Layout einer Seite (Überschriften, Absätze, Listen, Tabellen, Bilder,
Formeln) und rekonstruiert Tabellen. Optional erkennt es den Text gescannter
Seiten (OCR). Kein externer Dienst, kein Token eines Anbieters.

Das Ergebnis ist dasselbe Format wie beim Import im Renderer
(worksheet-renderer/tools/pdf_import.py): ``{"content": [...]}``.
"""

from __future__ import annotations

import base64
import io
import re
from typing import Any

PT_TO_CM = 2.54 / 72
TEXT_WIDTH_CM = 16.5
MAX_PAGES = 40

# „2.1 Bauteile suchen“ → Aufgabe; die Nummern setzt die App selbst.
OUTLINE_RE = re.compile(r"^(\d+(?:\.\d+){0,2})\.?\s+(?=\S)")

GREEK = {"α": "alpha", "β": "beta", "γ": "gamma", "δ": "delta", "ε": "epsilon", "η": "eta", "θ": "theta",
         "λ": "lambda", "μ": "mu", "ν": "nu", "π": "pi", "ρ": "rho", "σ": "sigma", "τ": "tau", "φ": "phi",
         "ω": "omega", "Δ": "DELTA", "Ω": "OMEGA", "Φ": "PHI"}
MATH_OPS = {"·": " cdot ", "×": " times ", "÷": " div ", "−": " - ", "±": " +- ", "≈": " approx ", "≠": " <> ",
            "≤": " <= ", "≥": " >= ", "→": " -> ", "∞": " infinity ", "°": " degree ", "²": "^2", "³": "^3"}
STARMATH_OK_RE = re.compile(r'^[A-Za-z0-9 .,=+\-*/()%^_{}<>"]*$')


class ConvertError(Exception):
    pass


def to_starmath(text: str) -> str | None:
    """Einfache Formel als StarMath – oder None, wenn etwas unbekannt ist."""
    out = "".join(f" %{GREEK[c]} " if c in GREEK else MATH_OPS.get(c, c) for c in text)
    out = re.sub(r"\s+", " ", out).strip()
    return out if out and "=" in out and STARMATH_OK_RE.match(out) else None


def _png_data_uri(image) -> str:
    buf = io.BytesIO()
    image.save(buf, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _width_cm(item) -> str | None:
    try:
        bbox = item.prov[0].bbox
        width = abs(bbox.r - bbox.l)
    except (AttributeError, IndexError):
        return None
    return f"{min(TEXT_WIDTH_CM, max(1.0, width * PT_TO_CM)):.1f}cm"


def _in_margin(item, doc) -> bool:
    """Ganz im oberen bzw. unteren Seitenrand – Kopf- und Fußzeile der Vorlage (Logo, Titel, Seite)."""
    try:
        prov = item.prov[0]
        height = doc.pages[prov.page_no].size.height
        box = prov.bbox.to_top_left_origin(page_height=height)
    except (AttributeError, IndexError, KeyError):
        return False
    return box.b < 0.11 * height or box.t > 0.94 * height


def _heading(text: str, level: int) -> tuple[str, str]:
    """Abschnitt / Aufgabe / Teilaufgabe – bevorzugt aus der Gliederungsnummer."""
    m = OUTLINE_RE.match(text)
    clean = OUTLINE_RE.sub("", text).strip() or text
    if m:
        depth = m.group(1).count(".")
        kind = ("section", "task", "subtask")[min(depth, 2)]
    else:
        kind = ("section", "task", "subtask")[min(max(level, 1), 3) - 1]
    return kind, clean


def _table(item, doc) -> dict[str, Any] | None:
    try:
        grid = item.data.grid
    except AttributeError:
        return None
    rows = [[re.sub(r"\s+", " ", (cell.text or "")).strip() for cell in row] for row in grid]
    rows = [r for r in rows if any(r)]
    if not rows:
        return None
    block: dict[str, Any] = {"type": "table", "header": rows[0], "rows": rows[1:]} if len(rows) > 1 else {"type": "table", "rows": rows}
    caption = _caption(item, doc)
    if caption:
        block["caption"] = caption
    return block


def _caption(item, doc) -> str:
    try:
        return (item.caption_text(doc) or "").strip()
    except Exception:  # noqa: BLE001 – ältere docling-Fassungen
        return ""


# Hoch-/Tiefstellung bei gescannten Seiten (OCR): docling liefert aus Tesseract
# nur den fertigen Text, ohne Koordinaten der einzelnen Wörter – „x2“ statt
# „x²“. Ein zweiter, unabhängiger Tesseract-Durchlauf (TSV statt Klartext)
# liefert Position und Größe je Wort; ein kurzes Wort, das deutlich kleiner
# ist als der Zeilenmedian und spürbar über bzw. unter der Grundlinie der
# Zeile liegt, wird als `^{...}`/`_{...}` markiert (SPEC.md) – dieselbe
# Schreibweise, die Editor und Renderer schon für Exponenten/Indizes kennen.
def _ocr_words(image) -> list[dict[str, Any]]:
    """Tesseract-TSV einer Seite: Wort, Position, Zeile."""
    import pytesseract  # noqa: PLC0415

    data = pytesseract.image_to_data(image, lang="deu+eng", output_type=pytesseract.Output.DICT, timeout=30)
    words = []
    for i, text in enumerate(data["text"]):
        if not text.strip():
            continue
        words.append({
            "text": text,
            "top": data["top"][i],
            "height": data["height"][i],
            "line": (data["block_num"][i], data["par_num"][i], data["line_num"][i]),
        })
    return words


def _flag_scripts(words: list[dict[str, Any]]) -> None:
    """Markiert kurze Wörter je Zeile als hoch- ('sup') bzw. tiefgestellt ('sub'):
    deutlich kleiner als der Zeilenmedian und spürbar über bzw. unter der
    Grundlinie – ein nur hochstehender Großbuchstabe (höherer oberer Rand,
    aber gleicher unterer Rand) oder ein Unterlängen-Zeichen wie „g“, „j“
    (tieferer unterer Rand, aber gleicher oberer Rand) zählt nicht."""
    lines: dict[tuple, list[dict[str, Any]]] = {}
    for w in words:
        lines.setdefault(w["line"], []).append(w)
    for line in lines.values():
        if len(line) < 2:
            continue
        heights = sorted(w["height"] for w in line)
        med_h = heights[len(heights) // 2]
        if med_h <= 0:
            continue
        tops = sorted(w["top"] for w in line)
        bottoms = sorted(w["top"] + w["height"] for w in line)
        med_top, med_bottom = tops[len(tops) // 2], bottoms[len(bottoms) // 2]
        for w in line:
            if w["height"] > med_h * 0.75 or len(w["text"]) > 4:
                continue
            top, bottom = w["top"], w["top"] + w["height"]
            if top < med_top - med_h * 0.2 and bottom < med_bottom - med_h * 0.15:
                w["script"] = "sup"
            elif bottom > med_bottom + med_h * 0.2 and top > med_top + med_h * 0.15:
                w["script"] = "sub"


def _build_script_queues(doc) -> dict[int, list[dict[str, Any]]]:
    """Je Seite eine Wortliste mit Position – unabhängig von docling (das nur
    den fertigen Text liefert); scheitert eine Seite, bleibt sie unangetastet."""
    queues: dict[int, list[dict[str, Any]]] = {}
    for page_no, page in getattr(doc, "pages", {}).items():
        image = getattr(getattr(page, "image", None), "pil_image", None)
        if image is None:
            continue
        try:
            words = _ocr_words(image)
        except Exception:  # noqa: BLE001 – Korrektur ist nur ein Zusatz, darf den Import nicht gefährden
            continue
        _flag_scripts(words)
        queues[page_no] = words
    return queues


def _norm_word(text: str) -> str:
    return re.sub(r"\W+", "", text).casefold()


def _annotate_scripts(text: str, queue: list[dict[str, Any]], cursor: list[int]) -> str:
    """Gleicht die Wörter von `text` gegen `queue` ab (ab `cursor[0]`, mit
    kleinem Suchfenster nach vorn, ohne zurückzuspringen) und setzt erkannte
    Hoch-/Tiefstellungen direkt ans vorige Wort – ohne das Leerzeichen, das
    Tesseract zwischen „x“ und dem abgesetzten Exponenten „2“ eingefügt hat."""
    tokens = list(re.finditer(r"\S+", text))
    if not tokens or not queue:
        return text
    flags: dict[int, str] = {}
    qi = cursor[0]
    for ti, tok in enumerate(tokens):
        norm = _norm_word(tok.group())
        if not norm:
            continue
        found = next((look for look in range(qi, min(qi + 8, len(queue)))
                      if _norm_word(queue[look]["text"]) == norm), None)
        if found is None:
            continue
        qi = found + 1
        script = queue[found].get("script")
        if script:
            flags[ti] = script
    cursor[0] = qi
    if not flags:
        return text

    out: list[str] = []
    prev_end = 0
    ti = 0
    while ti < len(tokens):
        tok = tokens[ti]
        script = flags.get(ti)
        if script and out and "\n" not in text[prev_end:tok.start()]:
            run = tok.group()
            j = ti + 1
            while j < len(tokens) and flags.get(j) == script and "\n" not in text[tokens[j - 1].end():tokens[j].start()]:
                run += tokens[j].group()
                j += 1
            out[-1] += f"^{{{run}}}" if script == "sup" else f"_{{{run}}}"
            prev_end = tokens[j - 1].end()
            ti = j
        else:
            out.append(text[prev_end:tok.start()] + tok.group())
            prev_end = tok.end()
            ti += 1
    out.append(text[prev_end:])
    return "".join(out)


# Griechische Buchstaben und Sonderzeichen bei OCR: Tesseract (deu+eng) kennt
# kaum Griechisch und liest z. B. „10 kΩ“ als „10 kQ“, „100 µA“ als „100 uA“,
# „cos φ“ als „cos @“, „η = 0,89“ als „n = 0,89“, „ϑ = 50 °C“ als „9 = 50°C“,
# „min⁻¹“ als „min”“. Ein griechisches Sprachmodell dazu (ell) macht es
# schlechter – dann wird auch lateinischer Text griechisch („Ua“ → „αι“).
# Deshalb hier nur Ersetzungen, deren Zusammenhang eindeutig ist (Zahl davor,
# Einheit, Formelzeichen vor „=“); alles andere bleibt, wie Tesseract es las.
_NUM = r"(?<![A-Za-z0-9,.])\d+(?:[.,]\d+)?"
_UNIT_END = r"(?![\w²³])"
OCR_SYMBOL_FIXES: list[tuple[re.Pattern[str], str]] = [
    # Ω: „30,8 Q“, „100 kQ“, „2,2 MQ“, „10 mQ“
    (re.compile(rf"({_NUM}\s?)K(?=Q(?:[\s,.;:)\]/|=+·*]|$))"), r"\1k"),
    (re.compile(rf"({_NUM}\s?[kMm]?)[Q](?=[\s,.;:)\]/|=+·*]|-\s?\d|$)"), r"\1Ω"),
    (re.compile(r"(\[\s?[kMm]?)Q(\s?\])"), r"\1Ω\2"),
    # µ: „10 us“, „100 uA“, „4,7 uF“, „5 um“ – nur direkt nach einer Zahl
    (re.compile(rf"({_NUM}\s?)u([sAFVHWCgml]){_UNIT_END}"), r"\1μ\2"),
    (re.compile(r"(\[\s?)u([sAFVHWCgml])(\s?\])"), r"\1μ\2\3"),
    # °C: „50 *C“, „50 ºC“, „50 °C“ schon richtig
    (re.compile(rf"({_NUM})\s?[*º˚]\s?C{_UNIT_END}"), r"\1 °C"),
    # min⁻¹ / s⁻¹: „1450 min”“, „[min’]“, „min-1“, „min!“ (Tesseract kennt das hochgestellte −1 nicht)
    (re.compile(r"(?<![\w])min(?:[”’‘\"'!]{1,2}|\s?-\s?1|\s?[‘’]1|\s?\^-1)(?![\w])"), "min^{-1}"),
    # cos φ / sin φ / tan φ: „cos @“, „COS ¢“, „cos Ø“, „cos On“
    (re.compile(r"(?i)\b(cos|sin|tan)\s?[@¢ØøΦ]"), lambda m: m.group(1).lower() + " φ"),
    (re.compile(r"(?i)\bc[o0]s\s?p(?=\s?=|\b)"), "cos φ"),
    (re.compile(r"(?i)\b(cos|sin|tan)\s?O(?=[a-z0-9]{0,3}(?:\s|[=)\]|,]|$))"), lambda m: m.group(1).lower() + " φ"),
    # φ als Winkel: „@ = 30°“
    (re.compile(r"(?<!\w)[@¢](?=\w{0,3}\s?=\s?-?\d+(?:[.,]\d+)?\s?°)"), "φ"),
    # ϑ (Temperatur): „9 = 50°C“, „8u = 20 °C“
    (re.compile(r"(?<![\w,.])[98$](?=[a-zA-Z]{0,3}\s?=\s?-?\d+(?:[.,]\d+)?\s?°\s?C)"), "ϑ"),
    # η (Wirkungsgrad): „Wirkungsgrad(es) n“, „n = 0,89“, „nT = 74 %“
    (re.compile(r"(Wirkungsgrad(?:e?s)?\s)[nN](?=\b|[a-zA-Zı]{1,3}\b)"), r"\1η"),
    (re.compile(r"(?<![\w,.])[nN](?=[a-zA-Zı0-9]{0,3}\s?=\s?(?:0[,.]\d+|1[,.]0+|\d{1,2}(?:[,.]\d+)?\s?%)(?![\d\w]|\s?[a-zA-Zµμ]))"), "η"),
    # Δ: „AU = …“, „At = …“, „AT“, „Ap“ vor „=“ (Differenz) – nur bei Formelzeichen, die sonst nicht so heißen
    (re.compile(r"(?<![\w])A(?=[UItTpϑφWEQvx][a-zA-Z0-9]{0,3}\s?=\s?[-\d(A-Za-z])"), "Δ"),
    # 2·π·f bzw. ω = 2·π·f: „2nf“, „2·n·f“, „2 TT f“
    (re.compile(r"(?<![\w,.])2\s?[·*•]?\s?(?:n|TT|π)\s?[·*•]?\s?f\b"), "2·π·f"),
    (re.compile(r"(?<![\w])[wo@](?=\s?=\s?2·π·f)"), "ω"),
    # Einheiten mit Exponent: „15 N/mm?“, „[N/mm?]“, „9,81 m/s?“, „20 cm?“ (Tesseract liest ² als ?), „5 m3“
    # „?“ kann ² oder ³ sein – nur dort, wo ² üblich ist (Spannung, Beschleunigung, Fläche in mm²/cm²)
    (re.compile(r"(?<=\d)(\s?)(N/mm|N/cm|m/s|mm|cm)\?(?![\w?])"), r"\1\2²"),
    (re.compile(r"(?<![\w/])(N/mm|N/cm|m/s)\?(?![\w?])"), r"\1²"),
    # zulässige Flächenpressung p_zul: „Pzu = 20 N/mm“, „Pazui 15 N/mm?“
    (re.compile(r"([Pp]ressung[^\n]{0,40}?)(?<![\w/])[Pp]a?zu[liI1t]?(?![\w])"), r"\1p_{zul}"),
    # N/mm ohne Exponent: nur bei Festigkeit, Spannung, Flächenpressung (nicht Federkonstante N/mm)
    (re.compile(r"((?:[Ff]estigkeit|[Ss]pannung|[Pp]ressung|p_\{zul\}|\bR[me]\b|\bRp0)[^\n]{0,40}?\d\s?)N/mm(?![²³?\w])"), r"\1N/mm²"),
    (re.compile(r"(?<=\d)(\s?)(mm|cm|dm|km|m)([23])(?![\w²³])"), lambda m: m.group(1) + m.group(2) + "²³"[int(m.group(3)) - 2]),
    # Formelzeichen mit Index (Tesseract setzt den Index auf die Zeile): „Vmax = …“, „UBatt = …“, „R1 = …“.
    # Nur eindeutige Fälle – Betriebsmittelkennzeichen (B1, P1, Q1, S1, BG1, MB1 …) bleiben, wie sie sind.
    (re.compile(r"(?<![\w/])([UIRPFMVWQTCLXZ])(max|min|ges|zul|eff|Batt|sat|cesat|Last)(?=\s?[=)\],;:.]|\s|$)"), r"\1_{\2}"),
    (re.compile(r"(?<![\w/])([UIRPFMVWQTCLXZ])(mech|el|ab|zu|N)(?=\s?=)"), r"\1_{\2}"),
    (re.compile(r"(?<![\w/])([URICLXZ])(\d{1,2})(?=\s?=\s?[-\d(])"), r"\1_{\2}"),
    # Betriebsmittelkennzeichen: „$3“ → „S3“ (Tesseract liest das S oft als $)
    (re.compile(r"(?<![\w$])\$(?=\d)"), "S"),
]


def fix_ocr_symbols(text: str) -> str:
    """Griechische Buchstaben und Sonderzeichen nach OCR (siehe OCR_SYMBOL_FIXES)."""
    for pattern, repl in OCR_SYMBOL_FIXES:
        text = pattern.sub(repl, text)
    return text


def document_to_spec(doc, script_queues: dict[int, list[dict[str, Any]]] | None = None, ocr: bool = False) -> tuple[dict[str, Any], list[str], str]:
    from docling_core.types.doc import DocItemLabel  # noqa: PLC0415

    content: list[dict[str, Any]] = []
    warnings: list[str] = []
    title = ""
    captions: set[str] = set()
    pictures = formulas_as_text = scripts_annotated = symbols_fixed = 0
    cursors: dict[int, list[int]] = {}

    def annotate(text: str, item) -> str:
        nonlocal scripts_annotated
        if not script_queues or not text:
            return text
        try:
            page_no = item.prov[0].page_no
        except (AttributeError, IndexError):
            return text
        queue = script_queues.get(page_no)
        if not queue:
            return text
        result = _annotate_scripts(text, queue, cursors.setdefault(page_no, [0]))
        if result != text:
            scripts_annotated += 1
        return result

    def symbols(text: str) -> str:
        nonlocal symbols_fixed
        result = fix_ocr_symbols(text)
        if result != text:
            symbols_fixed += 1
        return result

    def add_text(text: str) -> None:
        last = content[-1] if content else None
        if last and last.get("type") == "text" and not last.get("_closed"):
            last["text"] += "\n\n" + text
        else:
            content.append({"type": "text", "text": text})

    def close() -> None:
        if content:
            content[-1]["_closed"] = True

    for item, level in doc.iterate_items():
        label = getattr(item, "label", None)
        text = (getattr(item, "text", "") or "").strip()
        if text:
            text = annotate(text, item)
            if ocr:
                text = symbols(text)
        if label in (DocItemLabel.PAGE_HEADER, DocItemLabel.PAGE_FOOTER) or _in_margin(item, doc):
            continue
        if label == DocItemLabel.CAPTION:
            if text in captions:
                continue
            close()
            content.append({"type": "note", "text": text})
            continue
        if label == DocItemLabel.TITLE:
            title = title or text
            continue
        if label == DocItemLabel.SECTION_HEADER:
            close()
            kind, clean = _heading(text, getattr(item, "level", level) or 1)
            content.append({"type": kind, ("text" if kind == "section" else "title"): clean})
            continue
        if label == DocItemLabel.LIST_ITEM:
            ordered = bool(getattr(item, "enumerated", False))
            last = content[-1] if content else None
            if last and last.get("type") == "list" and bool(last.get("ordered")) == ordered and not last.get("_closed"):
                last["items"].append(text)
            else:
                block: dict[str, Any] = {"type": "list", "items": [text]}
                if ordered:
                    block["ordered"] = True
                content.append(block)
            continue
        if label == DocItemLabel.PICTURE:
            close()
            image = None
            try:
                image = item.get_image(doc)
            except Exception:  # noqa: BLE001
                image = None
            if image is None:
                continue
            block = {"type": "image", "src": _png_data_uri(image)}
            width = _width_cm(item)
            if width:
                block["width"] = width
            caption = _caption(item, doc)
            if caption:
                block["caption"] = caption
                captions.add(caption)
            content.append(block)
            pictures += 1
            continue
        if label == DocItemLabel.TABLE:
            close()
            block = _table(item, doc)
            if block and ocr:
                if "header" in block:
                    block["header"] = [symbols(c) for c in block["header"]]
                block["rows"] = [[symbols(c) for c in r] for r in block["rows"]]
            if block:
                if block.get("caption"):
                    captions.add(block["caption"])
                content.append(block)
            continue
        if label == DocItemLabel.CODE:
            close()
            content.append({"type": "code", "code": getattr(item, "text", "") or ""})
            continue
        if label == DocItemLabel.FORMULA:
            close()
            math = to_starmath(text) if text else None
            if math:
                content.append({"type": "formula", "math": math})
            elif text:
                content.append({"type": "text", "text": text})
                formulas_as_text += 1
            continue
        if label == DocItemLabel.FOOTNOTE:
            close()
            content.append({"type": "note", "text": text})
            continue
        if text:
            add_text(text)

    for block in content:
        block.pop("_closed", None)
    if formulas_as_text:
        warnings.append(f"{formulas_as_text} Formel(n) als Text übernommen – im Editor über ➕ Einfügen → Formel neu setzen.")
    if scripts_annotated:
        warnings.append(f"{scripts_annotated}-mal Hoch-/Tiefstellung (Exponent, Index) automatisch erkannt – bitte im Editor prüfen.")
    if symbols_fixed:
        warnings.append(f"{symbols_fixed}-mal griechische Buchstaben/Sonderzeichen nach der Texterkennung ergänzt (Ω, μ, η, φ, ϑ, Δ, °C, min⁻¹) – bitte im Editor prüfen.")
    warnings.append("KI-Erkennung: Karos, Lösungen und Formeln bitte im Editor prüfen.")
    return {"content": content}, warnings, title


_converters: dict[bool, Any] = {}


def converter(ocr: bool):
    """Ein Konverter je OCR-Einstellung – die Modelle werden nur einmal geladen."""
    if ocr not in _converters:
        from docling.datamodel.base_models import InputFormat  # noqa: PLC0415
        from docling.datamodel.pipeline_options import PdfPipelineOptions  # noqa: PLC0415
        from docling.document_converter import DocumentConverter, PdfFormatOption  # noqa: PLC0415

        opts = PdfPipelineOptions()
        opts.do_ocr = ocr
        if ocr:
            # Tesseract mit deutschem Sprachpaket (im Image) statt EasyOCR – kleiner, ohne Nachladen.
            from docling.datamodel.pipeline_options import TesseractCliOcrOptions  # noqa: PLC0415
            opts.ocr_options = TesseractCliOcrOptions(lang=["deu", "eng"])
            # Seitenbilder behalten – für den zweiten Tesseract-Durchlauf (Hoch-/Tiefstellung, _build_script_queues).
            opts.generate_page_images = True
        opts.do_table_structure = True
        opts.generate_picture_images = True
        opts.images_scale = 2.0
        _converters[ocr] = DocumentConverter(format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=opts)})
    return _converters[ocr]


def warm_up() -> None:
    """Modelle laden (beim Bauen des Images: herunterladen)."""
    from docling.datamodel.base_models import InputFormat  # noqa: PLC0415

    converter(False).initialize_pipeline(InputFormat.PDF)


def pdf_to_spec(data: bytes, ocr: bool = False) -> tuple[dict[str, Any], list[str], str]:
    from docling.datamodel.base_models import DocumentStream  # noqa: PLC0415

    if not data.startswith(b"%PDF"):
        raise ConvertError("Das ist kein PDF.")
    try:
        result = converter(ocr).convert(DocumentStream(name="import.pdf", stream=io.BytesIO(data)), max_num_pages=MAX_PAGES)
    except Exception as e:  # noqa: BLE001 – docling meldet sehr unterschiedlich
        raise ConvertError(f"Das PDF ließ sich nicht erkennen ({e}).") from e
    script_queues = _build_script_queues(result.document) if ocr else None
    spec, warnings, title = document_to_spec(result.document, script_queues, ocr)
    if not spec["content"]:
        raise ConvertError("Im PDF wurde nichts erkannt." + ("" if ocr else " Bei gescannten Seiten „Text erkennen (OCR)“ anhaken."))
    return spec, warnings, title


if __name__ == "__main__":  # python convert.py datei.pdf [--ocr]
    import json
    import sys

    spec, warns, ttl = pdf_to_spec(open(sys.argv[1], "rb").read(), "--ocr" in sys.argv)
    for b in spec["content"]:
        if b.get("type") == "image":
            b["src"] = b["src"][:40] + "…"
    print(json.dumps({"title": ttl, "warnings": warns, "spec": spec}, ensure_ascii=False, indent=1))
