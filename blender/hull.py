# From functions to a hull the game can fly: shells (sdf.py) + machine parts (kit.py) → UVs, AO, painted maps, one glb with its spec.
# The way ship.py ends, made reusable and built as HALF a ship: only x ≥ 0 is meshed, unwrapped and painted; the other side is its
# mirror and reads the same texels, so 2048² does the work of twice the area. Used by nave1.py. Metres, x right, +y nose, z up, ground z = 0.
import bpy, bmesh, math, os, sys, time, json, struct, subprocess
import numpy as np
from sdf import *
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HOVER = 3.1 * 1.55; Q = 6.5; T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f}]', *a, flush=True)
MIR = np.array([-1., 1, 1])
c3 = lambda p: [round(float(p[0]), 4), round(float(p[2] - HOVER), 4), round(float(-p[1]), 4)]        # a point, in the game's axes
d3 = lambda n: [round(float(q), 4) for q in (n[0], n[2], -n[1])]                                       # a direction


# ── master surfaces ──────────────────────────────────────────────────────────
def spline(xs, ys, n=2048):
    """a smooth curve through stations: monotone cubic, tabulated; returns f(x)"""
    xs, ys = np.array(xs, float), np.array(ys, float); o = np.argsort(xs); xs, ys = xs[o], ys[o]; h = np.diff(xs); d = np.diff(ys) / h; m = np.zeros(len(xs)); m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(xs) - 1): w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]; m[i] = 0 if d[i - 1] * d[i] <= 0 else (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    u = np.linspace(xs[0], xs[-1], n); k = np.clip(np.searchsorted(xs, u, 'right') - 1, 0, len(xs) - 2); t = (u - xs[k]) / h[k]
    v = (2 * t ** 3 - 3 * t ** 2 + 1) * ys[k] + (t ** 3 - 2 * t ** 2 + t) * h[k] * m[k] + (-2 * t ** 3 + 3 * t ** 2) * ys[k + 1] + (t ** 3 - t ** 2) * h[k] * m[k + 1]
    ker = np.hanning(101); ker /= ker.sum(); v = np.convolve(np.pad(v, 50, mode='reflect', reflect_type='odd'), ker, 'valid')     # the curvature runs on through a station
    return lambda x: np.interp(x, u, v)
def loft(st, n=2.3):
    """a body drawn by its sections: stations (y, top, bottom, height of the widest point, half width) → a function, near enough a distance"""
    st = np.array(st, float); zt, zb, zw, w = [spline(st[:, 0], st[:, i]) for i in (1, 2, 3, 4)]
    def f(p):
        y = np.asarray(p[1], float); a, b, c, d = zt(y), zb(y), zw(y), np.maximum(w(y), .02); v = p[2] - c; h = np.maximum(np.where(v > 0, a - c, c - b), .02)
        return (((np.abs(p[0]) / d) ** n + (np.abs(v) / h) ** n + 1e-9) ** (1 / n) - 1) * np.minimum(d, h)
    return norm(f)
def skin(m, cut, t=0.10, gap=0.007, r=0.035, ri=0.012):
    """a plate: master surface m cut to `cut` (distance, < 0 inside), t thick, its edge rolled over by r. gap: half the shut line"""
    return I(I(m, cut + gap, r), -(m + t), ri)
def mx(*a):
    d = a[0]
    for b in a[1:]: d = np.maximum(d, b)
    return d


# ── meshes ───────────────────────────────────────────────────────────────────
def arrays_of(me):
    n = len(me.vertices); V = np.empty(n * 3); me.vertices.foreach_get('co', V); F_ = np.empty(len(me.polygons) * 3, np.int32); me.polygons.foreach_get('vertices', F_)
    return V.reshape(-1, 3), F_.reshape(-1, 3)
def half_mesh(name, f, lo, hi, vox, tris):
    """the x ≥ 0 half of an isosurface, open on the mirror plane"""
    o = mesh(name, f, lo, hi, vox, tris); me = o.data
    if lo[0] < 0:
        b = bmesh.new(); b.from_mesh(me); bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], dist=1e-5, plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_inner=True)
        bmesh.ops.triangulate(b, faces=b.faces[:]); b.to_mesh(me); b.free()
    V, F_ = arrays_of(me); V[np.abs(V[:, 0]) < 2e-4, 0] = 0; N = grad(f, V, .004); N[V[:, 0] == 0, 0] = 0; N /= np.linalg.norm(N, axis=1, keepdims=True)
    bpy.data.objects.remove(o); bpy.data.meshes.remove(me); return V, F_, N
