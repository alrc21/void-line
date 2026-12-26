# VOID: L.I.N.E — nave2, the black one: long, low, wet. Run: /Applications/Blender.app/Contents/MacOS/Blender -b -P blender/nave2.py   (RES=1024 AO=12 for a quick one, ONLY=part,part rebuilds those shells)
# Metres. x right, +y nose, z up, z = 0 the ground under it at rest. Drawn for x ≥ 0; hull.py mirrors it. Method: nave1.py.
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
bpy.ops.wm.read_factory_settings(use_empty=True)
import kit
from kit import *
from hull import *
from paint import fbm, vn, ss, mix, text
kit.LOD = .46
ab = lambda x: np.sqrt(x * x + 1e-5)
rot = lambda p, deg, c: rot_x(p, rad(deg), c)
side = lambda o: (lambda p: o(p[1], p[2]))

# Everything below is drawn at 12.1 × 4.2 m and drawn out at the end to 12.8 × 4.0: longer and lower. Round machinery is moved with it, not squashed (RIG: about which point).
SY, SZ, Y0 = 1.10, .96, .22
W = lambda p: (p[0], p[1] * SY + Y0, .95 + (p[2] - .95) * SZ)
Wi = lambda p: (p[0], (p[1] - Y0) / SY, .95 + (p[2] - .95) / SZ)
RIG = dict(snout=(0, 5.3, 2.16), gun=(0, 5.3, 2.16), pilot=(0, 2.0, 3.0), seat=(0, 2.0, 3.0), fan=(0, .8, 2.08), **{q + n: (0, -4.74, z) for q in ('noz', 'ring', 'pet') for n, z in (('U', 3.10), ('D', 1.98))})
def wr(n, p):
    a = next((v for q, v in RIG.items() if n.startswith(q)), None); return W(p) if a is None else tuple(np.array(p) + np.array(W(a)) - a)
def warp_kit(K):
    V, N, P_ = K['V'].copy(), K['N'].copy(), K['P']
    for n in dict.fromkeys(P_.tolist()):
        i = P_ == n; v = K['V'][i]
        if any(n.startswith(q) for q in RIG): V[i] = v + (np.array(wr(n, (0, 0, 0))))
        else: V[i] = np.stack(W(v.T), 1); m = N[i] / [1, SY, SZ]; N[i] = m / np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-9)
    return {**K, 'V': V, 'N': N}
def warp_shell(d): f, m = d['f'], d['m']; return {**d, 'f': lambda p: f(Wi(p)) * SZ, 'm': lambda p: m(Wi(p)) * SZ, 'lo': W(d['lo']), 'hi': W(d['hi'])}

# ══ MASTER SURFACES ══════════════════════════════════════════════════════════
# one long drop: the glass is the same surface as the hull, so one highlight runs from the nose to the tail
#            y     top   bottom widest half width
body0 = loft([(5.5, 2.44, 1.88, 2.16, .30), (5.2, 2.58, 1.73, 2.17, .425), (4.8, 3.10, 1.47, 2.28, .75), (4.3, 3.75, 1.28, 2.44, 1.07), (3.6, 4.28, 1.14, 2.58, 1.29), (2.7, 4.72, 1.06, 2.74, 1.44), (1.7, 4.99, 1.03, 2.86, 1.50),
             (.6, 5.11, 1.04, 2.95, 1.49), (-.6, 5.14, 1.10, 3.05, 1.43), (-1.8, 5.08, 1.22, 3.2, 1.32), (-3.0, 4.88, 1.45, 3.4, 1.14), (-4.0, 4.62, 1.9, 3.60, .96), (-4.8, 4.35, 2.5, 3.74, .78), (-5.6, 4.04, 3.2, 3.80, .56)], 2.35)
def body(p): return I(body0(p), p[1] - 5.34, .16)                                                         # and it closes, round, behind the snout
can = body
def haunch0(p): return egg(p, (0, -2.05, 3.36), (1.74, 2.55, 1.2), (1.74, 1.75, 1.19), 2.55)
pcx = spline([1.9, 1.0, -.6, -2.2, -3.8, -5.0, -5.6], [1.40, 1.36, 1.27, 1.21, 1.13, 1.02, .98])
pod0 = loft([(1.9, 2.82, 1.46, 2.14, .58), (1.2, 2.93, 1.27, 2.10, .74), (.5, 3.04, 1.11, 2.08, .86), (-.6, 3.24, .98, 2.10, .97), (-1.7, 3.40, .95, 2.18, 1.01), (-2.8, 3.46, 1.02, 2.27, .98), (-3.7, 3.41, 1.18, 2.35, .90), (-4.5, 3.25, 1.42, 2.40, .78), (-5.05, 3.04, 1.68, 2.42, .63), (-5.6, 2.76, 2.0, 2.42, .44)], 2.25)
def pod(p): return pod0((p[0] - pcx(p[1]), p[1], p[2]))                                                  # the grey ovoid, one on each flank
def haunch(p): return smin(haunch0(p), pod(p) - .02, .34)                                                # the satin shoulders, under the spine, flaring where they sit on the pod
def block(p): return I(egg((ab(p[0]), p[1], p[2]), (0, -2.9, 2.55), (.78, 2.05, 1.35), (.78, 2.6, 1.35), 3.0), -(p[1] + 4.72), .10)      # what carries the two nozzles

# ══ CUTS (y, z), side view ═══════════════════════════════════════════════════
BROW = Outline([(7.0, 3.14), (5.10, 3.12, .3), (4.62, 2.84, .9), (3.85, 2.78, 1.6), (2.85, 3.14, 2.5), (1.85, 3.72, 2.5), (1.02, 4.22, 1.5), (.52, 4.70, .8), (.22, 5.4, .3), (.1, 7), (7, 7)])       # the glass is above this
CAV = Outline([(-4.02, 3.40, .1), (-3.78, 3.98, .7), (-3.0, 4.50, 1.4), (-2.0, 4.72, 1.8), (-.85, 4.62, 1.6), (.15, 4.20, 2.2), (1.4, 3.29, 2.5), (2.6, 2.54, 1.8), (3.70, 2.00, .56), (3.42, 1.34, .55), (2.2, 1.24, 1.5), (.4, 1.20), (-1.5, .7), (-5.2, .5), (-5.4, 2.2), (-5.4, 3.3)])      # the open flank
brow, cav = side(BROW), side(CAV)
s_nose = lambda p: p[1] - 4.02 + .55 * np.clip((2.75 - p[2]) / 1.2, 0, 1.2)                              # < 0 behind: nose | sill
s_sill = lambda p: p[1] - .02 - .34 * np.clip((4.95 - p[2]) / 1.2, 0, 1.2)                              # sill | spine
s_sp2 = lambda p: p[1] + 1.52 - .30 * np.clip((5.1 - p[2]) / .6, 0, 1) ** 2                               # spine | back
s_tail = lambda p: p[1] + 3.42 - .10 * np.clip((4.75 - p[2]) / .8, 0, 1)                                 # back | orange
s_tip = lambda p: p[1] + 4.28 - .10 * np.clip((4.5 - p[2]) / .8, 0, 1)                                   # orange | tip
s_belly = lambda p: 1.62 - p[2]
def lipped(p):                                                                                          # the hull with two raised lips, round the glass and along the opening: whatever the light, each carries one long line of it
    return body(p) - .032 * np.exp(-((brow(p) - .35) / .045) ** 2) - .032 * np.exp(-((cav(p) - .085) / .045) ** 2) * ss(5.0, 4.0, p[1])
def shellcut(p): return mx(-cav(p), .24 - brow(p))

# ══ SHELLS ═══════════════════════════════════════════════════════════════════
P = {}
FAR = lambda p: np.full_like(p[0], -9.)
def plate(p, m, open_, seams, t, ro=.05, rs=.016, gap=.008): return I(I(I(m, open_, ro), seams + gap, rs), -(m + t), .012)
def shell(n, f, lo, hi, tris, m, t, **k): P[n] = dict(f=f, lo=lo, hi=hi, tris=int(tris * .42), m=m, t=t, **k)
T1 = .12
def frame(p):                                                                                           # the gasket: a flat black bed and two proud rubber lips, the way the reference stacks them
    b = brow(p); d = I(I(body(p) + .035, I(b - .30, -(b + .05), .02), .02), -(body(p) + .12), .02)
    for c, r in ((-.005, .046), (.095, .036), (.175, .030)): d = U(d, np.hypot(b - c, body(p) + .012) - r, .012)
    return d
