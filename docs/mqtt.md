# SPS-Labor mit echter Hardware (MQTT)

🔌 Hardware gibt es gleich im **SPS-Labor** und im **SPS-Labor Pro** (gemeinsame Anbindung `mountLabHardware` in
lm-editor `src/labs/hardware.js`): Zuordnungstabelle mit Adressen (%I0.0, %Q0.0), Anlage und 📟 LCD wie dort.

Der LearningModules-Server hat einen eigenen MQTT-Broker. Das SPS-Labor im Arbeitsblatt kann sich damit
verbinden: Eingänge kommen von echter Hardware (z. B. ESP32 mit Tastern), Ausgänge schalten LEDs oder Relais.
Das geht im Browser am PC und am iPad – die Verbindung läuft über https.

```
ESP32 ──USB──► Node-RED (PC) ──wss://…/mqtt──► LM-Broker ◄── SPS-Labor (PC/iPad)
ESP32 ──WLAN── wss://…/mqtt (Port 443, TLS) ──► LM-Broker      (ab Firmware 5, ohne PC)
```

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
- `…/sps/I0.0` mit `1` oder `0`: Eingang (kommt von der Hardware)
- `…/sps/Q0.0` mit `1` oder `0`: Ausgang (schickt das Labor, nur bei Änderung; bei ⏹ Stopp und Trennen alles `0`)
- `…/sps/IW4` mit einer Zahl 0 … 27648: Analogeingang, z. B. Poti an GPIO 34 (ab Firmware 9)
- `…/sps/QW4` mit einer Zahl 0 … 27648: PWM-Ausgang, z. B. Onboard-LED/Licht des LC-Displays an GPIO 2 (ab Firmware 9)
- `…/sps/IW64` mit einer Zahl: Temperatur in °C vom LM75 am Board (ab Firmware 8, Eingang mit Adresse `%IW64`)
- `…/sps/LCD0`, `…/sps/LCD1` mit Text: Zeile 1 bzw. 2 des LC-Displays (ab Firmware 7; vom ersten 📟 LCD der
  Anlage, nur bei Änderung; bei ⏹ Stopp leer)

Grenzen: nur QoS 0, keine gehaltenen (retained) Nachrichten, höchstens 1 KB je Nachricht,
100 Nachrichten je Sekunde und 20 Verbindungen je Benutzer.

## ESP32 direkt per USB (ohne Node-RED)

Am PC mit Chrome oder Edge geht es ohne MQTT und ohne Installation (Web Serial):

1. ESP32 per USB anschließen, im SPS-Labor **🔌 Hardware** → **ESP32 einrichten** → **⚡ Firmware aufspielen**
   (einmal, etwa 30 s; hängt es, BOOT-Taste gedrückt halten). Firmware LM-ESP32 für den klassischen ESP32
   und den ESP32-PICO-D4 (erkennt den Chip selbst). Vorgabe klassisch: I0.0–I0.7 = GPIO 4, 13, 14, 27, 26, 25,
   33, 32; Q0.0–Q0.7 = 16, 17, 18, 19, 21, 22, 23, 5. PICO-D4 (Flash an 16/17, dafür 9/10 frei):
   I0.0–I0.7 = 5, 23, 19, 18 (Taster), 25, 26, 27, 39 (21/22 = I²C, gesperrt); Q0.0–Q0.7 = 9, 10, 14, 4, 33, 15, 13, 32 (LEDs leuchten bei LOW). E/A der
   Zuordnungstabelle gelten als I/Q.
2. **🔌 USB verbinden**, Pins prüfen, **💾 Im ESP32 speichern** – die Belegung bleibt im ESP32, auch beim
   Aufspielen einer neuen Firmware-Version.
3. **▶ Start**.

LC-Display (ab Firmware 7): 16 × 2 Zeichen, HD44780 mit PCF8574 an I²C (SDA 21, SCL 22, Adresse 0x27 oder 0x3F –
die Firmware sucht es beim Start, nur wenn 21/22 nicht als Ein-/Ausgang belegt sind; beim PICO-Schulboard so
vorgegeben). In der Anlage ein **📟 LCD** setzen, Zeilen mit Platzhaltern wie `Besucher: {iAnzahl:4}` oder
`{xStoer?Störung:Betrieb}`; über USB gehen sie als Zeilen `LCD0=…`/`LCD1=…` hinaus (ä ö ü ß ° µ gehen).
`@i2cscan` über USB listet die Geräte am I²C-Bus.

Analog und PWM (ab Firmware 9): In der Pin-Belegung gibt es neben `i`/`o` die Arten `a` (Analogeingang, Adresse
`IW…`, nur ADC1-Pins 32–36, 39 – ADC2 geht nicht zusammen mit WLAN) und `p` (PWM-Ausgang, Adresse `QW…`, 1 kHz,
10 Bit). Werte 0 … 27648 wie bei der S7 (= 0 … 100 %). Vorgabe beider Boards: Poti `IW4` an GPIO 34, PWM `QW4` an
GPIO 2 (Onboard-LED; am Schulboard über den Jumper „pwm/2“ auch das Licht des LC-Displays). In der Anlage simulieren
**🎚 Poti** (im Lauf ziehen) und die **💡 Lampe „dimmbar“** dasselbe; im LCD zeigt `{iwPoti:3%}` den Wert in Prozent.

