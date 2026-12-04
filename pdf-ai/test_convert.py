"""Tests für die Nachkorrektur nach OCR – ohne docling: python3 -m unittest pdf-ai/test_convert.py"""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
from convert import fix_ocr_symbols  # noqa: E402


class OcrSymbols(unittest.TestCase):
    def test_fixes(self):
        cases = {
            # aus Abi-Scans (Tesseract deu+eng)
            "R1 = 100 kQ, R2 = 50 kQ": "R1 = 100 kΩ, R2 = 50 kΩ",
            "Lastwiderstand von R = 30,8 Q ersetzt": "Lastwiderstand von R = 30,8 Ω ersetzt",
            "R [kQ]": "R [kΩ]",
            "betrage 10 us, die": "betrage 10 μs, die",
            "Imax = 100 uA belastet": "Imax = 100 μA belastet",
            "C = 4,7uF": "C = 4,7μF",
            "Temperatur 9 = 50°C": "Temperatur ϑ = 50°C",
            "bei 20 *C": "bei 20 °C",
            "nu = 1450 min\"": "nu = 1450 min^{-1}",
            "Drehzahl der Spindel in min”, wenn": "Drehzahl der Spindel in min^{-1}, wenn",
            "na [min’]": "na [min^{-1}]",
            "von COS @> = 0,95": "von cos φ> = 0,95",
            "cos ¢ = 0,8": "cos φ = 0,8",
            "Wirkungsgrad n des Motors": "Wirkungsgrad η des Motors",
            "Wirkungsgrad des Generators Ne = 0,97": "Wirkungsgrad des Generators ηe = 0,97",
            "ne=96%.": "ηe=96%.",
            "@ = 30°": "φ = 30°",
            "AU = 2 V": "ΔU = 2 V",
            "At = 5 ms": "Δt = 5 ms",
            "w = 2nf": "ω = 2·π·f",
            "Wahlschalter $4 =0": "Wahlschalter S4 =0",
            "Rr Rg _1,2kQ-1,25kQ": "Rr Rg _1,2kΩ-1,25kΩ",
            "nx ab 105 min‘)": "nx ab 105 min^{-1})",
            "(1500 min”! 2350": "(1500 min^{-1} 2350",
            "c0sp=0,75": "cos φ=0,75",
            "Ra($ = 5°C)": "Ra(ϑ = 5°C)",
            "AT=T3—T1": "ΔT=T3—T1",
            "Ra=20 KQ und": "Ra=20 kΩ und",
            "Leistungsfaktors cos p und": "Leistungsfaktors cos φ und",
        }
        for raw, want in cases.items():
            with self.subTest(raw=raw):
                self.assertEqual(fix_ocr_symbols(raw), want)

    def test_unchanged(self):
        for text in [
            "um 2 cm im Kreis", "Das Bedienfeld soll um zwei Anzeigen", "1, @ 400 V [A]",
            "nn = 1410 min", "n = 1500 min^{-1}", "n2 = 3,5 s", "Q = 5 As", "Ladung Q", "i = 11,75: 1",
            "Taster AB S3", "A = 3 cm²", "AB = 1", "As = 10", "9 = 9", "2 Q-Bits", "N = 200 Windungen",
            "10 kΩ", "4,7 μF", "η = 0,9", "Kosten 5 $", "5 KW",
        ]:
            with self.subTest(text=text):
                self.assertEqual(fix_ocr_symbols(text), text)


if __name__ == "__main__":
    unittest.main()
