"""Tests für den Renderer-Dienst.

    .venv/bin/python -m unittest discover -s tests

Startet server.py im selben Prozess auf einem freien Port. PDF-Tests laufen nur,
wenn LibreOffice installiert ist.
"""

from __future__ import annotations

import base64
import io
import json
import re
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
import zipfile
from http.server import ThreadingHTTPServer
from pathlib import Path

import yaml

os.environ["WORKSHEET_RENDERER_TOKEN"] = "test-token"
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server  # noqa: E402  (Token muss vorher gesetzt sein)

BEISPIEL = yaml.safe_load((Path(__file__).parent / "beispiel.yaml").read_text(encoding="utf-8"))


class RendererTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()

    def request(self, path, body=None, token="test-token"):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.base + path, data=data)
        if token:
            req.add_header("Authorization", f"Bearer {token}")
        try:
            with urllib.request.urlopen(req, timeout=180) as res:
                return res.status, json.loads(res.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def content_xml(self, b64):
        return zipfile.ZipFile(io.BytesIO(base64.b64decode(b64))).read("content.xml").decode()

    def test_health(self):
        status, body = self.request("/health")
        self.assertEqual(status, 200)
        self.assertEqual(body["api"], 2)
        self.assertIn("soffice", body)
        self.assertIn("drawings", body)

    @unittest.skipUnless(server.soffice_available() and Path(server.UNO_PYTHON).exists()
                         and os.system(f"{server.UNO_PYTHON} -c 'import uno' >/dev/null 2>&1") == 0,
                         "LibreOffice bzw. python3-uno nicht installiert")
    def test_zeichnungen_als_svg(self):
        """Eine Form im Text wird lmdraw-1 mit SVG; eine Form in der Kopfzeile bleibt außen vor."""
        ns = ('xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" '
              'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" '
              'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" '
              'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" '
              'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" office:version="1.3"')
        rect = ('<draw:rect text:anchor-type="paragraph" draw:name="{n}" svg:width="4cm" svg:height="2cm" '
                'svg:x="0cm" svg:y="0cm"><text:p>{t}</text:p></draw:rect>')
        content = (f'<?xml version="1.0" encoding="UTF-8"?><office:document-content {ns}><office:body><office:text>'
                   f'<text:p>Vorher{rect.format(n="Form1", t="Kasten")}</text:p></office:text></office:body></office:document-content>')
        styles = (f'<?xml version="1.0" encoding="UTF-8"?><office:document-styles {ns}><office:master-styles>'
                  '<style:master-page style:name="Standard"><style:header>'
                  f'<text:p>Kopf{rect.format(n="Logo", t="Schule")}</text:p></style:header></style:master-page>'
                  '</office:master-styles></office:document-styles>')
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("mimetype", "application/vnd.oasis.opendocument.text", compress_type=zipfile.ZIP_STORED)
            z.writestr("content.xml", content)
            z.writestr("styles.xml", styles)
            z.writestr("META-INF/manifest.xml", '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest '
                       'xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">'
                       '<manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/>'
                       '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>'
                       '<manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/></manifest:manifest>')
        status, body = self.request("/export-drawings", {"odt": base64.b64encode(buf.getvalue()).decode()})
        self.assertEqual(status, 200, body)
        self.assertEqual([d["name"] for d in body["drawings"]], ["lmdraw-1"])
        self.assertIn(b"<svg", base64.b64decode(body["drawings"][0]["svg"]))
        self.assertAlmostEqual(body["drawings"][0]["width_mm"], 40, delta=1)
        self.assertIn('draw:name="lmdraw-1"', self.content_xml(body["odt"]))
        # Die .odg zum Bearbeiten – und zurück ins SVG
        odg = body["drawings"][0]["odg"]
        self.assertTrue(zipfile.ZipFile(io.BytesIO(base64.b64decode(odg))).read("mimetype").startswith(b"application/vnd.oasis.opendocument.graphics"))
        status, back = self.request("/render-drawing", {"odg": odg})
        self.assertEqual(status, 200, back)
        self.assertIn(b"<svg", base64.b64decode(back["svg"]))
        self.assertAlmostEqual(back["width_mm"], 40, delta=1)

    @unittest.skipUnless(server.soffice_available(), "LibreOffice nicht installiert")
    def test_vorlage_messen(self):
        """measure: Probeblatt statt Inhalt; Textbeginn wächst mit der Kopfzeile, Satzhöhe passt zur Seite."""
        status, body = self.request("/render", {"spec": {"title": "Probe", "content": []}, "measure": True})
        self.assertEqual(status, 200, body)
        m = body["measure"]
        self.assertNotIn("files", body)
        self.assertAlmostEqual(m["bodyTopCm"], 2.66, delta=0.15)   # Grundvorlage: Rand 1,27 + Kopf 1,23
        self.assertAlmostEqual(m["bodyBottomCm"], 28.7, delta=0.2)
        self.assertGreater(m["linesPerPage"], 40)
        st = m["styles"]
        self.assertEqual(st["text"]["pt"], 11)
        self.assertAlmostEqual(st["text"]["lineCm"], 0.51, delta=0.02)
        self.assertAlmostEqual(st["h1"]["aboveCm"], 0.423, delta=0.03)   # Heading: 0,423 / 0,212 cm
        self.assertAlmostEqual(st["h1"]["belowCm"], 0.212, delta=0.03)
        # Seitenumbruch ohne Leerzeile: der folgende Absatz beginnt die Seite
        self.assertLess(m["afterBreakCm"], 0.05)
        # Schreibfeld: 0,2 cm über und unter (zwischen Text), neben Überschriften nur der größere Abstand
        self.assertAlmostEqual(m["karo"]["betweenTextCm"], 0.4, delta=0.05)
        self.assertAlmostEqual(m["karo"]["betweenHeadingsCm"], st["h3"]["aboveCm"] + st["h3"]["belowCm"], delta=0.05)
        # Bereich im Querformat: gleiche Schrift, breiter, niedriger; Kopfzeile gleich hoch
        r = m["rotated"]
        self.assertEqual(r["orientation"], "landscape")
        self.assertGreater(r["pageWidthCm"], r["pageHeightCm"])
        self.assertAlmostEqual(r["bodyTopCm"], m["bodyTopCm"], delta=0.15)
        self.assertAlmostEqual(r["bodyBottomCm"], 21.0 - (29.7 - m["bodyBottomCm"]), delta=0.3)
        self.assertGreater(r["textWidthCm"], m["textWidthCm"] + 8)
        self.assertEqual(r["styles"]["text"]["pt"], 11)
        # Vorlage mit drei Zeilen mehr in der Kopfzeile: Text beginnt rund 1,5 cm tiefer.
        src = zipfile.ZipFile(server.GEN / "templates" / "Grundvorlage.ott")
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            for info in src.infolist():
                data = src.read(info.filename)
                if info.filename == "styles.xml":
                    data = data.decode().replace("</style:header>", "<text:p>A</text:p><text:p>B</text:p><text:p>C</text:p></style:header>", 1).encode()
                z.writestr(info, data, compress_type=zipfile.ZIP_STORED if info.filename == "mimetype" else zipfile.ZIP_DEFLATED)
        status, body = self.request("/render", {"spec": {"title": "Probe", "content": []}, "measure": True,
                                                "template": base64.b64encode(buf.getvalue()).decode()})
        self.assertEqual(status, 200, body)
        self.assertAlmostEqual(body["measure"]["bodyTopCm"] - m["bodyTopCm"], 1.5, delta=0.3)
        self.assertLess(body["measure"]["linesPerPage"], m["linesPerPage"])

    def test_ohne_token_abgelehnt(self):
        status, _ = self.request("/render", {"spec": BEISPIEL}, token="falsch")
        self.assertEqual(status, 401)

    def test_odt_und_loesung(self):
        status, body = self.request("/render", {"spec": BEISPIEL, "outputs": ["odt", "loesung"]})
        self.assertEqual(status, 200, body)
        self.assertEqual(set(body["files"]), {"odt", "loesung"})
        blatt = self.content_xml(body["files"]["odt"])
        self.assertIn("Ohmsches Gesetz", blatt)
        self.assertNotIn("{{INHALT}}", blatt)

    def test_titel_aus_kurs(self):
        spec = {k: v for k, v in BEISPIEL.items() if k not in ("kurs", "titelmuster")}
        course = {"kurs": "Physik", "titelmuster": "{kurs} {nummer} – {titel}"}
        status, body = self.request("/render", {"spec": spec, "course": course, "outputs": ["odt"]})
        self.assertEqual(status, 200, body)
        styles = zipfile.ZipFile(io.BytesIO(base64.b64decode(body["files"]["odt"]))).read("styles.xml").decode()
        self.assertIn("Physik 1 – Beispielblatt", styles)

    def test_mitgeschickte_datei(self):
        spec = {"titel": "Code", "content": [{"type": "code", "file": "quellcodes/a.ino"}]}
        files = {"quellcodes/a.ino": base64.b64encode(b"void setup() {}").decode()}
        status, body = self.request("/render", {"spec": spec, "files": files, "outputs": ["odt"]})
        self.assertEqual(status, 200, body)
        self.assertIn("void setup() {}", self.content_xml(body["files"]["odt"]))

    def test_bilder_in_tabellenzellen(self):
        """Baustein links, Diagramm rechts: Die Bilder stehen in ihren Zellen, die Spalten passen dazu."""
        bild = base64.b64encode((Path(__file__).parent / "bild.png").read_bytes()).decode()
        spec = {"titel": "Zeitglieder", "content": [{"type": "table", "rows": [[
            {"text": "Netzwerk 1:", "images": [{"file": "bilder/ton.png", "width": "6cm"}]},
            {"text": "", "images": [{"file": "bilder/diagramm.png", "width": "9cm"}]},
        ]]}]}
        files = {"bilder/ton.png": bild, "bilder/diagramm.png": bild}
        status, body = self.request("/render", {"spec": spec, "files": files, "outputs": ["odt"]})
        self.assertEqual(status, 200, body)
        xml = self.content_xml(body["files"]["odt"])
        cells = xml.split("<table:table-cell")[1:]
        self.assertEqual(len(cells), 2)
        self.assertIn("Netzwerk 1:", cells[0])
        self.assertIn("<draw:frame", cells[0])
        self.assertIn("<draw:frame", cells[1])
        self.assertIn('svg:width="9.00cm"', cells[1])

    def test_dateiname_mit_punkten_abgelehnt(self):
        files = {"../x.txt": base64.b64encode(b"x").decode()}
        status, body = self.request("/render", {"spec": BEISPIEL, "files": files})
        self.assertEqual(status, 400)
        self.assertIn("Unzulässiger Dateiname", body["error"])

    def test_kein_zugriff_ausserhalb(self):
        spec = {"titel": "X", "content": [{"type": "code", "file": "/etc/hostname"}]}
        status, body = self.request("/render", {"spec": spec, "outputs": ["odt"]})
        self.assertEqual(status, 422)
        self.assertIn("außerhalb", body["error"])

    def test_fehlende_datei(self):
        spec = {"titel": "X", "content": [{"type": "code", "file": "fehlt.txt"}]}
        status, body = self.request("/render", {"spec": spec, "outputs": ["odt"]})
        self.assertEqual(status, 422)
        self.assertIn("Datei nicht gefunden: fehlt.txt", body["error"])

    def test_spec_ohne_content(self):
        status, body = self.request("/render", {"spec": {"titel": "leer"}})
        self.assertEqual(status, 400)

    def test_unbekannte_ausgabe(self):
        status, _ = self.request("/render", {"spec": BEISPIEL, "outputs": ["docx"]})
        self.assertEqual(status, 400)

    def test_eigene_vorlage(self):
        vorlage = (server.GEN / "templates" / "Grundvorlage.ott").read_bytes()
        status, body = self.request("/render", {"spec": BEISPIEL, "outputs": ["odt"],
                                                "template": base64.b64encode(vorlage).decode()})
        self.assertEqual(status, 200, body)

    def test_inspect(self):
        vorlage = (server.GEN / "templates" / "Grundvorlage.ott").read_bytes()
        status, body = self.request("/inspect", {"template": base64.b64encode(vorlage).decode()})
        self.assertEqual(status, 200, body)
        self.assertTrue(body["hasTitle"] and body["hasContent"])
        self.assertIn("Heading_20_1", body["paragraphStyles"])
        status, _ = self.request("/inspect", {"template": base64.b64encode(b"kein zip").decode()})
        self.assertEqual(status, 400)

    def test_skript(self):
        sheets = [{"titel": "Erstes Blatt", "spec": BEISPIEL}, {"titel": "Zweites Blatt", "spec": {"content": [{"type": "section", "text": "Nur Text"}]}}]
        status, body = self.request("/render-script", {"sheets": sheets, "course": {"kurs": "Probe", "autor": "M. M."},
                                                       "skript": {"titel": "Probe-Skript"}, "outputs": ["odt", "loesung"]})
        self.assertEqual(status, 200, body)
        content = self.content_xml(body["files"]["odt"])
        self.assertIn("Erstes Blatt", content)
        self.assertIn("Zweites Blatt", content)
        self.assertIn("Inhaltsverzeichnis", content)
        status, _ = self.request("/render-script", {"sheets": []})
        self.assertEqual(status, 400)

    @unittest.skipUnless(server.soffice_available(), "LibreOffice nicht installiert")
    def test_pdf(self):
        status, body = self.request("/render", {"spec": BEISPIEL, "outputs": ["pdf", "loesung_pdf"]})
        self.assertEqual(status, 200, body)
        for key in ("pdf", "loesung_pdf"):
            self.assertTrue(base64.b64decode(body["files"][key]).startswith(b"%PDF"))

    @unittest.skipUnless(server.soffice_available(), "LibreOffice nicht installiert")
    def test_querformat_bereich(self):
        """orientation: eigene gedrehte Seiten mit derselben Kopfzeile, ohne leere Seiten davor/dazwischen/danach;
        Schreibfeld im Querformat so breit wie die Querzeile."""
        import pypdfium2 as pdfium

        def pages(content):
            status, body = self.request("/render", {"spec": {"title": "Q", "content": content}, "outputs": ["pdf", "odt"]})
            self.assertEqual(status, 200, body)
            pdf = pdfium.PdfDocument(base64.b64decode(body["files"]["pdf"]))
            sizes = ["quer" if pdf[i].get_width() > pdf[i].get_height() else "hoch" for i in range(len(pdf))]
            texts = [pdf[i].get_textpage().get_text_range() for i in range(len(pdf))]
            return sizes, texts, base64.b64decode(body["files"]["odt"])

        quer = lambda *blocks: {"type": "orientation", "orientation": "landscape", "blocks": list(blocks)}
        sizes, texts, odt = pages([{"type": "text", "text": "VORHER"}, quer({"type": "text", "text": "QUERTEXT"}, {"type": "karo", "lines": 2}),
                                   {"type": "text", "text": "NACHHER"}])
        self.assertEqual(sizes, ["hoch", "quer", "hoch"])
        self.assertIn("QUERTEXT", texts[1])
        self.assertIn("NACHHER", texts[2])
        self.assertIn("Q", texts[1])  # Kopfzeile (Titel) auch auf der Querseite
        content = zipfile.ZipFile(io.BytesIO(odt)).read("content.xml").decode()
        cols = re.findall(r'table:number-columns-repeated="(\d+)"', content)
        self.assertTrue(any(int(c) > 40 for c in cols), cols)  # Karo über die Querbreite
        # Anfang, zwei hintereinander, Ende: keine leeren Seiten
        sizes, texts, _ = pages([quer({"type": "text", "text": "EINS"}), quer({"type": "text", "text": "ZWEI"})])
        self.assertEqual(sizes, ["quer", "quer"])
        self.assertIn("EINS", texts[0])
        # Eigener Seitenumbruch direkt davor: keine zusätzliche Seite
        sizes, _, _ = pages([{"type": "text", "text": "A"}, {"type": "pagebreak"}, quer({"type": "text", "text": "B"})])
        self.assertEqual(sizes, ["hoch", "quer"])
        # Skript/Heft: Bereich in einem Blatt, gleiche Kopfzeile, danach wieder hoch
        sheets = [{"titel": "Eins", "spec": {"content": [quer({"type": "text", "text": "QUERSKRIPT"})]}},
                  {"titel": "Zwei", "spec": {"content": [{"type": "text", "text": "HOCHSKRIPT"}]}}]
        status, body = self.request("/render-script", {"sheets": sheets, "course": {"kurs": "Probe"}, "skript": {"titel": "S"},
                                                       "outputs": ["pdf"]})
        self.assertEqual(status, 200, body)
        pdf = pdfium.PdfDocument(base64.b64decode(body["files"]["pdf"]))
        text = lambda quer_: "".join(pdf[i].get_textpage().get_text_range() for i in range(len(pdf))
                                     if (pdf[i].get_width() > pdf[i].get_height()) == quer_)
        self.assertIn("QUERSKRIPT", text(True))
        self.assertIn("HOCHSKRIPT", text(False))
        self.assertNotIn("HOCHSKRIPT", text(True))

    # ---- PDF-Import ----

    def test_import_kein_pdf(self):
        status, body = self.request("/import-pdf", {"pdf": base64.b64encode(b"hallo").decode(), "mode": "text"})
        self.assertEqual(status, 422)
        self.assertIn("kein PDF", body["error"])

    def test_import_seiten_als_bilder(self):
        import pypdfium2 as pdfium
        doc = pdfium.PdfDocument.new()
        doc.new_page(595, 842)
        doc.new_page(595, 842)
        buf = io.BytesIO()
        doc.save(buf)
        status, body = self.request("/import-pdf", {"pdf": base64.b64encode(buf.getvalue()).decode(), "mode": "pages"})
        self.assertEqual(status, 200, body)
        self.assertEqual([b["type"] for b in body["spec"]["content"]], ["image", "pagebreak", "image"])
        self.assertTrue(body["spec"]["content"][0]["src"].startswith("data:image/jpeg;base64,"))

    @unittest.skipUnless(server.soffice_available(), "LibreOffice nicht installiert")
    def test_import_hin_und_zurueck(self):
        """Beispielblatt drucken und wieder einlesen: Gliederung und Code kommen zurück."""
        status, body = self.request("/render", {"spec": BEISPIEL, "outputs": ["pdf"]})
        self.assertEqual(status, 200, body)
        status, body = self.request("/import-pdf", {"pdf": body["files"]["pdf"], "mode": "text"})
        self.assertEqual(status, 200, body)
        blocks = body["spec"]["content"]
        titles = [b.get("text") or b.get("title") for b in blocks if b["type"] in ("section", "task")]
        self.assertIn("Worum es geht", titles)
        self.assertIn("Ohmsches Gesetz", titles)
        self.assertTrue(any(b["type"] == "karo" for b in blocks))


    def test_pdf_zeichnungen_braucht_bereiche(self):
        status, body = self.request("/export-pdf-figures", {"pdf": base64.b64encode(b"%PDF").decode(), "page": 0, "figures": []})
        self.assertEqual(status, 400)

    @unittest.skipUnless(server.soffice_available() and Path(server.UNO_PYTHON).exists()
                         and os.system(f"{server.UNO_PYTHON} -c 'import uno' >/dev/null 2>&1") == 0,
                         "LibreOffice bzw. python3-uno nicht installiert")
    def test_pdf_bereich_als_gruppierte_zeichnung(self):
        """Ein in Kacheln zerlegtes Bild einer Folie wird EINE Gruppe in einer .odg (und ein SVG)."""
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from test_pdf_import import _slides
        pdf = base64.b64encode(_slides(1)).decode()
        status, body = self.request("/export-pdf-figures", {"pdf": pdf, "page": 0, "figures": [
            {"id": "f1", "box": [197, 232, 443, 398]}]})
        self.assertEqual(status, 200, body)
        self.assertEqual([f["id"] for f in body["figures"]], ["f1"])
        fig = body["figures"][0]
        self.assertAlmostEqual(fig["width_mm"], 240 * 25.4 / 72, delta=3)
        with zipfile.ZipFile(io.BytesIO(base64.b64decode(fig["odg"]))) as z:
            content = z.read("content.xml").decode("utf-8")
        self.assertEqual(content.count("<draw:g"), 1)  # gruppiert – das Logo daneben ist nicht dabei
        self.assertIn("<svg", base64.b64decode(fig["svg"]).decode("utf-8", "replace"))

    def test_querformat_breite(self):
        """Vorlage A4 quer: „ganze Breite“ (16,5 cm) und Schreibfelder füllen die Zeile, nichts wird breiter als die Seite."""
        import re
        from odf.opendocument import load
        from odf.style import PageLayout, PageLayoutProperties
        doc = load(str(Path(server.__file__).parent / "templates" / "Grundvorlage.ott"))
        for pl in doc.getElementsByType(PageLayout):
            for p in pl.getElementsByType(PageLayoutProperties):
                p.setAttribute("pagewidth", "29.7cm")
                p.setAttribute("pageheight", "21.001cm")
        buf = io.BytesIO()
        doc.save(buf)
        from PIL import Image
        wide = io.BytesIO()
        Image.new("RGB", (400, 100), "white").save(wide, "PNG")  # flach: passt in der Höhe
        png = base64.b64encode(wide.getvalue()).decode()
        spec = {"content": [{"type": "image", "file": "bild.png", "width": "16.5cm"},
                            {"type": "image", "file": "bild.png", "width": "8cm"},
                            {"type": "image", "file": "bild.png", "width": "40cm"},
                            {"type": "karo", "lines": 2}]}
        status, body = self.request("/render", {"spec": spec, "outputs": ["odt"], "files": {"bild.png": png},
                                                "template": base64.b64encode(buf.getvalue()).decode()})
        self.assertEqual(status, 200, body)
        content = zipfile.ZipFile(io.BytesIO(base64.b64decode(body["files"]["odt"]))).read("content.xml").decode()
        self.assertEqual(re.findall(r'draw:name="Bild\d+"[^>]*?svg:width="([\d.]+cm)"', content), ["25.00cm", "8.00cm", "25.00cm"])
        self.assertIn('style:width="25.000cm"', content)  # Karo über die ganze Zeile
        # Tabellen und Kästen ebenso; eine feste Breite bleibt.
        status, body = self.request("/render", {"spec": {"content": [
            {"type": "table", "header": ["A", "B"], "rows": [["1", "2"]]},
            {"type": "table", "width": 22, "rows": [["x", "y"]]},
            {"type": "box", "title": "Merke", "blocks": [{"type": "text", "text": "K"}]}]},
            "outputs": ["odt"], "template": base64.b64encode(buf.getvalue()).decode()})
        self.assertEqual(status, 200, body)
        content = zipfile.ZipFile(io.BytesIO(base64.b64decode(body["files"]["odt"]))).read("content.xml").decode()
        widths = re.findall(r'style:family="table"[^>]*>\s*<style:table-properties[^>]*?style:width="([\d.]+)cm"', content)
        self.assertEqual(sorted(float(w) for w in widths), [22.0, 25.0, 25.0])

    def test_bildgruppe(self):
        """Bildgruppe: eine echte Gruppe (draw:g) im Textfluss, Bilder an ihrer Stelle in Prozent der Gruppe."""
        import re
        from PIL import Image
        buf = io.BytesIO()
        Image.new("RGB", (200, 100), "red").save(buf, "PNG")
        png = base64.b64encode(buf.getvalue()).decode()
        spec = {"content": [{"type": "group", "width": "16cm", "ratio": 0.5, "caption": "Zwei Bilder", "items": [
            {"file": "a.png", "x": 0, "y": 0, "w": 50, "h": 50},
            {"file": "b.png", "x": 50, "y": 50, "w": 50, "h": 50}]}]}
        status, body = self.request("/render", {"spec": spec, "outputs": ["odt"], "files": {"a.png": png, "b.png": png}})
        self.assertEqual(status, 200, body)
        content = self.content_xml(body["files"]["odt"])
        self.assertEqual(len(re.findall(r'<draw:g [^>]*text:anchor-type="as-char"', content)), 1)
        frames = re.findall(r'draw:name="Bildgruppe1_\d"[^>]*', content)
        self.assertEqual(len(frames), 2)
        self.assertIn('svg:x="8.000cm"', frames[1])
        self.assertIn('svg:y="4.000cm"', frames[1])
        self.assertIn('svg:width="8.000cm"', frames[1])
        self.assertIn("Zwei Bilder", content)

    def test_schriftgroessen_im_text(self):
        """[Text]{14pt} und mit Farbe – eigene Zeichenvorlage mit fo:font-size; unbekannte Größe bleibt wörtlich."""
        spec = {"content": [{"type": "text", "text": "Klein [gross]{14pt} und [bunt]{blau,hl-gelb,24pt} und [nein]{22pt}"}]}
        status, body = self.request("/render", {"spec": spec, "outputs": ["odt"]})
        self.assertEqual(status, 200, body)
        content = self.content_xml(body["files"]["odt"])
        self.assertIn('fo:font-size="14pt"', content)
        self.assertIn('fo:font-size="24pt"', content)
        self.assertIn("[nein]{22pt}", content)
        self.assertNotIn("[gross]", content)

    def test_zeichenrahmen_textfenster_und_lage(self):
        """Textfenster als Form mit Text in der Gruppe (Schrift der Vorlage, Größe, Farbe); Rahmen rechtsbündig."""
        import re
        from PIL import Image
        buf = io.BytesIO()
        Image.new("RGB", (200, 100), "red").save(buf, "PNG")
        png = base64.b64encode(buf.getvalue()).decode()
        spec = {"content": [{"type": "group", "width": "16cm", "ratio": 0.5, "align": "right", "border": True, "items": [
            {"file": "a.png", "x": 0, "y": 0, "w": 50, "h": 100},
            {"text": "Wechsel**richter**\nzweite Zeile", "x": 55, "y": 0, "w": 40, "h": 30, "size": 14, "color": "weiss", "fill": "gelb"}]},
            {"type": "image", "file": "a.png", "width": "4cm", "align": "center", "caption": "Mitte"}]}
        status, body = self.request("/render", {"spec": spec, "outputs": ["odt"], "files": {"a.png": png}})
        self.assertEqual(status, 200, body)
        content = self.content_xml(body["files"]["odt"])
        self.assertEqual(content.count("<draw:custom-shape"), 1)
        self.assertEqual(content.count("<draw:rect"), 1)  # Rand des Rahmens
        self.assertIn("Wechsel", content)
        self.assertIn("zweite Zeile", content)
        style = re.search(r'<style:style style:name="AB_Rahmen_[^"]*"[^>]*>.*?</style:style>', content, re.S).group(0)
        self.assertIn('fo:font-size="14.0pt"', style)
        self.assertIn('style:font-name="Arial"', style)
        self.assertIn('fo:color="#ffffff"', style)
        self.assertIn('fo:text-align="right"', re.search(r'<style:style style:name="AB_Right_Standard".*?</style:style>', content, re.S).group(0))
        # Bild mittig samt Unterschrift: Die Vorlage „zusammenhalten“ behält die Ausrichtung.
        keep = re.search(r'<style:style style:name="AB_Zusammenhalten_AB_Center_Standard".*?</style:style>', content, re.S).group(0)
        self.assertIn('fo:text-align="center"', keep)
        self.assertIn('fo:keep-with-next="always"', keep)

    # ---- Word nach .odt ----

    def test_umwandeln_nur_word(self):
        status, body = self.request("/convert-odt", {"file": base64.b64encode(b"x").decode(), "name": "a.exe"})
        self.assertEqual(status, 400)
        self.assertIn(".docx", body["error"])
        self.assertIn(".pptx", body["error"])

    @unittest.skipUnless(server.soffice_available(), "LibreOffice nicht installiert")
    def test_umwandeln_docx(self):
        """Beispielblatt als .odt erzeugen, mit LibreOffice nach .docx – und über den Dienst zurück."""
        import shutil, subprocess, tempfile
        status, body = self.request("/render", {"spec": BEISPIEL, "outputs": ["odt"]})
        self.assertEqual(status, 200, body)
        tmp = Path(tempfile.mkdtemp())
        try:
            (tmp / "blatt.odt").write_bytes(base64.b64decode(body["files"]["odt"]))
            soffice = shutil.which("soffice") or shutil.which("libreoffice")
            subprocess.run([soffice, f"-env:UserInstallation={(tmp / 'profil').as_uri()}", "--headless",
                            "--convert-to", "docx", "--outdir", str(tmp), str(tmp / "blatt.odt")],
                           check=True, capture_output=True, timeout=120)
            docx = (tmp / "blatt.docx").read_bytes()
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        status, body = self.request("/convert-odt", {"file": base64.b64encode(docx).decode(), "name": "Blatt.DOCX"})
        self.assertEqual(status, 200, body)
        self.assertIn("Ohmsches Gesetz", self.content_xml(body["odt"]))



class RunIsolatedTest(unittest.TestCase):
    """Enkel (wie soffice.bin hinter dem soffice-Skript) bleiben nicht zurück."""

    def test_enkel_werden_beendet(self):
        proc = server.run_isolated(["sh", "-c", "sleep 30 >/dev/null 2>&1 & echo $!"], capture_output=True, text=True, timeout=10)
        pid = int(proc.stdout.strip())
        for _ in range(50):
            try:
                os.kill(pid, 0)
            except ProcessLookupError:
                break
            if Path(f"/proc/{pid}/stat").read_text().split()[2] == "Z":
                break  # beendet, nur noch nicht abgeholt (das macht im Container tini)
            time.sleep(0.05)
        else:
            self.fail("sleep läuft noch")

    def test_zeitueberschreitung_beendet_die_gruppe(self):
        with self.assertRaises(subprocess.TimeoutExpired):
            server.run_isolated(["sh", "-c", "sleep 30"], timeout=0.2)

    def test_eigenes_tmpdir(self):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d) / ".tmp"
            proc = server.run_isolated(["sh", "-c", "echo $TMPDIR"], capture_output=True, text=True, timeout=10, tmp=tmp)
            self.assertEqual(proc.stdout.strip(), str(tmp))
            self.assertTrue(tmp.is_dir())


if __name__ == "__main__":
    unittest.main()