shell('frame', frame, (-.05, -.4, 2.3), (1.7, 5.6, 5.3), 9000, body, .12, uv=.6)
shell('nose', lambda p: D(plate(p, lipped(p), mx(shellcut(p), 1.60 - p[2]), -s_nose(p), T1), np.hypot(p[0], p[2] - 2.16) - .385 + np.where(p[1] > 4.6, 0, 9), .04), (-.05, 3.0, 1.4), (1.5, 5.6, 3.3), 5000, body, T1)
shell('sill', lambda p: plate(p, lipped(p), shellcut(p), mx(s_nose(p), -s_sill(p), .5 - p[0]), T1), (.4, -.2, 1.5), (1.7, 4.3, 5.2), 7000, body, T1, pair=True)
shell('spine', lambda p: plate(p, lipped(p), mx(shellcut(p), 3.4 - p[2]), mx(s_sill(p), -s_sp2(p)), T1), (-.05, -1.9, 3.3), (1.7, .7, 5.3), 5000, body, T1)
shell('back', lambda p: plate(p, lipped(p), mx(-cav(p), 3.4 - p[2]), mx(s_sp2(p), -s_tail(p)), T1), (-.05, -3.7, 3.3), (1.6, -1.0, 5.3), 5000, body, T1)
def tail(p): return D(I(body(p), -(p[2] - 3.62 - .05 * np.clip(-p[1] - 4.2, 0, 2)), .05), box((ab(p[0]), p[1], p[2]), (0, -5.62, 3.86), (.30, .34, .075), .05), .02)     # the beak over the nozzles, with a slot in its end
shell('stripe', lambda p: I(plate(p, tail(p), -cav(p), mx(s_tail(p), -s_tip(p)), .10), -9 - p[1], 0), (-.05, -4.7, 3.3), (1.3, -3.2, 5.0), 3500, tail, .10)
shell('tip', lambda p: I(I(I(tail(p), -5.52 - p[1] + .5 * np.clip(p[2] - 3.8, 0, 1), .035), s_tip(p) + .008, .016), -(tail(p) + .16), .02), (-.05, -5.9, 3.4), (1.0, -4.2, 4.7), 3500, tail, .16)
shell('belly', lambda p: plate(p, body(p), mx(-cav(p), p[2] - 1.60), FAR(p), T1), (-.05, -2.6, .9), (1.6, 4.9, 1.8), 4500, body, T1)
def hc(p): return mx(-(p[1] + 4.35), p[1] + .35, .10 - pod(p), 3.0 - p[2])                              # what shows of the shoulder
s_band = lambda p: p[1] + 1.02 - .32 * np.clip((p[2] - 3.4) / 1.0, 0, 1.1)
bandw = lambda p: np.abs(p[1] + 1.30 - .30 * (p[2] - 3.4))                                                # the gloss band stands proud of the collar in front of it
shell('shoF', lambda p: plate(p, haunch(p) + .010 + .030 * ss(.29, .325, bandw(p)), mx(I(p[1] + .62 - .30 * (p[2] - 3.5), 3.0 - p[2], .2), .008 - pod(p)), -(p[1] + 1.62 - .30 * (p[2] - 3.4)), .10, ro=.06), (.3, -2.3, 2.9), (1.95, .3, 4.8), 4500, haunch, .10, pair=True)
shell('shoB', lambda p: plate(p, haunch(p), mx(I(-(p[1] + 4.25), 3.0 - p[2], .2), .008 - pod(p)), p[1] + 1.62 - .30 * (p[2] - 3.4), .10, ro=.06), (.3, -4.6, 2.9), (1.95, -1.0, 4.8), 5000, haunch, .10, pair=True)
def podr(p): return I(pod(p), -(p[1] + 5.212), .40)                                                      # the pod with its end closed
# the pod: a black mouth, four grey doors, a black heel
arc = lambda p, y, k: p[1] - y + k * np.clip(1 - ((p[2] - 2.15) / 1.15) ** 2, -.4, 1)                     # a cut that bows towards the tail; > 0 in front
s_lip = lambda p: arc(p, .42, .52)
s_mid = lambda p: arc(p, -1.02, .88)
s_heel = lambda p: p[1] + 5.36 + 1.5 * (p[0] - 1.04)                                             # slanted: black on the side of the nozzles, grey outside. Never a round patch on these two domes: from behind they become eyes
s_hor = lambda p: p[2] - 2.04 - .11 * np.clip(-p[1] - .6, 0, 5) * 1.0 + .10 * ss(1.2, .5, np.abs(p[1] + 1.05))      # > 0 above
mouth = lambda p: p[1] - 1.52 + 1.45 * np.maximum(p[0] - 1.36, -.42) + .16 * np.clip((2.1 - p[2]) / .7, -1, 1)              # raked: the outer edge stands back
def tunnel(p):
    q = (p[0] - pcx(np.minimum(p[1], 1.9)), p[1], p[2]); return pod0(q) + .115 + .10 * np.clip(1.5 - p[1], 0, 1.4)
def lip(p):
    d = I(I(pod(p), mouth(p), .045), -s_lip(p) + .008, .016); return I(d, -tunnel(p), .045)
shell('lip', lip, (.4, -.4, .9), (2.3, 2.2, 3.4), 6500, pod, .11, pair=True)
door = lambda *s: (lambda p: plate(p, podr(p), FAR(p), mx(*[f(p) for f in s]), .09))
shell('podA', door(s_lip, lambda p: -s_mid(p), lambda p: -s_hor(p)), (.2, -2.2, 1.7), (2.35, .6, 3.6), 5000, pod, .09, pair=True, uv=1.35)
shell('podB', door(s_lip, lambda p: -s_mid(p), s_hor), (.2, -2.2, .8), (2.35, .6, 2.4), 5000, pod, .09, pair=True, uv=1.35)
shell('podC', door(s_mid, lambda p: -s_heel(p), lambda p: -s_hor(p)), (.2, -5.4, 1.9), (2.35, -.9, 3.6), 5500, podr, .09, pair=True, uv=1.35)
shell('podD', door(s_mid, lambda p: -s_heel(p), s_hor), (.2, -5.4, .8), (2.35, -.9, 2.8), 5500, podr, .09, pair=True, uv=1.35)
def dome(p): return I(pod(p) + .012, -(p[1] + 5.20), .40)                                                # its closed end
shell('heel', lambda p: I(I(dome(p), s_heel(p) + .008, .016), -(dome(p) + .10), .012), (.2, -5.4, 1.0), (2.2, -3.6, 3.6), 5000, dome, .10, pair=True)
NZ = [('U', 3.10, .50), ('D', 1.98, .46)]                                                               # the two nozzles, one over the other on the centre line
NY = -4.74
def housing(p):
    d = block(p)
    for _, z, r in NZ: c = np.hypot(p[0], p[2] - z); d = smin(d, I(c - r - .10, mx(-(p[1] + 4.86), p[1] + 3.6), .06), .12)
    for _, z, r in NZ: d = D(d, mx(np.hypot(p[0], p[2] - z) - r - .012, p[1] + 4.62), .02)
    return mx(d, p[2] - 3.9)
shell('block', housing, (-.05, -5.1, 1.0), (1.0, -2.2, 4.0), 6000, block, .5, uv=.8)
glass = dict(n='canopy', f=lambda p: I(I(body(p) + .006, brow(p) + .01, .01), -(body(p) + .036), .01), m=lambda p: body(p) + .006, lo=(-.05, -.1, 2.5), hi=(1.7, 5.6, 5.2), tris=8000)
share = dict(belly=.6, block=.6, frame=.5, lip=.8, shoB=.8, shoF=.8, heel=.5); [P[n].update(uv=v) for n, v in share.items()]