def from_arrays(n, V, F_, N):
    me = bpy.data.meshes.new(n); me.from_pydata(V, [], F_); me.shade_smooth(); me.normals_split_custom_set_from_vertices(N.tolist())
    ob = bpy.data.objects.new(n, me); bpy.context.scene.collection.objects.link(ob); return ob
def add_sdf(k, part, mat, f, lo, hi, vox, tris):
    """an organic machine part, whole (both sides), into the kit"""
    o = mesh('tmp', f, lo, hi, vox, tris); me = o.data; V, F_ = arrays_of(me); k.on(part); k.add(V, grad(f, V, .004), F_, mat); bpy.data.objects.remove(o); bpy.data.meshes.remove(me)


def build(name, P, glass, KIT, paint, spec, extras, pivot={}, vox=0.014):
    """P: { part: dict(f, lo, hi, tris, m master, t thickness, pair both sides are parts of their own (nameR, nameL), uv texel share, lab axis weights for the charts) }, drawn for x ≥ 0
    glass: dict(n, f, m, lo, hi, tris) or None. KIT: Kit.arrays(). paint(T) → base (linear), rough, metal, height (m), ao. KIT['L'] (optional, 0…1 per vertex): the inner light on the machinery; with spec.inner a shell's metal is that light too. extras: seat, lamp, keel, muzzle, pist. pivot: { part: point }"""
    RES, AOS = int(os.environ.get('RES', '2048')), int(os.environ.get('AO', '48')); TMP = os.environ.get('SHIP_TMP', f'/tmp/void-{name}'); CACHE = os.path.join(TMP, 'cache'); os.makedirs(CACHE, exist_ok=True)
    ONLY = [q for q in os.environ.get('ONLY', '').split(',') if q]; scene = bpy.context.scene; SH = list(P)
    names = lambda n: (n + 'R', n + 'L') if P[n].get('pair') else (n, n)
    PARTS = list(dict.fromkeys([q for n in SH for q in names(n)] + KIT['P'].tolist() + ([glass['n']] if glass else []))); PID = {n: i for i, n in enumerate(PARTS)}
    def shell(n, d):
        c = os.path.join(CACHE, n + '.npz')
        if ONLY and n not in ONLY and os.path.exists(c): z = np.load(c); return z['V'], z['F'], z['N']
        a = half_mesh(n, d['f'], d['lo'], d['hi'], d.get('vox', vox), d['tris']); np.savez(c, V=a[0], F=a[1], N=a[2]); return a
    Vs, Fs, Ns, Ps, o = [], [], [], [], 0
    for i, n in enumerate(SH): v, f, nn = shell(n, P[n]); Vs.append(v); Fs.append(f + o); Ns.append(nn); Ps += [i] * len(f); o += len(v)
    V, F_, N, FP = np.concatenate(Vs), np.concatenate(Fs), np.concatenate(Ns), np.array(Ps); log('shells: half', len(F_), 't', len(V), 'v')
    # ── charts follow the master surface, not the faces
    sob = from_arrays('shell', V, F_, N); sme = sob.data; sme.uv_layers.new(name='uv'); vl = bpy.context.view_layer; vl.objects.active = sob; sob.select_set(True)
    scene.tool_settings.use_uv_select_sync = True; scene.tool_settings.mesh_select_mode = (False, False, True)
    LAB, C_ = np.zeros(len(F_), int), V[F_].mean(1)
    for i, n in enumerate(SH):
        q = np.where(FP == i)[0]; d = P[n]; g = grad(d['m'], C_[q], .02) * np.array(d.get('lab', (1.15, 1, 1))); ax_ = np.abs(g).argmax(1); inn = ev(d['m'], C_[q]) < -.88 * d['t']
        LAB[q] = i * 16 + ax_ * 2 + (g[np.arange(len(q)), ax_] > 0) + 8 * inn
    me_, mf = np.empty(len(sme.loops), np.int32), np.repeat(np.arange(len(F_)), 3); sme.loops.foreach_get('edge_index', me_)
    o_ = np.argsort(me_, kind='stable'); es, fs = me_[o_], mf[o_]; pr_ = np.where(es[1:] == es[:-1])[0]; fa, fb = fs[pr_], fs[pr_ + 1]; ar_ = np.linalg.norm(np.cross(V[F_[:, 1]] - V[F_[:, 0]], V[F_[:, 2]] - V[F_[:, 0]]), axis=1) / 2
    for _ in range(12):
        cc = np.arange(len(F_)); sm = LAB[fa] == LAB[fb]; a1, b1 = fa[sm], fb[sm]
        while True:
            mn = np.minimum(cc[a1], cc[b1]); nw_ = cc.copy(); np.minimum.at(nw_, a1, mn); np.minimum.at(nw_, b1, mn); nw_ = np.minimum(nw_, nw_[nw_])
            if (nw_ == cc).all(): break
            cc = nw_
        ca = np.bincount(cc, ar_, len(F_)); small = ca[cc] < .05; df = ~sm; x_, y_ = np.concatenate([fa[df], fb[df]]), np.concatenate([fb[df], fa[df]])
        g_ = small[x_] & (ca[cc[y_]] > ca[cc[x_]]); x_, y_ = x_[g_], y_[g_]
        if not len(x_): break
        best = np.full(len(F_), -1); w_ = np.argsort(ca[cc[y_]]); best[cc[x_[w_]]] = LAB[y_[w_]]; ch = best[cc] >= 0; LAB[ch] = best[cc][ch]
    INN = (LAB // 8) % 2 == 1; lo_, hi_ = np.full(len(sme.edges), 1 << 30), np.full(len(sme.edges), -1); np.minimum.at(lo_, me_, LAB[mf]); np.maximum.at(hi_, me_, LAB[mf]); sme.edges.foreach_set('use_seam', lo_ != hi_)
    def sel(mask): bpy.ops.object.mode_set(mode='OBJECT'); sme.polygons.foreach_set('select', mask); bpy.ops.object.mode_set(mode='EDIT')
    sel(np.ones(len(F_), bool)); bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=.0); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
    uv = np.empty(len(F_) * 6); sme.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 3, 2); uv *= np.where(INN, .25, np.array([P[n].get('uv', 1.) for n in SH])[FP])[:, None, None]
    sme.uv_layers[0].data.foreach_set('uv', uv.ravel()); sel(np.ones(len(F_), bool)); bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=.0026, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
    u_ = np.empty(len(F_) * 6); sme.uv_layers[0].data.foreach_get('uv', u_); uv = u_.reshape(-1, 3, 2)
    e1, e2 = V[F_[:, 1]] - V[F_[:, 0]], V[F_[:, 2]] - V[F_[:, 0]]; A3 = np.linalg.norm(np.cross(e1, e2), axis=1) / 2; d1, d2 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]; Auv = np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]) / 2
    log('uv: %d charts, fill %.2f, outer half %.0f m2, %.0f texel/m' % (len(np.unique(cc)), Auv.sum(), A3[~INN].sum(), math.sqrt(Auv[~INN].sum() / A3[~INN].sum()) * RES))
    # ── ambient occlusion, with the whole ship there
    other = from_arrays('mirror', V * MIR, F_[:, ::-1], N * MIR); mob = from_arrays('mech', KIT['V'], KIT['F'], KIT['N']); wd = scene.world = bpy.data.worlds.new('w'); wd.light_settings.distance = 1.3
    scene.render.engine = 'CYCLES'; pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'METAL'; pr.get_devices()
    for d in pr.devices: d.use = True
    scene.cycles.device = 'GPU'; scene.cycles.samples = AOS; scene.cycles.use_denoising = False
    img = bpy.data.images.new('ao', RES, RES, float_buffer=True); m = bpy.data.materials.new('b'); m.use_nodes = True; t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img; m.node_tree.nodes.active = t; sme.materials.append(m)
    def only(ob):
        for q in scene.objects: q.select_set(False)
        ob.select_set(True); vl.objects.active = ob
    only(sob); bpy.ops.object.bake(type='AO', margin=4, use_clear=True); ao = np.empty(RES * RES * 4, np.float32); img.pixels.foreach_get(ao); ao = ao.reshape(RES, RES, 4)[::-1, :, 0].copy(); log('ao shell')
    wd.light_settings.distance = .6; only(mob); mm = mob.data; at = mm.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT'); mm.color_attributes.active_color = at
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS'); mao = np.empty(len(mm.vertices) * 4, np.float32); at.data.foreach_get('color', mao); mao = .22 + .78 * mao.reshape(-1, 4)[:, 0] ** .75; log('ao mech %.2f' % mao.mean())
    # ── texels: which triangle, where on it
    UV = np.stack([uv[..., 0], 1 - uv[..., 1]], -1); px = UV * RES - .5; lo = np.floor(px.min(1) - .8).astype(int); hi = np.ceil(px.max(1) + .8).astype(int); w = hi - lo + 1; cnt = w[:, 0] * w[:, 1]
    TRI_ = np.full((RES, RES), -1, np.int32); BA = np.zeros((RES, RES, 2), np.float32); cum = np.cumsum(cnt)
    den = (px[:, 1, 0] - px[:, 0, 0]) * (px[:, 2, 1] - px[:, 0, 1]) - (px[:, 2, 0] - px[:, 0, 0]) * (px[:, 1, 1] - px[:, 0, 1]); den = np.where(np.abs(den) < 1e-9, 1e-9, den)
    for strict in (False, True):
        s0 = 0
        while s0 < len(F_):
            s1 = max(s0 + 1, np.searchsorted(cum, (cum[s0 - 1] if s0 else 0) + 6_000_000)); ids = np.arange(s0, s1); c = cnt[ids]; t = np.repeat(ids, c); k = np.arange(c.sum()) - np.repeat(np.cumsum(c) - c, c)
            X_ = lo[t, 0] + k % w[t, 0]; Y_ = lo[t, 1] + k // w[t, 0]; dx, dy = X_ - px[t, 0, 0], Y_ - px[t, 0, 1]
            b1 = (dx * (px[t, 2, 1] - px[t, 0, 1]) - dy * (px[t, 2, 0] - px[t, 0, 0])) / den[t]; b2 = (dy * (px[t, 1, 0] - px[t, 0, 0]) - dx * (px[t, 1, 1] - px[t, 0, 1])) / den[t]
            if strict: ok = (b1 >= -1e-4) & (b2 >= -1e-4) & (b1 + b2 <= 1.0001)
            else: tol = .75 / np.sqrt(np.abs(den[t]) + 1e-6); ok = (b1 > -tol) & (b2 > -tol) & (b1 + b2 < 1 + tol) & (np.abs(den[t]) > .05)
            ok &= (X_ >= 0) & (Y_ >= 0) & (X_ < RES) & (Y_ < RES); TRI_[Y_[ok], X_[ok]] = t[ok]; BA[Y_[ok], X_[ok], 0] = b1[ok]; BA[Y_[ok], X_[ok], 1] = b2[ok]; s0 = s1
    yy, xx = np.where(TRI_ >= 0); t = TRI_[yy, xx]; b = BA[yy, xx].astype(np.float64); b = np.stack([1 - b[:, 0] - b[:, 1], b[:, 0], b[:, 1]], 1); log('texels', len(t))
    Pt = (V[F_[t]] * b[..., None]).sum(1); Ni = (N[F_[t]] * b[..., None]).sum(1); Ni /= np.linalg.norm(Ni, axis=1, keepdims=True)
    Nt = np.zeros_like(Pt); lap = np.zeros(len(t)); inT = np.zeros(len(t), bool)
    for j, n in enumerate(SH):                                                                           # true normal and curvature from the function itself
        i = np.where(FP[t] == j)[0]; f = P[n]['f']; h = .009; q = Pt[i]; f0 = ev(f, q); g = np.empty_like(q); L = -6 * f0
        for a in range(3): e = np.zeros(3); e[a] = h; fp, fm = ev(f, q + e), ev(f, q - e); g[:, a] = fp - fm; L += fp + fm
        Nt[i] = g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-12); lap[i] = L / h ** 2; inT[i] = ev(P[n]['m'], q) < -.82 * P[n]['t']
    bad = (Nt * Ni).sum(1) < .2; Nt[bad] = Ni[bad]
    def grid(v, fill=0.0): a = np.full((RES, RES), fill, np.float32); a[yy, xx] = v; return a
    cov = grid(np.ones(len(t)))
    def blur(a, k):
        def bx(z):
            for ax_ in (0, 1): c = np.cumsum(np.pad(z, [(k + 1, k) if q == ax_ else (0, 0) for q in (0, 1)], mode='edge'), ax_, dtype=np.float64); z = (np.take(c, range(2 * k + 1, c.shape[ax_]), ax_) - np.take(c, range(0, c.shape[ax_] - 2 * k - 1), ax_)) / (2 * k + 1)
            return z
        return bx(a * cov) / np.maximum(bx(cov), 1e-3)
    def spread(imgs, it):
        c = cov.copy()
        for _ in range(it):
            s, k = 0, 0
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)): r = np.roll(c, (dy, dx), (0, 1)); k = k + r; s = s + np.roll(imgs, (dy, dx), (0, 1)) * r[..., None]
            new = (c == 0) & (k > 0); imgs[new] = (s[new] / k[new][:, None]); c[new] = 1
        return imgs
    kap = grid(np.clip(lap / 38, -1.2, 1.4)); aob = blur(ao, 1)
    T = {'x': Pt[:, 0], 'y': Pt[:, 1], 'z': Pt[:, 2], 'nx': Nt[:, 0], 'ny': Nt[:, 1], 'nz': Nt[:, 2], 'conv': np.maximum(kap[yy, xx], 0), 'conc': np.maximum(-kap[yy, xx], 0), 'ao': np.clip(aob[yy, xx] * 1.04, 0, 1)}
    T = {k: v.astype(np.float32) for k, v in T.items()}; T.update(kind=np.array(SH)[FP[t]], inner=inT); CH = 200_000
    R_ = list(POOL.map(lambda a: paint({k: v[a:a + CH] for k, v in T.items()}), range(0, len(t), CH))); base, rough, metal, H, aof = [np.concatenate([r[k] for r in R_]) for k in range(5)]; log('painted')
    # ── normals: what the function says plus what was painted, in the frame three.js derives from the UVs
    Hg = spread(grid(H)[..., None], 2)[..., 0]; hy, hx = np.gradient(Hg); hx, hy = hx[yy, xx] * RES, hy[yy, xx] * RES
    E1, E2 = e1[t], e2[t]; U1, U2 = (UV[:, 1] - UV[:, 0])[t], (UV[:, 2] - UV[:, 0])[t]; fN = np.cross(E1, E2)
    q1, q0 = np.cross(E2, Ni), np.cross(Ni, E1); Tn, Bn = q1 * U1[:, :1] + q0 * U2[:, :1], q1 * U1[:, 1:] + q0 * U2[:, 1:]
    dn = np.maximum((fN * Ni).sum(1, keepdims=True), 1e-9); nw = Nt - np.clip(Tn / dn * hx[:, None] + Bn / dn * hy[:, None], -.9, .9); nw /= np.linalg.norm(nw, axis=1, keepdims=True)
    sc_ = 1 / np.sqrt(np.maximum(np.maximum((Tn ** 2).sum(1), (Bn ** 2).sum(1)), 1e-20))[:, None]; Tn, Bn = Tn * sc_, Bn * sc_
    tt, bb, tb, nt_, nb_ = (Tn * Tn).sum(1), (Bn * Bn).sum(1), (Tn * Bn).sum(1), (nw * Tn).sum(1), (nw * Bn).sum(1); dt = np.maximum(tt * bb - tb ** 2, 1e-4)
    nts = np.stack([(nt_ * bb - nb_ * tb) / dt, (nb_ * tt - nt_ * tb) / dt, np.maximum((nw * Ni).sum(1), .05)], 1); nts /= np.linalg.norm(nts, axis=1, keepdims=True)
    srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 1e-6), 1 / 2.4) - .055)
    def write(tag, arr, fill, q, sharp):
        im = np.full((RES, RES, 3), fill, np.float32); im[yy, xx] = arr; im = spread(im, max(4, 8 * RES // 2048)); png = os.path.join(TMP, f'{tag}.png'); g = bpy.data.images.new(tag, RES, RES); a = np.ones((RES, RES, 4), np.float32); a[..., :3] = im[::-1]
        g.colorspace_settings.name = 'Non-Color'; g.pixels.foreach_set(a.ravel()); g.filepath_raw = png; g.file_format = 'PNG'; g.save(); out = os.path.join(ROOT, 'src/models', f'ship-{name}-{tag}.webp')
        subprocess.run(['/opt/homebrew/bin/cwebp', '-quiet', '-q', str(q), '-m', '6', *(['-sharp_yuv'] if sharp else []), png, '-o', out], check=True); os.remove(png); log(tag, '%.2f MB' % (os.path.getsize(out) / 1e6))
    write('base', srgb(base), .4, 88, True); write('orm', np.stack([aof, rough, metal], 1), .5, 80, True); write('normal', nts * .5 + .5, (.5, .5, 1), 90, True)
    # ── the file: quantised attributes, one mesh per material, a part number on every vertex
    buf = bytearray(); J = dict(asset=dict(version='2.0', generator='void-line hull.py'), extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'], scene=0, scenes=[{}], nodes=[], meshes=[], accessors=[], bufferViews=[], buffers=[{}])
    def view(b_, stride=None, target=34962):
        while len(buf) % 4: buf.append(0)
        v = dict(buffer=0, byteOffset=len(buf), byteLength=len(b_), target=target)
        if stride: v['byteStride'] = stride
        buf.extend(b_); J['bufferViews'].append(v); return len(J['bufferViews']) - 1
    def acc(bv, off, ct, n, ty, norm_=False, **k): J['accessors'].append(dict(bufferView=bv, byteOffset=off, componentType=ct, count=n, type=ty, **({'normalized': True} if norm_ else {}), **k)); return len(J['accessors']) - 1
    def add_mesh(nm, v, nr, pid, idx, uv=None, col=None, srf=None):
        fine = col is None; n = len(v); q = np.round(np.stack([v[:, 0], v[:, 2] - HOVER, -v[:, 1]], 1) / Q * 32767).astype(np.int16); f = [('p', '<i2', 3), ('i', '<u2')] + ([('n', '<i2', 4)] if fine else [('n', 'i1', 4)]) + ([('u', '<u2', 2)] if uv is not None else []) + ([('c', 'u1', 4), ('s', 'u1', 4)] if col is not None else [])
        r = np.zeros(n, np.dtype(f)); r['p'] = q; r['i'] = pid; nn = np.stack([nr[:, 0], nr[:, 2], -nr[:, 1]], 1); nn /= np.linalg.norm(nn, axis=1, keepdims=True); r['n'][:, :3] = np.round(nn * (32767 if fine else 127))   # glossy skin: normals to 16 bits
        if uv is not None: r['u'] = np.round(np.clip(uv, 0, 1) * 65535)
        if col is not None: r['c'] = np.round(np.clip(col, 0, 1) * 255); r['s'] = np.round(np.clip(srf, 0, 1) * 255)
        st = r.dtype.itemsize; bv = view(r.tobytes(), st); o = r.dtype.fields; at = {'POSITION': acc(bv, 0, 5122, n, 'VEC3', True, min=(q.min(0) / 32767).tolist(), max=(q.max(0) / 32767).tolist()), '_PART': acc(bv, 6, 5123, n, 'SCALAR'), 'NORMAL': acc(bv, o['n'][1], 5122 if fine else 5120, n, 'VEC3', True)}
        if uv is not None: at['TEXCOORD_0'] = acc(bv, o['u'][1], 5123, n, 'VEC2', True)
        if col is not None: at['_COL'] = acc(bv, o['c'][1], 5121, n, 'VEC4', True); at['_SRF'] = acc(bv, o['s'][1], 5121, n, 'VEC4', True)
        assert n < 65536, (nm, n); assert np.abs(v - [0, 0, HOVER]).max() < Q; ib = view(idx.astype('<u2').tobytes(), None, 34963); a = acc(ib, 0, 5123, idx.size, 'SCALAR')
        J['meshes'].append(dict(name=nm, primitives=[dict(attributes=at, indices=a)])); J['nodes'].append(dict(name=nm, mesh=len(J['meshes']) - 1)); log(f'  {nm}: {n} v, {len(idx)} t, {(n * st + idx.size * 2) / 1e6:.2f} MB'); return len(idx)
    key = np.concatenate([F_.reshape(-1, 1).astype(np.int64), np.round(UV.reshape(-1, 2) * 65535).astype(np.int64)], 1); uq, inv = np.unique(key, axis=0, return_inverse=True); idx = inv.reshape(-1, 3)
    fpv = np.zeros(len(V), int); fpv[F_.ravel()] = np.repeat(FP, 3); pr2 = np.array([[PID[q] for q in names(n)] for n in SH]); vq, nq, pq = V[uq[:, 0]], N[uq[:, 0]], pr2[fpv[uq[:, 0]]]; k = len(uq)
    allv, allp = np.concatenate([vq, vq * MIR]), np.concatenate([pq[:, 0], pq[:, 1]]); nt = add_mesh('shell', allv, np.concatenate([nq, nq * MIR]), allp, np.concatenate([idx, idx[:, ::-1] + k]), uv=np.tile(uq[:, 1:] / 65535, (2, 1)))
    mp = np.array([PID[q] for q in KIT['P']]); half, size = [[], []], [0, 0]
    for q in sorted(dict.fromkeys(KIT['P'].tolist()), key=lambda q: -(KIT['P'] == q).sum()): j = int(size[1] < size[0]); half[j].append(PID[q]); size[j] += (KIT['P'] == q).sum()
    for j in (0, 1):
        if not half[j]: continue
        m = np.isin(mp, half[j]); re_ = np.cumsum(m) - 1; fm = m[KIT['F'][:, 0]]
        nt += add_mesh('mech%d' % j, KIT['V'][m], KIT['N'][m], mp[m], re_[KIT['F'][fm]], col=np.concatenate([np.sqrt(np.clip(KIT['C'], 0, 1)), np.clip(mao, 0, 1)[:, None]], 1)[m], srf=np.concatenate([KIT['S'][:, :2], KIT['S'][:, 2:] / 5, 1 - np.asarray(KIT.get('L', np.zeros(len(mp)))).reshape(-1, 1)], 1)[m])
    ALLV = [(allv, allp), (KIT['V'], mp)]
    if glass:
        v, f, nn = shell(glass['n'], glass); keep = ev(glass['m'], v[f].mean(1)) > -.012; f = f[keep]; used = np.unique(f); re_ = np.zeros(len(v), int); re_[used] = np.arange(len(used)); f = re_[f]; v, nn = v[used], nn[used]   # the outer skin only
        gv = np.concatenate([v, v * MIR]); gp = np.full(len(gv), PID[glass['n']]); nt += add_mesh('glass', gv, np.concatenate([nn, nn * MIR]), gp, np.concatenate([f, f[:, ::-1] + len(v)])); ALLV.append((gv, gp))
    parts = []
    for n in PARTS:
        pts = np.concatenate([v[p_ == PID[n]] for v, p_ in ALLV]); lo, hi = pts.min(0), pts.max(0); c = (lo + hi) / 2; parts.append(dict(n=n, p=c3(pivot.get(n, c)), c=c3(c), h=[round(float(q), 3) for q in ((hi - lo) / 2)[[0, 2, 1]]]))
    for k in ('home', 'hold', 'heavy', 'dart'): assert not set(spec.get(k, {})) - set(PARTS), (k, set(spec[k]) - set(PARTS))        # a name nobody has is a typo
    al = np.concatenate([v for v, _ in ALLV]); log('box x ±%.2f, y %.2f…%.2f, z %.2f…%.2f' % (np.abs(al[:, 0]).max(), al[:, 1].min(), al[:, 1].max(), al[:, 2].min(), al[:, 2].max()))
    J['scenes'][0] = dict(nodes=list(range(len(J['nodes']))), extras=dict(Q=Q, parts=parts, spec=spec, **extras))
    while len(buf) % 4: buf.append(0)
    J['buffers'][0] = dict(byteLength=len(buf)); js = json.dumps(J, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
    out = os.path.join(ROOT, f'src/models/ship-{name}.glb'); open(out, 'wb').write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(buf)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(buf), 0x004E4942) + bytes(buf))
    log('%s %.2f MB, %d tris, %d parts' % (os.path.basename(out), os.path.getsize(out) / 1e6, nt, len(PARTS)))
