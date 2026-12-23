# VOID: L.I.N.E

Location Index: Null Entry. A browser game: you start on a floor in the void, board a white ship, the floor crumbles,
and you find the one opening in a 1 km structure. Inside, everything is a ballpoint drawing. You can walk back out.

- `npm run dev` — local (port 5199 for the verify scripts: `npx vite --port 5199`)
- `npm run build` — static build in `dist/` (models are inlined; the artifact host serves no .glb)
- `npm run verify -- <shots>` · `npm run play` (the whole game in seven parts side by side, or `node verify/play.mjs wreck portal`) · `node verify/sandbox.mjs` (artifact host emulation, after a build)
- A frozen moment: `?shot=wreck&at=1.2` steps the game to that second and stops (`verify/shots.mjs` captures them)
- `npm run model` (structure) · `npm run avatar` · `npm run figures` · `blender/ship.py` (ship) — Blender 5.2 headless

Story and screen copy: `STORY.md`.

## Credits
- Avatar body and interior figures: Blender Studio, *Human Base Meshes* bundle v1.4.1 — CC0.
- Motion: Mixamo idle / walk / run, via the three.js example model `Xbot.glb` (skeleton and clips only).
- Type: Void Display and Void Text, our own cuts of Archivo (SIL OFL 1.1, `src/fonts/OFL.txt`), built by `type/build.py`. Void Marks is drawn from nothing by `type/marks.py`.
- Sound: synthesised in `src/audio.js`, over eight short recordings in `src/sounds/` generated with Mirelo.
- Everything else (structure, ship, shaders) is made here.
