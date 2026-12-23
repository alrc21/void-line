# A small signed-distance modeller: every enamel shell of the ship is a function of space, so panels share one
# surface, keep one gap, and every edge has a real radius. Points in, distances out (metres). Used by ship.py.
import numpy as np, openvdb, bpy
from concurrent.futures import ThreadPoolExecutor
POOL = ThreadPoolExecutor(8)
F = np.float32


def rot_x(p, a, c):
    y, z = p[1] - c[1], p[2] - c[2]
    s, k = np.sin(a), np.cos(a)
    return (p[0], c[1] + y * k + z * s, c[2] - y * s + z * k)


# ── combine
def U(a, b, r=0):  # union, filleted
    if r <= 0: return np.minimum(a, b)
    return np.maximum(r, np.minimum(a, b)) - np.hypot(np.maximum(r - a, 0), np.maximum(r - b, 0))
def I(a, b, r=0):  # intersection, rounded edge
    if r <= 0: return np.maximum(a, b)
    return np.minimum(-r, np.maximum(a, b)) + np.hypot(np.maximum(r + a, 0), np.maximum(r + b, 0))
def IC(a, b, c, r=0):  # intersection with a flat chamfer c wide, its two edges rounded r
    return I(I(a, b, 0), (a + b + c) * 0.70710678, r)
def D(a, b, r=0): return I(a, -b, r)
def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


# ── primitives
def egg(p, c, r_lo, r_hi, n=2.2):
    """superellipsoid with different radii on the two sides of each axis; distance to first order (value / gradient)"""
    s, g = 0, 0; Q = []
    for i in range(3):
        q = p[i] - c[i]; r = np.where(q > 0, F(r_hi[i]), F(r_lo[i])); a = np.abs(q) / r + F(1e-6)
        w = np.power(a, F(n - 1)); s = s + w * a; g = g + (w / r) ** 2
    k = np.power(s, F(1 / n))
    return (k - 1) / np.maximum(np.sqrt(g) * k / s, 1e-4)
def box(p, c, h, r=0):
    q = [np.abs(p[i] - c[i]) - h[i] + r for i in range(3)]
    out = np.sqrt(sum(np.maximum(k, 0) ** 2 for k in q))
    return out + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0) - r
def plane(p, n, o):
    n = np.asarray(n, float); n = n / np.linalg.norm(n)
    return (p[0] - o[0]) * F(n[0]) + (p[1] - o[1]) * F(n[1]) + (p[2] - o[2]) * F(n[2])
def cyl(p, c, ax, r, h, rd=0):
    i, j = [k for k in range(3) if k != ax]
    a = np.hypot(p[i] - c[i], p[j] - c[j]) - r
    return I(a, np.abs(p[ax] - c[ax]) - h, rd)
def capsule(p, a, b, ra, rb=None):
    a, b = np.asarray(a, float), np.asarray(b, float); rb = ra if rb is None else rb
    ba = b - a; L = ba @ ba
    t = np.clip(sum((p[i] - a[i]) * ba[i] for i in range(3)) / L, 0, 1)
    return np.sqrt(sum((p[i] - a[i] - t * ba[i]) ** 2 for i in range(3))) - (ra + (rb - ra) * t)
def norm(f, h=0.003):
    """turn any implicit into (first-order) true distance"""
    def g(p):
        d = f(p)
        gx = f((p[0] + h, p[1], p[2])) - d; gy = f((p[0], p[1] + h, p[2])) - d; gz = f((p[0], p[1], p[2] + h)) - d
        return d / np.maximum(np.sqrt(gx * gx + gy * gy + gz * gz) / h, 1e-3)
    return g


# ── outlines: straight runs and radii, like a cutting template
class Outline:
    def __init__(self, pts, seg=0.05):
        P = [np.array(q[:2], float) for q in pts]; R = [q[2] if len(q) > 2 else 0 for q in pts]
        out = []; n = len(P)
        for i in range(n):
            a, b, c, r = P[i - 1], P[i], P[(i + 1) % n], R[i]
            u, v = a - b, c - b; lu, lv = np.linalg.norm(u), np.linalg.norm(v); u, v = u / lu, v / lv
            ang = np.arccos(np.clip(u @ v, -1, 1))
            if r <= 0 or ang > 3.1: out.append(b); continue
            t = min(r / np.tan(ang / 2), lu * 0.499, lv * 0.499); r = t * np.tan(ang / 2)
            m = (u + v) / np.linalg.norm(u + v); ctr = b + m * (r / np.sin(ang / 2))
            s, e = b + u * t - ctr, b + v * t - ctr
            a0, da = np.arctan2(s[1], s[0]), 0
            da = np.arctan2(s[0] * e[1] - s[1] * e[0], s @ e)
            k = max(3, int(abs(da) * r / seg) + 2)
            for q in np.linspace(0, 1, k): out.append(ctr + r * np.array([np.cos(a0 + da * q), np.sin(a0 + da * q)]))
        self.P = np.array(out)
        self.lo, self.hi = self.P.min(0), self.P.max(0)
    def __call__(self, u, v):
        P = self.P.astype(u.dtype) if hasattr(u, 'dtype') else self.P
        d = np.full(np.broadcast(u, v).shape, 1e9, dtype=P.dtype); s = np.ones(d.shape, dtype=bool)
        A, B = P, np.roll(P, 1, 0)
        for a, b in zip(A, B):
            ex, ey = b[0] - a[0], b[1] - a[1]; wx, wy = u - a[0], v - a[1]
            t = np.clip((wx * ex + wy * ey) / (ex * ex + ey * ey + 1e-12), 0, 1)
            bx, by = wx - ex * t, wy - ey * t
            np.minimum(d, bx * bx + by * by, out=d)
            c1, c2, c3 = v >= a[1], v < b[1], ex * wy > ey * wx
            s ^= (c1 & c2 & c3) | ~(c1 | c2 | c3)
        d = np.sqrt(d)
        return np.where(s, d, -d)


