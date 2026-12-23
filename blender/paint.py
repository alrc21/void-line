# The skin: everything is painted at the texel's own point in space (metres), so nothing breaks at a UV seam.
# Enamel over primer over metal, worn where it is touched, dirty where water sits, and marked in a notation nobody reads.
import numpy as np, math
from sdf import Outline, POOL, F
rad = math.radians


# ── noise: value noise on a hashed lattice, vectorised
_T = np.random.default_rng(1873).random(1 << 16).astype(F)
def vn(x, y, z):
    xi, yi, zi = np.floor(x), np.floor(y), np.floor(z); fx, fy, fz = x - xi, y - yi, z - zi
    fx, fy, fz = [t * t * (3 - 2 * t) for t in (fx, fy, fz)]
    X, Y, Z = xi.astype(np.int32) * 7919, yi.astype(np.int32) * 104729, zi.astype(np.int32) * 1299709
    h = lambda a, b, c: _T[((X + a) ^ (Y + b) ^ (Z + c)) & 65535]
    A, B, C = 7919, 104729, 1299709
    x00 = h(0, 0, 0) * (1 - fx) + h(A, 0, 0) * fx; x10 = h(0, B, 0) * (1 - fx) + h(A, B, 0) * fx
    x01 = h(0, 0, C) * (1 - fx) + h(A, 0, C) * fx; x11 = h(0, B, C) * (1 - fx) + h(A, B, C) * fx
    return (x00 * (1 - fy) + x10 * fy) * (1 - fz) + (x01 * (1 - fy) + x11 * fy) * fz
def fbm(x, y, z, s, o=4, g=.5):
    v, a, t = 0, 1, 0
    for i in range(o): v = v + a * vn(x * s + 17.3 * i, y * s - 9.1 * i, z * s + 5.7 * i); t += a; a *= g; s *= 2.03
    return v / t
def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (np.asarray(b, F) - a) * t[:, None]


# ── the notation: sixteen signs from straight strokes, drawn on a 4 × 6 grid. (x0, y0, x1, y1) strokes, 'T' = a filled triangle
GLYPHS = [
    [(0, 6, 4, 6), (0, 4, 2.4, 4), (0, 2, 4, 2), (0, 0, 1.2, 0)], [('T', 0, 2.2, 4, 2.2, 2, 6), (0, 0, 4, 0)], [(0, 0, 2.2, 6), (2, 0, 4, 5.4)], [(0, 6, 4, 6), (4, 6, 4, 2.6), ('T', 0, 0, 2, 0, 1, 2.2)],
    [('T', 0, 0, 4, 0, 0, 6)], [(0, 3, 4, 6), (0, 3, 4, 0), (2.4, 3, 4.2, 3)], [(0, 0, 0, 6), (4, 0, 4, 6), (0, 6, 4, 6), (2, 0, 2, 3.2)], [(0, 1, 4, 1), (0, 3, 4, 3), (0, 5, 4, 5), (3, 0, 1, 6)],
    [(0, 0, 4, 6), ('T', 0, 6, 2, 6, 0, 3.4)], [(0, 6, 2, 3), (2, 3, 4, 6), (0, 3, 2, 0), (2, 0, 4, 3)], [(0, 0, 4, 0), (0, 0, 0, 3.6), (4, 0, 4, 6), (0, 3.6, 2, 6)], [('T', 0, 6, 4, 6, 2, 2.4), (0, 0, 4, 0)],
    [(0, 0, 0, 6), (1.7, 0, 1.7, 6), (3.4, 2, 3.4, 4)], [(0, 0, 2, 3), (2, 3, 4, 0), (0, 3, 2, 6), (2, 6, 4, 3)], [(0, 6, 4, 6), (0, 6, 0, 3.2), (0, 3.2, 4, 0)], [(2, 0, 2, 6), (0, 2.4, 4, 2.4), ('T', 2.4, 3.4, 4.2, 3.4, 2.4, 6)]]
