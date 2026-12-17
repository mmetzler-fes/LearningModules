# Schülerfreigaben (Themen-Links): ein Link pro Gruppe und Anlass

> In der Oberfläche heißen Themen-Links **Schülerfreigaben**. Im Code und in
> dieser Doku bleibt der alte Name (`TopicLink`, `/api/links`).

Ein Themen-Link ist ein benannter Zugang für Schüler, zum Beispiel
**„TG12 Informatik Arduino“**. Er bündelt eine beliebige Auswahl aus den
eigenen Lernthemen und legt fest, in welchem Modus damit gearbeitet wird.

Er löst den früheren globalen Prüfungsmodus ab. Der hing am Lehrerkonto und
galt damit für alle gleichzeitig – ungünstig, wenn eine Gruppe eine
Klassenarbeit schreibt, während eine andere noch übt. Jetzt hängt der Modus
am Link, und beides geht nebeneinander.

**Zwei Arten:** **🔗 Link & QR** ergibt einen [anonymen Link](quick-link.md#anonyme-links) ohne Anmeldung und ohne Ergebnisse,
erkennbar am Abzeichen **🌐 Anonym**. **🏫 Für eine Klasse** ergibt einen Klassenlink mit Name und PIN und mit Ergebnissen.

## Anlegen

Menüpunkt **🔗 Themen-Links → ➕ Neuer Themen-Link**.

| Feld | Bedeutung |
|---|---|
| Name | Frei wählbar, erscheint beim Schüler und in der Ergebnisliste |
| Abfragemodus | Mindestens einer; mehrere erlaubt |
| Passwort | Optional, wird zusätzlich zum Namen abgefragt |
| Einmalige Teilnahme | Nur bei Klassenarbeit wählbar |
| Tags | Zum Wiederfinden, siehe unten |
| Inhalte | Themen ankreuzen, oder Module einzeln auswählen |

Zur Auswahl stehen die **eigenen** Themen und die, auf die du ein
**Nutzungsrecht** aus dem Shop hast. Letztere stehen in einem eigenen Abschnitt
mit Eigentümernamen und nur mit den Modulen, die das Nutzungsrecht umfasst.
Verwendest du fremde Inhalte, landen die Ergebnisse trotzdem bei dir, denn
dafür zählt der Eigentümer des Links. Siehe
[Rechtemodell und Shop](shop-und-rechte.md).

Die Auswahl ist das Notizbuch als aufklappbarer Baum mit Suche, zum Ankreuzen:
ganze Ordner, Lernthemen, einzelne Module und Untermodule.

Bei vielen Lernthemen hilft zusätzlich der **Tag-Filter** über der Auswahl: Ohne
angehakten Tag stehen alle Themen da, mit Tags nur die passenden – auch über
Tags, die ein Thema von seinem Book oder Bereich in den
[Notebooks](notebooks.md) erbt. Beim Öffnen übernimmt er den Tag-Filter der
Seite: Wer die Liste auf „Arduino“ gefiltert hat, sieht in einer neuen
Freigabe gleich nur die Arduino-Themen. Bereits angehakte Themen bleiben
immer sichtbar, auch wenn sie nicht zum Filter passen.

Bei den Inhalten gibt es zwei Wege:

- **Ganzes Thema** – später ergänzte Module sind automatisch dabei.
- **Einzelne Module** – über *Module zeigen* aufklappen und ankreuzen. Hat ein
  Modul Submodule, lassen sich auch die einzeln wählen. Das Elternmodul
  schaltet alle seine Submodule mit; ist das letzte Submodul abgewählt, fällt
  auch das Elternmodul heraus.

Ist das ganze Thema angehakt (so beginnen Freigaben aus dem
[Quick-Link](quick-link.md)), sind unter *Module zeigen* alle Module
angehakt. Ein Klick auf ein Modul oder Submodul wechselt zur Einzelauswahl:
Es fällt heraus, alle anderen bleiben gewählt – das Thema muss dafür nicht
erst abgewählt werden. Später ergänzte Module kommen dann nicht
mehr automatisch dazu.

## Die Modi

| Modus | Verhalten | Ergebnis |
|---|---|---|
| 🧠 **Quiz** | Rückmeldung nach jeder Aufgabe, Zurückblättern erlaubt | wird gespeichert |
| 📝 **Klassenarbeit** | Keine Rückmeldung, kein Zurückblättern | wird gespeichert |
| 💡 **Lernen mit Lösungen** | Antworten wie im Quiz, danach die Musterlösung zur Aufgabe | wird **nicht** gespeichert |
| 🦉 **Lernbegleitung** | Eine Lerneule kommentiert jeden Versuch; Lernpunkte, Joker, Zeitstrafe | wird gespeichert |
| 🏆 **Quiz-Arena** | Alle gleichzeitig, Punkte nach Richtigkeit und Tempo, Siegertreppchen | wird gespeichert |

Lernbegleitung und Quiz-Arena sind in
[Lernbegleitung und Quiz-Arena](lernbegleitung-und-quiz-arena.md) beschrieben.

## Drei Links je Freigabe

Die Schüler sollen nicht zwischen Üben, Klassenarbeit und Quiz-Arena wählen.
Deshalb hat jede Freigabe bis zu drei getrennte Links, nebeneinander auf
ihrer Karte:

| Knopf | Führt zu | Schüler wählen |
|---|---|---|
| **🔗 Link & QR** | den Übungsmodi | zwischen Quiz, Lernen mit Lösungen und Lernbegleitung (was freigegeben ist) |
| **📝 Klassenarbeit** | direkt in die Klassenarbeit | – |
| **🏆 Quiz-Arena** | Leitungs- und Schüler-Link der Quiz-Arena | – |

Der Link der Klassenarbeit hat einen **eigenen Schlüssel**. Mit dem
Übungslink kommt also niemand in die Klassenarbeit, auch nicht über eine
geänderte Adresse. Er lässt sich unabhängig vom Übungslink erneuern oder
zurückziehen.

Ältere Freigaben, die nur die Klassenarbeit hatten, wurden über den
Übungslink verteilt. Damit ausgeteilte QR-Codes weiter gelten, führt deren
Übungslink weiterhin in die Klassenarbeit.

Ist nur ein Modus freigegeben, startet der Link ohne Rückfrage hinein. Sind
mehrere freigegeben, wählt der Schüler nach der Namenseingabe selbst.

Die Musterlösung im Lernmodus stammt aus derselben Auswertung, die auch das
Ergebnis erzeugt. Angezeigte Lösung und Bewertung können deshalb nicht
auseinanderlaufen.

## Versenden: immer für eine Klasse

Die Seite hat zwei Reiter:

- **📚 Themen** – die Freigaben selbst. Sie sind *Regeln*: Inhalte, Modi,
  Passwort, Tags. Einen Link haben sie nicht.
- **🏫 Klassen** – Schuljahr und Klasse wählen, darunter die *Klassenlinks*
  dieser Klasse, der zuletzt gezeigte oben. **Alle Klassen** (Vorgabe) zeigt
  alle Klassenlinks des Schuljahrs, je Klasse ein Abschnitt.

**🔗 Link & QR**, **📝 Klassenarbeit** und **🏆 Quiz-Arena** an einer Regel
fragen zuerst nach den Klassen – aus den eigenen Klassen des aktuellen
Schuljahrs, oder direkt neue anlegen. Mehrere Klassen lassen sich anklicken
(z. B. Parallelklassen), **🔗 Links erzeugen** legt dann je Klasse einen
Klassenlink an: eine Kopie der Regel mit Klasse und eigenem Token. Dasselbe
gilt für den **🔗 Quick-Link** eines Lernthemas. Die App wechselt zur
Klassenübersicht (Alle Klassen); bei genau einer Klasse öffnet sie gleich den
gewünschten Dialog. Je Regel und Klasse gibt
es höchstens einen Klassenlink; ein zweites Mal zeigt den vorhandenen.

Der Klassenlink ist danach eigenständig: Er lässt sich bearbeiten,
deaktivieren und löschen, ohne die Regel zu berühren. Wird eine Klasse
gelöscht, verschwinden ihre Klassenlinks mit.

### Freigabe ändern – und die Klassenlinks?

Speicherst du eine geänderte Freigabe, die schon Klassenlinks hat, fragt die
App nach: **Auch die Klassenlinks ändern?** Aufgeführt sind die Klassenlinks,
deren Stand jetzt abweicht.

- Vorausgewählt sind alle – außer denen, die du **einzeln geändert** hast
  (etwa eine Parallelklasse mit weniger Themen). Die sind gekennzeichnet,
  denn ihre eigenen Änderungen gingen beim Übernehmen verloren.
- Übernommen werden Name, Inhalte, Modi, die Einstellungen von Lernbegleitung
  und Quiz-Arena, „einmalige Teilnahme", Tags und Passwort.
- **Link, QR-Code, aktiv/deaktiviert und die Ergebnisse bleiben** je Klasse.
  Ausgeteilte Zettel gelten also weiter.
- Schreibt eine Klasse gerade eine Klassenarbeit, nimm sie heraus – sonst
  ändert sich der Inhalt mitten im Lauf.

Ein Klassenlink, der von seiner Freigabe abweicht, trägt auf seiner Karte
**⚠ weicht von der Freigabe ab** (mit „hier einzeln geändert", wenn es eine
eigene Änderung ist). **⤵ Stand der Freigabe übernehmen** zieht ihn nach.
Die Karte der Freigabe zeigt, wie viele ihrer Klassenlinks abweichen.

Technik: `src/links/link-sync.ts` (welche Felder übernommen werden, Vergleich),
`TopicLink.customized`, `POST /api/links/:id/sync-class-links`
(`{ classLinkIds? }`, ohne Angabe alle).

Ergebnisse über einen Klassenlink tragen Klasse und deren Schuljahr; die
Ergebnisliste zeigt je Klasse eine eigene Gruppe.

**Freigaben aus der Zeit vor den Klassen** behalten ihren Link, damit
ausgeteilte QR-Codes weiter gelten; ihre Ergebnisse stehen unter „ohne
Klasse“. Die Karte weist darauf hin. **🏫 Einer Klasse zuordnen** übergibt
den alten Link an einen Klassenlink – dieselben QR-Codes speichern ab dann
unter der Klasse.

Der Dialog zeigt QR-Code und URL, dazu *Kopieren*, *Drucken*, *Neu* und
*Zurückziehen*.

**📓 OneNote-Seite kopieren** legt eine Seite „Lernmodul-Übung <Name>“ in die
Zwischenablage (bei der Klassenarbeit „Lernmodul-Klassenarbeit <Name>“): die
Infos aus dem Dialog, den QR-Code als Bild und den Link als **anklickbaren
Text**. In OneNote eine neue Seite anlegen und mit Strg+V einfügen. Die
Überschrift steht dabei im Text der Seite. Als Seitentitel muss man sie selbst
hineinkopieren, denn das Einfügen füllt das Titelfeld von OneNote nicht.
*🖼 Als Bild kopieren* dagegen kopiert das ganze Blatt als ein Bild, darin
lässt sich der Link nicht anklicken.

Der Token bleibt stabil. Ausgeteilte Zettel behalten ihre Gültigkeit, bis
bewusst *Neu* oder *Zurückziehen* gewählt wird.

## Wenn Inhalte wegfallen

Nutzt ein Link fremde Inhalte und zieht der Eigentümer die Freigabe zurück
oder löscht das Thema, wirkt das sofort – die Prüfung läuft bei jedem
Schülerstart neu. Die Link-Karte weist dann darauf hin
(„⚠️ 1 Thema/Themen nicht mehr verfügbar"), und bleibt nichts übrig, wird der
Start mit einer Meldung abgewiesen statt mit einem leeren Quiz.

## Deaktivieren statt löschen

**⏸ Deaktivieren** lässt den Link samt Auswahl bestehen, weist Schüler aber
ab. Praktisch nach einer Klassenarbeit: Der Link ist zu, die Konfiguration
bleibt für das nächste Mal erhalten.

## Einmalige Teilnahme

Bei der Klassenarbeit lässt sich ein Durchlauf pro Schülername erzwingen. Ein
zweiter Versuch unter demselben Namen wird abgewiesen.

Das ist **eine Hürde, keine fälschungssichere Sperre** – den Namen gibt der
Schüler selbst ein. Wer es darauf anlegt, tippt einen anderen. Für den
normalen Unterrichtsfall reicht es; für mehr bräuchte es echte Konten.

## Sicherheit

**Der Link ist der Schlüssel.** Wer ihn hat, kommt hinein – bei gesetztem
Passwort zusätzlich mit diesem. Für eine Klassenarbeit den Link also erst zu
Beginn zeigen und danach *Zurückziehen* oder *Deaktivieren* wählen.

Der Token hat 96 Bit Zufall (`crypto.randomBytes(12)`, base64url) und ist
nicht erratbar. Das Passwort wird nie an den Browser zurückgegeben; die API
meldet nur, *ob* eines gesetzt ist.

## Tags

Tags ordnen Lernthemen und Links ein, zum Beispiel „Informatik“ oder
„Arduino“. Verwaltet werden sie unter **🏷 Tags** – bewusst als gepflegte
Liste statt freier Eingabe, damit nicht dreimal dasselbe unterschiedlich
geschrieben im Filter steht.

Über der Themen- und der Link-Liste sitzt der Filter: Freitextfeld zum Suchen,
darunter die passenden Tags als Checkboxen. Der Schalter *alle Tags müssen
passen* stellt zwischen ODER (mindestens ein Tag) und UND (alle Tags) um.

Wird ein Tag gelöscht, verschwindet er zugleich aus allen Themen und Links –
sonst blieben unsichtbare Treffer im Filter zurück. Der Verwendungszähler in
der Liste sagt vorher, woran er noch hängt.

## Ergebnisse

Jeder gespeicherte Durchlauf trägt Schülername, Zeit, IP-Adresse, Linkname und
Modus. In der Ergebnisliste lässt sich nach Schülername (Suchfeld) und nach
Link (Auswahlfeld) filtern.

Gegliedert ist die Liste nach Link (bzw. Klasse) und darin nach Schüler. Jede
dieser kompakten Zeilen zeigt rechts, wann der neueste Durchlauf eingegangen
ist (🕒 „heute 14:32“, „gestern …“, sonst mit Datum). Die Reihenfolge stellt
das dritte Auswahlfeld ein:

- **Neueste zuerst** (Vorgabe): Links und Schüler mit den zuletzt
  eingegangenen Ergebnissen stehen oben.
- **Alphabetisch**: nach Linkname bzw. Schülername.

Die Wahl merkt sich der Browser. Innerhalb eines Schülers stehen die
Durchläufe immer neueste zuerst.

Der Linkname wird ins Ergebnis kopiert, nicht nur verwiesen. Die Liste bleibt
damit lesbar, auch wenn der Link später umbenannt oder gelöscht wird.

## Technik

| Endpunkt | Zweck |
|---|---|
| `GET /api/topics/usable` | Auswahl für den Baum: eigene + freigegebene Themen |
| `GET/POST /api/links` | Links auflisten, anlegen |
| `PATCH/DELETE /api/links/:id` | Ändern, löschen |
| `POST /api/links/:id/share` | Link + QR abrufen, `{regenerate:true}` erneuert, `{access:'exam'}` = Link der Klassenarbeit |
| `DELETE /api/links/:id/share` | Token entwerten, `?access=exam` für den Link der Klassenarbeit |
| `GET /api/tags` … | Tags verwalten (CRUD) |
| `GET /api/public/link/:token` | Öffentliche Vorschau: Name, Modi, Passwortpflicht |
| `POST /api/public/link/:token/start` | Name/Passwort/Modus prüfen, Module liefern |
| `POST /api/links/:id/contest-share` | Quiz-Arena: Leitungs- und Schüler-Link |
| `POST /api/links/:id/class-link` | Klassenlink aus einer Regel, `{ classId, adoptTokens }` |
| `POST /api/links/from-topic/:topicId` | Quick-Link-Knopf: Klassenlink für ein Lernthema, `{ classId }` |

Einstieg im Frontend: `?l=<token>` auf der Startseite, ausgewertet in
`app.init()` → `LoginView.startLinkEntry()`.

Entitäten: `TopicLink` (`src/core/entities/topic-link.entity.ts`) und `Tag`.
Die Auswahl steht als JSON im Feld `selection`; aufgelöst wird sie in
`LinksService.resolveModules()`.

## Link als Datei (.html)

Im Dialog **🔗 Link & QR** speichert **💾 Als Datei (.html)** eine kleine
Datei, die beim Öffnen sofort zum Link springt. Zum Ablegen auf dem
Schul-Laufwerk, in Moodle, Teams oder im Klassenordner: Schüler öffnen sie per
Doppelklick im Standardbrowser und müssen nichts abtippen.

Die Datei enthält nur den Link – Name und Klasse stehen im Dateinamen und im
Titel. Wird der Link neu erzeugt oder zurückgezogen, führt auch die Datei ins
Leere; dann eine neue speichern.

Ältere Ergebnisse aus der Zeit des Start-Links (.lnk) zeigen noch den
Rechnernamen („💻 R204-PC07“); neue bekommen keinen mehr.
