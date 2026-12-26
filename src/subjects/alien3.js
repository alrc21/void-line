import { Quaternion, Vector3 } from 'three';
import glb from '../models/avatar-alien3.glb?inline';
// four materials: 'lacquer' (oxblood under a clear coat) and 'suit' share one atlas; 'visor' (black gloss) and 'cloth' (the cape, a mesh named `cape` under the chest).
const ENV = { lacquer: 0.9, suit: 0.9, visor: 1.8, cloth: 0.6 };

// Two plates hang loose, or a raised limb would go through them: the pauldrons (shoulder?_xp) give way to a lifted arm,
// the tabard (pelvis_xt) rides on whichever thigh is higher. They read their limb's pose as their own matrix is made.
const HANG = new Vector3(0.38, -0.92, 0).normalize(), d = new Vector3(), h = new Vector3(), q = new Quaternion(), ID = new Quaternion();
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const follow = (o, pose) => { const make = o.updateMatrix; o.updateMatrix = function () { pose(this); make.call(this); }; };
function loosen(body) {
  body.traverse((o) => {
    const part = (n) => body.getObjectByName(n), side = /^shoulder([LR])_xp$/.exec(o.name)?.[1];
    if (side) {
      const arm = part(`arm_upper${side}`), s = side === 'R' ? 1 : -1;
      follow(o, () => { // the arm's own way from hanging to where it is, and a part of that way for the plate
        h.set(HANG.x * s, HANG.y, 0); d.set(s, 0, 0).applyQuaternion(arm.quaternion);
        o.quaternion.slerpQuaternions(ID, q.setFromUnitVectors(h, d), 0.42 * step(0.7, 1.9, h.angleTo(d)));
      });
    } else if (o.name === 'pelvis_xt') {
      const L = part('leg_upperL'), R = part('leg_upperR'), lift = (l) => { d.set(0, -1, 0).applyQuaternion(l.quaternion); return Math.atan2(-d.z, -d.y); };
      follow(o, () => { const a = Math.max(lift(L), lift(R), 0); o.quaternion.setFromAxisAngle(d.set(1, 0, 0), a); });
    }
  });
}
const tune = (m, mesh) => {
  m.envMapIntensity = ENV[m.name] ?? 1;
  if (m.name === 'lacquer') { let body = mesh; while (body.parent) body = body.parent; loosen(body); } // once: the lacquer is one material
};
export default { glb, rim: 6, key: 2.8, tune };