# ══ WHAT IS INSIDE ═══════════════════════════════════════════════════════════
MATS = dict(void=((.008, .008, .009), .80, 0, 0), rubber=((.022, .022, .022), .42, 0, 0), hose=((.034, .033, .032), .36, 0, 0), gun=((.060, .061, .066), .24, .9, 0), dark=((.026, .027, .030), .42, .4, 0), black=((.022, .022, .024), .30, .2, 0), steel=((.34, .34, .35), .26, 1, 0), iron=((.150, .152, .160), .26, 1, 0), bronze=((.330, .215, .110), .40, 1, 0),
            pad=((.009, .009, .009), .70, 0, 0), leather=((.030, .025, .021), .42, 0, 0), suit=((.018, .018, .019), .60, 0, 0), helmet=((.014, .014, .016), .16, .1, 0), visor=((.075, .020, .012), .08, .3, 0), orange=((.80, .225, .020), .35, 0, 0),
            strap=((.10, .094, .085), .7, 0, 0), noz=((.040, .040, .044), .50, .6, 0), stain=((.150, .135, .165), .55, 1, 0), lens=((.02, .02, .03), .05, .6, 0), lamp=((.9, .92, .95), .4, 0, 1), amber=((.9, .5, .15), .4, 0, 2), redl=((.9, .12, .08), .4, 0, 3), strip=((.95, .62, .32), .4, 0, 4), heat=((.10, .085, .08), .55, .9, 5))
X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
k = Kit(MATS)
def both(fn):
    for s, fl in (('R', False), ('L', True)): k.flip = fl; fn(s)
    k.flip = False
def smooth(P_, step=.05):
    """catmull-rom through points, evenly walked"""
    P_ = np.array(P_, float); Q_ = np.concatenate([[2 * P_[0] - P_[1]], P_, [2 * P_[-1] - P_[-2]]]); t = np.linspace(0, 1, 24, endpoint=False)[:, None]
    o = np.concatenate([.5 * (2 * Q_[i] + (Q_[i + 1] - Q_[i - 1]) * t + (2 * Q_[i - 1] - 5 * Q_[i] + 4 * Q_[i + 1] - Q_[i + 2]) * t * t + (3 * Q_[i] - Q_[i - 1] - 3 * Q_[i + 1] + Q_[i + 2]) * t ** 3) for i in range(1, len(Q_) - 2)] + [P_[-1:]])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(o, axis=0), axis=1))]); n = max(3, int(s[-1] / step)); u = np.linspace(0, s[-1], n + 1); return np.stack([np.interp(u, s, o[:, i]) for i in range(3)], 1)
def sweep(C, R, NA, seg, mat):
    """a round section along points C, radius R, NA how much each ring's normal leans along the path"""
    T = np.gradient(C, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True); x = basis(T[0])[:, 0]; a = np.arange(seg) * 2 * np.pi / seg; V, N = [], []
    for i in range(len(C)): x = x - T[i] * (x @ T[i]); x /= np.linalg.norm(x); y = np.cross(T[i], x); n = np.outer(np.cos(a), x) + np.outer(np.sin(a), y); V.append(C[i] + n * R[i]); N.append(n + T[i] * NA[i])
    i, j = np.meshgrid(np.arange(len(C) - 1), np.arange(seg), indexing='ij'); i, j = i.ravel(), j.ravel(); q = (j + 1) % seg; A, B, C2, D2 = i * seg + j, i * seg + q, (i + 1) * seg + q, (i + 1) * seg + j
    k.add(np.concatenate(V), np.concatenate(N), np.concatenate([np.stack([A, B, C2], 1), np.stack([A, C2, D2], 1)]), mat)
def cable(P_, r, mat='rubber', seg=7, step=.085, raw=False): C = np.array(P_) if raw else smooth(P_, step); n = len(C); sweep(C, np.full(n, r), np.zeros(n), seg, mat)
def hose(P_, r, mat='hose', pitch=.062, seg=7):
    """a corrugated hose: three rings a rib, each with the slope's own normal, so it stays round up close"""
    C = smooth(P_, pitch / 3); n = len(C); i = np.arange(n) % 3; sweep(C, r * np.array([1., .97, .80])[i], np.array([-.35, .75, 0.])[i], seg, mat)
def end(p, d, r, L=.16, mat='gun'): k.at(p, d).lathe([(-.05, 0), (-.05, r * 1.25), (L * .35, r * 1.25), (L * .4, r * 1.5), (L * .62, r * 1.5), (L * .66, r * 1.2), (L, r * 1.12), (L, 0)], 20, .006, mat).pop()
def on_body(yz, off, m=None):
    """points of the side view, laid on the hull at depth off"""
    yz = np.asarray(yz, float); lo, hi = np.zeros(len(yz)) + .05, np.full(len(yz), 2.6); m = m or body
    for _ in range(26): c = (lo + hi) / 2; out = np.asarray(m((c, yz[:, 0], yz[:, 1]))) + off > 0; hi = np.where(out, c, hi); lo = np.where(out, lo, c)
    return np.stack([lo, yz[:, 0], yz[:, 1]], 1)

# the black mass the shells hang on, hollow where the cockpit is
def core(p):
    d = D(D(body(p) + .20, mx(brow(p) - .22, -(p[1] + .1)), .05), mx(cav(p) + .62, .90 - ab(p[0])), .08); return I(d, -(p[1] + 3.6), .1)
add_sdf(k, 'chassis', 'void', core, (-1.6, -3.8, .9), (1.6, 5.3, 5.2), .035, 3400)
add_sdf(k, 'chassis', 'void', lambda p: I(U(haunch((ab(p[0]), p[1], p[2])) + .20, pod((ab(p[0]), p[1], p[2])) + .22, .05), mx(p[1] + .55, -(p[1] + 5.1)), .06), (-2.3, -5.2, .9), (2.3, -.4, 4.7), .035, 3000)
add_sdf(k, 'chassis', 'dark', lambda p: I(egg((ab(p[0]), p[1], p[2]), (.62, .75, 2.75), (.60, 3.2, 1.15), (.60, 2.4, 1.0), 2.4), mx(-p[1] - 1.2, cav(p) + .30), .1), (-1.4, -1.4, 1.4), (1.4, 3.3, 4.0), .035, 1800)     # a dark belly behind the hoses
# ── what a lost plate leaves bare: hoops, stringers, a tank and looms, just under the pod's skin and the shoulder's
def under(m, y, a, off):
    """the point of section y of m at angle a, off below the surface"""
    c = np.array([float(pcx(np.array(y))), 2.2 if m is podr else 3.2]); d = np.array([math.cos(a), math.sin(a)]); lo, hi = 0., 1.6
    for _ in range(18): r = (lo + hi) / 2; q = c + d * r; lo, hi = (lo, r) if m((np.array([q[0]]), np.array([y]), np.array([q[1]])))[0] + off > 0 else (r, hi)
    q = c + d * lo; return (q[0], y, q[1])
def bones(s):
    k.on('chassis'); an = np.radians(np.linspace(-115, 100, 22))
    for y0 in (-.35, -.95, -1.65, -2.25, -2.95, -3.55, -4.2): cable([under(podr, y0, a, .155) for a in an], .034, 'iron', 5, raw=True)
    for a, r, mt in ((62, .022, 'bronze'), (54, .022, 'rubber'), (46, .022, 'rubber'), (12, .045, 'iron'), (-48, .03, 'hose'), (-58, .03, 'orange'), (-68, .03, 'hose')): cable([under(podr, y0, rad(a + 3 * math.sin(y0 * 2.6)), .15) for y0 in np.linspace(-.2, -4.6, 26)], r, mt, 5, raw=True)
    for y0, a in ((-1.3, -18), (-2.6, -18), (-2.6, 30)):
        p0, p1 = [np.array(under(podr, y0 + d, rad(a), .21)) for d in (.42, -.42)]; L = np.linalg.norm(p1 - p0); k.at(p0, p1 - p0).lathe([(-.10, 0), (-.08, .06), (0, .12), (L, .12), (L + .08, .06), (L + .10, 0)], 14, .01, 'steel').pop()
    for y0 in (-1.9, -2.5, -3.1, -3.7): cable([under(haunch, y0, a, .14) for a in np.radians(np.linspace(8, 100, 12))], .032, 'iron', 5, raw=True)
