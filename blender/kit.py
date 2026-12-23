# The kit: a dozen parametric machine parts, written straight into vertex arrays. Every corner carries a small chamfer
# whose vertices keep the normal of the big face beside them, so a 60-triangle box reads as machined metal.
import numpy as np, math
from mathutils.geometry import tessellate_polygon
from mathutils import Vector
rad = math.radians
LOD = 0.61


def basis(z, x=None):
    z = np.array(z, float); z /= np.linalg.norm(z)
    x = np.array(x if x is not None else ((0, 0, 1) if abs(z[2]) < 0.9 else (1, 0, 0)), float)
    x = x - z * (x @ z); x /= np.linalg.norm(x)
    return np.stack([x, np.cross(z, x), z], 1)
def M4(R=None, o=(0, 0, 0)):
    m = np.eye(4); m[:3, 3] = o
    if R is not None: m[:3, :3] = R
    return m
def turn(ax, deg):
    a = rad(deg); c, s = math.cos(a), math.sin(a); i, j = [(1, 2), (2, 0), (0, 1)][ax]
    m = np.eye(4); m[i, i] = m[j, j] = c; m[i, j] = -s; m[j, i] = s
    return m
def circle(r, n, c=(0, 0), a0=0.0): return [(c[0] + r * math.cos(a0 + 2 * math.pi * i / n), c[1] + r * math.sin(a0 + 2 * math.pi * i / n)) for i in range(n)]
def area2(P): P = np.asarray(P, float); return (P[:, 0] * np.roll(P[:, 1], -1) - np.roll(P[:, 0], -1) * P[:, 1]).sum()
def chamfer(P, c, closed=True, ang=28):
    """cut every hard corner of a polyline"""
    P = [np.array(p, float) for p in P]; out = []; n = len(P)
    for i, b in enumerate(P):
        if not closed and i in (0, n - 1): out.append(b); continue
        a, d = P[i - 1], P[(i + 1) % n]; u, v = a - b, d - b; lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        if lu < 1e-9 or lv < 1e-9: continue
        t = math.degrees(math.acos(np.clip(-(u @ v) / lu / lv, -1, 1)))
        if t < ang or c <= 0: out.append(b); continue
        out += [b + u / lu * min(c, lu * .4), b + v / lv * min(c, lv * .4)]
    return np.array(out)


