# LearningModules

**Freie Lernplattform für Schulen: Arbeitsblätter mit Quizzen und lauffähigen Laboren, im Browser und auf dem eigenen Server.**

Lehrkräfte schreiben Arbeitsblätter, in denen Erklärung, Simulation, Aufgabe
und Rückmeldung zusammenstehen. Schülerinnen und Schüler öffnen sie über einen
Link oder QR-Code. Sie brauchen kein Konto und müssen nichts installieren.
Namen und Ergebnisse bleiben auf dem Server der Schule.

![Arbeitsblatt im Stift-Editor, wie Schüler es sehen](docs/bilder/arbeitsblatt.png)

**Ausprobieren ohne Anmeldung:**
[📖 Broschüre öffnen](https://mmetzler-fes.github.io/lm-editor/?beispiel=broschuere) –
alle Simulationen, Labore und Quizze darin funktionieren. Sie läuft im
[lm-editor](https://mmetzler-fes.github.io/lm-editor/), dem Dokument-Editor von
LearningModules, den es auch einzeln gibt. Dateien bleiben dort auf dem eigenen Gerät.

## Labore im Arbeitsblatt

Die Labore sind Bausteine eines Arbeitsblatts. Die Lehrkraft gibt einen
Anfangsstand vor, die Schüler arbeiten darin weiter.

### 📟 ESP32: Arduino-C++ ohne Board

Das Programm läuft auf einer simulierten Platine mit LC-Display, LED-Leiste,
Tastern und Poti, auch im Einzelschritt. Fertige Programme lassen sich als
`.ino` speichern.

![ESP32-Labor mit Programm und simulierter Platine](docs/bilder/esp32.png)

### 🏭 SPS: Ablaufketten, SCL und FUP

Das **SPS-Labor** arbeitet mit Ablaufketten und Zuordnungstabelle, das
**SPS-Labor Pro** mit OB, FB, FC und DB. Beide steuern eine simulierte Anlage
mit eigenem HMI.

![SPS-Labor Pro mit Bausteinstruktur, Bohrstation und HMI](docs/bilder/sps-pro.png)

### 🎛️ Regelungstechnik: Regelkreise aufbauen

Aus Schaltsymbolen entsteht ein Wirkungsplan. Die Anlage läuft mit, das
Zeitdiagramm zeichnet auf.

![Regelungstechnik-Labor mit Füllstandsregelung](docs/bilder/regelungstechnik.png)

### 🗄️ SQL: Abfragen ohne Datenbankserver

Alle arbeiten in ihrer eigenen Kopie der Datenbank.

![SQL-Labor mit Abfrage und Ergebnis](docs/bilder/sql.png)

### ◇ Struktogramm und Programmablaufplan

Zwei Ansichten desselben Programms, auch als Lückenaufgabe.

![Struktogramm mit Lücken und Unterprogramm](docs/bilder/struktogramm.png)

Dazu kommen Labore für **Python**, **JavaScript**, **Zeigerdiagramme**,
**Bode-Diagramme, Ortskurven** und **Logikschaltungen**.

## Funktionen

- **Lernthemen und Module** mit Editor, Vorschau und laufend gesicherten Entwürfen
- **Quizze**: Multiple Choice, Lückentext, Zuordnen, Drag and Drop, Diktat,
  Formelaufgaben mit eigenen Werten je Schüler und weitere
- **Stift-Editor** für iPad und PC: direkt ins Arbeitsblatt schreiben und zeichnen
- **Eigene KI** anbinden, per [MCP](docs/ki-schnittstelle.md) oder über Kopieren
  und Einfügen; übernommen wird nur, was die Lehrkraft annimmt
- **Import** von Moodle-Fragen (XML), H5P-Dateien und JSON; Export als H5P und JSON
- **Notebooks** zum Ordnen (Book › Bereich › Abschnitt), Tags und einheitliche
  Kategorien (Fach, Bildungsstufe; Ebene 1 aus den OpenEduHub-Vokabularen)
- **Klassen** je Schuljahr mit Schülerliste, strikte Anmeldung, Testschüler
- **Links für Schüler**: Quick-Link, Klassenlink, QR-Code, Klassenarbeit,
  Lernen mit Lösungen, Lernbegleiter, Quiz-Arena
- **Ergebnisse** je Schüler und Aufgabe, Klassenergebnisse, Löschregel
- **Shop** zum Teilen (Use oder Copy), Bewertungen, „Geteilt & genutzt“
- **Vernetzung** mehrerer Server mit signiertem Handshake; Konten über Server
  hinweg verknüpfen und Inhalte abgleichen
- **Sicherheit**: Zwei-Faktor-Anmeldung, verschlüsselte Exporte und Backups
  (Masterkey), automatisches Backup per WebDAV/Nextcloud
- **Nextcloud für Bilder**: Ordnerfreigabe der Lehrkraft mit Passwort – je
  Thema ein Unterordner, kein Nextcloud-Konto nötig; dazu tägliches Backup je
  Lehrkraft

Die Anleitungen stehen in [`docs/`](docs/). Die App zeigt sie auch selbst unter
**📖 Hilfe**.

> **Material teilen & Wirkung schenken.** Lehrkräfte geben Lernthemen im
> Shop weiter, zum Nutzen oder als eigene Kopie, und sehen, wo ihr Material
> im Unterricht ankommt. Verbundene Server tauschen ihre Angebote aus.

## Betrieb mit Docker

Ein fertiges Image baut GitHub bei jedem Push:
`ghcr.io/mmetzler-fes/learningmodules-server:latest`.

1. [`docker-compose.example.yaml`](docker-compose.example.yaml) als
   `docker-compose.yaml` kopieren und anpassen (Adresse, Mailversand).
2. Daneben eine `.env` mit eigenen Geheimnissen anlegen:
   ```bash
   printf 'JWT_SECRET=%s\nAPP_SECRET=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env
   chmod 600 .env
   ```
3. `docker compose up -d` und die App hinter einen Reverse Proxy mit https
   stellen (Port 3000 im Container).
4. **Sofort** anmelden: Eine leere Datenbank legt den Admin
   `admin@localhost` / `admin123` an. Das Passwort muss beim ersten Anmelden
   geändert werden.

Die Daten liegen in `./data` (SQLite-Datenbank, verschlüsselte Schlüssel).
Ordner mit `chmod 700`, Dateien mit `600`.

## Entwicklung

```bash
git submodule update --init   # src/renderer/lm-editor (oder gleich: git clone --recursive)
npm install
npm run start:dev      # http://localhost:3000
npm test               # Unit-Tests (jest)
npx tsc --noEmit       # Typprüfung
```

Backend: NestJS mit TypeORM und SQLite (`src/`). Frontend: ES-Module ohne
Build-Schritt (`src/renderer/`). Dokument-Ansicht und Stift-Editor kommen nach
und nach aus [lm-editor](https://github.com/mmetzler-fes/lm-editor), eingebunden
als Submodul unter `src/renderer/lm-editor`. Änderungen daran dort machen und
hier mit `git submodule update --remote` übernehmen.

## Lizenz

Copyright © 2026 Martin Metzler

LearningModules ist freie Software: Sie dürfen sie unter den Bedingungen der
**GNU Affero General Public License** weitergeben und verändern, wie von der
Free Software Foundation veröffentlicht, entweder Version 3 der Lizenz oder
(nach Ihrer Wahl) jede spätere Version
([`AGPL-3.0-or-later`](https://spdx.org/licenses/AGPL-3.0-or-later.html)).
Das ist dieselbe Lizenz wie bei Nextcloud.

Die Software wird ohne jede Gewährleistung bereitgestellt, siehe
[`LICENSE`](LICENSE).

**Was die AGPL für Schulen bedeutet:** Einsetzen, auf dem eigenen Server
betreiben und verändern ist erlaubt. Wer eine **veränderte** Fassung für
andere über das Netz betreibt, muss deren Nutzern den Quelltext dieser
Fassung anbieten. Die Anmeldeseite verlinkt dafür auf dieses Repository. Bei
einer eigenen Fassung gehört dort der Link zu deren Quelltext hin.

**Nicht von der Lizenz erfasst** sind die Inhalte, die Lehrkräfte in der App
erstellen. Sie gehören ihren Urhebern, die über ihre Weitergabe selbst
entscheiden.

**Bestandteile Dritter** behalten ihre eigenen Lizenzen, unter anderem die
H5P-Bibliotheken in `assets/h5p` und die OpenEduHub-Vokabulare in
`src/categories/vocab` (CC0-1.0).