# ── evaluate / mesh
def ev(f, V, n=200_000):
    V = np.asarray(V)
    ch = [V[i:i + n] for i in range(0, len(V), n)]
    return np.concatenate(list(POOL.map(lambda q: np.asarray(f((q[:, 0], q[:, 1], q[:, 2]))), ch))) if len(ch) else np.zeros(0)
def grad(f, V, h=0.004):
    V = np.asarray(V, np.float64); g = np.empty_like(V)
    for i in range(3):
        e = np.zeros(3); e[i] = h
        g[:, i] = ev(f, V + e) - ev(f, V - e)
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-12)


def polygonize(f, lo, hi, vox):
    B = 8
    lo, hi = np.array(lo, float), np.array(hi, float)
    nb = np.ceil((hi - lo) / vox / B).astype(int)
    # coarse 4-block cells first, then the blocks near the surface, then their voxels
    n4 = np.ceil(nb / 4).astype(int); nb = n4 * 4
    c4 = np.stack(np.meshgrid(*[lo[i] + (np.arange(n4[i]) + 0.5) * 4 * B * vox for i in range(3)], indexing='ij'), -1).reshape(-1, 3).astype(F)
    d4 = ev(f, c4).reshape(n4); near = np.abs(d4) < vox * B * 4 * 0.87 * 1.5
    dc = d4.repeat(4, 0).repeat(4, 1).repeat(4, 2).astype(F); m4 = near.repeat(4, 0).repeat(4, 1).repeat(4, 2)
    ix = np.stack(np.where(m4), -1)
    dc[m4] = ev(f, (lo + (ix + 0.5) * B * vox).astype(F)); dc = dc.reshape(-1)
    act = np.where((np.abs(dc) < vox * B * 0.87 * 1.6) & m4.reshape(-1))[0]
    dense = np.where(dc > 0, 1.0, -1.0).astype(F).reshape(nb)
    dense = dense.repeat(B, 0).repeat(B, 1).repeat(B, 2)
    o = (np.stack(np.meshgrid(*[np.arange(B)] * 3, indexing='ij'), -1).reshape(-1, 3)).astype(int)
    idx = np.stack(np.unravel_index(act, nb), -1)
    G = (idx[:, None, :] * B + o[None]).reshape(-1, 3)
    val = ev(f, (lo + (G + 0.0) * vox).astype(F))
    dense[G[:, 0], G[:, 1], G[:, 2]] = np.clip(val, -1, 1)
    g = openvdb.FloatGrid(); g.copyFromArray(dense)
    pts, tris, quads = g.convertToPolygons(isovalue=0.0, adaptivity=0.0)
    V = lo + pts.astype(np.float64) * vox
    T = np.concatenate([tris.reshape(-1, 3), quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]]).astype(np.int32)
    return V, T, quads, tris


def snap(f, V, vox, it=3):
    for _ in range(it):
        d = ev(f, V); g = grad(f, V, 0.002)
        V = V - g * np.clip(d, -vox, vox)[:, None]
    return V


def mesh(name, f, lo, hi, vox=0.02, tris=4000, mat=None):
    """isosurface → snapped to the function → decimated to a budget → snapped again; normals straight from the function"""
    V, T, quads, tt = polygonize(f, lo, hi, vox)
    if not len(V): raise RuntimeError(name + ': empty')
    V = snap(f, V, vox, 2)
    me = bpy.data.meshes.new(name)
    me.from_pydata(V.tolist() if len(V) < 1 else V, [], [t for t in T.tolist()])
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    if len(T) > tris:
        m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = tris / len(T)
        dg = bpy.context.evaluated_depsgraph_get()
        me2 = bpy.data.meshes.new_from_object(ob.evaluated_get(dg)); ob.modifiers.clear(); ob.data = me2
        bpy.data.meshes.remove(me); me = me2; me.name = name
    n = len(me.vertices); W = np.empty(n * 3); me.vertices.foreach_get('co', W); W = snap(f, W.reshape(-1, 3), vox * 0.5, 2)
    me.vertices.foreach_set('co', W.astype(F).ravel()); me.update()
    N = grad(f, W, 0.004)
    # openvdb winds clockwise for us: check against the function once and flip
    me.calc_loop_triangles()
    fn = np.empty(len(me.polygons) * 3); me.polygons.foreach_get('normal', fn); fn = fn.reshape(-1, 3)
    pv = np.empty(len(me.polygons) * 3, np.int32); me.polygons.foreach_get('vertices', pv); pv = pv.reshape(-1, 3)
    if (fn * N[pv[:, 0]]).sum(1).mean() < 0: me.flip_normals()
    me.shade_smooth()
    me.normals_split_custom_set_from_vertices(N.tolist())
    if mat: me.materials.append(mat)
    ob['f'] = name
    return ob
