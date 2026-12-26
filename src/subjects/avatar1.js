import glb from '../models/avatar-avatar1.glb?inline';
// three materials: 'shell' (ceramic, cloth, webbing, print) and 'vinyl' (the yoke and the cup, under a wet coat) share one atlas; 'carbon' is a woven tile under clearcoat.
// a white body asks little of its own lights: more, and the print burns out
const ENV = { shell: 0.8, vinyl: 2.2, carbon: 1.0 };
const tune = (m) => { m.envMapIntensity = ENV[m.name] ?? 1; if (m.name === 'shell') m.color.setScalar(0.8); }; // the sun at the start is 4.2: any whiter and it clips
export default { glb, rim: 0.55, key: 1.5, tune };
