#!/bin/sh
# LibreOffice-Draw-Grafik verlustfrei in LearningModules einfügen (Linux).
#
# Draw legt beim Kopieren ein SVG ab, unter Linux aber als
#   image/svg+xml;windows_formatname="image/svg+xml"
# – diesen Namen erkennt kein Browser. Das Skript legt dasselbe SVG als
# „image/svg+xml“ neu in die Zwischenablage; danach in LearningModules Strg+V.
#
# Ablauf: in Draw markieren, Strg+C, dieses Skript starten (z. B. als
# Tastenkürzel), im Dokument Strg+V. Braucht xclip (X11/XWayland) oder
# wl-clipboard (Wayland).
set -eu
# Meldung: im Terminal als Text, über ein Tastenkürzel als Desktop-Hinweis.
say() {
  echo "$1" >&2
  if [ ! -t 2 ] && command -v notify-send >/dev/null 2>&1; then notify-send -t 3000 "Draw → SVG" "$1"; fi
}
tmp=$(mktemp --suffix=.svg)
trap 'rm -f "$tmp"' EXIT
LO='image/svg+xml;windows_formatname="image/svg+xml"'

if command -v wl-paste >/dev/null 2>&1 && [ -n "${WAYLAND_DISPLAY:-}" ]; then
  type=$(wl-paste --list-types | grep -m1 '^image/svg+xml' || true)
  [ -n "$type" ] || { say "Kein SVG in der Zwischenablage – in Draw markieren und Strg+C."; exit 1; }
  wl-paste --type "$type" > "$tmp"
  wl-copy --type image/svg+xml < "$tmp"
else
  if xclip -selection clipboard -t TARGETS -o | grep -qx 'image/svg+xml'; then
    say "Schon als image/svg+xml in der Zwischenablage."; exit 0
  fi
  xclip -selection clipboard -t "$LO" -o > "$tmp" 2>/dev/null || { say "Kein SVG in der Zwischenablage – in Draw markieren und Strg+C."; exit 1; }
  # xclip bleibt im Hintergrund, bis etwas anderes kopiert wird.
  xclip -selection clipboard -t image/svg+xml -i "$tmp"
fi
say "SVG ($(wc -c < "$tmp") Byte) liegt bereit – in LearningModules Strg+V."