both(bones)
# ── the ribbon: nine cables that leave the nose, turn round its notch and run over the shoulder to the tail
OUTL = CAV.P
def inset(d):
    e = np.roll(OUTL, -1, 0) - OUTL; L = np.linalg.norm(e, axis=1, keepdims=True); n = np.stack([-e[:, 1], e[:, 0]], 1) / np.maximum(L, 1e-9); s = np.sign(CAV(np.array([OUTL[12, 0] + n[12, 0] * .02]), np.array([OUTL[12, 1] + n[12, 1] * .02]))[0]); v = n + np.roll(n, 1, 0); v /= np.linalg.norm(v, axis=1, keepdims=True); return OUTL - s * v * d
def ribbon(s):
    k.on('loom' + s)
    for i in range(9):
        d = .055 + .068 * i; q = inset(d); a = np.argmin(np.hypot(q[:, 0] + 3.9, q[:, 1] - 3.6)); b = np.argmin(np.hypot(q[:, 0] - .4, q[:, 1] - 1.2)); q = q[a:b + 1]
        u = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]); n = int(u[-1] / .165); t = np.linspace(0, u[-1], n); q = np.stack([np.interp(t, u, q[:, j]) for j in (0, 1)], 1); ker = np.array([.25, .5, .25])
        for _ in range(3): q[1:-1] = np.stack([np.convolve(q[:, j], ker, 'valid') for j in (0, 1)], 1)
        C = on_body(q, .035 + .010 * i); g = np.abs(C[:, 0] - np.roll(C[:, 0], 1)); C = C[C[:, 0] > .3]
        cable(C, .0335, 'rubber' if i % 3 else 'hose', 6, raw=True)
    # clamps across it
    for y0 in (-3.2, -1.7, -.4, .75, 1.9, 2.9):
        top = [q for q in OUTL if q[1] > 1.9]; O = np.array(top); j = np.argmin(np.abs(O[:, 0] - y0)); o = O[j]; e = O[min(j + 1, len(O) - 1)] - O[max(j - 1, 0)]; e /= np.linalg.norm(e); nn = np.array([-e[1], e[0]]); nn = nn if nn[1] < 0 else -nn
        a, b = [on_body([o + nn * w], .0)[0] for w in (.02, .64)]; c = (a + b) / 2; w = b - a; ax_ = np.array([0, e[0], e[1]]); out = np.cross(w, ax_); out *= np.sign(out[0])
        k.at(c + out / np.linalg.norm(out) * .012, out, w).box(np.linalg.norm(w), .055, .030, .008, 'gun').pop()
        for q in (a, b): k.at(q + out / np.linalg.norm(out) * .02, out).lathe([(0, .026), (.022, .022), (.022, 0)], 8, 0, 'steel').pop()
both(ribbon)
# ── the machinery in the opening: two sprung rams up to the shoulder, two low ones into the pod, and a loom of hoses that sags between them
def ram(a, b, r, sp=(.30, .62)):
    a, b = np.array(a, float), np.array(b, float); L = np.linalg.norm(b - a); q = r
    k.at(a, b - a).lathe([(-.06, 0), (-.06, q * .9), (0, q * 1.15), (L * .10, q * 1.15), (L * .11, q * .8), (L * .16, q * .8), (L * .17, q * 1.35), (L * .24, q * 1.35), (L * .25, q * .72), (L * sp[1], q * .72), (L * sp[1] + .01, q * 1.4), (L * .70, q * 1.4), (L * .71, q * 1.62), (L * .92, q * 1.62), (L * .93, q * 1.2), (L, q * 1.2), (L, 0)], 28, .008, 'gun')
    n = 6; t = np.linspace(0, 1, n * 8 + 1); an = t * n * 2 * np.pi; h0, h1 = L * sp[0], L * sp[1]; C = np.stack([q * 1.18 * np.cos(an), q * 1.18 * np.sin(an), h0 + t * (h1 - h0)], 1); sweep(C, np.full(len(C), .017), np.zeros(len(C)), 5, 'iron')
    for z in (.175, .705): k.push(M4(None, (0, 0, L * z + .015))).torus(q * (1.38 if z < .5 else 1.64), .007, 28, 6, 'steel').pop()
    k.push(M4(None, (q * 1.62, 0, L * .815))).box(.02, q * 1.3, L * .15, .006, 'dark').pop(); k.pop()
def machinery(s):
    k.on('rams' + s)
    ram((1.40, 1.62, 2.80), (1.20, -.62, 4.14), .098); ram((1.52, 1.42, 2.66), (1.42, -.60, 3.86), .088)
    ram((1.30, 3.02, 1.88), (1.36, 1.35, 2.34), .078, (.34, .52)); ram((1.32, 2.96, 1.60), (1.42, 1.35, 1.78), .074, (.34, .52))
    k.at((1.22, 3.02, 1.72), X).can(.20, .12, 0, 28, .015, 'gun').push(M4(None, (0, 0, .12))).bolts(.15, 8, .014).torus(.10, .012, 28, 6, 'bronze').pop().pop()
    # the socket on the shoulder everything goes into: stacked rubber collars
    for y0, r in ((-.66, .30), (-.78, .33), (-.90, .36), (-1.02, .385)): k.at((1.24, y0, 3.98 + (-.66 - y0) * .35), (0, -1, .30)).torus(r, .052, 40, 9, 'rubber').pop()
    k.at((1.24, -.60, 3.96), (0, -1, .30)).can(.27, .4, 0, 36, .02, 'dark').pop()
    k.on('hose' + s)
    for i in range(7):                                                                                   # the fan under the rams
        t = i / 6; a = (1.50 + .05 * math.sin(i * 2.1), 1.18 - .30 * t, 2.62 + .20 * t); b = (1.56 - .05 * t, -.72 - .06 * i, 3.72 - .085 * i); sag = .05 + .035 * (i % 3)
        m1 = [a[j] + (b[j] - a[j]) * .33 for j in range(3)]; m2 = [a[j] + (b[j] - a[j]) * .70 for j in range(3)]; m1[2] -= sag * 1.5; m2[2] -= sag * .6; m1[0] += .05; m2[0] += .07
        pt = [a, m1, m2, b]
        (hose if i % 3 == 0 else cable)(pt, .046 if i % 3 == 0 else .036, 'hose' if i % 3 == 0 else 'black'); d = np.array(m1) - a; end(a, d, .040); d = np.array(m2) - b; end(b, d, .040)
    for pt, r in (([(1.24, 2.70, 1.95), (1.34, 2.1, 2.34), (1.30, 1.4, 2.72), (1.24, .8, 3.10)], .050), ([(1.20, 2.75, 2.05), (1.24, 2.0, 2.54), (1.20, 1.2, 3.02), (1.12, .4, 3.50), (1.05, -.4, 3.92)], .050), ([(1.18, 2.85, 1.52), (1.28, 2.2, 1.46), (1.30, 1.4, 1.52), (1.30, .9, 1.6)], .046)): hose(pt, r); end(pt[0], np.array(pt[1]) - pt[0], r); end(pt[-1], np.array(pt[-2]) - pt[-1], r)
    k.at((1.60, .30, 3.12), (.9, .1, .4), Y).box(.22, .045, .05, .01, 'gun').pop()
both(machinery)
# ── the mouth of each pod: a fan behind a grille
def intake(s):
    k.on('fan' + s).at((1.36, .74, 2.08), (.85, 1, .0)).push(np.diag([.90, .90, .80, 1]))
    k.lathe([(0, 0), (0, .62), (.05, .62)], 40, 0, 'void').lathe([(.02, .20), (.20, .19), (.34, .12), (.42, 0)], 28, .01, 'gun')
    for i in range(20): k.push(turn(2, i * 18)).push(M4(basis((.55, 0, .83), (0, 1, 0)), (0, .36, .12))).box(.36, .10, .010, .003, 'iron').pop().pop()
    for r in (.30, .42, .53): k.push(M4(None, (0, 0, .30))).torus(r, .011, 40, 6, 'iron').pop()
    k.pop().pop()
