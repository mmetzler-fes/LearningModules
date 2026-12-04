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
            "Lastwiderstand von R = 30,8 Q ersetzt": "Lastwiderstand von R = 30,8 Ω ersetzt",
            "R [kQ]": "R [kΩ]",
            "betrage 10 us, die": "betrage 10 μs, die",
            "Imax = 100 uA belastet": "I_{max} = 100 μA belastet",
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
            "Flächenpressung Pazui 15 N/mm?": "Flächenpressung p_{zul} 15 N/mm²",
            "Flächenpressung Pzu = 20 N/mm": "Flächenpressung p_{zul} = 20 N/mm²",
            "Abscheren Pzut 200N/mm?": "Abscheren Pzut 200N/mm²",
            "Zugfestigkeit von Rm = 780 N/mm": "Zugfestigkeit von Rm = 780 N/mm²",
            "Spannung [N/mm?]": "Spannung [N/mm²]",
            "g = 9,81 m/s?.": "g = 9,81 m/s²." ,
            "Volumen 5 m3 Wasser": "Volumen 5 m³ Wasser",
            "Vmax = 0,2 m/s": "V_{max} = 0,2 m/s",
            "UBatt = 12 V und Ucesat = 0,2 V": "U_{Batt} = 12 V und U_{cesat} = 0,2 V",
            "Leistung Pmax.": "Leistung P_{max}.",
            "R1 = 100 kQ, R2 = 50 kQ": "R_{1} = 100 kΩ, R_{2} = 50 kΩ",
            "IN = 1,95 A": "I_{N} = 1,95 A",
        }
        for raw, want in cases.items():
            with self.subTest(raw=raw):
                self.assertEqual(fix_ocr_symbols(raw), want)

    def test_unchanged(self):
        for text in [
            "um 2 cm im Kreis", "Das Bedienfeld soll um zwei Anzeigen", "1, @ 400 V [A]",
            "nn = 1410 min", "n = 1500 min^{-1}", "n2 = 3,5 s", "Q = 5 As", "Ladung Q", "i = 11,75: 1",
            "Taster AB S3", "A = 3 cm²", "AB = 1", "As = 10", "9 = 9", "2 Q-Bits", "N = 200 Windungen",
            "10 kΩ", "4,7 μF", "η = 0,9", "Kosten 5 $", "5 KW", "B1 = 1", "P1 = 1", "Q1 = 0", "S1 = 1", "BG1 = 1", "Maximum", "Ulm 5", "M20 x 200", "wie viele m?", "V = 5m?", "Federkonstante von R = 5 N/mm.", "Streckenlast q = 2 N/mm", "zugeführte Wirkleistung Pzu, die", "380m", "Pmaxi",
        ]:
            with self.subTest(text=text):
                self.assertEqual(fix_ocr_symbols(text), text)


if __name__ == "__main__":
    unittest.main()