Temperatursensor LM75 (ab Firmware 8, am Schulboard an 0x48): Die Firmware liest ihn jede Sekunde und meldet die
Temperatur in °C (0,1 genau) als Analogeingang `IW64` – über USB als Zeile `IW64=23.5`, über MQTT als `…/sps/IW64`.
In der Zuordnungstabelle einen Eingang mit Adresse `%IW64` anlegen (im SPS-Labor Pro z. B. `rTemp`, REAL); dann
`Temp: {rTemp:4.1} °C` im 📟 LCD oder `rTemp > 25` als Bedingung.

Die Firmware ist derselbe Sketch wie unter „Alternativ: Sketch für die Arduino-IDE“ (lm-editor `firmware/lm-esp32/`,
gebaut mit `node tools/build-firmware.mjs` und arduino-cli nach `src/vendor/lm-esp32/`). Den USB-Anschluss
kann immer nur ein Programm benutzen – Seriellen Monitor der Arduino-IDE bzw. Node-RED vorher schließen.

## ESP32 über WLAN (ab Firmware 5, ohne PC)

Der ESP32 verbindet sich selbst mit dem Broker – über `wss://<Server>/mqtt`, also Port 443 mit TLS wie eine
Webseite. Damit kommt er auch durch Firewalls, die nur Webseiten durchlassen. Das Zertifikat des Servers wird
geprüft (Zertifikatsliste der Firmware, z. B. Let's Encrypt).

1. Firmware 5 aufspielen und **🔌 USB verbinden** (wie oben).
2. **🔌 Hardware** → **ESP32 über WLAN (ohne Kabel)**: **🔍 WLANs suchen** und eins anklicken (oder den Namen
   eintippen), Passwort eintragen, **📶 WLAN speichern**. Bis zu 5 WLANs (Firmware 6), z. B. Schule und
   Handy-Hotspot: das Board nimmt das stärkste, das gerade da ist, und sucht nach 15 s ohne Verbindung neu.
   Dabei wird ein Gerätezugang erzeugt (mit den Rechten dessen, der ihn erzeugt) und mit Server und Bereich
   im ESP32 gespeichert. Der Stand (WLAN, LearningModules) steht darüber.
3. USB-Kabel ab, Strom z. B. von einer Powerbank. Im SPS-Labor (auch am iPad) **📡 MQTT verbinden** und **▶ Start**.

Das Board meldet alle Eingänge bei Änderung und alle 5 s; bricht die Verbindung ab, schaltet es alle Ausgänge
aus. „🔑 Neuer Zugang“ ersetzt einen gelöschten oder abgelaufenen Zugang, ✕ vergisst ein WLAN, „Alles löschen“ alle
WLANs und den Zugang. Der Stand nennt den Grund, wenn es nicht klappt (Passwort falsch, nur WPA3, kein bekanntes WLAN
in der Nähe, Server nicht erreichbar …).
Über USB: `@wifi Name<Tab>Passwort`, `@wifidel Name`, `@wifis`, `@scan`, `@mqtt wss://…/mqtt<Tab>Bereich<Tab>Token`,
`@net` (Stand), `@netoff`.

Grenzen: nur 2,4-GHz-WLAN mit Passwort (WPA2-Personal); kein WLAN mit Anmeldeseite (Captive Portal), kein
WPA2-Enterprise (Benutzername + Passwort), kein Proxy-Zwang. Dafür: Handy-Hotspot oder eigenes Geräte-WLAN.
WLAN-Passwort und Token liegen unverschlüsselt im Flash des Boards – Boards nicht mit fremden Zugängen herausgeben
(„Alles löschen“ bzw. Zugang unter Gerätezugänge löschen).

## Einrichten im Unterricht (Node-RED und MQTT)

1. Firmware wie oben aufspielen – oder im SPS-Labor **🔌 Hardware** → **📋 ESP32-Sketch kopieren** (Pins nach
   der Zuordnungstabelle) und mit der Arduino-IDE aufspielen. Eingänge mit `INPUT_PULLUP`
   (Taster gegen GND). Ausgänge nie direkt mit Motoren belasten – Treiber oder Relaismodul dazwischen.
2. In Node-RED die Palette **node-red-node-serialport** installieren (Menü → Palette verwalten).
3. Im SPS-Labor **🔑 Zugang für Node-RED erzeugen**, USB-Port eintragen (Windows z. B. `COM3`,
   Linux `/dev/ttyUSB0`), **📋 Node-RED-Flow kopieren** und in Node-RED importieren (Menü → Importieren), dann „Deploy“.
4. Im SPS-Labor **📡 MQTT verbinden** und **▶ Start**.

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
