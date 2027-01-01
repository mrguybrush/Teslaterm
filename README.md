# TeslaTerm Flux

Eigenständige Alternative zu TeslaTerm (Fork von `tesla_flight` 1.8.69) mit komplett neuer Oberfläche. Der
Funktionsumfang ist derselbe, die Steuerung der Spule (Protokoll, Telemetrie, MIDI) ist unverändert übernommen.
Beide Programme lassen sich nebeneinander verwenden: Flux hat einen eigenen Namen, eigene Einstellungen und einen
eigenen Update-Kanal (`flux-v*`).

## Starten

```
npm install
npm start
```

## Sprache

Die Oberfläche gibt es auf Deutsch und Englisch. Beim ersten Start richtet sie sich nach der Sprache des Systems,
umgestellt wird sie unter „Einstellungen“ > „Anzeige“. Namen und Hilfetexte, die der UD3 selbst sendet, bleiben
unübersetzt.

Jeder Text steht im Code auf Englisch in `tr('...')` und mit Übersetzung in `js/common/i18n/German.ts`. Fehlt dort
ein Eintrag, bricht das Kompilieren ab.

## ⚠️ Firmware-Update ist notwendig

Diese Teslaterm-Version erwartet zusätzliche Telemetriekanäle (Temp2 und Fres/Resonanzfrequenz), die in
der originalen UD3-Firmware nicht gesendet werden. **Ohne das Firmware-Update fehlen diese Anzeigen bzw.
funktionieren falsch.** Vor der ersten Nutzung also die passende Firmware
([UD3_TQFP.cyacd](https://raw.githubusercontent.com/mrguybrush/UD3/master/firmware-builds/UD3_TQFP.cyacd))
auf die Platine flashen.

## Firmware aktualisieren

**Voraussetzung:** Die Verbindung zur UD3 läuft über Fibernet (WiFi-Modul), und **im Fibernet steckt eine
SD-Karte**. Ohne SD-Karte kann das Modul die übertragene Firmware-Datei nicht zwischenspeichern und der
Upload schlägt fehl (`FTPError: 550 can't create the file`).

1. `UD3_TQFP.cyacd` herunterladen (Link oben).
2. Teslaterm starten und **mit der Spule verbinden** (Fibernet-Verbindung muss aktiv sein).
3. Die heruntergeladene `.cyacd`-Datei per Drag & Drop **auf das Terminal-Fenster von Teslaterm ziehen**.
4. Die Übertragung startet automatisch; die Firmware wird hochgeladen und vom Bootloader geflasht.
5. Nach Abschluss verbindet sich die UD3 neu mit der aktualisierten Firmware.

> Falls stattdessen eine USB-Verbindung genutzt wird: gleicher Ablauf (Datei aufs Terminal ziehen), es
> läuft dann über den seriellen Bootloader statt über FTP - eine SD-Karte wird in dem Fall nicht benötigt.

## Bedienung

- **Links** stehen Zustand (Offline, Standby, In Betrieb, Kill aktiv), Bus, TR, KILL und alle Regler. **F9** oder **Pause**
  löst KILL jederzeit aus, auch während in ein Feld getippt wird oder ein Dialog offen ist.
- Die **Zahl neben jedem Regler** lässt sich anklicken und eintippen. Übernommen wird mit Enter, Esc verwirft.
- Der **Ontime-Regler** springt nie nach oben: Hochziehen wirkt nur langsam und nur, solange du festhältst. Herunterziehen
  oder ein Klick links vom Knopf wirkt sofort. Mit mehr Abstand der Maus zum Regler wird er feiner.
- **Mitte oben** ist das Scope. Ein Klick auf einen Kanal blendet seine Kurve aus, die Pause-Taste friert das Bild ein.
- **Mitte unten** sind die Werkzeuge (Terminal, MIDI-Playlist, Show, Piano, Equalizer, Flightsession, Frequenz,
  GDT, Debug). Die Höhe wird am Griff gezogen, Doppelklick setzt sie zurück.
- Die **Tabs** der Werkzeuge lassen sich mit der Maus in eine andere Reihenfolge ziehen.
- Die kleinen Pfeile am Rand der **linken, rechten und oberen Leiste** blenden diese aus und wieder ein. Ist die linke weg,
  steht KILL neben den Tabs. Zusammen mit **Ganze Höhe nutzen** füllt der Tab das ganze Fenster.
- Im **Piano** ist zunächst alles nur am PC zu hören. Erst der Schalter **Ausgabe auf Spule** schickt Noten an die
  Spule, auch die eines MIDI-Keyboards. Er ist nach jedem Verbinden wieder aus.
- Unter **Show** legst du Shows auf einer Timeline an: Blöcke mit Normalbetrieb (Ontime, Frequenz, Lautstärke,
  Burst) und MIDI-Dateien. Ohne den Schalter **Ausgabe auf Spule** läuft nur die Vorschau am PC. Bei MIDI begrenzt
  **Maximale Ontime** die Stärke pro Block, ohne `max_tr_pw` zu ändern. Mit **Aufnehmen** spielst du
  nach vier Schlägen Einzählen selbst etwas ein, es landet als Block am Abspielkopf. Der Regler
  **Leistung** links skaliert die Ontime der ganzen Spur. Die Shows liegen im Ordner `shows`.
- Mehrere Blöcke markierst du in der Show mit einem **Auswahlkasten** ab einer leeren Stelle der Spur, mit gedrückter
  Umschalttaste auch ab einem Block. Strg+Klick nimmt einzelne dazu oder heraus, Strg+A markiert alle, Esc hebt die
  Auswahl auf. Ziehen, Duplizieren und Löschen gelten dann für alle markierten.
- **Strg+C** kopiert die markierten Blöcke, **Strg+X** schneidet sie aus, **Strg+V** fügt sie am Abspielkopf ein, auch in
  einer anderen Show. Ein Rechtsklick auf eine leere Stelle fügt sie mit **Hier einfügen** genau dort ein.
- Ist **Alles rechts mitverschieben** (Pfeil neben Rückgängig, Taste R) an, rückt beim Verschieben eines Blocks alles
  rechts davon mit. Ein Rechtsklick auf eine Lücke bietet **Ripple Delete** an: Die Lücke schließt sich.
- Das **Taktraster** (Gitter neben dem Pfeil) lässt Blöcke auf Takte und Schläge einrasten. Das Tempo stellst du dort
  ein oder übernimmst es vom markierten MIDI-Block. Mit gedrückter Alt-Taste bewegst du alles frei.
- **Noten bearbeiten** (Taste E) öffnet die Noten eines MIDI-Blocks: Doppelklick setzt oder löscht eine Note, Ziehen
  verschiebt sie, Ziehen am Ende ändert die Länge. Auswahlkasten, Kopieren und Rückgängig gehen wie in der Timeline,
  **Quantisieren** zieht Noten aufs Raster. Gespeichert wird eine Kopie, das Original bleibt erhalten.
- **Gummiband** unter der Leistung wählt, welcher Wert als Linie in den Blöcken liegt. Ziehen an der Linie ändert den
  Wert, ein Doppelklick setzt einen Punkt, Ziehen am Punkt lässt den Wert über die Zeit steigen und fallen. Ein
  Doppelklick auf den Punkt oder Entf löscht ihn wieder.
- Das Menü **⋯** neben der Show importiert und exportiert Shows als `.flux`-Datei. Innen ist das JSON, die benötigten
  MIDI-Dateien sind mit drin. Dort gibt es auch die Beispielshow „Auld Lang Spark“. Ihre Ontimes gehen bis 100 µs:
  Stell vor dem ersten Lauf auf der Spule die **Leistung** passend für deine Spule ein.
- Das **Blitzsymbol** oben rechts öffnet die Visualisierung: eine Spule im eigenen Fenster, deren Blitze der Musik
  folgen. Ab und zu schlägt einer in den Boden ein. Doppelklick oder F11 schaltet auf Vollbild, F9 löst auch dort KILL aus.
  Die Nadel oben rechts im Fenster hält es immer im Vordergrund.
- Der **MIDI-Eingang** wird beim Verbinden oder im Piano gewählt. Um die Geräte aufzulisten, belegt Flux ab dem Start
  alle MIDI-Anschlüsse des PCs. Externe Interrupter, die über denselben PC laufen, kann das stören.
- **Rechts** sind die Rundanzeigen, die Marke am Rand zeigt den Höchstwert.
- **Einrichtung** oben rechts enthält UD3-Einstellungen, EEPROM, Alarme, Export und Firmware-Update.
- Bei **mehreren Spulen** zeigt „Alle Spulen“ die Übersicht mit gemeinsamem KILL und Mischpult.
- **Einstellungen** auf dem Verbindungsbildschirm enthält Sprache, Darstellung, Scope-Farben, Updates und simulierte Spulen.

`config.ini`, `tt-ui-config.json`, `midis/` und `flight_recordings/` liegen im Startordner und werden nicht mit
`tesla_flight` geteilt.
