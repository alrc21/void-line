#!/bin/sh
# sh verify/thumbs.sh — the boot card's plates (src/thumbs/<id>.jpg), retaken from the game itself. URL=http://localhost:5199/ by default.
set -e; cd "$(dirname "$0")/.."; U=${URL:-http://localhost:5199/}; T=$(mktemp -d)
for s in bone avatar1 alien2 alien3; do set -- "$@" "hero&subject=$s"; done
URL=$U OUT=$T node verify/shots.mjs "$@" >/dev/null
for s in bone avatar1 alien2 alien3; do ffmpeg -v error -y -i "$T/hero_subject_$s.jpg" -vf "crop=1050:1400:1175:360,scale=150:200,eq=contrast=1.08:saturation=0.85" -q:v 4 "src/thumbs/$s.jpg"; done
set --; for s in v5 nave1 nave2 nave3; do set -- "$@" "$T/$s.jpg" "ship=$s&studio&state=rest&yaw=-58&pitch=7&dist=26"; done
URL=$U W=640 H=400 S=2 node verify/lab.mjs "$@" >/dev/null
for s in v5 nave1 nave2 nave3; do ffmpeg -v error -y -i "$T/$s.jpg" -vf "crop=700:440:270:80,scale=238:150,eq=brightness=-0.2:contrast=1.2:saturation=0.8,vignette=PI/4.5" -q:v 4 "src/thumbs/$s.jpg"; done
rm -rf "$T"; ls -la src/thumbs
