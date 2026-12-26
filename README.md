# VOID: L.I.N.E

![The line](docs/line.jpg)

Location Index: Null Entry. A browser game: you start on a floor in the void, board a white ship, the floor crumbles,
and you find the one opening in a 1 km structure. Inside, everything is a ballpoint drawing. You can walk back out.

## How it was made

It started with two drawings: a pyramid Alberto Rocha drew on graph paper with a blue pen, and the art of his friend Anastasia,
who draws red figures in blue ink, folded into themselves. The idea was a game where you can walk inside her drawings.

It is made with Claude (Claude Code). Alberto brings the sketch, the references and the direction, plays every build and says what feels wrong.
Claude writes the code and the Blender scripts that build the models. Then they go again.

| | | |
|---|---|---|
| **v1** · 26 Nov 2026 | ![v1](docs/v1.jpg) | The structure, a spider ship, and an inside where everything turns into ink. |
| **v2** · 26 Nov | ![v2](docs/v2.jpg) | The floor crumbles behind you. A glass prism on six legs, a body with real motion, a door you walk through, our own type. |
| **v3** · 26-27 Nov | ![v3](docs/v3.jpg) | Weight. A bigger ship that banks and changes shape, climbing the walls. Then v3.1, only to make it fast. |
| **v4** · 30 Nov | ![v4](docs/v4.jpg) | Marble and rough diamond. The body dissolves into the ship. A second ending: unmake the structure with a black hole. |
| **v5** · 23 Dec | ![v5](docs/v5.jpg) | A used white machine that can break, guns, a dangerous portal, a way back out, and an interface in a script nobody reads. |
| **v6** · 26 Dec | ![v6](docs/v6.jpg) | You choose who you are and what you fly: three new bodies and three new ships, each built by script from one reference picture. A walk with weight (feet that stay where they land, a cape that is cloth). A bronze skin on the structure. Two glass spheres at the top, each a way to another planet. |

The commits here start at v4; v1 to v3 were made before the project was in git. Tags: `v4`, `v5`, `v6`.

Inside, there are no images. The ink is a shader pass over the 3D scene, so every pen line is drawn while you play:

![Inside](docs/ink.jpg)

Where to look: `src/interior.js` (the ink) · `src/collapse.js` (the black hole) · `src/portal.js` · `src/shots.js` · `blender/ship.py` (the ship, built by script) · `src/roster.js` (who and what can be chosen; `blender/nave*.py`, `avatar1.py`, `alien*.py` build them) · `src/avatar.js` and `src/cape.js` (the walk and the cloth) · `src/worlds.js` and `src/apex.js` (the planets and the instrument at the top) · `type/marks.py` (the cipher) · `verify/play.mjs` (plays the whole game with a real keyboard and checks it).

![Unmaking the structure](docs/unmake.jpg)

## Run it

`npm install`, then:

- `npm run dev` — local (port 5199 for the verify scripts: `npx vite --port 5199`)
- `npm run build` — static build in `dist/` (models are inlined; the artifact host serves no .glb)
- `npm run verify -- <shots>` · `npm run play` (the whole game in eight parts side by side, or `node verify/play.mjs wreck portal`) · `node verify/sandbox.mjs` (artifact host emulation, after a build)
- A frozen moment: `?shot=wreck&at=1.2` steps the game to that second and stops (`verify/shots.mjs` captures them)
- `npm run model` (structure) · `npm run avatar` · `npm run figures` · `blender/ship.py` (ship) — Blender 5.2 headless

- Two things to compare by link: `?pyr=b` (the structure in black glass instead of bronze) and `?grade=v5` (the found-footage picture of v5 instead of the desert one). `?ship=nave2&subject=alien3` picks without the boot card.
- `sh verify/thumbs.sh` retakes the boot card's plates from the game.

Story and screen copy: `STORY.md`.

## Credits
- Direction and pyramid sketch: Alberto Rocha. The interior is inspired by the drawings of Anastasia.
- Avatar body and interior figures: Blender Studio, *Human Base Meshes* bundle v1.4.1 — CC0.
- Motion: Mixamo idle / walk / run, via the three.js example model `Xbot.glb` (skeleton and clips only).
- Type: Void Display and Void Text, our own cuts of Archivo (SIL OFL 1.1, `src/fonts/OFL.txt`), built by `type/build.py`. Void Marks is drawn from nothing by `type/marks.py`.
- Sound: synthesised in `src/audio.js`, over eight short recordings in `src/sounds/` generated with Mirelo.
- Everything else (structure, ship, shaders) is made here.
