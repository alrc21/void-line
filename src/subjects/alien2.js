import glb from '../models/avatar-alien2.glb?inline';
// three materials: 'armour' (four blacks in one atlas), 'dome' (a clean clearcoat) and 'cloth' (the cape, a mesh named `cape` under the chest).
// the back rim draws him; the front key stays low, or satin black turns to pewter
const tune = (m) => { m.envMapIntensity = { armour: 1.1, dome: 1.6, cloth: 1.2 }[m.name] ?? 1; };
export default { glb, rim: 10, key: 2.6, tune };