class Kit:
    def __init__(self, mats):
        self.mats = mats; self.V, self.N, self.F, self.C, self.S, self.P = [], [], [], [], [], []; self.nv = 0
        self.part, self.mat, self.m, self.stack = None, 'gun', np.eye(4), []
        self.flip = False; self.tint = 1.0
    # state
    def on(self, part, mat=None):
        self.part = part
        if mat: self.mat = mat
        return self
    def push(self, m): self.stack.append(self.m); self.m = self.m @ m; return self
    def pop(self): self.m = self.stack.pop(); return self
    def at(self, o, z=(0, 0, 1), x=None): return self.push(M4(basis(z, x), o))
    def add(self, V, N, F, mat=None):
        V, N, F = np.asarray(V, float), np.asarray(N, float), np.asarray(F, int)
        R = self.m[:3, :3]; V = V @ R.T + self.m[:3, 3]; N = N @ np.linalg.inv(R)
        if self.flip: V = V * [-1, 1, 1]; N = N * [-1, 1, 1]
        N = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
        fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
        bad = (fn * (N[F].sum(1))).sum(1) < 0                       # winding follows the normals
        F = F.copy(); F[bad] = F[bad][:, ::-1]
        F = F[np.linalg.norm(fn, axis=1) > 1e-10]
        rgb, rough, metal, glow = self.mats[mat or self.mat]; k = len(V)
        self.V.append(V); self.N.append(N); self.F.append(F + self.nv); self.nv += k
        self.C.append(np.tile(np.array(rgb, float) * self.tint, (k, 1))); self.S.append(np.tile([rough, metal, glow], (k, 1))); self.P += [self.part] * k
    # ── solids
    def lathe(self, prof, seg=24, c=0.006, mat=None, arc=None):
        """prof [(z, r)…] spun round z; corners chamfered; normals weighted to the longer run"""
        if seg > 14: seg = max(12, round(seg * LOD))
        p = chamfer(prof, c, False) if c else np.array(prof, float)
        d = np.diff(p, axis=0); L = np.linalg.norm(d, axis=1); sn = np.stack([-d[:, 1], d[:, 0]], 1) / np.maximum(L[:, None], 1e-9)   # (nz, nr)
        n = np.zeros_like(p); n[:-1] += sn * (L[:, None] ** 2); n[1:] += sn * (L[:, None] ** 2)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
        full = arc is None; k = seg if full else seg + 1; a = np.linspace(0, 2 * np.pi if full else rad(arc), seg + 1)[:k]
        ca, sa, m = np.cos(a), np.sin(a), len(p)
        V = np.stack([np.outer(p[:, 1], ca), np.outer(p[:, 1], sa), np.outer(p[:, 0], np.ones(k))], -1).reshape(-1, 3)
        N = np.stack([np.outer(n[:, 1], ca), np.outer(n[:, 1], sa), np.outer(n[:, 0], np.ones(k))], -1).reshape(-1, 3)
        F = []
        for i in range(m - 1):
            for j in range(seg):
                q = (j + 1) % k; A, B, C_, D_ = i * k + j, i * k + q, (i + 1) * k + q, (i + 1) * k + j
                if p[i, 1] > 1e-6: F.append((A, B, D_))
                if p[i + 1, 1] > 1e-6: F.append((B, C_, D_))
        self.add(V, N, F, mat); return self
    def can(self, r, h, z=0, seg=24, c=0.006, mat=None, r2=None): return self.lathe([(z, 0), (z, r), (z + h, r if r2 is None else r2), (z + h, 0)], seg, c, mat)
    def pipe(self, r, t, h, z=0, seg=32, c=0.006, mat=None):   # a ring with wall t
        return self.lathe([(z + h * .5, r - t), (z, r - t), (z, r), (z + h, r), (z + h, r - t), (z + h * .5, r - t)], seg, c, mat)
    def torus(self, R, r, seg=48, s2=10, mat=None):
        return self.lathe([(-r * math.sin(t), R + r * math.cos(t)) for t in np.linspace(0, 2 * np.pi, s2 + 1)][::-1], seg, 0, mat)
    def plate(self, out, h, c=0.006, holes=(), mat=None, corner=None):
        """an outline (u, v) extruded 0…h along z, chamfered, with holes through it"""
        def ring(P):
            P = np.array(P, float); e = np.roll(P, -1, 0) - P; L = np.linalg.norm(e, axis=1, keepdims=True)
            en = np.stack([e[:, 1], -e[:, 0]], 1) / np.maximum(L, 1e-9)
            vn = en * L ** 2 + np.roll(en, 1, 0) * np.roll(L, 1, 0) ** 2
            return P, vn / np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-9)
        P = np.array(out, float); P = P if area2(P) > 0 else P[::-1]
        rings = [ring(chamfer(P, c if corner is None else corner))]
        for q in holes: q = np.array(q, float); rings.append(ring(q[::-1] if area2(q) > 0 else q))
        V, N, F, caps, nv = [], [], [], {0: [], 1: []}, 0
        for Q, vn in rings:
            n = len(Q); In = Q - vn * c
            z = lambda xy, h_: np.concatenate([xy, np.full((n, 1), h_)], 1)
            vn3 = np.concatenate([vn, np.zeros((n, 1))], 1); up = np.tile([0, 0, 1.], (n, 1))
            V += [z(In, 0), z(Q, c), z(Q, h - c), z(In, h)]; N += [-up, vn3, vn3, up]
            for k in range(3):
                for i in range(n):
                    j = (i + 1) % n; a, b = nv + k * n, nv + (k + 1) * n; F += [(a + i, a + j, b + j), (a + i, b + j, b + i)]
            caps[0].append((nv, In)); caps[1].append((nv + 3 * n, In)); nv += 4 * n
        for k in (0, 1):
            idx = np.concatenate([o + np.arange(len(q)) for o, q in caps[k]])
            for t in tessellate_polygon([[Vector((x, y, 0)) for x, y in q] for _, q in caps[k]]): F.append(tuple(idx[list(t)]))
        self.add(np.concatenate(V), np.concatenate(N), F, mat); return self
    def box(self, sx, sy, sz, c=0.008, mat=None, o=(0, 0, 0)):   # centred
        self.push(M4(None, (o[0], o[1], o[2] - sz / 2)))
        self.plate([(-sx / 2, -sy / 2), (sx / 2, -sy / 2), (sx / 2, sy / 2), (-sx / 2, sy / 2)], sz, min(c, min(sx, sy, sz) * .3), mat=mat); return self.pop()
    def tube(self, pts, r, seg=8, step=0.05, ribs=0.0, mat=None, smooth=True):
        """a pipe or hose along points; ribs = pitch of the corrugation"""
        P = np.array(pts, float); seg = max(6, round(seg * .8)); ribs *= 1.55; step *= 1.3
        if smooth and len(P) > 2:   # catmull-rom
            Q = np.concatenate([[2 * P[0] - P[1]], P, [2 * P[-1] - P[-2]]]); out = []
            for i in range(1, len(Q) - 2):
                n = max(2, int(np.linalg.norm(Q[i + 1] - Q[i]) / step))
                for t in np.linspace(0, 1, n, endpoint=False):
                    out.append(.5 * (2 * Q[i] + (Q[i + 1] - Q[i - 1]) * t + (2 * Q[i - 1] - 5 * Q[i] + 4 * Q[i + 1] - Q[i + 2]) * t * t + (3 * Q[i] - Q[i - 1] - 3 * Q[i + 1] + Q[i + 2]) * t ** 3))
            P = np.array(out + [Q[-2]])
        if ribs:
            s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]); n = max(4, int(s[-1] / ribs) * 2)
            u = np.linspace(0, s[-1], n + 1); P = np.stack([np.interp(u, s, P[:, i]) for i in range(3)], 1); R = np.where(np.arange(n + 1) % 2, r, r * .78)
        else: R = np.full(len(P), r)
        T = np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True); x = basis(T[0])[:, 0]
        V, N, F, a = [], [], [], np.arange(seg) * 2 * np.pi / seg
        for i in range(len(P)):
            x = x - T[i] * (x @ T[i]); x /= np.linalg.norm(x); y = np.cross(T[i], x); n = np.outer(np.cos(a), x) + np.outer(np.sin(a), y)
            V.append(P[i] + n * R[i]); N.append(n)
            if i: F += [t for j in range(seg) for t in (((i - 1) * seg + j, (i - 1) * seg + (j + 1) % seg, i * seg + (j + 1) % seg), ((i - 1) * seg + j, i * seg + (j + 1) % seg, i * seg + j))]
        self.add(np.concatenate(V), np.concatenate(N), F, mat); return self
    # ── machine parts
    def bolt(self, r=0.016, h=0.010, mat='steel'): return self.plate(circle(r, 6), h, r * .22, mat=mat, corner=0)
    def bolts(self, R, n, r=0.016, z=0, a0=0.0, mat='steel'):
        for x, y in circle(R, n, a0=a0): self.push(M4(None, (x, y, z))).lathe([(0, r), (r * .7, r * .86), (r * .7, 0)], 6, 0, mat).pop()
        return self
    def flange(self, r, t=0.03, bolts=10, hole=0.0, mat=None, seg=40, b=0.014):
        self.lathe([(0, hole), (0, r), (t, r), (t, hole)] if hole else [(0, 0), (0, r), (t, r), (t, 0)], seg, .006, mat); return self.bolts(r - b * 2, bolts, b, t)
    def fins(self, r0, r1, n, pitch, t=0.008, seg=28, mat=None, c=0.0):
        p = []
        for i in range(n): z = i * pitch; p += [(z, r0), (z + t * .2, r1), (z + t * .8, r1), (z + t, r0)]
        return self.lathe(p, seg, c, mat)
    def clamp(self, r, w=0.03, mat='steel'): self.pipe(r + .010, .012, w, -w / 2, 14, .003, mat); return self.box(.022, .05, w * .9, .004, mat, (r + .018, 0, 0))
    def conn(self, w=0.10, d=0.07, h=0.05, pins=3, mat='gun'):
        self.box(w, d, h, .007, mat, (0, 0, h / 2)); self.box(w * .82, d * .7, h * .5, .005, 'black', (0, 0, h))
        for i in range(pins): self.push(M4(None, ((i - (pins - 1) / 2) * w * .62 / max(pins - 1, 1), 0, h * 1.2))).can(.010, .022, 0, 8, .003, 'steel').pop()
        return self
    def lug(self, r=0.06, w=0.05, base=0.12, mat='gun'):   # a clevis eye standing on z=0, pin along x
        o = [(-base / 2, 0), (base / 2, 0)] + [(r * math.cos(t), base * .75 + r * math.sin(t)) for t in np.linspace(-.35, math.pi + .35, 11)]
        for s in (-1, 1):
            self.push(M4(np.array([[0, 0, 1.], [1, 0, 0], [0, 1, 0]]), (s * w - .012, 0, 0))).plate(o, .024, .004, [circle(r * .42, 10, (0, base * .75))], mat).pop()
        self.push(M4(basis((1, 0, 0)), (-w - .022, 0, base * .75))).can(r * .40, 2 * w + .044, 0, 12, .004, 'steel').pop(); return self
    def rod_eye(self, r, mat='steel'): self.push(M4(basis((1, 0, 0)), (-.026, 0, 0))).pipe(r, r * .5, .052, 0, 18, .005, mat).pop(); return self
    def arrays(self):
        return {'V': np.concatenate(self.V), 'N': np.concatenate(self.N), 'F': np.concatenate(self.F), 'C': np.concatenate(self.C), 'S': np.concatenate(self.S), 'P': np.array(self.P)}
