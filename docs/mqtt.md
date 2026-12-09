# SPS-Labor mit echter Hardware (MQTT)

Der LearningModules-Server hat einen eigenen MQTT-Broker. Das SPS-Labor im Arbeitsblatt kann sich damit
verbinden: Eingänge kommen von echter Hardware (z. B. ESP32 mit Tastern), Ausgänge schalten LEDs oder Relais.
Das geht im Browser am PC und am iPad – die Verbindung läuft über https.

```
ESP32 ──USB──► Node-RED (PC) ──wss://…/mqtt──► LM-Broker ◄── SPS-Labor (PC/iPad)
```
Websockets Support
## Anmeldung

- **Im Browser** gilt die Anmeldung in LearningModules: Lehrkräfte wie gewohnt, Schüler über ihr Klassennotizbuch.
  Nichts einzustellen.
- **Geräte** (Node-RED, ESP32) bekommen einen **Gerätezugang**: im SPS-Labor unter 🔌 Hardware →
  „Node-RED und ESP32 einrichten“ → „🔑 Zugang für Node-RED erzeugen“. Er hat die Rechte des Benutzers,
  der ihn erzeugt, gilt bis Ende Juli (Schuljahresende) und lässt sich dort jederzeit löschen.
  Das Token wird nur einmal angezeigt (es steckt im kopierten Node-RED-Flow).
- Wer in LM gesperrt wird oder nicht mehr in der Klassenliste steht, kommt auch nicht mehr an den Broker.

## Themen

Jeder Benutzer hat einen eigenen Bereich, nur er kann dort schreiben und lesen:

| Wer | Bereich |
|---|---|
| Lehrkraft | `lm/u/<Benutzer-ID>/…` |
| Schüler (Klassennotizbuch) | `lm/s/<Schüler-ID>/…` |

Die Lehrkraft darf zusätzlich die Bereiche der Schüler ihrer Klassen lesen (zur Fehlersuche).

Das SPS-Labor nutzt `<Bereich>/sps/<Adresse>` – die Adresse aus der Zuordnungstabelle ohne `%`:
Websockets Support
- `…/sps/I0.0` mit `1` oder `0`: Eingang (kommt von der Hardware)
- `…/sps/Q0.0` mit `1` oder `0`: Ausgang (schickt das Labor, nur bei Änderung; bei ⏹ Stopp und Trennen alles `0`)

Grenzen: nur QoS 0, keine gehaltenen (retained) Nachrichten, höchstens 1 KB je Nachricht,
100 Nachrichten je Sekunde und 20 Verbindungen je Benutzer.

## Einrichten im Unterricht

1. Im SPS-Labor **🔌 Hardware** → **📋 ESP32-Sketch kopieren**. Der Sketch passt zur Zuordnungstabelle;
   Pins anpassen und mit der Arduino-IDE auf den ESP32 spielen. Eingänge mit `INPUT_PULLUP`
   (Taster gegen GND). Ausgänge nie direkt mit Motoren belasten – Treiber oder Relaismodul dazwischen.
2. In Node-RED die Palette **node-red-node-serialport** installieren (Menü → Palette verwalten).
3. Im SPS-Labor **🔑 Zugang für Node-RED erzeugen**, USB-Port eintragen (Windows z. B. `COM3`,
   Linux `/dev/ttyUSB0`), **📋 Node-RED-Flow kopieren** und in Node-RED importieren (Menü → Importieren), dann „Deploy“.
4. Im SPS-Labor **Verbinden** und **▶ Start**.

Der ESP32 schickt über USB Zeilen wie `I0.0=1` und schaltet Ausgänge bei `Q0.0=1`. Node-RED leitet in beide
Richtungen weiter. Während des Unterrichts läuft der Flow, danach einfach stoppen.

**Not-Aus gehört immer fest verdrahtet an die Hardware** – MQTT ist für Unterrichtsmodelle, nicht für Sicherheitsfunktionen.

## Server: nginx

Der Broker hängt am selben Port wie die App (3000) unter `/mqtt`. Der Proxy davor muss WebSockets durchreichen:

```nginx
location /mqtt {
    proxy_pass http://learningmodules-server:3000;   # wie bei location /
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
}
```

Beim Nginx Proxy Manager reicht der Schalter „Websockets Support“ am Proxy-Host.

Ausschalten: Umgebungsvariable `MQTT_DISABLED=1`.
