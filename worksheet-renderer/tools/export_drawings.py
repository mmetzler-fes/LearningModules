#!/usr/bin/env python3
"""Zeichnungen einer .odt mit LibreOffice als SVG exportieren (UNO).

Aufruf (mit dem Python von LibreOffice bzw. python3-uno, nicht dem des
Servers):

    python3 export_drawings.py eingabe.odt ausgabe-ordner [profil-ordner]
    python3 export_drawings.py --render zeichnung.odg ausgabe-ordner [profil-ordner]
    python3 export_drawings.py --layouts eingabe.odt ausgabe-ordner [profil-ordner]   (mit Zeichenebenen)

LibreOffice öffnet das Dokument unsichtbar. Jede Zeichnung oben auf der
Zeichenebene (Gruppe, Form, Linie, Grafik in einem Fremdformat wie SVM/WMF)
wird so exportiert, wie LibreOffice sie zeichnet, und bekommt im Dokument den
Namen ``lmdraw-<n>``. Textrahmen und gewöhnliche Bilder (PNG, JPEG …) bleiben
dem Importer überlassen. Ergebnis im Ausgabeordner:

    marked.odt      das Dokument mit den Namen
    lmdraw-<n>.svg  je Zeichnung
    lmdraw-<n>.odg  je Zeichnung ein Draw-Dokument zum Bearbeiten (Seite so groß wie die Zeichnung)
    result.json     {"drawings": [{"name", "file", "odg", "width_mm", "height_mm"}], "layouts": [...], "warnings": [...]}

Zeichenebenen (``layouts``): Zeichnungen, Bilder und Textrahmen, die sich auf
der Seite überlappen (z. B. eine Kurve über einem Achsenbild, eine Beschriftung
auf einem Foto), gehören zusammen. Je Gruppe die Teile mit Lage in mm (oben links
der Gruppe = 0) und Ebene: ``{"members": [{"name", "kind": "drawing"|"image"|"text",
"x_mm", "y_mm", "w_mm", "h_mm", "z"}]}``. Bilder und Textrahmen darin heißen
``lmpart-<n>``. Der Importer macht daraus einen Zeichenrahmen (Baustein
``group``): Bilder unten, Textrahmen als Text darüber.

Einzelne Formen, die sich berühren oder fast berühren (z. B. ein Schaltzeichen
aus losen Linien, jede an einem anderen Absatz einer Tabellenzelle verankert),
werden zu einer Zeichnung zusammengefasst: Die erste heißt ``lmdraw-<n>``, die
übrigen ``lmdraw-<n>-teil<k>`` – der Importer lässt diese Teile weg.

Mit ``--render`` wird eine (bearbeitete) .odg wieder ein SVG: alle Formen der
ersten Seite, knapp zugeschnitten – ``drawing.svg`` und ``result.json`` mit
``{"width_mm", "height_mm"}``.

Der Importer (src/core/interchange/odt/odt.ts) setzt für Elemente mit diesen
Namen das SVG ein, statt die Zeichnung selbst nachzubauen.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import time
import uuid
from pathlib import Path

import uno  # type: ignore
from com.sun.star.beans import PropertyValue  # type: ignore

# Grafiken in diesen Formaten kann der Browser nicht – LibreOffice zeichnet sie.
METAFILE = ("image/x-svm", "image/x-wmf", "image/x-emf", "image/wmf", "image/emf", "image/x-ms-bmp")
MAX_DRAWINGS = 200
# Formen mit höchstens diesem Abstand (1/100 mm) gehören zu einer Zeichnung.
CLUSTER_GAP = 150
# Kleine Formen (Linien, Kreise eines Schaltzeichens, Beschriftungen) schließen
# sich jeder Form an, der sie so nahe kommen. Große Formen und fertige Gruppen
# untereinander nur, wenn sie sich wirklich überdecken (mindestens CLUSTER_OVERLAP
# in beiden Richtungen, z. B. ein Motor in einer Brückenschaltung) oder am selben
# Absatz verankert aneinanderstoßen (Bilder in einer Reihe) – nebeneinander an
# verschiedenen Absätzen bleiben sie für sich.
CLUSTER_MAX = 3000
CLUSTER_OVERLAP = 200


def prop(name: str, value) -> PropertyValue:
    p = PropertyValue()
    p.Name = name
    p.Value = value
    return p


def start_office(profile: Path) -> tuple[subprocess.Popen, object]:
    """LibreOffice unsichtbar starten und verbinden; eigenes Profil je Aufruf."""
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        raise RuntimeError("LibreOffice (soffice) fehlt.")
    pipe = f"lmdraw{uuid.uuid4().hex}"
    proc = subprocess.Popen(
        [soffice, f"-env:UserInstallation={profile.as_uri()}", "--headless", "--invisible", "--nologo",
         "--norestore", "--nodefault", f"--accept=pipe,name={pipe};urp;StarOffice.ComponentContext"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    local = uno.getComponentContext()
    resolver = local.ServiceManager.createInstanceWithContext("com.sun.star.bridge.UnoUrlResolver", local)
    deadline = time.time() + 45
    while True:
        try:
            ctx = resolver.resolve(f"uno:pipe,name={pipe};urp;StarOffice.ComponentContext")
            return proc, ctx
        except Exception:  # noqa: BLE001 – startet noch
            if proc.poll() is not None or time.time() > deadline:
                proc.kill()
                raise RuntimeError("LibreOffice ließ sich nicht starten.")
            time.sleep(0.3)


def body_tables(doc) -> set[str]:
    """Namen der Tabellen im Text (auch verschachtelte) – Tabellen in Kopf- und Fußzeilen fehlen darin."""
    names: set[str] = set()

    def walk(text, depth=0):
        if depth > 4:
            return
        en = text.createEnumeration()
        while en.hasMoreElements():
            el = en.nextElement()
            if el.supportsService("com.sun.star.text.TextTable"):
                names.add(el.getName())
                for cell in el.getCellNames():
                    walk(el.getCellByName(cell), depth + 1)

    walk(doc.getText())
    return names


def in_header(shape, tables: set[str]) -> bool:
    """Kopf- und Fußzeile übernimmt der Importer nicht – dort kommt die Druckvorlage zum Zug.
    Steht die Form in einer Tabellenzelle (Kopfzeilen sind oft Tabellen), zählt, wo die Tabelle steht."""
    try:
        anchor = shape.getAnchor()
        impl = anchor.getText().getImplementationName()
        if "HeadFoot" in impl:
            return True
        if impl == "SwXCell":
            table = anchor.TextTable
            return bool(table) and table.getName() not in tables
    except Exception:  # noqa: BLE001
        return False
    return False


def layout_box(shape, view_cursor, doc=None) -> tuple[str, tuple[int, int, int, int]] | None:
    """Gruppe und Rechteck (1/100 mm) einer frei am Absatz bzw. Zeichen verankerten
    Form im Layout – oder None, wenn sie nicht zusammengefasst werden soll.

    Writer liefert die Lage relativ zum Absatz; dessen Höhe im Dokument kommt vom
    View-Cursor. Waagerecht zählt die Lage im Absatz – vergleichbar nur in derselben
    Spalte einer Tabelle bzw. im selben Text, daher die Gruppe."""
    try:
        if shape.AnchorType.value not in ("AT_PARAGRAPH", "AT_CHARACTER"):
            return None
        if shape.VertOrient != 0 or shape.HoriOrient != 0 or shape.VertOrientRelation not in (0, 1, 2, 9):
            return None
        # Widersprüchliche Lage (aus Word umgewandelt: Ausrichtung 0, die Form steht aber
        # woanders) – dann stimmt auch, was LibreOffice zeichnet, nicht; lieber für sich.
        pos = shape.getPosition()
        if abs(pos.X - shape.HoriOrientPosition) > 50 or abs(pos.Y - shape.VertOrientPosition) > 50:
            return None
        anchor = shape.getAnchor()
        text = anchor.getText()
        if text.getImplementationName() == "SwXCell":
            column = re.sub(r"\d+$", "", text.getPropertyValue("CellName"))
            group = f"{anchor.TextTable.getName()}:{column}"
        elif text.getImplementationName() == "SwXBodyText":
            group = "body"
        else:
            return None
        view_cursor.gotoRange(anchor.getStart(), False)
        top = view_cursor.getPosition().Y
        # Nur auf derselben Seite zusammenfassen – über Seiten hinweg stimmt die Lage nicht.
        group = f"{group}@{view_cursor.getPage()}"
        size = shape.getSize()
        x, y = shape.HoriOrientPosition, top + shape.VertOrientPosition
        # Mit Zeichenebenen (--layouts): die echte Lage auf der Seite – die Zeile des
        # View-Cursors steht unter Bildern, die den Absatztext nach unten schieben.
        if doc is not None and (box := page_box(doc, shape)):
            x, y = box[1], box[2]
        big = shape.getShapeType() == "com.sun.star.drawing.GroupShape" or max(size.Width, size.Height) > CLUSTER_MAX
        return group, (x, y, x + size.Width, y + size.Height), (top if big else None), top
    except Exception:  # noqa: BLE001 – dann bleibt die Form für sich
        return None


def anchor_name(shape) -> str:
    """Wo eine Form verankert ist: Tabelle und Zelle, sonst der Text."""
    try:
        anchor = shape.getAnchor()
        text = anchor.getText()
        if text.getImplementationName() == "SwXCell":
            return f"{anchor.TextTable.getName()}:{text.getPropertyValue('CellName')}"
        return text.getImplementationName()
    except Exception:  # noqa: BLE001
        return ""


def _near(a, b, gap: int) -> bool:
    return a[0] - gap <= b[2] and b[0] - gap <= a[2] and a[1] - gap <= b[3] and b[1] - gap <= a[3]


def _overlap(a, b) -> bool:
    return min(a[2], b[2]) - max(a[0], b[0]) >= CLUSTER_OVERLAP and min(a[3], b[3]) - max(a[1], b[1]) >= CLUSTER_OVERLAP


def clusters(boxes: dict) -> list[list[int]]:
    """Formen (Index → Gruppe, Rechteck[, Absatz bei großen Formen]) zu Haufen,
    die zusammen ein Bild ergeben (Regeln bei CLUSTER_MAX)."""
    parent = {i: i for i in boxes}

    def root(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    items = [(i, v[0], v[1], v[2] if len(v) > 2 else None) for i, v in boxes.items()]
    for k, (i, gi, a, pa) in enumerate(items):
        for j, gj, b, pb in items[k + 1:]:
            if gi != gj:
                continue
            if pa is not None and pb is not None:  # zwei große Formen
                joined = _overlap(a, b) or (pa == pb and _near(a, b, CLUSTER_GAP))
            else:
                joined = _near(a, b, CLUSTER_GAP)
            if joined:
                parent[root(i)] = root(j)
    out: dict[int, list[int]] = {}
    for i in boxes:
        out.setdefault(root(i), []).append(i)
    return [sorted(c) for c in out.values() if len(c) > 1]


def cluster_head(members: list[int], boxes: dict, shapes: list) -> int:
    """Form, an deren Absatz die zusammengefasste Zeichnung steht: der letzte Absatz,
    der oberhalb der Zeichnung beginnt (so steht sie im Text, wo sie im Layout
    anfängt), dort die oberste Form. Ohne Absatzlage: wo die meisten Teile hängen."""
    tops = {i: boxes[i][3] for i in members if len(boxes[i]) > 3 and boxes[i][3] is not None}
    if len(tops) == len(members):
        top = min(boxes[i][1][1] for i in members)
        above = [t for t in tops.values() if t <= top]
        para = max(above) if above else min(tops.values())
        return min((i for i in members if tops[i] == para), key=lambda i: boxes[i][1][1])
    anchors = [anchor_name(shapes[i]) for i in members]
    counts = [anchors.count(a) for a in anchors]
    return members[counts.index(max(counts))]


def page_box(doc, shape) -> tuple[int, int, int, int, int] | None:
    """Lage auf der Seite (Seite, x, y, Breite, Höhe in 1/100 mm) einer am Absatz bzw.
    Zeichen verankerten Form, eines Bilds oder Textrahmens – so, wie Writer sie setzt.

    Writer nennt die Lage nur relativ zum Absatz, und der View-Cursor liefert die
    Zeile, die ein Bild ohne Umlauf unter sich schiebt – nicht den Absatz. Darum ein
    unsichtbarer Hilfsrahmen am selben Anker mit derselben Bezugsfläche (Umlauf
    „durch“, schiebt also nichts): An die Seite verankert, rechnet Writer seine
    Lage selbst um; dazu kommt die Lage der Form im Absatz."""
    try:
        if shape.AnchorType.value not in ("AT_PARAGRAPH", "AT_CHARACTER"):
            return None
        from com.sun.star.awt import Size  # type: ignore
        from com.sun.star.text.TextContentAnchorType import AT_PAGE  # type: ignore
        from com.sun.star.text.WrapTextMode import THROUGH  # type: ignore
        anchor = shape.getAnchor()
        probe = doc.createInstance("com.sun.star.drawing.RectangleShape")
        probe.AnchorType = shape.AnchorType
        probe.setSize(Size(10, 10))
        anchor.getText().insertTextContent(anchor.getStart(), probe, False)
        try:
            probe.TextWrap = THROUGH
            probe.HoriOrient = 0
            probe.HoriOrientRelation = shape.HoriOrientRelation
            probe.HoriOrientPosition = 0
            probe.VertOrient = 0
            probe.VertOrientRelation = shape.VertOrientRelation
            probe.VertOrientPosition = 0
            probe.AnchorType = AT_PAGE
            x0, y0, page_no = probe.HoriOrientPosition, probe.VertOrientPosition, probe.AnchorPageNo
        finally:
            doc.getDrawPage().remove(probe)
        # Writer trägt auch bei „zentriert“, „oben“ … die gesetzte Lage ein.
        size = shape.getSize()
        return page_no, x0 + shape.HoriOrientPosition, y0 + shape.VertOrientPosition, size.Width, size.Height
    except Exception:  # noqa: BLE001 – dann gehört die Form zu keiner Ebene
        return None


def plain_text_frame(shape) -> bool:
    """Textrahmen mit nichts als Absätzen (keine Tabelle, kein Bild darin) – der darf als Text über ein Bild."""
    try:
        e = shape.getText().createEnumeration()
        while e.hasMoreElements():
            if not e.nextElement().supportsService("com.sun.star.text.Paragraph"):
                return False
        return bool(shape.getText().getString().strip())
    except Exception:  # noqa: BLE001
        return False


def container_of(shape) -> str:
    """Text, in dem die Form verankert ist: Haupttext oder Tabelle:Spalte – nur darin wird gruppiert."""
    try:
        anchor = shape.getAnchor()
        text = anchor.getText()
        if text.getImplementationName() == "SwXCell":
            return f"{anchor.TextTable.getName()}:{re.sub(r'[0-9]+$', '', text.getPropertyValue('CellName'))}"
        return text.getImplementationName()
    except Exception:  # noqa: BLE001
        return ""


def layouts(doc, shapes: list, kinds: list, tables: set[str], drawn: dict[str, list[int]]) -> list[dict]:
    """Zeichenebenen: Zeichnungen (``drawn``: Name → Formen darin), Bilder und reine Textrahmen,
    die sich auf derselben Seite überlappen. Textrahmen zählen nur über einem Bild bzw. einer Zeichnung."""
    units = []  # (Art, Name oder Index, Seite, Container, Rechteck, Ebene)
    for name, members in drawn.items():
        boxes = [page_box(doc, shapes[i]) for i in members]
        if not boxes or any(b is None for b in boxes) or len({b[0] for b in boxes}) > 1:
            continue
        rect = (min(b[1] for b in boxes), min(b[2] for b in boxes),
                max(b[1] + b[3] for b in boxes), max(b[2] + b[4] for b in boxes))
        units.append(["drawing", name, boxes[0][0], container_of(shapes[members[0]]), rect,
                      max(shapes[i].ZOrder for i in members)])
    for i, shape in enumerate(shapes):
        if kinds[i] or in_header(shape, tables):
            continue
        if shape.supportsService("com.sun.star.text.TextGraphicObject"):
            kind = "image"
        elif shape.supportsService("com.sun.star.text.TextFrame") and plain_text_frame(shape):
            kind = "text"
        else:
            continue
        box = page_box(doc, shape)
        if box is None:
            continue
        units.append([kind, i, box[0], container_of(shape), (box[1], box[2], box[1] + box[3], box[2] + box[4]), shape.ZOrder])
    parent = list(range(len(units)))

    def root(k: int) -> int:
        while parent[k] != k:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k

    for a in range(len(units)):
        for b in range(a + 1, len(units)):
            ua, ub = units[a], units[b]
            if ua[2] != ub[2] or ua[3] != ub[3] or (ua[0] == "text" and ub[0] == "text"):
                continue
            if _overlap(ua[4], ub[4]):
                parent[root(a)] = root(b)
    groups: dict[int, list[list]] = {}
    for k, u in enumerate(units):
        groups.setdefault(root(k), []).append(u)
    out = []
    n = 0
    for members in groups.values():
        if len(members) < 2 or all(m[0] == "text" for m in members):
            continue
        left = min(m[4][0] for m in members)
        top = min(m[4][1] for m in members)
        entry = []
        for m in sorted(members, key=lambda m: (m[0] == "text", m[5])):
            if m[0] == "drawing":
                name = m[1]
            else:
                n += 1
                name = f"lmpart-{n}"
                shapes[m[1]].Name = name
            r = m[4]
            entry.append({"name": name, "kind": m[0], "z": m[5],
                          "x_mm": round((r[0] - left) / 100, 2), "y_mm": round((r[1] - top) / 100, 2),
                          "w_mm": round((r[2] - r[0]) / 100, 2), "h_mm": round((r[3] - r[1]) / 100, 2)})
        out.append({"members": entry})
    return out


def kind_of(shape, tables: set[str]) -> str | None:
    """'drawing' für Formen und Gruppen, 'metafile' für Grafiken in Fremdformaten, sonst None."""
    if shape.supportsService("com.sun.star.text.TextFrame") or in_header(shape, tables):
        return None
    if shape.supportsService("com.sun.star.text.TextGraphicObject") or shape.supportsService("com.sun.star.drawing.GraphicObjectShape"):
        try:
            mime = (shape.Graphic.MimeType or "").lower() if shape.Graphic else ""
        except Exception:  # noqa: BLE001
            mime = ""
        return "metafile" if mime in METAFILE else None
    if shape.supportsService("com.sun.star.text.TextEmbeddedObject"):
        return None  # Formeln (StarMath) und andere Objekte bleiben beim Importer
    if shape.supportsService("com.sun.star.drawing.Shape"):
        try:
            if shape.TextBox and _read_text_box(shape) is None:
                return None  # Word-Textfeld mit Tabelle o. Ä. – das liest der Importer als Text
        except Exception:  # noqa: BLE001
            pass
        return "drawing"
    return None


MARGIN = 200  # 1/100 mm Rand um die Zeichnung in der .odg

# Eine Linie, die kürzer ist als ihre Pfeilspitze, lässt LibreOffice im SVG ganz
# weg (im PNG und PDF ist sie da). Word setzt so oft Pfeilspitzen mitten auf eine
# Leitung. Für den Export wird die Linie hinter der Spitze auf dieses Vielfache
# der Pfeilbreite verlängert – die Spitze bleibt, wo sie ist – und danach
# zurückgesetzt.
ARROW_MIN_FACTOR = 2.5


def _walk(shape):
    yield shape
    try:
        count = shape.getCount()  # Gruppe oder ShapeCollection
    except Exception:  # noqa: BLE001 – einzelne Form
        return
    for i in range(count):
        yield from _walk(shape.getByIndex(i))


def _longer(a, b, need: float):
    """Punkt a so weit von b weg schieben, dass |ab| mindestens need ist."""
    dx, dy = a.X - b.X, a.Y - b.Y
    length = (dx * dx + dy * dy) ** 0.5
    if length >= need or length == 0:
        return None
    k = need / length
    return uno.createUnoStruct("com.sun.star.awt.Point", round(b.X + dx * k), round(b.Y + dy * k))


CHAR_PROPS = ("CharFontName", "CharFontFamily", "CharHeight", "CharWeight", "CharPosture", "CharColor",
              "CharUnderline", "CharStrikeout", "CharEscapement", "CharEscapementHeight", "CharBackColor")
PARA_PROPS = ("ParaAdjust",)
PADDING = (("LeftBorderDistance", "TextLeftDistance"), ("RightBorderDistance", "TextRightDistance"),
           ("TopBorderDistance", "TextUpperDistance"), ("BottomBorderDistance", "TextLowerDistance"))


def _props(obj, names) -> dict:
    out = {}
    for n in names:
        try:
            out[n] = obj.getPropertyValue(n)
        except Exception:  # noqa: BLE001
            pass
    return out


def _read_text_box(s):
    """Absätze (Absatz-Eigenschaften, [(Text, Zeichen-Eigenschaften)]) und Rahmen-Eigenschaften
    eines Word-Textfelds – oder None, wenn es mehr als Text enthält (Tabelle …)."""
    frame = s.TextBoxContent
    if frame is None:
        return None
    paras = []
    e = frame.getText().createEnumeration()
    while e.hasMoreElements():
        par = e.nextElement()
        if not par.supportsService("com.sun.star.text.Paragraph"):
            return None
        portions = []
        pe = par.createEnumeration()
        while pe.hasMoreElements():
            por = pe.nextElement()
            if por.TextPortionType == "Text":
                portions.append((por.getString(), _props(por, CHAR_PROPS)))
        paras.append((_props(par, PARA_PROPS), portions))
    padding = {shape_name: frame.getPropertyValue(frame_name) for frame_name, shape_name in PADDING}
    return paras, padding, _props(frame, ("TextVerticalAdjust",)).get("TextVerticalAdjust")


def _set_all(obj, props: dict) -> None:
    for name, value in props.items():
        try:
            obj.setPropertyValue(name, value)
        except Exception:  # noqa: BLE001
            pass


def inline_text_boxes(source) -> int:
    """Word-Textfelder (Form mit angehängtem Textrahmen, TextBox=True): Den Rahmen
    lässt der SVG-Export weg – Beschriftungen wie „Q1“ oder „S1“ fehlten. Der Text
    wird mit Schrift und Ausrichtung in die Form selbst übernommen und die Form nach
    vorn geholt (der Rahmen lag über der Zeichnung). Textfelder mit Tabellen o. Ä.
    bleiben, wie sie sind.

    Erst alles lesen, dann schreiben: In einer Gruppe nimmt das Abschalten eines
    Textfelds auch den übrigen ihren Text."""
    found = []
    for s in _walk(source):
        try:
            if s.TextBox:
                content = _read_text_box(s)
                if content:
                    found.append((s, content, s.getSize(), s.getPosition()))
        except Exception:  # noqa: BLE001
            continue
    done = 0
    for s, (paras, padding, valign), size, pos in found:
        try:
            if s.TextBox:
                s.TextBox = False
            text = s.getText()
            text.setString("")
            cursor = text.createTextCursor()
            for k, (pprops, portions) in enumerate(paras):
                if k:
                    text.insertControlCharacter(cursor, 0, False)  # PARAGRAPH_BREAK
                _set_all(cursor, pprops)
                for string, cprops in portions:
                    _set_all(cursor, cprops)
                    text.insertString(cursor, string, False)
            _set_all(s, padding)
            _set_all(s, {"TextAutoGrowHeight": False, "TextWordWrap": True})
            if valign is not None:
                _set_all(s, {"TextVerticalAdjust": valign})
            s.setSize(size)
            s.setPosition(pos)
            done += 1
        except Exception:  # noqa: BLE001 – dann bleibt das Textfeld, wie es ist
            continue
    return done


def lengthen_short_arrows(source) -> list:
    """Kurze Linien mit genau einer Pfeilspitze für den SVG-Export verlängern.
    Gibt Rückgängig-Schritte zurück (für restore_arrows)."""
    undo: list = []
    for s in _walk(source):
        try:
            end, start = bool(s.LineEndName), bool(s.LineStartName)
        except Exception:  # noqa: BLE001 – keine Linie
            continue
        if end == start:
            continue  # ohne Pfeil oder mit zweien (dort wanderte eine Spitze)
        width = s.LineEndWidth if end else s.LineStartWidth
        need = max(width, 1) * ARROW_MIN_FACTOR
        try:
            if s.supportsService("com.sun.star.drawing.ConnectorShape"):
                if s.EdgeKind.value != "LINE":
                    continue
                a, b = s.StartPosition, s.EndPosition
                if end:
                    p = _longer(a, b, need)
                    if p:
                        undo.append((s, "StartPosition", a)); s.StartPosition = p
                else:
                    p = _longer(b, a, need)
                    if p:
                        undo.append((s, "EndPosition", b)); s.EndPosition = p
            elif s.supportsService("com.sun.star.drawing.LineShape") or s.supportsService("com.sun.star.drawing.PolyLineShape"):
                poly = s.PolyPolygon
                if len(poly) != 1 or len(poly[0]) < 2:
                    continue
                pts = list(poly[0])
                if end:
                    p = _longer(pts[-2], pts[-1], need)
                    if p and len(pts) == 2:
                        pts[0] = p
                else:
                    p = _longer(pts[1], pts[0], need)
                    if p and len(pts) == 2:
                        pts[1] = p
                if p and len(pts) == 2:
                    undo.append((s, "PolyPolygon", poly)); s.PolyPolygon = (tuple(pts),)
        except Exception:  # noqa: BLE001 – dann bleibt die Linie, wie sie ist
            continue
    return undo


def restore_arrows(undo: list) -> None:
    for s, name, value in reversed(undo):
        try:
            s.setPropertyValue(name, value)
        except Exception:  # noqa: BLE001
            pass

ROTATED_TEXT = re.compile(r'(<text[^>]*transform=")rotate\(([-\d.]+) [-\d.]+ [-\d.]+\)("[^>]*>(?:\s*<tspan[^>]*>)*)')
TEXT_POS = re.compile(r'x="([-\d.]+)" y="([-\d.]+)"')


def fix_rotated_text(svg: str) -> str:
    """Gedrehter Text aus eingebetteten Grafiken (SVM/WMF): LibreOffice dreht ihn im
    SVG um einen falschen Punkt, er landet weit neben der Stelle. Richtig ist die
    Drehung um den Anfang des Textes – dort setzt LibreOffice den Text vor dem Drehen hin."""
    def repl(m: re.Match) -> str:
        pos = TEXT_POS.search(m.group(3))
        return f'{m.group(1)}rotate({m.group(2)} {pos.group(1)} {pos.group(2)}){m.group(3)}' if pos else m.group(0)
    return ROTATED_TEXT.sub(repl, svg)


_IMAGE_RE = re.compile(r'<image x="(-?[\d.]+)" y="(-?[\d.]+)"[^>]*/>')
_BITMAP_USE_RE = re.compile(r'<use transform="translate\((-?[\d.]+), (-?[\d.]+)\)" xlink:href="#bitmap\((\d+)\)"/>')


def fix_bitmap_uses(svg: str) -> str:
    """LibreOffice legt ein Bild, das inhaltsgleich schon vorkam, nicht noch einmal ab,
    sondern schreibt `<use href="#bitmap(N)">` – ohne das Ziel `bitmap(N)` je zu
    definieren; das Bild fehlt dann (z. B. die zweite von zwei gleichen Plaketten).
    Ziel ist das Bild direkt vor dem ersten Verweis; die Verschiebung steht mit
    umgekehrtem Vorzeichen da (Lage = Original − translate). Der Verweis wird eine
    Kopie des Bildes an seiner Stelle."""
    if "#bitmap(" not in svg:
        return svg
    out: list[str] = []
    last: re.Match | None = None
    target: dict[str, re.Match] = {}
    pos = 0
    events = sorted([*_IMAGE_RE.finditer(svg), *_BITMAP_USE_RE.finditer(svg)], key=lambda m: m.start())
    for m in events:
        if m.re is _IMAGE_RE:
            last = m
            continue
        key = m.group(3)
        if f'id="bitmap({key})"' in svg:
            continue  # das Ziel gibt es doch – nichts zu tun
        ref = target.setdefault(key, last) if last is not None else target.get(key)
        if ref is None:
            continue
        x = float(ref.group(1)) - float(m.group(1))
        y = float(ref.group(2)) - float(m.group(2))
        tag = ref.group(0)
        copy = tag[:ref.start(1) - ref.start()] + f"{x:g}" + tag[ref.end(1) - ref.start():ref.start(2) - ref.start()] + f"{y:g}" + tag[ref.end(2) - ref.start():]
        out.append(svg[pos:m.start()])
        out.append(copy)
        pos = m.end()
    out.append(svg[pos:])
    return "".join(out)


# Gleich breite Schriften: Im Browser gilt, was da ist (Calibri unter Windows, sonst Carlito …).
FONT_FALLBACKS = {
    "Carlito": "Carlito, Calibri, sans-serif", "Calibri": "Calibri, Carlito, sans-serif",
    "Caladea": "Caladea, Cambria, serif", "Cambria": "Cambria, Caladea, serif",
    "Liberation Sans": "'Liberation Sans', Arial, Helvetica, sans-serif", "Arial": "Arial, 'Liberation Sans', Helvetica, sans-serif",
    "Liberation Serif": "'Liberation Serif', 'Times New Roman', serif", "Times New Roman": "'Times New Roman', 'Liberation Serif', serif",
    "Liberation Sans Narrow": "'Liberation Sans Narrow', 'Arial Narrow', sans-serif",
    "Liberation Mono": "'Liberation Mono', 'Courier New', monospace",
    "Open Sans": "'Open Sans', sans-serif", "DejaVu Sans": "'DejaVu Sans', Verdana, sans-serif",
}
_FONT_FAMILY_RE = re.compile(r'font-family="([^"]*)"')


def fix_font_families(svg: str) -> str:
    """Bekannte Schriften im SVG mit gleich breiten Ersatzschriften dahinter."""
    def repl(m: re.Match) -> str:
        name = m.group(1).split(",")[0].strip().strip("'")
        return f'font-family="{FONT_FALLBACKS[name]}"' if name in FONT_FALLBACKS else m.group(0)
    return _FONT_FAMILY_RE.sub(repl, svg)


def write_fixed(path: Path) -> None:
    text = path.read_text(encoding="utf-8")
    fixed = fix_font_families(fix_bitmap_uses(fix_rotated_text(text)))
    if fixed != text:
        path.write_text(fixed, encoding="utf-8")


# Linieneigenschaften, die ein Verbinder an seine Ersatzlinie weitergibt.
LINE_PROPS = ("LineStyle", "LineColor", "LineWidth", "LineTransparence", "LineDash", "LineDashName",
              "LineJoint", "LineCap", "LineStartName", "LineStart", "LineStartWidth", "LineStartCenter",
              "LineEndName", "LineEnd", "LineEndWidth", "LineEndCenter")


def _connectors(source) -> list:
    return [s for s in _walk(source) if s.supportsService("com.sun.star.drawing.ConnectorShape")]


def connector_routes(source) -> list:
    """Verlauf jedes Verbinders, wie Writer ihn zeichnet (für fix_connectors)."""
    routes = []
    for c in _connectors(source):
        try:
            routes.append((c.StartPosition, c.PolyPolygonBezier))
        except Exception:  # noqa: BLE001
            routes.append(None)
    return routes


def fix_connectors(draw, page, routes: list) -> None:
    """Verbinder, die an keiner Form hängen, legt Draw beim Einfügen neu (Standard-
    Verbinder: aus „hoch–quer–runter“ wird „quer–hoch–quer“). Sie werden durch eine
    Linie mit dem Verlauf aus Writer ersetzt – nur, wenn die Zuordnung sicher ist."""
    pasted = []
    for i in range(page.getCount()):
        pasted += _connectors(page.getByIndex(i))
    if len(pasted) != len(routes):
        return
    offset = None
    for c, route in zip(pasted, routes):
        if route is None:
            continue
        start, bez = route
        d = (c.StartPosition.X - start.X, c.StartPosition.Y - start.Y)
        if offset is None:
            offset = d
        elif abs(d[0] - offset[0]) > 2 or abs(d[1] - offset[1]) > 2:
            return  # Reihenfolge passt nicht – lieber nichts ändern
    if offset is None:
        return
    for c, route in zip(pasted, routes):
        if route is None or c.EdgeKind.value == "LINE":
            continue  # gerade Verbinder bleiben, wie sie sind
        try:
            if c.StartShape is not None or c.EndShape is not None or c.getString():
                continue
        except Exception:  # noqa: BLE001
            continue
        _start, bez = route
        P = lambda p: uno.createUnoStruct("com.sun.star.awt.Point", p.X + offset[0], p.Y + offset[1])  # noqa: E731
        coords = tuple(tuple(P(p) for p in poly) for poly in bez.Coordinates)
        if c.PolyPolygonBezier.Coordinates and [[(p.X, p.Y) for p in poly] for poly in c.PolyPolygonBezier.Coordinates] \
                == [[(p.X, p.Y) for p in poly] for poly in coords]:
            continue  # unverändert
        line = draw.createInstance("com.sun.star.drawing.OpenBezierShape")
        parent = c.getParent()
        parent.add(line)
        new = uno.createUnoStruct("com.sun.star.drawing.PolyPolygonBezierCoords")
        new.Coordinates = coords
        new.Flags = bez.Flags
        line.PolyPolygonBezier = new
        for name in LINE_PROPS:
            try:
                line.setPropertyValue(name, c.getPropertyValue(name))
            except Exception:  # noqa: BLE001
                pass
        parent.remove(c)


def to_odg(smgr, ctx, desktop, doc, shape, target: Path) -> None:
    """Die Form über die (prozessinterne) Zwischenablage in ein neues Draw-Dokument;
    die Seite wird so groß wie die Zeichnung."""
    routes = connector_routes(shape)
    ctrl = doc.getCurrentController()
    ctrl.select(shape)
    clip = smgr.createInstanceWithContext("com.sun.star.datatransfer.clipboard.SystemClipboard", ctx)
    clip.setContents(ctrl.getTransferable(), None)
    draw = desktop.loadComponentFromURL("private:factory/sdraw", "_blank", 0, (prop("Hidden", True),))
    try:
        disp = smgr.createInstanceWithContext("com.sun.star.frame.DispatchHelper", ctx)
        disp.executeDispatch(draw.getCurrentController().getFrame(), ".uno:Paste", "", 0, ())
        page = draw.getDrawPages().getByIndex(0)
        if page.getCount() == 0:
            raise RuntimeError("nichts eingefügt")
        if routes:
            fix_connectors(draw, page, routes)
        left, top, right, bottom = bounds(page)
        for i in range(page.getCount()):
            s = page.getByIndex(i)
            p = s.getPosition()
            p.X += MARGIN - left
            p.Y += MARGIN - top
            s.setPosition(p)
        for name in ("BorderLeft", "BorderRight", "BorderTop", "BorderBottom"):
            page.setPropertyValue(name, 0)
        page.Width = right - left + 2 * MARGIN
        page.Height = bottom - top + 2 * MARGIN
        draw.storeToURL(target.resolve().as_uri(), (prop("FilterName", "draw8"),))
    finally:
        draw.close(True)


def bounds(page) -> tuple[int, int, int, int]:
    xs, ys, xe, ye = [], [], [], []
    for i in range(page.getCount()):
        s = page.getByIndex(i)
        p, z = s.getPosition(), s.getSize()
        xs.append(p.X); ys.append(p.Y); xe.append(p.X + z.Width); ye.append(p.Y + z.Height)
    return min(xs), min(ys), max(xe), max(ye)


def render_odg(src: Path, out: Path, profile: Path) -> dict:
    """Bearbeitete .odg → SVG aller Formen der ersten Seite."""
    out.mkdir(parents=True, exist_ok=True)
    proc, ctx = start_office(profile)
    try:
        smgr = ctx.ServiceManager
        desktop = smgr.createInstanceWithContext("com.sun.star.frame.Desktop", ctx)
        doc = desktop.loadComponentFromURL(src.resolve().as_uri(), "_blank", 0, (prop("Hidden", True), prop("ReadOnly", True)))
        if doc is None:
            raise RuntimeError("Die Zeichnung ließ sich nicht öffnen.")
        try:
            page = doc.getDrawPages().getByIndex(0)
            if page.getCount() == 0:
                raise RuntimeError("Die Zeichnung ist leer.")
            shapes = smgr.createInstanceWithContext("com.sun.star.drawing.ShapeCollection", ctx)
            for i in range(page.getCount()):
                shapes.add(page.getByIndex(i))
            left, top, right, bottom = bounds(page)
            flt = smgr.createInstanceWithContext("com.sun.star.drawing.GraphicExportFilter", ctx)
            flt.setSourceDocument(shapes)
            target = out / "drawing.svg"
            lengthen_short_arrows(shapes)  # nur gelesen geöffnet, kein Zurücksetzen nötig
            flt.filter((prop("URL", target.resolve().as_uri()), prop("MediaType", "image/svg+xml")))
            if not target.exists() or target.stat().st_size == 0:
                raise RuntimeError("LibreOffice hat kein SVG geschrieben.")
            write_fixed(target)
            result = {"width_mm": round((right - left) / 100, 2), "height_mm": round((bottom - top) / 100, 2)}
        finally:
            doc.close(True)
    finally:
        try:
            desktop.terminate()  # type: ignore[possibly-undefined]
        except Exception:  # noqa: BLE001
            pass
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
    (out / "result.json").write_text(json.dumps(result), encoding="utf-8")
    return result


def export(src: Path, out: Path, profile: Path, with_layouts: bool = False) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    proc, ctx = start_office(profile)
    warnings: list[str] = []
    drawings: list[dict] = []
    groups: list[dict] = []
    try:
        smgr = ctx.ServiceManager
        desktop = smgr.createInstanceWithContext("com.sun.star.frame.Desktop", ctx)
        doc = desktop.loadComponentFromURL(src.resolve().as_uri(), "_blank", 0, (prop("Hidden", True), prop("ReadOnly", False)))
        if doc is None:
            raise RuntimeError("Das Dokument ließ sich nicht öffnen.")
        try:
            page = doc.getDrawPage()
            shapes = [page.getByIndex(i) for i in range(page.getCount())]
            tables = body_tables(doc)
            kinds = [kind_of(shape, tables) for shape in shapes]
            # Lose Formen, die zusammen ein Bild ergeben: gemeinsam exportieren.
            view_cursor = doc.getCurrentController().getViewCursor()
            boxes = {i: box for i, shape in enumerate(shapes)
                     if kinds[i] == "drawing" and (box := layout_box(shape, view_cursor, doc if with_layouts else None))}
            parts: dict[int, list[int]] = {}
            for members in clusters(boxes):
                parts_head = cluster_head(members, boxes, shapes)
                parts[parts_head] = [i for i in members if i != parts_head]
            absorbed = {i for rest in parts.values() for i in rest}
            for i, shape in enumerate(shapes):
                if kinds[i] == "drawing" and inline_text_boxes(shape):
                    try:
                        shape.ZOrder = 10000  # der Textrahmen lag über allem – Writer begrenzt auf ganz oben
                    except Exception:  # noqa: BLE001
                        pass
            n = 0
            drawn: dict[str, list[int]] = {}  # Name → Formen darin (für die Zeichenebenen)
            for index, shape in enumerate(shapes):
                kind = kinds[index]
                if not kind or index in absorbed:
                    continue
                if n >= MAX_DRAWINGS:
                    warnings.append(f"Mehr als {MAX_DRAWINGS} Zeichnungen – der Rest wird nachgebaut.")
                    break
                n += 1
                name = f"lmdraw-{n}"
                target = out / f"{name}.svg"
                members = [shape] + [shapes[i] for i in parts.get(index, [])]
                source = shape
                if len(members) > 1:
                    # Der Export zeichnet in der Reihenfolge der Sammlung – also nach Ebenen.
                    source = smgr.createInstanceWithContext("com.sun.star.drawing.ShapeCollection", ctx)
                    for m in sorted(members, key=lambda m: m.ZOrder):
                        source.add(m)
                try:
                    undo = lengthen_short_arrows(source)
                    try:
                        flt = smgr.createInstanceWithContext("com.sun.star.drawing.GraphicExportFilter", ctx)
                        flt.setSourceDocument(source)
                        flt.filter((prop("URL", target.resolve().as_uri()), prop("MediaType", "image/svg+xml")))
                    finally:
                        restore_arrows(undo)
                    if not target.exists() or target.stat().st_size == 0:
                        raise RuntimeError("leer")
                    write_fixed(target)
                    shape.Name = name
                    drawn[name] = [index, *parts.get(index, [])]
                    for k, m in enumerate(members[1:], start=1):
                        m.Name = f"{name}-teil{k}"
                    if len(members) > 1:
                        left, top, right, bottom = (min(boxes[i][1][0] for i in [index, *parts[index]]),
                                                    min(boxes[i][1][1] for i in [index, *parts[index]]),
                                                    max(boxes[i][1][2] for i in [index, *parts[index]]),
                                                    max(boxes[i][1][3] for i in [index, *parts[index]]))
                        width, height = right - left, bottom - top
                    else:
                        size = shape.getSize()
                        width, height = size.Width, size.Height
                    entry = {"name": name, "file": target.name, "kind": kind,
                             "width_mm": round(width / 100, 2), "height_mm": round(height / 100, 2)}
                    try:
                        to_odg(smgr, ctx, desktop, doc, source, out / f"{name}.odg")
                        entry["odg"] = f"{name}.odg"
                    except Exception as err:  # noqa: BLE001 – dann eben ohne Quelle zum Bearbeiten
                        warnings.append(f"Zeichnung {n}: keine .odg zum Bearbeiten ({err}).")
                    drawings.append(entry)
                except Exception as err:  # noqa: BLE001 – eine Zeichnung, nicht alles
                    warnings.append(f"Zeichnung {n} ließ sich nicht exportieren ({err}).")
            try:
                groups = layouts(doc, shapes, kinds, tables, drawn) if with_layouts else []
            except Exception as err:  # noqa: BLE001 – dann eben ohne Zeichenebenen
                warnings.append(f"Zeichenebenen nicht ermittelt ({err}).")
            doc.storeToURL((out / "marked.odt").resolve().as_uri(), (prop("FilterName", "writer8"),))
        finally:
            doc.close(True)
    finally:
        try:
            desktop.terminate()  # type: ignore[possibly-undefined]
        except Exception:  # noqa: BLE001
            pass
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
    result = {"drawings": drawings, "layouts": groups, "warnings": warnings}
    (out / "result.json").write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
    return result


def main() -> int:
    if len(sys.argv) < 3:
        print(__doc__, file=sys.stderr)
        return 2
    args = sys.argv[1:]
    render = args[0] == "--render"
    if render:
        args = args[1:]
    with_layouts = args[0] == "--layouts"
    if with_layouts:
        args = args[1:]
    if len(args) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    src, out = Path(args[0]), Path(args[1])
    profile = Path(args[2]) if len(args) > 2 else out / "profile"
    try:
        if render:
            print(json.dumps(render_odg(src, out, profile)))
            return 0
        result = export(src, out, profile, with_layouts)
    except Exception as err:  # noqa: BLE001
        print(f"Fehler: {err}", file=sys.stderr)
        return 1
    print(json.dumps({"drawings": len(result["drawings"]), "warnings": result["warnings"]}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
