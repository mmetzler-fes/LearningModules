#!/usr/bin/env python3
"""Verzeichnisse (Inhaltsverzeichnis …) in .odt-Dateien mit LibreOffice aktualisieren (UNO).

Aufruf (mit dem Python von LibreOffice bzw. python3-uno):

    python3 update_indexes.py profil-ordner datei.odt [datei2.odt …]

``soffice --convert-to pdf`` füllt ein Inhaltsverzeichnis nicht aus – es bliebe
leer bzw. auf dem Stand der Vorlage. Darum vor dem PDF: Dokument öffnen, alle
Verzeichnisse aktualisieren (Einträge und Seitenzahlen), an derselben Stelle
speichern. make_worksheet.py ruft das nur für Blätter mit Baustein ``toc``.
"""
from __future__ import annotations

import sys
from pathlib import Path

from export_drawings import prop, start_office  # gleiches Starten wie beim Zeichnungs-Export


def main() -> int:
    if len(sys.argv) < 3:
        print(__doc__, file=sys.stderr)
        return 2
    profile = Path(sys.argv[1])
    files = [Path(a) for a in sys.argv[2:]]
    proc, ctx = start_office(profile)
    desktop = ctx.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", ctx)
    try:
        for path in files:
            doc = desktop.loadComponentFromURL(path.resolve().as_uri(), "_blank", 0, (prop("Hidden", True),))
            if doc is None:
                print(f"  ! {path.name}: ließ sich nicht öffnen", file=sys.stderr)
                continue
            try:
                indexes = doc.getDocumentIndexes()
                # Zweimal: Das erste Füllen kann Seiten verschieben (das Verzeichnis selbst wird länger).
                for _ in range(2):
                    for i in range(indexes.getCount()):
                        indexes.getByIndex(i).update()
                doc.storeToURL(path.resolve().as_uri(), (prop("FilterName", "writer8"), prop("Overwrite", True)))
            finally:
                doc.close(True)
    finally:
        try:
            desktop.terminate()
        except Exception:  # noqa: BLE001
            pass
        try:
            proc.wait(timeout=10)
        except Exception:  # noqa: BLE001
            proc.kill()
    return 0


if __name__ == "__main__":
    sys.exit(main())