both(intake)
# ── the two nozzles: a knurled collar, a spinning ring, eight long petals
PIV = {}
PET = 8
def nozzle(n, z, r):
    o = (0, NY, z); k.on('noz' + n).at(o, (0, -1, 0), X)
    k.lathe([(-.9, 0), (-.9, r * .9), (.02, r * .9), (.04, r * .99), (.34, r * .99), (.36, r * .93), (.44, r * .93), (.44, r * .70), (.20, r * .66), (.05, r * .50), (.05, 0)], 72, .010, 'noz')
    for i in range(28): k.push(turn(2, i * 360 / 28)).push(M4(None, (r * .995, 0, .11))).box(.030, r * .15, .10, .008, 'dark' if i % 2 else 'noz').pop().push(M4(None, (r * .995, 0, .25))).box(.030, r * .15, .11, .008, 'noz').pop().pop()
    k.push(M4(None, (0, 0, .40))).torus(r * .935, .012, 64, 7, 'bronze').pop(); k.lathe([(.10, 0), (.11, r * .30), (.34, r * .50), (.70, r * .60)], 48, 0, 'heat').push(M4(None, (0, 0, .08))).lathe([(0, r * .22), (.26, r * .12), (.36, 0)], 28, .01, 'iron').pop()
    k.lathe([(.44, r * .70), (.62, r * .775), (1.05, r * .775), (1.36, r * .755)], 64, 0, 'dark').lathe([(.60, r * .80), (.70, r * .805)], 64, 0, 'heat').lathe([(1.36, r * .755), (1.36, r * .735), (1.22, r * .74)], 64, .004, 'stain').lathe([(1.22, r * .74), (1.05, r * .745)], 64, .0, 'bronze').lathe([(1.05, r * .745), (.84, r * .72), (.83, r * .66), (.66, r * .65), (.65, r * .58), (.46, r * .56), (.45, r * .50), (.10, r * .48)], 56, .004, 'dark')
    for i in range(PET): k.push(turn(2, i * 360 / PET)).push(M4(None, (r * .775, 0, 1.0))).box(.012, .034, .70, .003, 'heat').pop().pop()         # a hot rib behind every gap: a thin line at rest, a cage of light when they open
    for z0, q in ((.45, .505), (.65, .59), (.83, .67), (1.05, .742)): k.push(M4(None, (0, 0, z0))).torus(r * q, .012, 48, 6, 'iron').pop()
    for q in range(16): k.push(turn(2, q * 22.5)).push(M4(basis((0, .55, .83), (1, 0, 0)), (r * .34, 0, .26))).box(r * .30, .012, .10, 0, 'iron').pop().pop()                # turbine, deep inside
    k.pop()
    k.on('ring' + n).at(o, (0, -1, 0), X).lathe([(.46, r * .74), (.46, r * .965), (.58, r * .965), (.58, r * .74), (.46, r * .74)], 64, .008, 'iron'); PIV['ring' + n] = (0, NY - .5, z)
    for i in range(24): k.push(turn(2, i * 15)).push(M4(None, (r * .965, 0, .52))).box(.022, r * .11, .075, .005, 'dark').pop().pop()
    k.pop()
    for i in range(PET):
        a = 360 / PET * (i + .5); nm = f'pet{n}{i}'; k.on(nm).at(o, (0, -1, 0), X).push(turn(2, a - 360 / PET / 2 + 1.2)); w = 360 / PET - 2.4
        k.lathe([(.60, r * .80), (.60, r * .985), (.68, r * 1.0), (.98, r * .97), (1.02, r * .985), (1.10, r * .98), (1.44, r * .86), (1.46, r * .82), (1.44, r * .775), (1.05, r * .80), (.60, r * .80)], 84 // PET, .007, 'noz', arc=w).lathe([(1.385, r * .892), (1.44, r * .874), (1.468, r * .835)], 84 // PET, 0, 'stain', arc=w).lathe([(1.468, r * .835), (1.45, r * .80), (1.30, r * .772)], 84 // PET, 0, 'bronze', arc=w)
        for q in (.18, .5, .82): k.push(turn(2, w * q)).push(M4(basis((-.12, 0, 1), (1, 0, 0)), (r * .945, 0, 1.25))).box(.030, r * .075, .28, .008, 'noz').pop().push(M4(None, (r * .985, 0, .83))).box(.028, r * .10, .22, .007, 'dark').pop().pop()
        k.pop().pop(); c = rad(a); m = k_dir = basis((0, -1, 0), X) @ np.array([math.cos(c), math.sin(c), 0]); PIV[nm] = tuple(np.array(o) + m * r * .95 + np.array([0, -.62, 0]))
for n, z, r in NZ: nozzle(n, z, r)
# ── the nose: a cluster of machined barrels, the gun in the middle of it
k.on('snout').at((0, 5.12, 2.16), (0, 1, -.04), X).push(np.diag([1.45, 1.45, 1.2, 1]))
k.lathe([(-.5, 0), (-.5, .22), (.0, .25), (.07, .262), (.13, .255), (.14, .232), (.21, .215), (.22, .195), (.28, .180), (.29, .165), (.22, .160), (.22, 0)], 48, .008, 'gun')
for i in range(9): k.push(turn(2, i * 40)).push(M4(basis((0, 0, 1), (1, 0, 0)), (.232, 0, .165))).box(.040, .070, .10, .010, 'dark').pop().pop()
for a, r in ((-90, .058), (-25, .046), (205, .046)): k.push(turn(2, a)).push(M4(None, (.112, 0, .20))).lathe([(0, 0), (0, r), (.12, r), (.125, r * .82), (.09, r * .74), (.085, 0)], 22, .004, 'iron').can(r * .72, .012, .084, 18, .003, 'lens').pop().pop()
for z0, r in ((.10, .262), (.25, .192)): k.push(M4(None, (0, 0, z0))).torus(r, .006, 40, 5, 'bronze').pop()
k.pop().pop()
k.on('gun').at((0, 5.42, 2.15), (0, 1, 0), X).lathe([(-.2, 0), (-.2, .05), (.02, .052), (.03, .072), (.10, .072), (.11, .055), (.16, .052), (.16, .028), (.06, .024), (.06, 0)], 24, .004, 'gun').pop()
for s in (-1, 1): k.on('snout').at((s * .13, 5.45, 2.26), (s * .06, 1, 0)).pipe(.062, .012, .05, -.09, 24, .005, 'gun').can(.050, .02, -.01, 20, .004, 'lamp').pop()
# small hardware along the sill
def bits(s):
    k.on('sill' + s)
    for y0, z0, dy in ((1.55, 3.42, .30),):
        a, b = on_body([[y0, z0], [y0 - dy, z0 + dy * .62]], -.012); d = b - a; k.at((a + b) / 2, (1, 0, .5), d).box(np.linalg.norm(d), .055, .026, .008, 'gun'); [k.push(M4(None, ((i - 2) * .06, 0, .016))).box(.035, .036, .012, .004, 'dark').pop() for i in range(5)]; k.pop()
        for q in (a, b): k.at(q, (1, 0, .5)).can(.040, .03, -.005, 18, .006, 'iron').pop()
both(bits)
# ── the cockpit: nave1's tub, seat and man, set lower and further back
OFF = M4(None, (0, -.36, -.30))
add_sdf(k, 'cockpit', 'pad', lambda p: I(I(body(p) + .075, -(body(p) + .14), .01), .02 - brow(p), .01), (-1.5, -.2, 1.0), (1.5, 5.3, 5.2), .035, 2600)
k.on('cockpit').at((0, 2.6, 2.02)).box(1.9, 3.6, .10, .03, 'dark').pop()
k.push(OFF)
def con(p):
    x = ab(p[0]); d = U(egg(p, (0, 4.12, 2.72), (.52, .60, .62), (.52, .60, .50), 2.6), capsule((x, p[1], p[2]), (.36, 3.9, 2.76), (.80, 2.9, 2.84), .16, .12), .10)
    return U(d, box(p, (0, 3.92, 3.18), (.32, .20, .18), .07), .05)
add_sdf(k, 'cockpit', 'pad', con, (-1.2, 2.4, 1.9), (1.2, 4.9, 3.6), .025, 2600)
k.on('cockpit').at((0, 3.74, 3.38), (0, -.5, 1), X).box(.50, .26, .05, .015, 'gun').box(.42, .19, .010, .003, 'strip', (0, 0, .028)).pop()
for s in (-1, 1): k.at((s * .20, 3.98, 3.46), (0, .3, 1)).can(.09, .10, -.03, 28, .014, 'gun').can(.06, .02, .07, 24, .004, 'iron').pop(); k.at((s * .74, 3.05, 3.01), (0, 0, 1)).box(.22, .60, .03, .01, 'dark').box(.05, .40, .012, .003, 'strip', (0, 0, .018)).pop()
def seat(p):
    q = rot(p, 20, (0, 2.3, 3.2)); x = ab(q[0]); q = (x, q[1], q[2])
    d = U(box(q, (0, 1.98, 3.78), (.40, .13, .86), .12), box(q, (.40, 2.12, 3.62), (.10, .22, .62), .09), .04)
    return U(U(d, box(q, (0, 2.02, 4.80), (.33, .10, .19), .09), .05), box(p, (0, 2.72, 3.00), (.44, .52, .14), .10), .06)
add_sdf(k, 'seat', 'leather', seat, (-.7, 1.0, 2.6), (.7, 3.5, 5.6), .022, 2400)
def human(p):
    q = (ab(p[0]), p[1], p[2]); d = smin(capsule(q, (0, 2.70, 3.28), (0, 2.42, 3.86), .25, .30), capsule(q, (.06, 2.44, 3.96), (.32, 2.48, 4.10), .17, .15), .22)
    d = smin(d, capsule(q, (.34, 2.48, 4.08), (.52, 2.78, 3.62), .125, .10), .08); d = smin(d, capsule(q, (.52, 2.78, 3.62), (.36, 3.60, 3.42), .095, .075), .05); d = smin(d, capsule(q, (.18, 2.8, 3.16), (.26, 3.62, 3.10), .17, .14), .08)
    return smin(d, capsule(q, (0, 2.44, 4.1), (0, 2.54, 4.36), .125, .12), .08)
add_sdf(k, 'pilot', 'dark', lambda p: U(box(p, (0, 2.70, 3.80), (.17, .07, .15), .05), box((ab(p[0]), p[1], p[2]), (.20, 2.60, 3.98), (.035, .13, .20), .03), .02), (-.4, 2.3, 3.4), (.4, 3.0, 4.4), .02, 900)
add_sdf(k, 'pilot', 'suit', human, (-.8, 1.9, 2.8), (.8, 4.0, 4.6), .022, 3000)
k.on('pilot')
for s in (-1, 1): cable([(s * .17, 2.36, 4.24), (s * .165, 2.66, 4.10), (s * .13, 2.80, 3.80), (s * .05, 2.90, 3.48)], .024, 'strap', 5)
k.at((0, 2.94, 3.46), (0, 1, .4), X).box(.11, .09, .04, .012, 'steel').pop()
HD = (0, 2.58, 4.56)
add_sdf(k, 'pilot', 'helmet', lambda p: egg(p, HD, (.245, .27, .28), (.245, .27, .275), 2.3), (-.35, 2.2, 4.2), (.35, 2.95, 4.95), .018, 1200)
add_sdf(k, 'pilot', 'visor', lambda p: I(I(egg(p, HD, (.25, .275, .28), (.25, .278, .28), 2.3), box(p, (0, 2.86, 4.55), (.4, .22, .115), .06), .015), -(egg(p, HD, (.22, .24, .25), (.22, .24, .25), 2.3)), .01), (-.35, 2.4, 4.3), (.35, 2.95, 4.8), .012, 700)
k.pop()

# ══ THE SKIN ═════════════════════════════════════════════════════════════════
GLOSS = np.array([.074, .071, .068], np.float32); INK = np.array([.008, .008, .009], np.float32); GREY = np.array([.335, .345, .350], np.float32); ORANGE = np.array([.860, .235, .012], np.float32); SATIN = np.array([.040, .040, .041], np.float32); PAPER = np.array([.70, .70, .68], np.float32); RED = np.array([.56, .045, .030], np.float32)
class Path:
    def __init__(self, pts): self.P = smooth([(0, *p) for p in pts], .08)[:, 1:].astype(np.float32)
    def __call__(self, u, v):
        d = np.full(u.shape, 1e9, np.float32)
        for a, b in zip(self.P[:-1], self.P[1:]): e = b - a; t = np.clip(((u - a[0]) * e[0] + (v - a[1]) * e[1]) / (e @ e), 0, 1); d = np.minimum(d, (u - a[0] - e[0] * t) ** 2 + (v - a[1] - e[1] * t) ** 2)
        return np.sqrt(d)
YZ = lambda o: (lambda p: o(p[1], p[2])); XY = lambda o: (lambda p: o(ab(p[0]), p[1]))
CUTS = dict(sill=[YZ(Path([(3.75, 1.7), (3.2, 2.15), (2.4, 2.62), (1.3, 3.30), (.4, 3.92)]))], spine=[YZ(Path([(.0, 4.3), (-.75, 4.66), (-1.7, 4.76)])), XY(Outline([(-.3, -.35, .08), (.42, -.35, .08), (.42, -1.05, .08), (-.3, -1.05, .08)]))], back=[YZ(Path([(-1.2, 4.80), (-2.4, 4.84), (-3.6, 4.58)])), XY(Outline([(-.3, -2.0, .06), (.34, -2.0, .06), (.28, -3.0, .06), (-.3, -3.0, .06)]))],
            nose=[YZ(Path([(4.2, 2.62), (4.45, 2.1), (4.2, 1.6)])), YZ(Path([(5.0, 2.65), (4.75, 2.1), (4.85, 1.5)]))], podA=[YZ(Outline([(-.62, 2.36, .03), (-1.25, 2.42, .03), (-1.25, 2.27, .03), (-.62, 2.21, .03)]))], podB=[YZ(Outline([(-1.40, 1.92, .02), (-1.70, 1.92, .02), (-1.70, 1.74, .02), (-1.40, 1.74, .02)])), YZ(Path([(-1.02, 1.60), (-1.28, 1.60), (-1.36, 1.47), (-1.70, 1.47)]))],
            podC=[lambda p: p[1] + 4.36, lambda p: p[1] + 4.68, YZ(Outline([(-3.03, 2.90, .05), (-3.38, 2.90, .05), (-3.38, 2.54, .05), (-3.03, 2.54, .05)]))], podD=[lambda p: p[1] + 4.36, lambda p: p[1] + 4.68, YZ(Path([(-3.1, 2.25), (-3.3, 1.7), (-3.05, 1.1)]))], shoB=[YZ(Path([(-1.6, 3.62), (-2.6, 3.74), (-4.2, 3.55)]))], belly=[YZ(Path([(1.6, 1.7), (1.5, .8)]))], heel=[], lip=[YZ(Outline([(.42, 2.62, .02), (.18, 2.64, .02), (.18, 2.44, .02), (.42, 2.42, .02)]))])
def labels(kd, y, z, m):
    """what is stuck on the pods: ink, paper, orange, red (coverage)"""
    n = len(y); ink, pap, orr, red = [np.zeros(n, np.float32) for _ in range(4)]
    def rect(l, u0, v0, w, h, a=1.): c = (np.abs(-y - u0 - w / 2) < w / 2) & (np.abs(z - v0 - h / 2) < h / 2) & m; l[c] = a; return c
    def tx(l, u0, v0, g, h, **q): np.maximum(l, text(-y - u0, z - v0, g, h, **q) * m, out=l)
    def tri(l, u0, v0, h, hollow=0): u, v = -y - u0, z - v0; d = np.maximum(-v, np.abs(u) * .866 + v * .5 - h * .5); l[(d < 0) & m] = 1; (l.__setitem__((np.abs(d + .03 * h) < 0) & m, 0))
    def erase(l, c): l[c] = 0
    Yn, Zn = y, z
    def about(a, b, s_): nonlocal y, z; y, z = a + (Yn - a) / s_, b + (Zn - b) / s_                         # what follows is drawn s_ times as big, about (a, b)
    if kd == 'podA':
        about(-.02, 2.30, 1.35)
        c = rect(pap, .02, 2.30, .19, .27); rect(ink, .015, 2.295, .20, .28); erase(ink, c); tri(ink, .115, 2.42, .11); [rect(ink, .04, 2.33 + .022 * i, .15 - .03 * (i % 2), .009) for i in range(3)]
        about(-.46, 2.10, 1.3); tri(orr, .46, 2.10, .075); c = rect(orr, .52, 2.10, .30, .07); tx(ink, .54, 2.122, [6, 0, 12, 7, 3, 9, 13], .03)
    if kd == 'podB':
        about(-.22, 1.88, 1.28)
        c = rect(ink, .22, 1.78, .28, .085); t = text(-y - .24, z - 1.795, [6, 14, 10, 7, 0, 12], .055, w=.6) * m; ink[c] = 1 - t[c]; pap[c] = t[c]
        c = rect(ink, .20, 1.66, .30, .085); t = np.maximum(text(-y - .22, z - 1.71, [3, 7, 9, 0, 14, 8, 1, 12], .022), text(-y - .22, z - 1.68, [5, 2, 6, 10, 15, 3], .022)) * m; ink[c] = 1 - t[c]; pap[c] = t[c]
        for u0, w in ((.54, .30), (.86, .22)):
            for j in range(3): c = rect(pap, u0, 1.63 + .082 * j, w, .066); tx(ink, u0 + .015, 1.645 + .082 * j, [(j * 5 + q * 3 + int(u0 * 9)) % 16 for q in range(9 if w > .25 else 6)], .030)
    if kd == 'podC':
        about(-1.99, 2.29, 1.25); tri(orr, 1.99, 2.29, .075); c = rect(ink, 2.06, 2.29, .36, .075); t = text(-y - 2.08, z - 2.31, [6, 0, 12, 7, 3, 9, 13, 1], .034) * m; ink[c] = 1; red[c] = t[c]; tx(red, 2.50, 2.36, [6, 12, 9, 7, 3], .04)
        about(-4.30, 2.42, 1.35); o = np.hypot(-y - 3.485, (z - 2.64)); ink[(o < .055) & m] = 1; red[(np.abs(o - .062) < .006) & m] = 1
        c = rect(ink, 3.80, 2.44, .22, .31); tri(orr, 3.91, 2.55, .15); [rect(orr, 3.82, 2.46 + .03 * i, .18 - .05 * (i % 2), .012) for i in range(2)]; c = rect(pap, 4.05, 2.46, .22, .30); [tx(ink, 4.06, 2.68 - .042 * i, [(i * 7 + q * 5) % 16 for q in range(8 - i % 3)], .022) for i in range(5)]
    if kd == 'podD': about(-4.10, 2.32, 1.3); c = rect(red, 3.86, 2.24, .24, .08); tx(ink, 3.88, 2.262, [6, 3, 12, 0, 9, 7], .034); about(0, 0, 1); tx(ink, 1.95, 1.62, [12, 6, 0, 7, -1, 3], .045); tx(red, 1.95, 1.54, [4, 9], .045)
    if kd == 'shoF': tx(pap, 1.02, 3.62, [6, 13, 4], .05)
    if kd == 'nose': tx(orr, -4.30, 2.42, [6, 12, 7, 0], .035); tx(orr, -4.30, 2.36, [3, 9, 1], .035)
    if kd == 'sill': tx(pap, -3.35, 2.30, [6, 0, 12, 9, 3, 7], .040)
    if kd == 'podC': ink = ink * (1 - np.maximum(orr, red))                                             # orange and red on the black labels
    return ink, pap, orr, red
SCR = {'podA': [(.12, 2.72), (-.95, 3.06), (-1.45, 2.45), (-.05, 2.12)], 'podB': [(.02, 1.42), (-1.0, 1.18), (-1.6, 1.86), (-.05, 1.92)], 'podC': [(-1.75, 2.28), (-1.3, 3.18), (-4.2, 3.12), (-2.7, 3.28)], 'podD': [(-1.8, 2.1), (-1.35, 1.2), (-2.6, 1.2), (-3.9, 1.6)], 'sill': [(3.5, 2.55), (2.6, 2.98), (1.5, 3.64), (.7, 4.12)], 'stripe': [(-3.6, 4.55), (-4.3, 4.32), (-3.6, 4.15), (-4.3, 4.0)], 'shoF': [(-.85, 3.6), (-1.35, 3.55)]}
def paint2(T):
    x, y, z, nx, ny, nz, ao, kind, inner_ = [T[q] for q in ('x', 'y', 'z', 'nx', 'ny', 'nz', 'ao', 'kind', 'inner')]; _, y, z = Wi((x, y, z)); n = len(x); on = lambda *q: np.isin(kind, q) & ~inner_
    n1, n2, n3 = fbm(x, y, z, 1.1, 4), fbm(x, y, z, 9., 3), fbm(x, y * .35, z, 26., 3); H = np.zeros(n, np.float32); p = (x, y, z)
    base = np.tile(GLOSS, (n, 1)) * (.9 + .2 * n1)[:, None]; metal = np.full(n, .85, np.float32); rough = .05 + .03 * ss(.5, .85, n1)                       # black lacquer: a little metal in it, so it gives back more than plastic does
    def put(m, c, r, me): nonlocal base, rough, metal; base = mix(base, c, m); rough = rough + (r - rough) * m; metal = metal + (me - metal) * m
    grey = on('podA', 'podB', 'podC', 'podD') * 1.; put(grey, GREY, 0, 0); base = base * (1 + grey * (.10 * n1 - .05))[:, None]; rough = np.where(grey > .5, .27 + .08 * n2 + .62 * ss(-1.7, -3.2, y) * ss(.88, .62, np.abs(nz)), rough)
    colr = on('podC', 'podD') * ss(.008, -.008, np.abs(y + 4.52) - .15); put(colr, GLOSS, .42, .5)                    # the black collar round the tail of the pod
    sat = on('shoF', 'shoB', 'block') * 1.; put(sat, SATIN, .40, .35); put(on('shoF', 'shoB') * 1., SATIN * .95, .70, .1);
    band = on('shoF') * ss(.012, -.012, bandw(p) - .305); put(band, GLOSS, .06, .80)
    rib = np.arctan2(z - 2.9, x) * 1.25; pm = on('shoB') * ss(-1.98, -2.03, y) * ss(-3.95, -3.88, y) * ss(3.42, 3.47, z + .10 * (y + 2))                # the panel behind it: shallow ribs that run aft
    H += pm * (.0032 * np.sin(rib * 2 * np.pi / .058) - .006); base = base * (1 - .25 * pm * (np.sin(rib * 2 * np.pi / .058) < -.3))[:, None]; rough = rough - .04 * pm
    put(on('stripe') * 1., ORANGE, .55, 0); w_ = -s_tail(p); u = on('stripe') * ss(.006, -.006, np.abs(w_ - .16) - .055) * ss(4.30, 4.31, z); put(u, INK, .3, 0); u = on('stripe') * ss(.006, -.006, np.maximum(np.abs(np.abs(x) - .0) - .13, np.abs(y + 4.02) - .24)); put(u, INK, .3, 0)
    put(on('frame') * 1., np.array([.015, .015, .016], np.float32), .42, 0); put(inner_ * 1., np.array([.012, .012, .013], np.float32), .6, 0)
    cut = np.full(n, 1., np.float32); scr = np.full(n, 1., np.float32); lay = [np.zeros(n, np.float32) for _ in range(4)]; skin_ = ~inner_ & (T['conv'] < .5)
    for d_ in set(kind.tolist()):
        i = np.where((kind == d_) & skin_)[0]
        if not len(i): continue
        q = (x[i], y[i], z[i])
        for f in CUTS.get(d_, []): cut[i] = np.minimum(cut[i], np.abs(f(q)))
        for a, b in SCR.get(d_, []): scr[i] = np.minimum(scr[i], np.hypot(y[i] - a, z[i] - b) + np.where((nx[i] > .25), 0, 1))
        for l, v in zip(lay, labels(d_, y[i], z[i], nx[i] > .25)): l[i] = v
    for l, c, r in zip((lay[1], lay[2], lay[3], lay[0]), (PAPER, ORANGE, RED, INK), (.35, .3, .3, .3)): put(l * .95, c, r, 0)
    g = ss(.0130, .0050, cut); H -= g * .010; put(g * .9, INK, .7, 0); s_ = ss(.021, .017, scr); H -= ss(.021, .018, scr) * .004 - ss(.014, .011, scr) * .004; put(s_ * .55, np.array([.10, .10, .105], np.float32), .32, .8)
    # wear: bare metal on the edges that meet the air, dust under them, hairline scratches in the lacquer
    edge = ss(.55, 1.1, T['conv'] + (n3 - .5) * .9) * ss(.52, .70, n2) * ~inner_ * ~np.isin(kind, ['frame', 'block']); put(edge * .32, np.array([.34, .335, .33], np.float32), .38, .85)
    put(on('tip', 'heel') * 1., SATIN * .5, .40, .3); rough = np.where(on('tip', 'heel'), .20 + .52 * np.maximum(ss(.25, .6, np.abs(nx)), on('heel') * .7), np.where(on('lip'), .12 + .05 * n2, rough))
    chip = on('stripe') * ss(.80, .84, n2 + .10 * n3 + .22 * np.clip(T['conv'], 0, 1)); put(chip, np.array([.05, .05, .052], np.float32), .45, .5); H -= chip * .0012
    soot = ss(-3.6, -5.2, y) * ss(.30, .85, n1 * .85 + n3 * .15) * .28 * grey; put(soot, np.array([.05, .047, .045], np.float32), .5, 0)
    occ = np.clip(1 - ao, 0, 1); d = ss(.40, .95, occ) * .45 * (grey + on('stripe')); base = mix(base, np.array([.05, .047, .045], np.float32), d); rough = rough + d * .3
    return np.clip(base, .004, .9), np.clip(rough, .045, .95), np.clip(metal, 0, 1), H, np.clip(ao, 0, 1)

# ══ HOW IT MOVES, COMES TOGETHER AND COMES APART ════════════════════════════
def pair(n, d, r, g, w, dw=.05): return {n + 'R': dict(d=d, r=r, g=g, w=w), n + 'L': dict(d=[-d[0], d[1], d[2]], r=[r[0], -r[1], -r[2]], g=[-g[0], g[1], g[2]], w=round(w + dw, 3))}
gp = lambda x, y, z: c3(W((x, y, z))); rp = lambda n, *p: c3(wr(n, p))
petals = {}
for n, z, r in NZ:
    for i in range(PET):
        c = rad(360 / PET * (i + .5)); m = basis((0, -1, 0), X) @ np.array([math.cos(c), math.sin(c), 0]); u = np.array([m[0], m[2], -m[1]]); ax_ = np.cross(u, [0, 0, 1.]); ax_ = -ax_                       # opens outwards: the far end leaves the axis
        petals[f'pet{n}{i}'] = dict(d=[round(float(q), 4) for q in u * .02 + np.array([0, 0, .16])], r=[round(float(q), 4) for q in ax_ * .20], w=round(.45 + .05 * (i % 4), 3))
PETS = list(petals); DOORS = [q + s for q in ('podD', 'podB', 'podC', 'podA') for s in 'RL']
SPEC = dict(
    mid=gp(0, -.4, 2.7), main='chassis', heavy=dict(chassis=9, cockpit=5, nozU=3, nozD=3, block=4, spine=2, back=2, stripe=1.2, belly=2),
    hold={'seat': 'cockpit', 'pilot': 'cockpit', 'canopy': 'frame', 'loomR': 'chassis', 'loomL': 'chassis', 'ramsR': 'chassis', 'gun': 'snout', 'ringU': 'nozU', 'ringD': 'nozD', 'tip': 'stripe', 'fanR': 'lipR', 'fanL': 'lipL', **{q: 'noz' + q[3] for q in PETS if int(q[4]) % 2}},
    home={'chassis': 0, 'block': .08, 'nozU': .12, 'nozD': .15, 'cockpit': .14, 'ringU': .20, 'ringD': .22, 'seat': .22, 'pilot': .24, 'fanR': .24, 'fanL': .25, 'ramsR': .26, 'ramsL': .28, 'hoseR': .31, 'hoseL': .33, 'loomR': .36, 'loomL': .38, 'snout': .36, 'gun': .40, **{q: round(.28 + .012 * i, 3) for i, q in enumerate(PETS)}, 'belly': .42, 'shoFR': .44, 'shoFL': .45, 'shoBR': .46, 'shoBL': .47, **{q: round(.48 + .016 * i, 3) for i, q in enumerate(DOORS)}, 'lipR': .61, 'lipL': .62, 'heelR': .60, 'heelL': .61, 'sillR': .56, 'sillL': .57, 'nose': .60, 'spine': .62, 'back': .63, 'stripe': .65, 'tip': .66, 'frame': .69, 'canopy': .71},
    lose=[[.42, 'podDR'], [.56, 'podAL'], [.80, 'shoBR'], [.93, 'podCL']],
    dart={**petals, 'nozU': dict(d=[0, 0, .16], w=.40), 'nozD': dict(d=[0, 0, .16], w=.44), 'ringU': dict(d=[0, 0, .16], w=.40), 'ringD': dict(d=[0, 0, .16], w=.44),
          **pair('podC', [.05, .03, .30], [0, 0, 0], gp(1.2, -3, 2.8), .05), **pair('podD', [.05, -.03, .30], [0, 0, 0], gp(1.2, -3, 1.8), .11), **pair('heel', [.04, 0, .34], [0, 0, 0], gp(1.1, -4.6, 2.4), .02), **pair('podA', [.03, .01, .02], [0, 0, 0], gp(1.3, 0, 2.6), .2), **pair('podB', [.03, -.01, .02], [0, 0, 0], gp(1.3, 0, 1.6), .22), **pair('lip', [.03, 0, -.12], [0, 0, 0], gp(1.3, 1, 2), .16),
          **pair('shoB', [.05, -.02, .10], [0, 0, 0], gp(1.2, -3, 3.8), .14), **pair('loom', [-.022, .012, .015], [0, 0, 0], gp(1.2, 0, 3), .0), **pair('hose', [-.03, .05, .03], [.02, 0, 0], gp(1.4, .3, 3), .0), 'tip': dict(d=[0, .05, .12], r=[-.07, 0, 0], g=gp(0, -4.4, 4.3), w=.3), 'gun': dict(d=[0, 0, -.16], w=.3)},
    spin=dict(ringU=['z', 9], ringD=['z', -9]),
    drives=[dict(at=rp('nozU', 0, -5.72, 3.10), on='nozU', R=.42, L=4.6), dict(at=rp('nozD', 0, -5.72, 1.98), on='nozD', R=.38, L=4.0, sick=True)], torch=gp(0, -7.7, 2.6),
    guns=['gun', 'gun'], hinge=dict(parts=['canopy'], a=.66), pilot='pilot',
    cab=dict(at=gp(0, 3.0, 3.9), z=[.6, -.2], c=[1, .80, .58]),
    glass=dict(at=gp(0, 2.4, .6), hit=gp(.7, 3.8, 4.0), body=[.010, .010, .011], glow=[.50, .34, .22], crack=[.36, .36, .36], a=[.03, .34], through=[.60, .545, .49], env=.55, rough=.10),
    scorch=[[*gp(-1.9, -2.4, 2.2), 2.0], [*gp(1.3, 2.4, 2.6), 1.7], [*gp(.4, -4.7, 3.6), 1.5], [*gp(-1.1, -4.6, 2.2), 1.5], [*gp(1.9, -1.6, 1.8), 1.4]], thin=['frame'])
if __name__ == '__main__':
    for q in ('ringU', 'ringD'): assert q in PIV
    _k = k.arrays(); [print(q, (_k['P'][_k['F'][:, 0]] == q).sum(), 'y %.2f…%.2f' % (_k['V'][_k['P'] == q][:, 1].min(), _k['V'][_k['P'] == q][:, 1].max())) for q in dict.fromkeys(_k['P'].tolist()) if not q.startswith('pet') or q[4] == '0'] if os.environ.get('COUNT') else 0
    K = warp_kit(k.arrays()); P = {n: warp_shell(d) for n, d in P.items()}
    build('nave2', P, warp_shell(glass), K, paint2, SPEC, dict(seat=rp('seat', 0, 2.5, 3.4), keel=gp(0, -.6, .92), lamp=dict(o=rp('snout', 0, 5.46, 2.26), n=[0, -.08, -.997]), muzzle=[rp('gun', 0, 5.60, 2.15)] * 2), pivot={n: wr(n, p) for n, p in dict(canopy=(0, .22, 5.06), **PIV).items()})
