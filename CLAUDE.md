# LearningModules – Hinweise für Claude

Lernplattform für Schulen. Der Nutzer ist Lehrkraft und entwickelt allein, mal unter Linux, mal in der Schule unter
Windows. Antworten, Oberfläche, Commits und Kommentare auf **Deutsch**. Überblick: `README.md`, Anleitungen: `docs/`.

**Dieses Repo ist öffentlich.** Keine Schülerdaten, Klassenarbeiten, Serveradressen, Zugangsdaten oder Tokens in
Dateien, Commits oder in diese Datei.

## Aufbau

- `src/` – Server: NestJS, TypeORM, SQLite. Tests liegen als `*.spec.ts` daneben.
- `src/renderer/` – Frontend der App: ES-Module ohne Build-Schritt (`js/views/`, `js/workspace.js`, `css/`).
- `src/renderer/lm-editor/` – **Submodul** (eigenes Repo, Branch `main`): Dokumente, Modul-Editor, Stift-Editor,
  Labore, Import, Druck. Wichtige Ordner in `src/`:
  - `editor/` Modul-Editor (Tiptap/ProseMirror, `pm-*.js`) · `ink/` Stift-Editor · `doc/` Dokumentformat (DocSpec)
  - `labs/` Labore (SPS, ESP32, SQL, Code …): `*-core.js` = Logik ohne DOM, `*-ui.js` = Bedienung
  - `import/` .odt, PDF, PLC-Lab · `print/` Druck · `css/labs.css` Aussehen der Labore
- `src/ai-bridge/` – KI-Schnittstelle (MCP) · `worksheet-renderer/` – Python-Dienst mit LibreOffice für PDF/.odt
- `pdf-ai/` – eigener Dienst für den PDF-Import

## Arbeitsablauf

1. Zu Beginn den neuesten Stand holen, denn es wird an mehreren Rechnern gearbeitet:
   `git pull --ff-only` und `git submodule update --init`.
2. Ursache suchen und die Änderung möglichst **im Browser nachmessen** (Chrome mit `puppeteer-core`), nicht nur den
   Code lesen. lm-editor allein starten: dort `npm start` → http://localhost:5180.
3. Betroffene Tests laufen lassen:
   - lm-editor: `npm test` im Submodul
   - Server: `npx jest` (alle) oder `npx jest src/<ordner>`
   - Typen: `npx tsc --noEmit` (bekannte Fehler nur in `*.spec.ts`; der übrige Code ist fehlerfrei)
   - Import geändert: `node scripts/import-check.mjs … --compare data/import-check/basis.json`; `data/` ist nicht im
     Git, der Prüfbestand liegt nur auf dem Linux-Rechner
   - Renderer: in `worksheet-renderer` `python -m unittest discover -s tests` (braucht LibreOffice)
4. Direkt auf `master` committen und pushen, **keine Branches oder Pull Requests**. GitHub baut daraus die Images.
5. Am Ende sagen, was getestet ist, was nicht, und ob etwas auf dem Server eingespielt werden muss
   (App, Renderer oder pdf-ai).

### Submodul lm-editor

- Nach `git submodule update` steht es oft auf *detached HEAD*. Vor dem Ändern `git switch main` und
  `git pull --ff-only`.
- Reihenfolge: im Submodul committen und auf `main` pushen, **danach** hier `src/renderer/lm-editor` committen
  („Update lm-editor: …“) und pushen.
- Kein `git stash`: Es greift nicht ins Submodul, und `pop` hat schon einmal einen fremden alten Stand eingespielt.

### Unter Windows

- Vor dem ersten Commit `git config core.autocrlf input` setzen, auch im Submodul. Dateien bleiben bei LF.
- Umlaute: Dateien als UTF-8 ohne BOM schreiben. Vorsicht mit `>` und `Set-Content` in Windows PowerShell 5.
- LibreOffice, der Renderer und `scripts/*.sh` laufen dort meist nicht. Dann sagen, dass es ungeprüft ist.
- Fehlt Chrome für Tests, geht Edge: `executablePath` auf `msedge.exe` setzen.

## Zusammenarbeit

- Entscheidungsfragen nummeriert im Text stellen (1a, 2b …) mit Empfehlung, nicht als Dialog.
- Vor neuen Funktionen prüfen, ob es sie schon gibt (`docs/`, `git log --grep`). Commit-Texte beschreiben aus Sicht
  der Bedienung, was sich ändert.
- Probleme mit dem iPad betreffen die Schülerseite, die Lehrkraft arbeitet am PC.
- Inhalte über die KI-Schnittstelle: erst Probelauf (`dryRun`), Schreiben außerhalb der MCP-Werkzeuge nur nach Freigabe.
  Für viele Schritte auf einmal, mit Freigabe: `npm run ai:apply -- operationen.json [--apply]` (`scripts/ai-apply.ts`)
  – derselbe Weg wie `run_operations`, nur ohne MCP-Umweg; braucht `LM_AI_TOKEN` (dauerhafter Zugang aus dem
  KI-Assistenten). Ergebnis bleibt eine offene Änderung zum Annehmen/Ablehnen wie jede andere KI-Änderung.

## Feste Entscheidungen

- **Modul-Editor = Vorlage, Stift-Editor = eigene Ebene.** Schüler fügen nur hinzu und ändern nie Bausteine der
  Lehrkraft. Die SPS-Anlage wird im Stift-Editor nur bedient, nie umgebaut.
- **Lösungskästen** sehen Schüler nur über 💡 je Dokument und Klasse. ● an der Lehrerlösung gibt sie nicht frei.
- **Schülervorgaben im SPS-Labor:** Anlage und Zuordnungstabelle gesperrt, Schrittkette ganz offen.
- **Modul-Editor:** Werkzeuge in die feste Kopfzeile, keine neuen Zeilen darüber. Das Feld „Beschreibung“ wird nicht
  genutzt.
- **Formate:** Formeln in LaTeX, Dokumente als DocSpec bzw. ProseMirror-JSON, Austausch als Markdown. StarMath nur lesen.
- **Formelzeichen:** U_E und U_A mit großem Index wie in der Formelsammlung; OP ideal mit ±14 V Aussteuergrenze.
- **Klassenarbeiten:** nur über den eigenen Link, nie als Download oder PDF für Schüler.

## Bekannte Fallen

- **iPad-Safari:** kein `preventDefault` bei `gesturestart` oder beim zweiten Finger in `touchstart`, sonst kommen
  danach keine Klicks mehr. Stattdessen `touch-action`. Trennlinien ohne `setPointerCapture` ziehen.
- **Labore** laufen in mehreren Umgebungen: Durchlauf, Stift-Editor (verkleinert per `transform`), Vorgabe-Dialog
  und Vollbild. Änderungen am Layout in allen prüfen.
- **Modul-Editor:** Offene Entwürfe blockieren Änderungen über die KI-Schnittstelle (Fehler 409).
- **Druck über LibreOffice** weicht vom Browser ab. Änderungen an Dokumentbausteinen auch im Druck prüfen.
