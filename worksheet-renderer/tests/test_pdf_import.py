"""PDF-Import (tools/pdf_import.py): Bildbereiche gedruckter Präsentationen."""
import io
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))

import pypdfium2 as pdfium  # noqa: E402
import pypdfium2.raw as pdfium_c  # noqa: E402
from PIL import Image  # noqa: E402

from unittest import mock  # noqa: E402

import pdf_import  # noqa: E402
from pdf_import import text_to_spec  # noqa: E402


def _jpeg(color: str) -> io.BytesIO:
    buf = io.BytesIO()
    Image.new("RGB", (40, 40), color).save(buf, format="JPEG")
    buf.seek(0)
    return buf


def _image(doc, page, color: str, x: float, y: float, w: float, h: float) -> None:
    img = pdfium.PdfImage.new(doc)
    img.load_jpeg(_jpeg(color), inline=False)
    img.set_matrix(pdfium.PdfMatrix().scale(w, h).translate(x, y))
    page.insert_obj(img)


def _slides(pages: int = 3) -> bytes:
    """Folien im Querformat: ein Bild in vier Kacheln (wie „Microsoft Print to PDF“), oben rechts ein Logo."""
    doc = pdfium.PdfDocument.new()
    for _ in range(pages):
        page = doc.new_page(842, 595)
        for i, color in enumerate(("red", "green", "blue", "orange")):
            _image(doc, page, color, 200 + (i % 2) * 120, 200 + (i // 2) * 80, 120, 80)
        _image(doc, page, "gray", 660, 480, 100, 35)  # Logo, auf jeder Seite gleich
        page.gen_content()
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _text(doc, page, text: str, x: float, y: float, size: float = 18) -> None:
    import ctypes
    obj = pdfium_c.FPDFPageObj_NewTextObj(doc.raw, b"Helvetica", ctypes.c_float(size))
    data = (text + "\0").encode("utf-16-le")
    pdfium_c.FPDFText_SetText(obj, ctypes.cast(ctypes.create_string_buffer(data), ctypes.POINTER(ctypes.c_ushort)))
    pdfium_c.FPDFPageObj_Transform(obj, 1, 0, 0, 1, x, y)
    pdfium_c.FPDFPage_InsertObject(page.raw, obj)


def _photo_slide(text_between: bool) -> bytes:
    """Eine Folie mit drei Fotos (zwei oben, eins unten rechts versetzt) – auf Wunsch Text zwischen den oberen."""
    doc = pdfium.PdfDocument.new()
    page = doc.new_page(842, 595)
    _text(doc, page, "Titel der Folie", 80, 520, 24)
    _image(doc, page, "red", 100, 250, 200, 150)       # oben links (y von unten)
    _image(doc, page, "green", 420, 250, 200, 150)     # oben rechts
    _image(doc, page, "blue", 300, 60, 180, 120)       # unten in der Mitte
    if text_between:
        _text(doc, page, "Text", 330, 320, 18)
    page.gen_content()
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _table_with_picture() -> bytes:
    """Hochformat: Tabelle 2 × 2 mit Linien, in der Kopfzelle rechts ein Bild unter dem Text."""
    doc = pdfium.PdfDocument.new()
    page = doc.new_page(595, 842)
    for x, y, w, h in [(100, 400, 300, 1), (100, 430, 300, 1), (100, 530, 300, 1), (100, 400, 1, 131), (250, 400, 1, 131), (400, 400, 1, 131)]:
        obj = pdfium_c.FPDFPageObj_CreateNewRect(x, y, w, h)
        pdfium_c.FPDFPath_SetDrawMode(obj, 1, False)
        pdfium_c.FPDFPage_InsertObject(page.raw, obj)
    _text(doc, page, "Getriebe 1", 260, 510, 11)
    _text(doc, page, "Moment", 110, 410, 11)
    _text(doc, page, "25", 260, 410, 11)
    _image(doc, page, "red", 270, 440, 70, 50)
    page.gen_content()
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


class TablePictures(unittest.TestCase):
    def test_bild_bleibt_in_der_zelle(self):
        spec, _, _ = text_to_spec(_table_with_picture())
        self.assertEqual([b["type"] for b in spec["content"]], ["table"])
        table = spec["content"][0]
        self.assertEqual(table["rows"], [["Moment", "25"]])
        self.assertEqual(table["header"][0], "")
        self.assertRegex(table["header"][1], r"^Getriebe 1 !\[\]\(data:image/png;base64,[A-Za-z0-9+/=]+\)\{width=2\.5cm\}$")


class SlideFigures(unittest.TestCase):
    def test_kacheln_werden_ein_bild_logo_faellt_weg(self):
        spec, _warnings, _title = text_to_spec(_slides(3))
        images = [b for b in spec["content"] if b["type"] == "image"]
        # Je Seite genau ein Bild: die vier Kacheln zusammen, ohne das Logo der Vorlage.
        self.assertEqual(len(images), 3)
        self.assertEqual(images[0]["width"], "8.5cm")  # 240 pt breit


    @mock.patch.object(pdf_import, "IMPORT_FRAMES", True)
    def test_fotos_ohne_text_dazwischen_werden_bildgruppe(self):
        spec, _warnings, _title = text_to_spec(_photo_slide(False))
        groups = [b for b in spec["content"] if b["type"] == "group"]
        self.assertEqual(len(groups), 1)
        self.assertFalse([b for b in spec["content"] if b["type"] == "image"])
        g = groups[0]
        self.assertEqual(len(g["items"]), 3)
        # 520 × 340 pt: zwei oben nebeneinander, eins darunter – Lage in Prozent der Gruppe.
        self.assertAlmostEqual(g["ratio"], 346 / 526, places=2)
        first = g["items"][0]
        self.assertAlmostEqual(first["x"], 0, delta=0.5)
        self.assertAlmostEqual(first["y"], 0, delta=0.5)
        self.assertAlmostEqual(first["w"], 206 / 526 * 100, delta=1)
        self.assertTrue(all(it["src"].startswith("data:image/png;base64,") for it in g["items"]))

    @mock.patch.object(pdf_import, "IMPORT_FRAMES", True)
    def test_text_zwischen_fotos_trennt(self):
        spec, _warnings, _title = text_to_spec(_photo_slide(True))
        groups = [b for b in spec["content"] if b["type"] == "group"]
        images = [b for b in spec["content"] if b["type"] == "image"]
        # Links oben bleibt für sich; rechts oben und unten in der Mitte (nichts dazwischen) zusammen.
        self.assertEqual(len(images), 1)
        self.assertEqual(len(groups), 1)
        self.assertEqual(len(groups[0]["items"]), 2)


    @mock.patch.object(pdf_import, "IMPORT_FRAMES", True)
    def test_beschriftung_auf_foto_wird_textfenster(self):
        doc = pdfium.PdfDocument.new()
        page = doc.new_page(842, 595)
        _image(doc, page, "navy", 100, 100, 600, 350)
        _text(doc, page, "Beschriftung", 200, 300, 20)
        page.gen_content()
        buf = io.BytesIO()
        doc.save(buf)
        spec, _warnings, _title = text_to_spec(buf.getvalue())
        groups = [b for b in spec["content"] if b["type"] == "group"]
        self.assertEqual(len(groups), 1)
        texts = [it for it in groups[0]["items"] if "text" in it]
        self.assertEqual([t["text"] for t in texts], ["Beschriftung"])
        self.assertFalse([b for b in spec["content"] if b.get("type") == "text" and "Beschriftung" in b.get("text", "")])
        # Etwa 20 pt auf der Folie, die 600 pt breit ist und als 21,2 cm (≈ 600 pt) gedruckt wird.
        self.assertAlmostEqual(texts[0]["size"], 20, delta=1.5)

    def test_seitenumbrueche_aus_dem_pdf(self):
        doc = pdfium.PdfDocument.new()
        for i in range(3):
            page = doc.new_page(595, 842)
            _text(doc, page, f"Seite {i + 1} mit etwas Text", 72, 700, 11)
            page.gen_content()
        buf = io.BytesIO()
        doc.save(buf)
        spec, _warnings, _title = text_to_spec(buf.getvalue())
        types = [b["type"] for b in spec["content"]]
        self.assertEqual(types.count("pagebreak"), 2)
        self.assertNotEqual(types[0], "pagebreak")
        self.assertNotEqual(types[-1], "pagebreak")


    def test_text_neben_bild_wird_spaltenzeile_ohne_ueberschriften(self):
        """Folie: Titel groß, links Aufzählung, rechts ein Foto – Titel fett, darunter zwei Spalten."""
        doc = pdfium.PdfDocument.new()
        page = doc.new_page(842, 595)
        _text(doc, page, "Was ist ein Balkonkraftwerk", 60, 520, 26)
        for k, line in enumerate(["- Mini-Photovoltaikanlage", "- Anschluss über Steckdose", "- Montage ohne Elektriker"]):
            _text(doc, page, line, 60, 420 - 40 * k, 16)
        _image(doc, page, "navy", 480, 250, 300, 220)
        page.gen_content()
        buf = io.BytesIO()
        doc.save(buf)
        spec, _warnings, _title = text_to_spec(buf.getvalue())
        types = [b["type"] for b in spec["content"]]
        self.assertNotIn("group", types)
        self.assertFalse({"section", "task", "subtask", "heading"} & set(types))
        self.assertEqual(spec["content"][0]["text"], "**Was ist ein Balkonkraftwerk**")
        cols = [b for b in spec["content"] if b["type"] == "columns"]
        self.assertEqual(len(cols), 1)
        left, right = cols[0]["blocks"]
        self.assertEqual(left["blocks"][0]["type"], "list")
        self.assertEqual(len(left["blocks"][0]["items"]), 3)
        self.assertEqual(right["blocks"][0]["type"], "image")
        # Breiten nach Anteil, Bild nicht breiter als seine Spalte
        self.assertLessEqual(float(right["blocks"][0]["width"][:-2]), float(right["width"][:-2]))

    def test_ohne_bild_daneben_keine_spalten(self):
        doc = pdfium.PdfDocument.new()
        page = doc.new_page(595, 842)
        _text(doc, page, "Ein Absatz über die ganze Breite der Seite, ganz normal.", 72, 700, 11)
        _image(doc, page, "red", 150, 400, 300, 200)
        page.gen_content()
        buf = io.BytesIO()
        doc.save(buf)
        spec, _warnings, _title = text_to_spec(buf.getvalue())
        self.assertEqual([b["type"] for b in spec["content"]], ["text", "image"])


class FormelTest(unittest.TestCase):
    def test_formel_als_latex(self):
        self.assertEqual(pdf_import.to_latex("U = R · I"), r"U = R \cdot I")
        self.assertEqual(pdf_import.to_latex("ω = 2π·f"), r"\omega = 2 \pi \cdot f")
        self.assertEqual(pdf_import.to_latex("ΔU = 1,5 V"), r"\Delta U = 1{,}5 V")
        self.assertEqual(pdf_import.to_latex("P = U² / R"), "P = U^2 / R")
        self.assertIsNone(pdf_import.to_latex("U ≈ 1,5 V"))  # ohne „=“ keine Formel
        self.assertIsNone(pdf_import.to_latex("x = 5 %"))  # % wäre in LaTeX ein Kommentar


if __name__ == "__main__":
    unittest.main()


def _block_pdf() -> bytes:
    """A4 hoch: Satz Fließtext, darunter ein Funktionsbaustein – grauer Kasten mit Namen (groß) und Anschlüssen."""
    doc = pdfium.PdfDocument.new()
    page = doc.new_page(595, 842)
    _text(doc, page, "Erstellen Sie den Funktionsbaustein und programmieren Sie die Schritte.", 70, 760, 11)
    rect = pdfium_c.FPDFPageObj_CreateNewRect(250, 450, 200, 140)
    pdfium_c.FPDFPageObj_SetFillColor(rect, 210, 210, 210, 255)
    pdfium_c.FPDFPageObj_SetStrokeColor(rect, 0, 0, 0, 255)
    pdfium_c.FPDFPath_SetDrawMode(rect, 1, 1)
    pdfium_c.FPDFPage_InsertObject(page.raw, rect)
    for y in (520, 505, 490):  # Anschlüsse links
        line = pdfium_c.FPDFPageObj_CreateNewPath(200, y)
        pdfium_c.FPDFPath_LineTo(line, 250, y)
        pdfium_c.FPDFPageObj_SetStrokeColor(line, 0, 0, 0, 255)
        pdfium_c.FPDFPath_SetDrawMode(line, 0, 1)
        pdfium_c.FPDFPage_InsertObject(page.raw, line)
    _text(doc, page, "fbMotorStart", 300, 560, 18)
    _text(doc, page, "EN", 255, 518, 9)
    _text(doc, page, "xINIT", 255, 503, 9)
    page.gen_content()
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


class TextInDrawnBox(unittest.TestCase):
    def test_grosser_name_im_kasten_bleibt_im_bild(self):
        spec, _warnings, _title = text_to_spec(_block_pdf())
        outside = " ".join(str(b.get("text") or b.get("title") or "") for b in spec["content"] if b["type"] != "image")
        self.assertIn("Funktionsbaustein", outside)
        self.assertNotIn("fbMotorStart", outside)
        self.assertTrue(any(b["type"] == "image" for b in spec["content"]))
