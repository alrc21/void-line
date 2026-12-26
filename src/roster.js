import tAvatar1 from './thumbs/avatar1.jpg?inline'; import tAlien2 from './thumbs/alien2.jpg?inline'; import tAlien3 from './thumbs/alien3.jpg?inline'; import tBone from './thumbs/bone.jpg?inline';
import tNave1 from './thumbs/nave1.jpg?inline'; import tNave2 from './thumbs/nave2.jpg?inline'; import tNave3 from './thumbs/nave3.jpg?inline'; import tV5 from './thumbs/v5.jpg?inline';
// Who and what can be chosen on the boot card. Each entry loads as its own chunk (models are inlined: the host serves no .glb).
// A ship module:    export default { glb, maps: { base, orm, normal } }                      → makeShip(U, { gltf, renderer, maps })
// A subject module: export default { glb, skin?, dome?, rim?, key?, tune?(material, mesh) }  → setHumanoidAssets(gltf, motion, look)
//   skin / dome: the v5 suit only. A new subject brings its own PBR materials inside its glb and leaves them out.
//   rim / key: how hard the two spots it carries are (a dark body needs more). `over` here overrides the module's values.
// thumb: the boot card's plate, retaken from the game by verify/thumbs.sh. The first of each list is what a bare link plays.
export const SHIPS = [
  { id: 'nave1', name: 'Enamel', thumb: tNave1, load: () => import('./ships/nave1.js') },
  { id: 'nave2', name: 'Graphite', thumb: tNave2, load: () => import('./ships/nave2.js') },
  { id: 'nave3', name: 'Shell', thumb: tNave3, load: () => import('./ships/nave3.js') },
  { id: 'v5', name: 'Mark V', thumb: tV5, load: () => import('./ships/v5.js') },
];
export const SUBJECTS = [
  { id: 'avatar1', name: 'Ceramic', thumb: tAvatar1, load: () => import('./subjects/avatar1.js') },
  { id: 'alien2', name: 'Obsidian', thumb: tAlien2, load: () => import('./subjects/alien2.js') },
  { id: 'alien3', name: 'Cinnabar', thumb: tAlien3, load: () => import('./subjects/alien3.js') },
  { id: 'bone', name: 'Suit', thumb: tBone, load: () => import('./subjects/v5.js'), over: { skin: 'white' } },
  { id: 'obsidian', name: 'Suit, black', card: false, load: () => import('./subjects/v5.js'), over: { skin: 'black', rim: 16, key: 9 } }, // by link only
];
// ?ship=…&subject=… (verification) or #ship=…&subject=… (the boot card writes it and reloads):
// the choice is made before anything is built, so nothing is ever swapped while the game runs
const asked = new URLSearchParams(`${location.hash.slice(1)}&${location.search.slice(1)}`); // the boot card's choice (hash) wins over the link's
// the artifact host passes only a plain #name to the page, so the choice is kept in the browser as well: where the hash is lost, this still holds it
let kept = {}; try { kept = JSON.parse(localStorage.getItem('void.pick')) ?? {}; } catch { /* no storage: the hash alone */ }
export const pick = (list, key) => list.find((e) => e.id === (asked.get(key) ?? kept[key])) ?? list[0];
export const choose = (key, id) => {
  try { localStorage.setItem('void.pick', JSON.stringify({ ...kept, [key]: id })); } catch { /* as above */ }
  const h = new URLSearchParams(location.hash.slice(1)); h.set(key, id); location.hash = h.toString(); location.reload();
};