def glyph(u, v, g):
    """distance to sign g; u, v in grid units"""
    d = np.full(u.shape, 9., F)
    for s in GLYPHS[g % 16]:
        if s[0] == 'T':
            P = [(s[1], s[2]), (s[3], s[4]), (s[5], s[6])]; k = np.full(u.shape, -9., F)
            if (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (P[1][1] - P[0][1]) < 0: P = P[::-1]
            for i in range(3):
                a, b = P[i], P[(i + 1) % 3]; ex, ey = b[0] - a[0], b[1] - a[1]; k = np.maximum(k, ((u - a[0]) * ey - (v - a[1]) * ex) / math.hypot(ex, ey))
            d = np.minimum(d, k + .42)
        else:
            ex, ey = s[2] - s[0], s[3] - s[1]; t = np.clip(((u - s[0]) * ex + (v - s[1]) * ey) / (ex * ex + ey * ey), 0, 1)
            d = np.minimum(d, np.hypot(u - s[0] - t * ex, v - s[1] - t * ey))
    return d
def text(u, v, signs, h, gap=1.9, w=.42):
    """a row of signs of height h, starting at (0, 0): coverage 0…1. sign < 0 = a space"""
    k = 6 / h; U = u * k; out = np.zeros(u.shape, F); step = 4 + gap
    if not ((U > -1) & (U < step * len(signs) + 1) & (v * k > -1) & (v * k < 7)).any(): return out
    for i, g in enumerate(signs):
        if g >= 0: out = np.maximum(out, ss(w + .10, w - .10, glyph(U - i * step, v * k, g)))
    return out


# ── where the cuts, screws and marks are. Side view = (y, z); top view = (x, y). side: +1 right, −1 left, 0 both
S = lambda pts, **k: Outline(pts, .04)
CUTS = {
    'cheek': [('side', S([(1.72, 1.20, .07), (3.86, 1.17, .07), (3.86, 1.60, .10), (2.72, 1.80, .5), (2.05, 2.26, .3), (1.72, 2.12, .10)]), .26),
              ('side', S([(.46, 2.05, .05), (.84, 2.05, .05), (.84, 2.40, .05), (.46, 2.40, .05)]), .30), ('side', S([(-2, 2.66), (1.36, 2.74), (1.36, 9), (-2, 9)]), 0), ('side', S([(-1, -1), (9, -1), (9, 1.105), (-1, 1.105)]), 0)],
    'chin': [('front', S([(-.62, .2), (.62, .2), (.62, 3), (-.62, 3)]), 0)],
    'hood': [('top', S([(-.62, .20, .08), (.62, .20, .08), (.62, 1.36, .10), (.0, 1.76, .10), (-.62, 1.36, .10)]), .24), ('side', S([(-2, 3.0), (.78, 3.0), (.42, 5), (-2, 5)]), 0)],
    'cowl': [('side', S([(-3.98, 2.72, .06), (-3.12, 2.66, .06), (-3.02, 3.22, .06), (-3.90, 3.24, .06)]), .20), ('side', S([(-2.62, 0), (0, 0), (0, 9), (-2.50, 9)]), 0), ('side', S([(-4.42, 0), (0, 0), (0, 9), (-4.62, 9)]), 0),
             ('top', S([(.12, -4.2, .04), (.46, -4.2, .04), (.46, -2.9, .04), (.12, -2.9, .04)]), .30)],
    'nacO': [('side', S([(-3.98, 1.66, .06), (-2.72, 1.66, .06), (-2.60, 2.26, .06), (-3.98, 2.22, .06)]), .24), ('side', S([(-9, 0), (9, 0), (9, 1.38), (-9, 1.38)]), 0), ('side', S([(-4.16, 0), (0, 0), (0, 9), (-4.32, 9)]), 0)],
    'nacF': [('side', S([(-1.62, 1.55, .05), (-1.24, 1.55, .05), (-1.24, 2.02, .05), (-1.70, 2.06, .05)]), .22)],
    'nacI': [('side', S([(-3.6, 1.5, .06), (-2.5, 1.5, .06), (-2.5, 2.2, .06), (-3.6, 2.2, .06)]), .24)],
    'keel': [('side', S([(-2.7, 0), (-.5, 0), (-.5, 9), (-2.7, 9)]), .20)],
    'patch': [], 'saddle': [], 'frame': []}
def screws(o, pitch, inset=.035):
    if not pitch: return np.zeros((0, 2))
    P = o.P; Q = np.roll(P, -1, 0); L = np.linalg.norm(Q - P, axis=1); s = np.concatenate([[0], np.cumsum(L)]); n = max(4, round(s[-1] / pitch)); out = []
    for t in np.arange(n) / n * s[-1]:
        i = min(np.searchsorted(s, t, 'right') - 1, len(P) - 1); e = (Q[i] - P[i]) / max(L[i], 1e-9); m = np.array([-e[1], e[0]]); q = P[i] + (Q[i] - P[i]) * ((t - s[i]) / max(L[i], 1e-9))
        out.append(q + m * inset if o(np.array([q[0] + m[0] * .01]), np.array([q[1] + m[1] * .01]))[0] < 0 else q - m * inset)
    return np.array(out)
TONE = [(.93, 1.), (1.03, .97), (.96, 1.02), (.90, 1.)]
SCREWS = {k: [(v, screws(o, p)) for v, o, p in c] for k, c in CUTS.items()}
VENTS = {'cheek': [(1.02 + .115 * i, 1.60) for i in range(5)], 'cowl': [(-2.02 - .14 * i, 2.86) for i in range(4)], 'nacO': [(-3.35, 1.48), (-3.0, 1.48), (-3.7, 1.48), (-2.45, 2.08)]}


def paint(T):
    """T: dict of flat arrays for the covered texels → base (linear), rough, metal, height (m), ao multiplier"""
    x, y, z, nx, ny, nz, ax = T['x'], T['y'], T['z'], T['nx'], T['ny'], T['nz'], np.abs(T['x'])
    conv, conc, ao, name, side, inner = T['conv'], T['conc'], T['ao'], T['name'], T['side'], T['inner']
    n = len(x); H = np.zeros(n, F); kind = np.char.rstrip(name, 'LR') if False else T['kind']
    on = lambda *k: np.isin(kind, k)
    n1, n2, n3 = fbm(x, y, z, 1.3, 4), fbm(x, y, z, 7., 4), fbm(x, y, z, 38., 3)
    fine = vn(x * 210, y * 210, z * 210)
    white = ~on('saddle', 'frame')
    # the enamel, three batches of it
    base = np.tile(np.array([.660, .640, .592], F), (n, 1)); base *= (.93 + .14 * n1 * (.6 + .8 * n2))[:, None]
    odd = on('cheek') & (side > 0); a = CUTS['cheek'][0][1](y, z); panel = odd & (a < 0) & (ax > 1.2)
    base[panel] = base[panel] * np.array([1.02, .955, .80], F)                                          # the replaced panel: creamier, newer
    f = kind == 'patch'; base[f] = np.array([.40, .41, .40], F) * (.86 + .3 * n2[f])[:, None]           # the patch was never painted white
    f = on('nacF') & (side < 0); base[f] *= np.array([.88, .92, .96], F)
    rough = .36 + .20 * n2 + .10 * (fine - .5); metal = np.zeros(n, F)
    # cuts and screws
    cut = np.full(n, 1., F); scr = np.full(n, 1., F); drip = np.zeros(n, F); tone = np.ones(n, F)
    faceS, faceT, faceF = np.abs(nx) > .30, nz > .45, ny > .35
    for k, lst in CUTS.items():
        m = on(k) & ~inner
        if not m.any(): continue
        for (v, o, p), (_, sc) in zip(lst, SCREWS[k]):
            q = m & {'side': faceS | (np.abs(nx) + 0 > .12) & ~faceT, 'top': faceT, 'front': faceF}[v]
            u, w = {'side': (y, z), 'top': (ax if k == 'cowl' else x, y), 'front': (x, z)}[v]
            i = np.where(q)[0]
            if not len(i): continue
            uu, ww = u[i], w[i]; d_ = o(uu, ww); cut[i] = np.minimum(cut[i], np.abs(d_)); tone[i] *= np.where(d_ < 0, *TONE[(len(k) * 7 + len(o.P) * 3 + int(abs(o.P[0][0]) * 10)) % len(TONE)])
            for a_, b_ in sc:
                r = np.hypot(uu - a_, ww - b_); scr[i] = np.minimum(scr[i], r)
                if v == 'side':
                    L = .10 + .32 * ((a_ * 37.7 + b_ * 91.3) % 1) ** 2; dz = b_ - ww
                    drip[i] = np.maximum(drip[i], ss(.010, .002, np.abs(uu - a_ - .006 * np.sin(ww * 31))) * ss(0, .012, dz) * ss(L, L * .2, dz) * .75)
        for a_, b_ in VENTS.get(k, []):
            i = np.where(m & faceS)[0]; dz = b_ - z[i]; w_ = .020 + .02 * vn(y[i] * 40, z[i] * 2, x[i]); L = .55
            drip[i] = np.maximum(drip[i], ss(w_, w_ * .2, np.abs(y[i] - a_ + .10 * dz * 0)) * ss(-.02, .05, dz) * ss(L, .05, dz) * (.45 + .6 * vn(y[i] * 160, z[i] * 3, x[i] * 5)))
    f = on('frame') & ~inner; sf = T['along']                                                             # the canopy frame: bolts at an even pitch
    scr = np.where(f, np.hypot((np.mod(sf, .17) - .085), T['off']), scr)
    f = on('patch'); i = np.where(f)[0]
    if len(i):
        o = T['patch']; 
        for a_, b_ in screws(o, .105, .028): scr[i] = np.minimum(scr[i], np.hypot(y[i] - a_, z[i] - b_) + .001)
    base *= np.where(white, tone, 1.)[:, None]
    groove = ss(.0062, .0030, cut) * (.62 + .5 * n3); H -= groove * .005
    head_ = ss(.0135, .0115, scr); ringd = np.abs(scr - .0145); ringg = ss(.0035, .001, ringd); H -= ringg * .004; H += head_ * .0012
    # wear: edges lose paint first, then where boots and hands go, then at random
    hi = .55 * n3 + .45 * fbm(x, y, z, 95., 2)
    edge = np.clip(conv, 0, 1.2)
    wear = edge * (.30 + .95 * ss(.36, .66, .6 * n1 + .4 * n2)) + .28 * ss(.03, .0, cut) + ss(.55, .80, n1) * .13
    touch = np.zeros(n, F)
    touch = np.maximum(touch, on('cheek') * ss(.55, .1, np.hypot(y - .72, z - 3.02)) * .30); touch = np.maximum(touch, on('chin') * ss(1.35, 1.0, z) * .30)
    touch = np.maximum(touch, on('nacF') * ss(-1.25, -.9, y) * .34); touch = np.maximum(touch, on('keel') * ss(.80, .64, z) * .62); touch = np.maximum(touch, on('cheek') * ss(1.12, .98, z) * .25)
    touch = np.maximum(touch, on('cowl', 'nacO') * ss(-4.2, -4.8, y) * .22)
    wear = wear + touch
    th = 1.04 - wear * .62
    chip = ss(th, th + .035, hi + .25 * n2); bare = ss(th + .05, th + .10, hi + .25 * n2)
    chip *= white; bare *= white
    # long scratches, a few directions
    sc = np.zeros(n, F)
    for (d1, d2, d3), s_, t in (((.98, .12, .1), 60., .925), ((.9, -.35, .2), 85., .945), ((.95, .02, -.3), 45., .935)):
        al = y * d1 + x * d2 + z * d3; ac = z * d1 - y * d3 + x * .4
        sc = np.maximum(sc, ss(t, t + .03, vn(ac * s_ * 2.2, al * 1.6, x * 3 + s_)) * ss(.45, .62, vn(al * 2.1 + s_, ac * 3.1, 7.7 + x)))
    sc *= ss(.60, .30, np.abs(ny)) * white * (.35 + .65 * ss(.45, .65, n1)); keelm = on('keel') * ss(.86, .70, z); sc = np.maximum(sc, keelm * ss(.70, .80, vn(x * 120 + z * 60, y * 1.1, 3.3)))
    # colours under the paint
    prim = np.array([.235, .115, .070], F); steel = np.array([.30, .295, .285], F)
    base = mix(base, prim * 1., chip * .92); rough = rough + (.72 - rough) * chip
    base = mix(base, steel, bare * .95); rough = rough + (.42 + .2 * n3 - rough) * bare; metal = np.maximum(metal, bare * .9)
    base = mix(base, base * .62 + np.array([.03, .025, .02], F), sc * .55 * (1 - chip)); rough = rough + sc * .15; H -= chip * .0009 + sc * .0005
    H += (ss(th - .05, th, hi + .25 * n2) * (1 - chip)) * .0004 * white                                  # lifted lip round a chip
    # the line
    red = np.array([.735, .062, .040], F); lx = np.abs(x + .30)
    ln = on('hood', 'cowl') & (nz > .05) & ~inner
    k = ss(.0205, .0175, lx) * ln * ss(.30, .42, hi + .55 * (1 - edge) - chip); k *= 1 - .85 * chip
    base = mix(base, red * (.72 + .5 * n2[:, None]), k); rough = rough + (.5 - rough) * k * .5
    # marks: faded stencil ink
    ink = np.zeros(n, F); inkr = np.zeros(n, F); fade = ss(.34, .60, .6 * n2 + .4 * n3 + .10)
    def put(mask, u, v, signs, h, lay, **kk):
        i = np.where(mask)[0]
        if len(i): lay[i] = np.maximum(lay[i], text(u[i], v[i], signs, h, **kk))
    R, Lf = side > 0, side < 0; flank = np.abs(nx) > .55
    c_, s_ = math.cos(rad(-1)), math.sin(rad(-1))
    put(on('cheek') & R & flank, y - 2.02, z - 1.47, [4, 0, 6, -1, 13, 10, 1], .175, ink); put(on('cheek') & Lf & flank, -(y - 3.62), z - 1.47, [2, 12, 5, -1, 15], .175, ink)
    put(on('cheek') & R & flank, y - 2.02, z - 1.40, [3, 7, 9, 0, -1, 14, 8, 1, 12, 5, -1, 2, 6, 10, 15, 3, 8], .038, ink); put(on('cheek') & Lf & flank, -(y - 3.62), z - 1.40, [9, 1, 14, -1, 0, 6, 3, 13, 7, -1, 8, 2], .038, ink)
    put(on('cowl') & R & (nx > .5), -(y + 2.75) * 1, z - 2.98, [], .1, ink)
    put(on('cowl') & R & (nx > .5), y + 4.32, z - 2.74, [11, 2], .34, ink, w=.50); put(on('cowl') & Lf & (nx < -.5), -(y + 4.02), z - 2.52, [8, 15, 6, 3, -1, 1, 0, 12], .050, ink)
    put(on('nacO') & R & flank, y + 3.86, z - 1.76, [6, 13, 12], .30, ink, w=.48); put(on('nacO') & R & flank, y + 2.92, z - 1.76, [0, 3, 7, 12, 5], .045, ink); put(on('nacO') & R & flank, y + 2.92, z - 1.83, [14, 1, 8, 10, 2, 15], .045, ink)
    put(on('nacO') & Lf & flank, -(y + 2.55), z - 1.52, [5, 0, 1, 11, -1, 7, 9], .055, ink)
    put(on('nacF') & flank, np.where(R, 1, -1) * (y + 1.62) + np.where(R, 0, .32), z - 1.62, [4], .16, inkr, w=.3); put(on('hood') & (nz > .5), (x - .18), (y - .34), [2, 9, 4, 12], .10, ink)
    put(on('chin') & (nx > .35), y - 4.18, z - 1.10, [12, 7, 3, 1], .045, ink); put(on('cheek') & flank, np.where(R, 1, -1) * (y - .56) + np.where(R, 0, .2), z - 2.30, [11], .07, inkr, w=.35)
    # warning ticks along the vents
    tk = on('nacO') & flank & (np.abs(z - 1.435) < .012) & (y > -3.8) & (y < -2.9); inkr[tk] = np.maximum(inkr[tk], (np.mod(y[tk] * 18 + z[tk] * 18, 1) < .5) * 1.)
    wk = (1 - chip) * (1 - .9 * sc) * (.35 + .65 * fade) * white
    base = mix(base, np.array([.060, .060, .062], F), ink * wk * .86); base = mix(base, red * .85, inkr * wk * .85)
    # cuts are dark, screws are steel with a slot
    base = mix(base, np.array([.018, .017, .016], F), groove * .93); rough = np.maximum(rough, groove * .9); ao = ao * (1 - .55 * groove - .35 * ringg * white - .20 * ss(.022, .004, cut) * (1 - groove))
    sm = head_; base = mix(base, np.array([.21, .20, .19], F) * (.7 + .6 * n3[:, None]), sm); metal = metal + (.85 - metal) * sm; rough = rough + (.45 - rough) * sm; base = mix(base, np.array([.03, .027, .025], F), ringg * .7 * white)
    slt = sm * ss(.0026, .0014, np.abs((y - z) * .7071 - np.round(((y - z) * .7071) / .0269) * .0269)) * 0
    # frame: black satin, its edges polished; saddle: slate hide, quilted, cracked where it is sat on
    f = on('frame'); base[f] = np.array([.030, .031, .034], F) * (.8 + .5 * n2[f])[:, None]; rough[f] = .42 + .25 * n3[f]; metal[f] = .3
    e = f * ss(.80, .95, edge + .45 * hi); base = mix(base, np.array([.32, .31, .30], F), e * .85); metal = np.maximum(metal, e * .9); rough = rough - .1 * e
    base = mix(base, np.array([.24, .23, .22], F), f * head_); metal = np.maximum(metal, f * head_ * .9)
    f = on('saddle'); seam = np.minimum(np.abs(ax - .20), np.where((y < .05) & (y > -1.2), np.abs(np.mod(y + .09, .30) - .15), 1.)); stitch = np.abs(seam - .012)
    H = np.where(f, -ss(.012, .0, seam) * .010 + .0016 * (n3 - .5) * ss(.004, .02, seam), H)
    hide = np.array([.085, .122, .165], F); base[f] = hide * (.72 + .55 * n2[f])[:, None]; wsat = f * ss(.55, .1, np.hypot((y + .55) * .8, x)) * (nz > .3)
    base = mix(base, np.array([.185, .215, .245], F), wsat * (.25 + .5 * n3)); crack = f * ss(.018, .004, np.abs(fbm(x, y, z, 26., 2) - .5)) * ss(.42, .62, n1 + .15 * wsat); base = mix(base, np.array([.20, .17, .13], F), crack * .55)
    base = mix(base, np.array([.30, .29, .26], F), f * ss(.0035, .001, stitch) * (np.mod((y + z) * 62, 1) < .62) * .7); base = mix(base, np.array([.02, .025, .03], F), f * ss(.007, .0, seam) * .7)
    rough = np.where(f, .60 + .22 * n3 - .16 * wsat, rough); metal = np.where(f, 0, metal)
    # dirt: in the corners, under the drips, dust on what looks up, soot at the back
    soil = np.array([.105, .083, .062], F)
    occ = np.clip(1 - ao, 0, 1); dirt = np.clip(np.clip(conc, 0, 1) * .8 * ss(.06, .35, occ) + ss(.28, .85, occ) * .75, 0, 1) * (.35 + .9 * n2)
    # rain, or what passed for it: runs that start somewhere and thin out, along the face and never across it
    along = np.where(np.abs(nx) > np.abs(ny), y, x + 3.7)
    r1 = ss(.70, .92, vn(along * 31, z * .75 + n1 * .8, side * 9.1)) * ss(.30, .75, vn(along * 7, z * 1.7, 4.4)); r2 = ss(.66, .95, vn(along * 88, z * 1.15, side * 3.3 + 2)) * ss(.42, .70, vn(along * 5, z * 1.1, 8.8))
    run = (r1 * (.55 + .45 * vn(along * 190, z * 4, 1.)) + .7 * r2) * (np.abs(nz) < .72) * (np.hypot(nx, ny) > .5) * .55
    base = mix(base, soil, np.clip(dirt, 0, .85) * (.80 - .3 * f)); base = mix(base, soil * .9, np.clip(run * white + drip * .62, 0, .8)); rough = rough + (.80 - rough) * np.clip(dirt * .8 + drip * .5 + run * .4, 0, 1)
    tide = white * ~inner * ss(1.75, .85, z + .5 * (n1 - .5)) * (.25 + .75 * n2) * .34; base = mix(base, soil * 1.25, tide); rough = rough + (.8 - rough) * tide
    dust = ss(.35, .95, nz) * (.20 + .55 * ss(.38, .68, n1 * .6 + n2 * .4)) * (1 - .5 * k); dust = np.maximum(dust, ss(.02, .0, cut) * .25 * (1 - groove))
    base = mix(base, np.array([.395, .355, .295], F), dust * .46); rough = rough + (.88 - rough) * dust * .75; metal = metal * (1 - dust * .5)
    soot = on('cowl', 'nacO', 'nacI') * ss(-3.9, -4.75, y + .35 * (n1 - .5) + .10 * (n3 - .5)); base = mix(base, np.array([.030, .027, .025], F), soot * .72); rough = rough + (.85 - rough) * soot * .6
    heat = on('cowl') * ss(.32, .0, np.abs(np.hypot(x, z - 2.44) - .76)) * ss(-4.0, -4.6, y); base = mix(base, np.array([.16, .085, .045], F), heat * .5)
    # insides: bare zinc primer, never cleaned
    f = inner; base = mix(base, np.array([.058, .062, .058], F) * (.75 + .5 * n2[:, None]), f * .94); rough = np.where(f, .78, rough); metal = np.where(f, .1, metal)
    H += (n3 - .5) * .00035 * white + (vn(x * 14, y * 14, z * 14) - .5) * .0016 * white * ~inner                                  # it was sprayed by hand and has been hit
    return np.clip(base, .004, .9), np.clip(rough, .16, .97), np.clip(metal, 0, 1), H, np.clip(ao, 0, 1)
