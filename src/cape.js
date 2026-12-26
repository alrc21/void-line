import * as THREE from 'three';

// A cape: any mesh named `cape` under a subject's chest, with cape coordinates in TEXCOORD_1 (u 0 → 1 from the body's right
// to its left; v 0 at the shoulder seam, 1 at the hem, ≤ 0 = rigid; below SLIT the middle column is open: two tails).
// A coarse sheet of particles hangs from the seam (position-based, small steps of 1/240 s, whatever the frame rate) and carries the
// modelled cloth: every vertex keeps its offset and its normal in the sheet's own frame, so the pleats bend with it.
// Heavy wool: the air only pushes on its face, it does not stretch, and it comes to a complete stop.
const H = 7, NU = H * 2, NV = 18, N = NU * NV, SLIT = 0.6, STEP = 1 / 240; // columns 0..6 the right half, 7..13 the left; 6 and 7 are the same line above the slit
const G = 9.8, AIR = 0.5, LINEN = 1.4, HANG = 2.6, RUB = 0.35; // air on its face (1/m), loss (1/s), more of it when the body stands, dry friction (m/s²)
const at = (i, j) => j * NU + i, sst = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function makeCape(mesh, root, seg) {
  const src = mesh.geometry, uv = src.attributes.uv1;
  if (!uv) return null;
  const g = mesh.geometry = src.clone(), chest = mesh.parent;
  const plain = (n) => { const a = src.attributes[n], f = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) for (let k = 0; k < 3; k++) f[i * 3 + k] = a.getComponent(i, k); g.setAttribute(n, new THREE.BufferAttribute(f, 3).setUsage(THREE.DynamicDrawUsage)); };
  plain('position'); plain('normal'); // the glb's normals are bytes
  mesh.frustumCulled = false; 
  const pos = g.attributes.position, nor = g.attributes.normal, nv = pos.count;
  // which half a vertex on the middle line belongs to: its triangles know
  const idx = g.index.array, lean = new Float32Array(nv);
  for (let t = 0; t < idx.length; t += 3) { const c = (uv.getX(idx[t]) + uv.getX(idx[t + 1]) + uv.getX(idx[t + 2])) / 3 - 0.5; for (let k = 0; k < 3; k++) lean[idx[t + k]] += c; }
  const side = (i) => (Math.abs(uv.getX(i) - 0.5) < 1e-3 ? lean[i] > 0 : uv.getX(i) > 0.5) ? 1 : 0;
  const U = (i) => (i < H ? i / (H - 1) : (i - H) / (H - 1) + 1) / 2, Vj = (j) => j / (NV - 1), weld = (j) => Vj(j) <= SLIT + 1e-6;

  // ── rest: the sheet sampled from the modelled cloth, chest frame ──
  const rest = new Float64Array(N * 3);
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const u = U(i), v = Vj(j), s = i < H ? 0 : 1; let best = 1e9;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      if ((uv.getX(a) + uv.getX(b) + uv.getX(c)) / 3 > 0.5 !== !!s) continue;
      const x0 = uv.getX(a), y0 = uv.getY(a), x1 = uv.getX(b) - x0, y1 = uv.getY(b) - y0, x2 = uv.getX(c) - x0, y2 = uv.getY(c) - y0, d = x1 * y2 - x2 * y1;
      if (Math.abs(d) < 1e-9) continue;
      let p = ((u - x0) * y2 - x2 * (v - y0)) / d, q = (x1 * (v - y0) - (u - x0) * y1) / d;
      const out = Math.max(0, -p, -q, p + q - 1);
      if (out >= best) continue;
      best = out; p = Math.max(0, p); q = Math.max(0, q); const m = Math.max(1, p + q); p /= m; q /= m;
      for (let k = 0; k < 3; k++) rest[at(i, j) * 3 + k] = pos.getComponent(a, k) * (1 - p - q) + pos.getComponent(b, k) * p + pos.getComponent(c, k) * q;
    }
  }

  // ── what holds it together ──
  const CA = [], CB = [], CS = [], CL = [];
  const dist = (a, b) => Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);
  const tie = (a, b, s) => { CA.push(a); CB.push(b); CS.push(s); CL.push(dist(a, b)); };
  const same = (i, i2) => i2 >= 0 && i2 < NU && i < H === i2 < H;
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    if (j) tie(at(i, j - 1), at(i, j), 1);
    if (same(i, i + 1)) tie(at(i, j), at(i + 1, j), 0.9);
    if (j) { if (same(i, i + 1)) tie(at(i, j - 1), at(i + 1, j), 0.25); if (same(i, i - 1)) tie(at(i, j - 1), at(i - 1, j), 0.25); }
    if (j > 1) tie(at(i, j - 2), at(i, j), 0.35);
    if (j > 3) tie(at(i, j - 4), at(i, j), 0.12); // thick wool: it bends wide, it does not curl
    if (same(i, i + 2)) tie(at(i, j), at(i + 2, j), 0.2);
  }
  for (let j = 0; j < NV; j++) if (weld(j)) tie(at(H - 2, j), at(H + 1, j), 0.2);
  const nc = CA.length, ca = Uint16Array.from(CA), cb = Uint16Array.from(CB), cs = Float32Array.from(CS), cl = Float32Array.from(CL);
  const arc = new Float32Array(N);
  for (let n = NU; n < N; n++) arc[n] = arc[n - NU] + dist(n, n - NU);

  // ── the modelled cloth on the sheet: 16 weights (a smooth surface), 4 for the frame ──
  const spline = (x, n) => { // Catmull-Rom over n points, straight on past the ends → [index, weight]…
    const i = Math.min(n - 2, Math.max(0, Math.floor(x))), t = x - i, w = [(-t + 2 * t * t - t * t * t) / 2, (2 - 5 * t * t + 3 * t * t * t) / 2, (t + 4 * t * t - 3 * t * t * t) / 2, (t * t * t - t * t) / 2], o = [];
    for (let k = 0; k < 4; k++) { const q = i - 1 + k; if (q < 0) o.push([0, 2 * w[k]], [1, -w[k]]); else if (q >= n) o.push([n - 1, 2 * w[k]], [n - 2, -w[k]]); else o.push([q, w[k]]); }
    return o;
  };
  const VI = [], W = [], WI = [], B = [], BI = [];
  for (let n = 0; n < nv; n++) {
    const u = uv.getX(n), v = uv.getY(n); if (v <= 1e-4) continue;
    const s = side(n), acc = new Map(), y = v * (NV - 1), xh = (s ? u - 0.5 : u) * 2 * (H - 1), xf = u * 2 * (H - 1);
    for (const [j, wj] of spline(y, NV)) for (const [i, wi] of weld(j) ? spline(xf, NU - 1) : spline(xh, H)) {
      const c = at(weld(j) ? (i < H ? i : i + 1) : i + s * H, j); acc.set(c, (acc.get(c) ?? 0) + wi * wj);
    }
    const e = [...acc].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 16), sum = e.reduce((a, b) => a + b[1], 0);
    for (let k = 0; k < 16; k++) { WI.push(e[k]?.[0] ?? 0); W.push((e[k]?.[1] ?? 0) / sum); }
    const j0 = Math.min(NV - 2, Math.floor(y)), i0 = Math.min(H - 2, Math.floor(xh)), fy = y - j0, fx = xh - i0, c = i0 + s * H;
    BI.push(at(c, j0), at(c + 1, j0), at(c, j0 + 1), at(c + 1, j0 + 1)); B.push((1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy); VI.push(n);
  }
  const nr = VI.length, vi = Uint16Array.from(VI), w16 = Float32Array.from(W), i16 = Uint16Array.from(WI), w4 = Float32Array.from(B), i4 = Uint16Array.from(BI), off = new Float32Array(nr * 6);

  const X = new Float64Array(N * 3), O = new Float64Array(N * 3), goal = new Float64Array(N * 3), goal0 = new Float64Array(N * 3), nrm = new Float32Array(N * 3), F = new Float32Array(N * 9);
  const loc = new Float32Array(N * 3); // the sheet in the chest's frame, for the mesh
  // the sheet's frame at every node: across, down, out
  function frames(P, out) {
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const n = at(i, j), w = weld(j), s = i < H ? 0 : 1;
      const a = i === 0 || i === H && !w ? n : i === H ? n - 2 : n - 1, b = i === NU - 1 || i === H - 1 && !w ? n : i === H - 1 ? n + 2 : n + 1, c = j ? n - NU : n, d = j < NV - 1 ? n + NU : n;
      let ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[d * 3] - P[c * 3], vy = P[d * 3 + 1] - P[c * 3 + 1], vz = P[d * 3 + 2] - P[c * 3 + 2];
      let l = 1 / (Math.hypot(vx, vy, vz) || 1); vx *= l; vy *= l; vz *= l;
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; l = 1 / (Math.hypot(nx, ny, nz) || 1); nx *= l; ny *= l; nz *= l;
      const o = n * 9;
      out[o] = vy * nz - vz * ny; out[o + 1] = vz * nx - vx * nz; out[o + 2] = vx * ny - vy * nx; out[o + 3] = vx; out[o + 4] = vy; out[o + 5] = vz; out[o + 6] = nx; out[o + 7] = ny; out[o + 8] = nz;
    }
  }
  const M = new Float64Array(9), blend = (r) => { M.fill(0); for (let k = 0; k < 4; k++) { const f = i4[r * 4 + k] * 9, w = w4[r * 4 + k]; for (let q = 0; q < 9; q++) M[q] += F[f + q] * w; } };
  frames(rest, F);
  const restN = new Float32Array(N * 3); for (let n = 0; n < N; n++) for (let k = 0; k < 3; k++) restN[n * 3 + k] = F[n * 9 + 6 + k];
  { const m = new THREE.Matrix3(), a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let r = 0; r < nr; r++) {
      blend(r); m.set(M[0], M[3], M[6], M[1], M[4], M[7], M[2], M[5], M[8]).invert(); a.fromBufferAttribute(pos, vi[r]); b.fromBufferAttribute(nor, vi[r]).applyMatrix3(m);
      for (let k = 0; k < 16; k++) { const w = w16[r * 16 + k], n = i16[r * 16 + k] * 3; a.x -= rest[n] * w; a.y -= rest[n + 1] * w; a.z -= rest[n + 2] * w; }
      a.applyMatrix3(m).toArray(off, r * 6); b.toArray(off, r * 6 + 3);
    } }

  // ── what it cannot pass through ── capsules between joints; radii measured on the parts themselves
  const caps = [], v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
  const radius = (o, a, b, back) => { // the part's vertices round the axis a-b (its own frame); back: only what sticks out behind
    const p = o.geometry.attributes.position, d = [], ab = v2.copy(b).sub(a), l2 = ab.lengthSq();
    for (let i = 0; i < p.count; i += 3) { v1.fromBufferAttribute(p, i).sub(a); const t = v1.dot(ab) / l2; if (t < 0.05 || t > 0.95) continue; d.push(back ? v1.z - ab.z * t : v1.addScaledVector(ab, -t).length()); }
    d.sort((x, y) => x - y); return d.length ? d[Math.floor((d.length - 1) * 0.92)] : 0.07;
  };
  const cap = (o, a, b, r, pad, back) => { if (o) caps.push({ o, la: a.clone(), lb: b.clone(), r: r + pad, back, a: new THREE.Vector3(), b: new THREE.Vector3(), a0: new THREE.Vector3(), b0: new THREE.Vector3(), ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0 }); };
  const O0 = new THREE.Vector3();
  for (const s of ['L', 'R']) {
    const lu = seg['leg_upper' + s], ll = seg['leg_lower' + s], ft = seg['foot' + s], au = seg['arm_upper' + s], al = seg['arm_lower' + s], hd = seg['hand' + s];
    cap(lu, O0, ll.position, radius(lu, O0, ll.position), 0.018, true); cap(ll, O0, v3.copy(ft.position).multiplyScalar(1.16), radius(ll, O0, ft.position), 0.018, true);
    cap(au, O0, al.position, radius(au, O0, al.position), 0.012, false); cap(al, O0, v3.copy(hd.position).multiplyScalar(1.4), radius(al, O0, hd.position), 0.012, false);
  }
  cap(seg.pelvis, seg.leg_upperL.position, seg.leg_upperR.position, radius(seg.pelvis, seg.leg_upperL.position, seg.leg_upperR.position, true), 0.015, true);
  cap(seg.belly, O0, seg.chest.position, radius(seg.belly, O0, seg.chest.position, true), 0.015, true);
  // between the legs there is no way through either: rungs from one to the other (the ends follow the two legs)
  const webs = [['leg_upper', 'leg_lower', 0.45], ['leg_upper', 'leg_lower', 0.95], ['leg_lower', 'foot', 0.35], ['leg_lower', 'foot', 0.75]];
  for (const [p, c, t] of webs) { cap(seg[p + 'L'], v3.copy(seg[c + 'L'].position).multiplyScalar(t), v2.copy(seg[c + 'R'].position).multiplyScalar(t), 0.075, 0, true); caps[caps.length - 1].o2 = seg[p + 'R']; }
  cap(seg.head, v3.set(0, 0.08, 0), v2.set(0, 0.14, 0), 0.13, 0.01, true);
  const NC = caps.length;

  const inv = new THREE.Matrix4(), back = new THREE.Vector3(), feet = new THREE.Vector3(), last = new THREE.Vector3(), base = new THREE.Vector3();
  let on = false, hPrev = STEP, time = 0, V = 0, fast = 0, k = 1, floor = null, planeY = 0;
  // the pose the cloth remembers: at the shoulders the chest's own, lower down the body's upright one
  function pose() {
    const e = chest.matrixWorld.elements, cy = Math.cos(root.rotation.y) * k, sy = Math.sin(root.rotation.y) * k;
    for (let j = 0; j < NV; j++) {
      const t = sst(0.12, 0.55, Vj(j));
      for (let i = 0; i < NU; i++) {
        const n = at(i, j) * 3, x = rest[n], y = rest[n + 1], z = rest[n + 2];
        goal[n] = (e[0] * x + e[4] * y + e[8] * z) * (1 - t) + (cy * x + sy * z) * t + e[12];
        goal[n + 1] = (e[1] * x + e[5] * y + e[9] * z) * (1 - t) + k * y * t + e[13];
        goal[n + 2] = (e[2] * x + e[6] * y + e[10] * z) * (1 - t) + (cy * z - sy * x) * t + e[14];
        const a = restN[n], b = restN[n + 1], c = restN[n + 2];
        nrm[n] = (e[0] * a + e[4] * b + e[8] * c) / k; nrm[n + 1] = (e[1] * a + e[5] * b + e[9] * c) / k; nrm[n + 2] = (e[2] * a + e[6] * b + e[10] * c) / k;
      }
    }
  }
  function solve() {
    for (let q = 0; q < nc; q++) {
      const a = ca[q] * 3, b = cb[q] * 3, dx = X[b] - X[a], dy = X[b + 1] - X[a + 1], dz = X[b + 2] - X[a + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
      const wa = a < NU * 3 ? 0 : 1, wb = b < NU * 3 ? 0 : 1; if (!(wa + wb)) continue;
      const f = (l - cl[q] * k) / l * cs[q] / (wa + wb);
      X[a] += dx * f * wa; X[a + 1] += dy * f * wa; X[a + 2] += dz * f * wa; X[b] -= dx * f * wb; X[b + 1] -= dy * f * wb; X[b + 2] -= dz * f * wb;
    }
    for (let j = 1; j < NV && weld(j); j++) { const a = at(H - 1, j) * 3; for (let q = 0; q < 3; q++) X[a + q] = X[a + 3 + q] = (X[a + q] + X[a + 3 + q]) / 2; }
  }
  function substep(h, f) {
    const still = 1 - sst(0.3, 1.8, V), loss = Math.exp(-h * (LINEN + HANG * still)), wave = Math.min(V, 6) ** 2 * 0.025;
    fast = 0;
    for (let n = 0; n < N; n++) {
      const p = n * 3, j = (n / NU) | 0, v = Vj(j);
      const gx = goal0[p] + (goal[p] - goal0[p]) * f, gy = goal0[p + 1] + (goal[p + 1] - goal0[p + 1]) * f, gz = goal0[p + 2] + (goal[p + 2] - goal0[p + 2]) * f;
      if (!j) { O[p] = X[p] = gx; O[p + 1] = X[p + 1] = gy; O[p + 2] = X[p + 2] = gz; continue; }
      let vx = (X[p] - O[p]) / h, vy = (X[p + 1] - O[p + 1]) / h, vz = (X[p + 2] - O[p + 2]) / h, s = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (s > 14) { const c = 14 / s; vx *= c; vy *= c; vz *= c; s = 14; }
      if (s > fast) fast = s;
      const c = s > 1e-9 ? Math.max(0, 1 - RUB * h / s) * loss : 0; const heavy = vy < -1.5 && !still ? 0.35 : 1; vx *= c; vy *= heavy < 1 ? 1 - (1 - c) * heavy : c; vz *= c; // the last millimetres stop dead; in a fall it comes down with him, the air only opens it
      const o = n * 9, nx = F[o + 6], ny = F[o + 7], nz = F[o + 8], vn = vx * nx + vy * ny + vz * nz, d = vn / (1 + h * AIR * Math.min(Math.abs(vn), 6)) - vn + h * wave * v * Math.sin(v * 4.2 - time * 4.6 + (n % NU) * 0.16);
      vx += nx * d; vy += ny * d * heavy - G * h; vz += nz * d;
      const m = h * (5 + 420 * (1 - sst(0, 0.3, v))); // the wool's memory of its shape: stiff over the shoulders, faint at the hem
      const im = 1 / (1 + m * h);
      O[p] = X[p]; O[p + 1] = X[p + 1]; O[p + 2] = X[p + 2];
      X[p] += (vx + (gx - X[p]) * m) * im * h; X[p + 1] += (vy + (gy - X[p + 1]) * m) * im * h; X[p + 2] += (vz + (gz - X[p + 2]) * m) * im * h;
    }
    solve(); solve();
    for (let q = 0; q < NC; q++) { const c = caps[q]; c.ax = c.a0.x + (c.a.x - c.a0.x) * f; c.ay = c.a0.y + (c.a.y - c.a0.y) * f; c.az = c.a0.z + (c.a.z - c.a0.z) * f; c.bx = c.b0.x + (c.b.x - c.b0.x) * f - c.ax; c.by = c.b0.y + (c.b.y - c.b0.y) * f - c.ay; c.bz = c.b0.z + (c.b.z - c.b0.z) * f - c.az; }
    for (let n = NU; n < N; n++) {
      const p = n * 3, j = (n / NU) | 0, r = (n % NU) * 3;
      // it does not stretch: never further from the seam than its own length
      let dx = X[p] - X[r], dy = X[p + 1] - X[r + 1], dz = X[p + 2] - X[r + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz), a = arc[n] * k;
      if (l > a) { l = a / l; X[p] = X[r] + dx * l; X[p + 1] = X[r + 1] + dy * l; X[p + 2] = X[r + 2] + dz * l; }
      if (Vj(j) < 0.45) { // the modelled cloth clears the back by a finger: it never goes further in than that
        const e = (X[p] - goal0[p] - (goal[p] - goal0[p]) * f) * nrm[p] + (X[p + 1] - goal0[p + 1] - (goal[p + 1] - goal0[p + 1]) * f) * nrm[p + 1] + (X[p + 2] - goal0[p + 2] - (goal[p + 2] - goal0[p + 2]) * f) * nrm[p + 2] + 0.004;
        if (e < 0) { X[p] -= nrm[p] * e; X[p + 1] -= nrm[p + 1] * e; X[p + 2] -= nrm[p + 2] * e; }
      }
      for (let q = 0; q < NC; q++) {
        const c = caps[q], R = c.r * k, px = X[p] - c.ax, py = X[p + 1] - c.ay, pz = X[p + 2] - c.az;
        const t = Math.min(1, Math.max(0, (px * c.bx + py * c.by + pz * c.bz) / (c.bx * c.bx + c.by * c.by + c.bz * c.bz + 1e-9)));
        dx = px - c.bx * t; dy = py - c.by * t; dz = pz - c.bz * t; l = dx * dx + dy * dy + dz * dz;
        if (l > R * R) continue;
        if (c.back) { const b = dx * back.x + dz * back.z; if (b < 0) { dx -= back.x * b * 1.2; dz -= back.z * b * 1.2; } } // the cape is behind him: it leaves by the back
        l = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (l < 1e-4) { dx = back.x; dy = 0; dz = back.z; l = 1; }
        l = R / l; const x = c.ax + c.bx * t + dx * l, y = c.ay + c.by * t + dy * l, z = c.az + c.bz * t + dz * l;
        // pushed, not thrown: most of the push is not speed
        const s = 0.6; O[p] += (x - X[p]) * s; O[p + 1] += (y - X[p + 1]) * s; O[p + 2] += (z - X[p + 2]) * s; X[p] = x; X[p + 1] = y; X[p + 2] = z;
      }
      if (X[p + 1] < planeY + 0.6 * k) { const y = (floor ? floor(X[p], X[p + 2]) : planeY) + 0.015; if (X[p + 1] < y) { X[p + 1] = y; O[p] += (X[p] - O[p]) * 0.3; O[p + 2] += (X[p + 2] - O[p + 2]) * 0.3; } }
    }
    if (V < 0.12) { const e = (0.0015 * h) ** 2; for (let p = NU * 3; p < N * 3; p += 3) if ((X[p] - O[p]) ** 2 + (X[p + 1] - O[p + 1]) ** 2 + (X[p + 2] - O[p + 2]) ** 2 < e) { X[p] = O[p]; X[p + 1] = O[p + 1]; X[p + 2] = O[p + 2]; } } // cloth on cloth sticks: it does not creep
    time += h;
  }
  return {
    get speed() { return fast; }, X, N, // m/s, the fastest particle
    // after the body is posed; ground(x, z) → height, or null for the plane under the root
    step(dt, ground) {
      if (!(dt > 0)) return;
      root.updateWorldMatrix(true, true); k = root.scale.y || 1; floor = ground; planeY = root.position.y;
      goal0.set(goal);
      for (let q = 0; q < NC; q++) { const c = caps[q]; c.a0.copy(c.a); c.b0.copy(c.b); c.a.copy(c.la).applyMatrix4(c.o.matrixWorld); c.b.copy(c.lb).applyMatrix4((c.o2 ?? c.o).matrixWorld); }
      back.set(Math.sin(root.rotation.y), 0, Math.cos(root.rotation.y));
      pose(); base.setFromMatrixPosition(chest.matrixWorld);
      const jump = base.distanceTo(last); V += (Math.min(jump / dt, 20) - V) * Math.min(1, dt * 10); last.copy(base);
      if (!on || jump > 1.6) { // set down somewhere else: it hangs there already
        on = true; V = 0; goal0.set(goal); X.set(goal); O.set(goal); for (const c of caps) { c.a0.copy(c.a); c.b0.copy(c.b); }
        for (let q = 0; q < 150; q++) { if (q % 4 === 0) frames(X, F); substep(STEP, 1); }
        O.set(X);
      } else {
        const m = Math.max(1, Math.round(dt / STEP)), h = dt / m;
        // positions carry the speed: a step of another length would change it
        const c = h / hPrev; if (Math.abs(c - 1) > 1e-6) for (let q = 0; q < N * 3; q++) O[q] = X[q] - (X[q] - O[q]) * c;
        hPrev = h;
        for (let q = 1; q <= m; q++) { if (q % 4 === 1) frames(X, F); substep(h, q / m); }
      }
      // the sheet into the chest's frame, and the cloth onto it
      const e = inv.copy(chest.matrixWorld).invert().elements;
      for (let n = 0; n < N * 3; n += 3) { const x = X[n], y = X[n + 1], z = X[n + 2]; loc[n] = e[0] * x + e[4] * y + e[8] * z + e[12]; loc[n + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; loc[n + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]; }
      frames(loc, F);
      const P = pos.array, Q = nor.array;
      for (let r = 0; r < nr; r++) {
        blend(r); let x = 0, y = 0, z = 0;
        for (let q = r * 16, z1 = q + 16; q < z1; q++) { const w = w16[q], n = i16[q] * 3; x += loc[n] * w; y += loc[n + 1] * w; z += loc[n + 2] * w; }
        const o = r * 6, a = off[o], b = off[o + 1], c = off[o + 2], p = off[o + 3], s = off[o + 4], t = off[o + 5], n = vi[r] * 3;
        P[n] = x + M[0] * a + M[3] * b + M[6] * c; P[n + 1] = y + M[1] * a + M[4] * b + M[7] * c; P[n + 2] = z + M[2] * a + M[5] * b + M[8] * c;
        const nx = M[0] * p + M[3] * s + M[6] * t, ny = M[1] * p + M[4] * s + M[7] * t, nz = M[2] * p + M[5] * s + M[8] * t, l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
        Q[n] = nx * l; Q[n + 1] = ny * l; Q[n + 2] = nz * l;
      }
      pos.needsUpdate = nor.needsUpdate = true;
      frames(X, F);
    },
  };
}
