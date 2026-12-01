# VOID: L.I.N.E

Location Index: Null Entry. A browser game: you start on a floor in the void, board a crystal ship, the floor crumbles,
and you find the one opening in a 1 km structure. Inside, everything is a ballpoint drawing.

- `npm run dev` — local (port 5199 for the verify scripts: `npx vite --port 5199`)
- `npm run build` — static build in `dist/` (models are inlined; the artifact host serves no .glb)
- `npm run verify -- <shots>` · `npm run play` (full run with checks) · `node verify/sandbox.mjs` (artifact host emulation, after a build)
- `npm run model` (structure) · `npm run avatar` · `npm run figures` — Blender 5.2 headless

Story and screen copy: `STORY.md`.

## Credits
- Avatar body and interior figures: Blender Studio, *Human Base Meshes* bundle v1.4.1 — CC0.
- Motion: Mixamo idle / walk / run, via the three.js example model `Xbot.glb` (skeleton and clips only).
- Type: Void Display and Void Text, our own cuts of Archivo (SIL OFL 1.1, `src/fonts/OFL.txt`), built by `type/build.py`.
- Everything else (structure, ship, shaders, sound) is made here.
