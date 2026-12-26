# VOID: L.I.N.E — nave1, a single-seat pod that floats. Run: /Applications/Blender.app/Contents/MacOS/Blender -b -P blender/nave1.py   (RES=1024 AO=12 for a quick one, ONLY=part,part rebuilds those shells)
# Metres. x right, +y nose, z up, z = 0 the ground under it at rest. Drawn for x ≥ 0; hull.py mirrors it.
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
bpy.ops.wm.read_factory_settings(use_empty=True)
import kit
from kit import *
from hull import *
from paint import fbm, vn, ss, mix, text
kit.LOD = .56
ab = lambda x: np.sqrt(x * x + 1e-5)     # |x| without the crease
rot = lambda p, deg, c: rot_x(p, rad(deg), c)

# ══ MASTER SURFACES ══════════════════════════════════════════════════════════
CC = (0, 3.31, 3.54)
def can(p): return egg(rot(p, -25, CC), CC, (1.58, 3.2, 1.46), (1.58, 2.12, 1.52), 2.08)                 # the glass egg: blunt in front, long behind, leaning on its nose
def jaw(p): return egg(p, (0, .30, 2.60), (1.80, 4.0, 1.74), (1.80, 4.18, 1.95), 2.35)                 # the big belly the fairings are cut from
def back(p): return egg(p, (0, -1.0, 3.72), (1.42, 2.15, 1.5), (1.42, 3.3, 1.28), 2.5)                  # the spine, from the glass to the pod
def prowl(p): return egg(p, (0, 2.45, 1.86), (1.74, 3.0, .96), (1.74, 1.84, 1.45), 2.7)               # a blunt, full prow and chin
def lobes(p): return egg((ab(p[0]), p[1], p[2]), (.80, -1.40, 4.36), (.70, 1.42, .80), (.72, 1.5, .70), 2.2)  # two full shoulders behind the glass, the intake between them
def body(p): return smin(smin(smin(smin(jaw(p), prowl(p), .30), back(p), .55), can(p) - .05, .40), lobes(p), .20)
pod0 = loft([(-1.2, 4.22, 1.66, 2.95, 1.66), (-1.95, 4.42, 1.46, 2.90, 1.88), (-2.7, 4.47, 1.36, 2.84, 1.95), (-3.35, 4.34, 1.33, 2.76, 1.89), (-4.0, 4.02, 1.36, 2.62, 1.71), (-4.6, 3.54, 1.45, 2.44, 1.45), (-5.1, 3.02, 1.57, 2.24, 1.17), (-5.6, 2.45, 1.7, 2.05, .92)], 2.35)
def scoop(p):                                                                                          # two channels in the deck; each starts in a hole that goes in under the skin
    q = (ab(p[0]), p[1], p[2]); return smin(capsule(q, (.66, -3.98, 3.98), (.72, -5.6, 2.76), .22, .34), capsule(q, (.66, -3.45, 3.92), (.66, -4.2, 3.72), .17, .20), .06)
def pod(p): return D(pod0(p), scoop(p), .07)
def under(p): return smin(egg(p, (0, -3.10, 1.72), (1.42, 2.24, .97), (1.42, 1.46, 1.2), 2.3), egg(p, (0, -2.35, 1.74), (1.50, .62, .40), (1.50, .72, 1.0), 3.0), .06)   # the tray under the pod, and its stepped front lip
inner = loft([(.75, 2.30, 1.75, 2.0, .62), (.4, 2.66, 1.38, 1.98, 1.02), (0, 2.90, 1.18, 1.96, 1.22), (-.5, 3.00, 1.06, 1.96, 1.33), (-1.0, 2.92, 1.02, 1.96, 1.38), (-1.6, 2.72, 1.0, 1.95, 1.42), (-2.4, 2.70, 1.0, 1.95, 1.45), (-3.2, 2.70, 1.1, 1.9, 1.40)], 2.4)   # the second skin, deep in the open flank: a saddle under the engine
window = lambda p: egg(p, (1.45, -1.05, 1.42), (.75, .62, .17), (.75, .52, .20), 2.6)                   # a dark window low in it

# ══ CUTS (y, z), side view ═══════════════════════════════════════════════════
BROW = Outline([(6.5, 2.38), (4.35, 2.40, .4), (3.72, 2.66, .8), (3.30, 3.10, 1.0), (2.45, 3.60, 1.6), (1.45, 4.02, 1.2), (.92, 4.50, .8), (.60, 5.35, .5), (.45, 6.6), (6.5, 6.6)])
CAV = Outline([(-6, 4.22), (-1.9, 4.18, .8), (-1.05, 4.08, 1.2), (-.2, 3.50, 2.0), (.6, 3.14, 1.6), (1.9, 2.74, .6), (2.24, 2.18, .46), (1.84, 1.80, .6), (1.0, 1.58, 1.5), (0, 1.27, 2.5), (-.75, 1.0, .5), (-1.1, .4), (-6, .4)])
side = lambda o: (lambda p: o(p[1], p[2]))
brow, cav = side(BROW), side(CAV)
A, B_ = (.84, 1.10), None
seam1 = lambda p: p[1] - .80 - .22 * np.clip((2.4 - p[2]) / 1.2, 0, 1)                                 # prow | spine, belly: < 0 behind
seam2 = lambda p: p[1] + 1.06 + .06 * (p[2] - 4.2)                                                     # spine | hump
NOZ = (.53, 2.06); NR = .465
def noz(p, r): return np.where(p[1] < -4.35, np.hypot(ab(p[0]) - NOZ[0], p[2] - NOZ[1]) - r, 9.)
def shellcut(p): return mx(-cav(p), .27 + .03 * ss(3.0, 4.1, p[1]) - brow(p))                                    # what the outer shell keeps: not the open flank, not the glass and its black bed

# ══ SHELLS ═══════════════════════════════════════════════════════════════════
P = {}
def plate(p, m, open_, seams, t, ro=.055, rs=.020, gap=.008):
    """a shell: rolled over where it ends in the open (ro), tight where it meets its neighbour (rs)"""
    return I(I(I(m, open_, ro), seams + gap, rs), -(m + t), .012)
def shell(n, f, lo, hi, tris, m, t, **k): P[n] = dict(f=f, lo=lo, hi=hi, tris=int(tris * .64), m=m, t=t, **k)
T1 = .13
def bed(p): return smin(can(p) + .02, jaw(p) + .16, .10)                                               # the black bed the glass and the shells sit in
def frame(p):
    d = I(I(bed(p), I(brow(p) - .80, -(brow(p) + .05), .02), .02), -(bed(p) + .09), .02)
    lip = I(I(can(p) - .045, np.abs(brow(p) - .035) - .060, .022), -(can(p) + .05), .02)                # the gasket itself stands proud of the glass
    return U(d, lip, .02)
shell('frame', frame, (-.05, .2, 1.4), (1.9, 5.6, 5.7), 7000, bed, .09, uv=.7)
shell('prow', lambda p: plate(p, body(p), mx(shellcut(p), .30 - p[0]), -seam1(p), T1), (.15, .5, .7), (2.0, 4.8, 4.6), 9000, body, T1, pair=True)
shell('spine', lambda p: plate(p, body(p), mx(shellcut(p), 2.4 - p[2]), mx(seam1(p), -seam2(p)), T1), (-.05, -1.4, 2.6), (1.9, 1.3, 5.6), 7000, body, T1)
def HE(p): return -(p[1] + 2.95) + 1.10 * np.exp(-(ab(p[0]) / .52) ** 4)                                # its back edge: a notch between two round ends that close on the pod
def hump(p): return plate(p, body(p), mx(I(-cav(p), HE(p), .45), .27 - brow(p), 2.4 - p[2], .05 - pod0(p)), seam2(p), .16, ro=.078)
shell('hump', hump, (-.05, -3.1, 3.2), (1.8, -.8, 5.5), 6000, body, .16)
shell('belly', lambda p: plate(p, body(p), mx(-cav(p), p[2] - 2.0), seam1(p), T1), (-.05, -1.3, .6), (1.9, 1.4, 2.0), 4500, body, T1)
shell('inner', lambda p: plate(p, inner(p), mx(-2.9 - p[1], p[1] - .55, -window(p)), np.full_like(p[0], -9.), .08, ro=.045), (-.05, -3.1, .7), (1.7, 1.9, 3.3), 6000, inner, .08)
# the pod: four doors a side, a deck and what is under it
DK = lambda p: ab(p[0]) - .97 - .04 * np.clip((-p[1] - 4.2) / .9, 0, 1)                                # deck | doors
PF = lambda p: p[1] + 1.93 - .10 * np.clip(1 - ((p[2] - 2.75) / 1.5) ** 2, -1.5, 1) * 1.6 + .62 * np.clip((p[2] - 3.3) / 1.2, 0, 1) ** 1.6 + .42 * np.clip((2.1 - p[2]) / .8, 0, 1) ** 1.6   # its open mouth: a curve that leads at the middle
PV = lambda p: p[1] + 3.44 + .42 * np.clip((p[2] - 2.65) / 1.3, 0, 1.4) - .36 * np.clip((2.65 - p[2]) / 1.2, 0, 1.2)      # front doors | rear doors
PH = lambda p: p[2] - 3.30 - (p[1] + 1.9) * .385                                                       # upper | lower
PE = lambda p: -(p[1] + 5.16) + .16 * np.clip((2.3 - p[2]) / .8, 0, 1)
OPEN = dict(doorA=lambda p: PF(p), doorB=lambda p: PE(p), doorC=lambda p: mx(PF(p), .30 - p[0]), doorD=lambda p: mx(PE(p), .30 - p[0]), deck=lambda p: mx(-(p[1] + 5.36), PF(p) + .05, 2.62 - p[2]))
SEAM = dict(doorA=lambda p: mx(-DK(p), -PV(p), -PH(p)), doorB=lambda p: mx(-DK(p), PV(p), -PH(p)), doorC=lambda p: mx(-PV(p), PH(p)), doorD=lambda p: mx(PV(p), PH(p)), deck=lambda p: DK(p))
def door(n): return lambda p: D(plate(p, pod(p), OPEN[n](p), SEAM[n](p), .10, ro=.045), noz(p, NR + .06), .03)
shell('doorA', door('doorA'), (.6, -4.4, 2.2), (2.2, -1.2, 4.7), 6000, pod, .10, pair=True)
shell('doorB', door('doorB'), (.6, -5.4, 1.8), (2.2, -3.0, 4.5), 6000, pod, .10, pair=True)
shell('doorC', door('doorC'), (.2, -4.2, 1.1), (2.2, -1.2, 3.5), 6000, pod, .10, pair=True)
shell('doorD', door('doorD'), (.2, -5.4, 1.1), (2.2, -2.8, 3.0), 5500, pod, .10, pair=True)
shell('deck', door('deck'), (-.05, -5.55, 2.4), (1.3, -1.8, 4.7), 7500, pod, .10)
shell('tray', lambda p: D(plate(p, under(p), mx(p[2] - 1.62, .06 - pod0(p)), np.full_like(p[0], -9.), .10, ro=.045), noz(p, NR + .07), .03), (-.05, -5.5, .6), (1.7, -1.3, 1.9), 5600, under, .10)
glass = dict(n='canopy', f=lambda p: I(I(can(p), brow(p) - .03, .01), -(can(p) + .03), .01), m=can, lo=(-.05, .3, 2.0), hi=(1.7, 5.6, 5.7), tris=7000)

# ══ WHAT IS INSIDE ═══════════════════════════════════════════════════════════
MATS = dict(void=((.010, .010, .011), .80, 0, 0), gun=((.060, .053, .048), .24, .95, 0), dark=((.026, .026, .028), .58, .3, 0), black=((.030, .029, .029), .40, .2, 0), steel=((.30, .285, .265), .30, 1, 0), chrome=((.62, .60, .57), .14, 1, 0), iron=((.200, .180, .160), .28, 1, 0), bronze=((.260, .170, .100), .24, 1, 0),
            straw=((.150, .100, .058), .24, 1, 0), plum=((.082, .052, .060), .24, 1, 0), blue=((.050, .060, .086), .24, 1, 0),                                          # what heat leaves on steel
            pad=((.030, .026, .024), .60, 0, 0), leather=((.060, .034, .021), .48, 0, 0), suit=((.080, .046, .026), .62, 0, 0), helmet=((.030, .021, .015), .30, 0, 0), skin=((.25, .14, .095), .50, 0, 0), strap=((.20, .165, .12), .60, 0, 0), visor=((.012, .012, .014), .08, 0, 0), glove=((.030, .022, .017), .50, 0, 0),
            lamp=((.9, .92, .95), .4, 0, 1), amber=((.9, .5, .15), .4, 0, 2), strip=((.95, .70, .42), .4, 0, 4), heat=((.10, .085, .08), .55, .9, 5))
X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
k = Kit(MATS)
def both(fn):
    for s, fl in (('R', False), ('L', True)): k.flip = fl; fn(s)
    k.flip = False
# the black mass the shells hang on, hollow where the cockpit is
add_sdf(k, 'chassis', 'void', lambda p: D(D(I(body(p) + .34, -(p[1] + 2.3), .1), can(p) + .02, .04), mx(cav(p) - .10, .86 - ab(p[0]), -2.6 - p[1]), .1), (-1.8, -2.5, .9), (1.8, 4.6, 5.2), .035, 5200)
add_sdf(k, 'chassis', 'void', lambda p: I(D(pod(p) + .30, noz(p, NR - .02), .03), mx(p[1] + 2.35, -5.0 - p[1]), .08), (-1.9, -5.2, 1.4), (1.9, -2.2, 4.4), .035, 3000)
add_sdf(k, 'chassis', 'dark', lambda p: smin(egg(p, (0, 4.05, 1.98), (.30, 1.6, .42), (.30, .66, .46), 2.3), capsule(p, (0, 4.1, 2.0), (0, 4.95, 2.36), .22, .10), .25), (-.6, 2.2, 1.3), (.6, 5.2, 2.7), .02, 1800)      # the chin between the fairings
def ring(y, off, r, mat, seg=6, a0=0, a1=360, n=30):                                                        # a frame hoop that follows the pod, under its skin
    out = []
    for a in np.linspace(rad(a0), rad(a1), n):
        d = np.array([math.cos(a), math.sin(a)]); t = np.linspace(.2, 2.6, 240); f = pod((np.abs(d[0] * t).astype(np.float32), np.full(240, y, np.float32), (2.85 + d[1] * t).astype(np.float32))); q = t[np.argmax(f > -off)]; out.append((d[0] * q, y, 2.85 + d[1] * q))
    k.tube(out, r, seg, .5, mat=mat, smooth=False)
k.on('chassis')
for y in (-2.25, -2.95, -3.65, -4.35): ring(y, .20, .038, 'gun')
for a in (12, 52, 128, 168, 205, 335):
    pts = []
    for y in np.linspace(-2.05, -4.7, 6):
        d = np.array([math.cos(rad(a)), math.sin(rad(a))]); t = np.linspace(.2, 2.6, 240); f = pod((np.abs(d[0] * t).astype(np.float32), np.full(240, y, np.float32), (2.85 + d[1] * t).astype(np.float32))); q = t[np.argmax(f > -.24)]; pts.append((d[0] * q, y, 2.85 + d[1] * q))
    k.tube(pts, .030, 6, .3, mat='iron')
for i in range(7): k.at((-.36 + .12 * i, -2.20, 4.62), (0, -1, -.25), X).box(.018, .46, .40, .005, 'gun').pop()          # vanes in the intake
k.at((0, -2.02, 4.60), (0, -1, -.25)).lathe([(0, 0), (0, .30), (.04, .32), (.10, .32), (.12, .28), (.12, 0)], 32, .008, 'iron').pop()
def flank(s):
    k.on('chassis')
    R_ = np.random.default_rng(5)
    for i in range(22):                                                                                  # blocks, drums and pipes in the dark of the flank
        y, u = 1.85 - 2.1 * R_.random(), R_.random(); z = 2.0 + .32 * (1.6 - y) + (u - .5) * (.55 + .5 * (1.8 - y)); sx, sy, sz = .10 + .16 * R_.random(3); m = ('gun', 'dark', 'iron', 'gun')[i % 4]
        k.at((.86, y, z), X)
        if i % 3: k.box(sz, sy * 1.4, .16 + .12 * R_.random(), .012, m)
        else: k.can(.05 + .06 * u, .16, 0, 18, .01, m).torus(.05 + .06 * u, .010, 18, 6, 'steel')
        k.pop()
    for a, b, c, q, m in (((1.0, 1.75, 1.92), (1.05, .8, 1.72), (1.0, -.3, 1.42), .032, 'iron'), ((1.0, 1.6, 2.5), (1.05, .7, 2.78), (.98, -.4, 3.3), .030, 'steel'), ((1.02, 1.5, 2.1), (1.06, .6, 2.2), (1.0, -.2, 2.3), .040, 'gun')): k.tube([a, b, c], q, 8, .15, mat=m)
    k.at((1.20, -1.05, 1.30), Y).can(.10, .9, -.45, 18, .01, 'gun').can(.115, .06, -.25, 18, .01, 'steel').can(.115, .06, .15, 18, .01, 'steel').pop()                                        # what shows through the low window
    # the engine can: a black drum, banded and plated, its back end in the pod
    k.at((.74, -.72, 3.12), (0, -1, -.06)).lathe([(0, 0), (0, .30), (.05, .40), (.10, .50), (.16, .56), (.30, .56), (.32, .52), (.40, .52), (.42, .505), (.86, .505), (.88, .54), (1.02, .54), (1.04, .50), (1.6, .50), (1.6, 0)], 56, .012, 'gun')
    for i in range(16): k.push(turn(2, i * 22.5)).push(M4(None, (.508, 0, .64))).box(.022, .170, .40 if i % 3 else .19, .007, 'iron' if i % 4 else 'dark').pop().pop()
    k.push(M4(None, (0, 0, .23))).bolts(.535, 20, .012).pop().push(M4(None, (0, 0, .01))).fins(.12, .29, 4, .018, .008, 40, 'dark').pop().pop()
both(flank)
def hoses(s):
    k.on('hose' + s)
    K = (1.36, 1.74, 2.22)                                                                              # the knuckle everything starts from
    k.at((K[0] - .30, K[1], K[2]), X).can(.17, .30, 0, 32, .02, 'gun').lathe([(.24, 0), (.24, .20), (.30, .24), (.40, .24), (.44, .20), (.44, .15), (.47, .15), (.47, .10), (.45, .07), (.45, 0)], 40, .012, 'iron').push(M4(None, (0, 0, .34))).torus(.245, .014, 40, 8, 'steel').pop().push(M4(None, (0, 0, .44))).bolts(.115, 6, .012).pop().pop()
    def coupling(a, b, r):                                                                               # sleeve, collar, spring, collar
        a, b = np.array(a), np.array(b); L = np.linalg.norm(b - a)
        k.at(a, b - a).lathe([(-.18, 0), (-.18, r * .8), (-.12, r * 1.05), (0, r * 1.05), (0, r * 1.42), (.07, r * 1.46), (.11, r * 1.15), (L - .08, r * 1.15), (L - .05, r * 1.46), (L + .05, r * 1.46), (L + .08, r * 1.1), (L + .16, r * 1.1), (L + .16, 0)], 30, .008, 'gun')
        n = 8; t = np.linspace(0, 1, n * 12 + 1); an = t * n * 2 * np.pi; k.tube(np.stack([r * 1.42 * np.cos(an), r * 1.42 * np.sin(an), .12 + t * (L - .22)], 1), .019, 7, .2, mat='iron', smooth=False)
        k.push(M4(None, (0, 0, -.06))).torus(r * 1.05, .010, 24, 6, 'steel').pop().pop()
    def ribbed(pts, r, m='black', seg=8, pitch=.078):                                                    # a corrugated hose: each rib a round shoulder, three rings to a rib, the light turning over it
        Q_ = np.array(pts, float); Q_ = np.concatenate([[2 * Q_[0] - Q_[1]], Q_, [2 * Q_[-1] - Q_[-2]]]); t = np.linspace(0, 1, 12, endpoint=False)[:, None]
        P_ = np.concatenate([.5 * (2 * Q_[i] + (Q_[i + 1] - Q_[i - 1]) * t + (2 * Q_[i - 1] - 5 * Q_[i] + 4 * Q_[i + 1] - Q_[i + 2]) * t * t + (3 * Q_[i] - Q_[i - 1] - 3 * Q_[i + 1] + Q_[i + 2]) * t ** 3) for i in range(1, len(Q_) - 2)] + [Q_[-2:-1]])
        s_ = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P_, axis=0), axis=1))]); n = int(s_[-1] / pitch); u = ((np.arange(n)[:, None] + np.array([0, .30, .70])) * pitch).ravel(); C = np.stack([np.interp(u, s_, P_[:, i]) for i in range(3)], 1)
        T_ = np.gradient(C, axis=0); T_ /= np.linalg.norm(T_, axis=1, keepdims=True); x = np.cross(T_, [.3, .2, 1.]); x /= np.linalg.norm(x, axis=1, keepdims=True); y = np.cross(T_, x); a = np.arange(seg) * 2 * np.pi / seg
        rad_ = np.cos(a)[None, :, None] * x[:, None] + np.sin(a)[None, :, None] * y[:, None]; rr = np.tile([r * .935, r, r], n)[:, None, None]; tl = np.tile([0, -.85, .85], n)[:, None, None]
        N_ = rad_ + tl * T_[:, None]; N_ /= np.linalg.norm(N_, axis=2, keepdims=True); i, j = np.meshgrid(np.arange(len(C) - 1), np.arange(seg), indexing='ij'); i, j = i.ravel(), j.ravel(); q = (j + 1) % seg
        k.add((C[:, None] + rad_ * rr).reshape(-1, 3), N_.reshape(-1, 3), np.concatenate([np.stack([i * seg + j, i * seg + q, (i + 1) * seg + q], 1), np.stack([i * seg + j, (i + 1) * seg + q, (i + 1) * seg + j], 1)]), m)
        for e, f in ((0, 1), (-1, -2)): k.at(pts[e], np.array(pts[f], float) - pts[e]).can(r * 1.18, .14, -.02, 16, .008, 'gun').pop()                                                      # a ferrule at each end
    def strap(at, d, w, h): k.at(at, d, X).box(w, h, .055, .010, 'gun').push(M4(None, (0, h / 2, 0))).bolt(.016, .02).pop().pop()   # a clamp block across the bundle
    # above: from the knuckle, over the drum, into the pod. They hang a little between their clamps
    coupling((1.42, 1.44, 2.44), (1.50, .62, 2.92), .125)
    up = [(1.48, .62, 2.92), (1.47, .20, 3.10), (1.39, -.38, 3.40), (1.31, -.97, 3.72), (1.23, -1.55, 3.88), (1.09, -2.4, 3.88)]; near = [.25, .75, 1, 1, 1, 1]
    def fan(P, dx, dz): return [(a + dx * w, b, c + dz * w) for (a, b, c), w in zip(P, near)]
    k.tube(fan(up, -.04, .17), .062, 11, .11, mat='gun'); ribbed(fan(up, .03, .045), .070); ribbed(fan(up, .06, -.095), .066); ribbed(fan(up, .02, -.225), .060); k.tube(fan(up, .09, -.165), .030, 9, .11, mat='iron'); k.tube(fan(up, -.12, .06), .050, 9, .12, mat='gun')
    strap((1.36, -.42, 3.32), (0, -1, .58), .26, .46); strap((1.24, -1.42, 3.80), (0, -1, .2), .28, .46)
    # below: one pipe and a bundle, sagging under the belly line and up into the tray
    coupling((1.42, 1.46, 1.98), (1.42, .66, 1.62), .125)
    lo = [(1.40, .66, 1.62), (1.38, .25, 1.44), (1.28, -.32, 1.18), (1.18, -.87, 1.00), (1.12, -1.42, .99), (1.14, -1.97, 1.18), (1.16, -2.5, 1.5)]; near = [.25, .8, 1, 1, 1, 1, 1]
    k.tube(fan(lo, .06, -.085), .060, 11, .10, mat='gun'); ribbed(fan(lo, .04, .045), .070); ribbed(fan(lo, -.09, -.07), .064); ribbed(fan(lo, -.06, .15), .060); k.tube(fan(lo, .09, .115), .028, 9, .11, mat='iron')
    strap((1.20, -.42, 1.13), (0, -1, -.45), .32, .36); strap((1.10, -1.55, 1.0), (0, -1, .25), .34, .34)
    for a, b, c in (((1.42, 1.98, 2.36), (1.5, 1.86, 2.50), (1.44, 1.62, 2.40)), ((1.40, 1.92, 1.92), (1.52, 1.75, 1.90), (1.42, 1.58, 2.04))): k.tube([a, b, c], .042, 12, .03, mat='iron')          # the two hooks that hold the knuckle
    k.at((1.24, -1.72, 3.92), X).can(.15, .16, -.05, 28, .02, 'gun').can(.10, .05, .10, 24, .01, 'iron').push(M4(None, (0, 0, .15))).bolts(.07, 5, .010).pop().pop()
both(hoses)
# nozzles: short barrels of concentric rings
def nozzle(s):
    k.on('noz' + s).at((NOZ[0], -4.40, NOZ[1]), (0, -1, 0)); r = NR
    k.lathe([(-.5, 0), (-.5, r * .86), (.10, r * .88), (.12, r * .97), (.30, r * .97), (.33, r * 1.02), (.56, r * 1.02), (.58, r * .95), (.64, r * .95)], 72, .010, 'gun')
    for a, b, q, m in ((.64, .72, .985, 'straw'), (.725, .80, .975, 'plum'), (.805, .88, .955, 'blue')): k.lathe([(a, r * .90), (a, r * q), (b, r * q), (b, r * .90)], 72, .008, m)                  # heat has walked up the last three bands
    k.lathe([(.88, r * .93), (.96, r * .90), (.985, r * .85), (.975, r * .79), (.90, r * .775), (.72, r * .76)], 72, .006, 'steel')
    k.lathe([(.72, r * .76), (.72, r * .66), (.84, r * .645), (.86, r * .62), (.84, r * .595), (.62, r * .56)], 72, .006, 'black').lathe([(.62, r * .56), (.62, r * .50), (.70, r * .485), (.71, r * .465), (.69, r * .45), (.40, r * .40), (.05, r * .36)], 64, .005, 'void')   # three rings, each deeper than the last
    for z, q in ((.60, .97), (.21, .975)): k.push(M4(None, (0, 0, z))).torus(r * q, .009, 64, 6, 'bronze').pop()
    k.push(M4(None, (0, 0, .862))).torus(r * .62, .008, 56, 6, 'bronze').pop().push(M4(None, (0, 0, .712))).torus(r * .467, .007, 48, 6, 'straw').pop()
    k.lathe([(.02, 0), (.03, r * .16), (.05, r * .36)], 40, 0, 'heat').lathe([(.05, r * .13), (.26, r * .15), (.40, r * .09), (.50, 0)], 28, .008, 'iron')                                    # far down: the burner, and the spike in it
    for i in range(10): k.push(turn(2, i * 36)).push(M4(None, (r * .26, 0, .20))).box(r * .24, .012, .16, .003, 'black').pop().pop()
    for i in range(24): k.push(turn(2, i * 15)).push(M4(None, (r * 1.005, 0, .445))).box(.016, .030, .18, .004, 'iron').pop().pop()
    for i in range(12): k.push(turn(2, i * 30 + 8)).push(M4(None, (r * .70, 0, .74))).box(r * .10, .010, .05, .002, 'steel').pop().pop()
    k.pop()
both(nozzle)
# the gun: one thin barrel under the nose
k.on('gun').at((0, 4.42, 1.86), Y)
k.lathe([(0, 0), (0, .13), (.10, .15), (.30, .15), (.34, .12), (.44, .12), (.46, .135), (.74, .135), (.78, .10), (.86, .10), (.88, .075), (1.24, .070), (1.26, .088), (1.38, .088), (1.40, .044), (1.92, .038), (1.92, .020), (1.84, .016)], 36, .008, 'gun')
k.push(M4(None, (0, 0, .48))).fins(.132, .150, 6, .040, .02, 36, 'iron').pop().push(M4(None, (0, 0, .90))).fins(.07, .086, 5, .034, .014, 28, 'dark').pop().push(M4(None, (0, 0, 1.32))).torus(.086, .008, 28, 6, 'steel').pop().tube([(0, .15, .1), (0, .17, .5), (0, .11, .9)], .022, 8, .06, mat='black').pop()
for s in (-1, 1): k.on('chassis').at((s * .16, 4.86, 2.06), (s * .15, 1, -.05)).pipe(.078, .016, .06, -.03, 28, .006, 'gun').can(.060, .02, -.01, 24, .005, 'lamp').pop()
# ── the cockpit: a dark tub, a tall seat, somebody in it, a black console between the knees
add_sdf(k, 'cockpit', 'pad', lambda p: I(I(can(p) + .05, -(can(p) + .13), .01), .02 - brow(p), .01), (-1.6, .2, 1.8), (1.6, 5.6, 5.4), .03, 2600)
k.on('cockpit').at((0, 3.1, 2.42)).box(1.7, 2.6, .10, .03, 'dark').pop()
def con(p):
    x = ab(p[0]); d = U(egg(p, (0, 4.12, 2.78), (.62, .60, .72), (.62, .52, .52), 2.6), capsule((x, p[1], p[2]), (.36, 3.9, 2.9), (.80, 2.9, 2.86), .24, .20), .12)
    return U(d, box(p, (0, 3.92, 3.30), (.34, .20, .20), .08), .05)
add_sdf(k, 'cockpit', 'pad', con, (-1.2, 2.4, 1.9), (1.2, 4.9, 3.7), .025, 2600)
k.on('cockpit').at((0, 3.74, 3.50), (0, -.5, 1), X).box(.50, .26, .05, .015, 'gun').box(.42, .19, .010, .003, 'visor', (0, 0, .028))                                       # a dark screen with a few lit lines
for i, w in enumerate((.10, .24, .16, .30, .12)): k.box(w, .008, .004, .001, 'strip', (-.18 + w / 2, .07 - .034 * i, .034))
k.pop()
for s in (-1, 1): k.at((s * .20, 3.98, 3.60), (0, .3, 1)).can(.09, .10, -.03, 28, .014, 'gun').can(.06, .02, .07, 24, .004, 'iron').pop(); k.at((s * .74, 3.05, 3.09), (0, 0, 1)).box(.22, .60, .03, .01, 'dark').box(.014, .40, .012, .003, 'strip', (0, 0, .018)).pop()
def seat(p):
    q = rot(p, 20, (0, 2.3, 3.2)); x = ab(q[0]); q = (x, q[1], q[2])
    d = U(box(q, (0, 1.98, 3.78), (.40, .13, .86), .12), box(q, (.40, 2.12, 3.62), (.10, .22, .62), .09), .04)
    return U(U(d, box(q, (0, 2.02, 4.84), (.28, .13, .24), .11), .05), box(p, (0, 2.72, 3.00), (.44, .52, .14), .10), .06)
for s in (-1, 1):                                                                                        # what crowds the top of the console, and the two sticks
    k.on('cockpit').at((s * .30, 4.02, 3.46), (s * .5, -.3, 1)).can(.075, .22, -.06, 20, .010, 'gun').can(.095, .05, .10, 20, .010, 'black').torus(.075, .010, 20, 6, 'bronze').pop()
    k.tube([(s * .42, 3.86, 3.02), (s * .43, 3.74, 3.26), (s * .40, 3.62, 3.44)], .030, 9, .06, mat='gun').at((s * .40, 3.61, 3.46), (0, -.4, 1)).can(.042, .20, -.07, 14, .012, 'black').can(.02, .02, .13, 10, .004, 'amber').pop()
    k.tube([(s * .16, 4.24, 3.40), (s * .34, 4.36, 3.30), (s * .46, 4.20, 3.02)], .024, 8, .06, mat='gun').tube([(s * .10, 4.12, 3.50), (s * .06, 3.86, 3.66), (s * .20, 3.74, 3.50)], .016, 7, .06, mat='black')
k.at((0, 4.00, 3.60), (0, -.35, 1), X).box(.30, .22, .20, .03, 'gun').box(.20, .10, .26, .02, 'dark').pop().at((0, 3.90, 3.78), (0, -1, .15)).can(.075, .10, -.04, 24, .010, 'gun').can(.055, .01, .055, 20, .002, 'visor').pop()
k.at((0, 3.72, 3.34), (0, -1, .5), X)
for i in range(8): k.box(.05, .03, .02, .004, ('gun', 'amber', 'dark', 'iron')[i % 4], (-.21 + .06 * i, 0, .012))
k.pop()
add_sdf(k, 'seat', 'leather', seat, (-.7, 1.0, 2.6), (.7, 3.5, 5.6), .022, 3400)
k.on('seat')
for i in range(6): q_ = rad(20); z_ = -.30 + .22 * i; k.at((0, 2.14 + (.42 + z_) * -.34 + .02, 3.36 + z_ * .94 + .02), (0, .36, .94), X).box(.60, .035, .10, .012, 'pad').pop()          # quilting
def human(p):                                                                                          # drawn large: from outside only the outline is read, and the glass is a big one
    q = (ab(p[0]), p[1], p[2]); d = smin(capsule(q, (0, 2.70, 3.28), (0, 2.42, 3.86), .25, .30), capsule(q, (.06, 2.44, 3.96), (.32, 2.48, 4.10), .19, .15), .12)
    d = smin(d, capsule(q, (.34, 2.48, 4.08), (.52, 2.78, 3.62), .125, .10), .08); d = smin(d, capsule(q, (.52, 2.78, 3.62), (.40, 3.60, 3.42), .095, .075), .05); d = smin(d, capsule(q, (.18, 2.8, 3.16), (.26, 3.62, 3.16), .17, .14), .08)
    return smin(d, capsule(q, (0, 2.44, 4.1), (0, 2.54, 4.36), .115, .11), .08)
add_sdf(k, 'pilot', 'suit', human, (-.8, 1.9, 2.8), (.8, 4.0, 4.6), .022, 4000)
def surf(x, z):                                                                                         # the front of him at (x, z)
    y = np.linspace(3.4, 2.2, 160).astype(np.float32); f = human((np.full(160, x, np.float32), y, np.full(160, z, np.float32))); return float(y[np.argmax(f < 0)])
for s in (-1, 1):
    k.on('pilot').tube([(s * x_, surf(s * x_, z_) + .012, z_) for x_, z_ in ((.17, 4.10), (.16, 3.98), (.14, 3.84), (.11, 3.70), (.06, 3.58), (.02, 3.50))], .024, 6, .1, mat='strap')                       # harness: two straps to one buckle
    k.tube([(s * x_, surf(s * x_, z_) + .010, z_) for x_, z_ in ((.03, 3.48), (.12, 3.42), (.20, 3.36))], .022, 6, .1, mat='strap')
    k.at((s * .405, 3.62, 3.43), (0, .25, 1)).can(.066, .13, -.075, 14, .030, 'glove').pop().at((s * .43, 3.44, 3.45), (-s * .12, 1, 0)).torus(.088, .016, 18, 6, 'pad').pop()                                    # gloved hands on the sticks
    k.at((s * .41, 2.50, 4.13), (s * .8, .1, 1)).lathe([(-.05, .15), (.01, .13), (.045, .07), (.05, 0)], 20, .01, 'pad').pop()
k.at((0, surf(0, 3.50) + .02, 3.50), Y).can(.055, .03, -.01, 16, .008, 'steel').pop().at((0, 2.50, 4.27), (0, .22, 1)).torus(.155, .034, 28, 8, 'pad').torus(.150, .012, 28, 6, 'steel').pop()
HD = (0, 2.60, 4.58)
add_sdf(k, 'pilot', 'skin', lambda p: smin(egg(p, HD, (.175, .19, .25), (.175, .205, .24), 2.2), egg(p, (0, 2.80, 4.545), (.028, .06, .05), (.028, .045, .06), 2), .05), (-.3, 2.3, 4.2), (.3, 2.95, 4.9), .012, 1500)
add_sdf(k, 'pilot', 'helmet', lambda p: U(I(egg(p, HD, (.245, .275, .285), (.245, .255, .36), 2.3), mx(p[1] - 2.68 - .10 * np.clip((p[2] - 4.60) / .12, 0, 1), 4.27 - p[2]), .02), egg((ab(p[0]), p[1], p[2]), (.232, 2.60, 4.54), (.060, .095, .115), (.055, .085, .10), 2.4), .02), (-.35, 2.2, 4.2), (.35, 2.95, 4.95), .012, 2600)
gog = lambda p: egg(p, (0, 2.60, 4.63), (.232, .262, .30), (.232, .252, .30), 2.3)
add_sdf(k, 'pilot', 'visor', lambda p: I(I(gog(p), -(gog(p) + .035), .008), mx(np.abs(p[2] - 4.715) - .062, 2.70 - p[1]), .014), (-.3, 2.5, 4.6), (.3, 2.95, 4.9), .010, 900)                                          # goggles pushed up on the brow
k.on('pilot').tube([(math.sin(a) * .247, 2.60 + math.cos(a) * .262, 4.735 - .02 * (1 - math.cos(a))) for a in np.linspace(-3.14, 3.14, 28)], .011, 6, .2, mat='pad', smooth=False)
k.tube([(-.25, 2.66, 4.50), (-.22, 2.80, 4.42), (-.07, 2.86, 4.43)], .010, 6, .05, mat='steel').tube([(.21, 2.66, 4.46), (.15, 2.72, 4.36), (0, 2.75, 4.33), (-.15, 2.72, 4.36), (-.21, 2.66, 4.46)], .016, 6, .08, mat='pad')   # microphone, chin strap
def ear(s): k.on('pilot').at((.282, 2.60, 4.54), X).pipe(.080, .024, .042, 0, 24, .008, 'gun').can(.046, .030, .01, 18, .006, 'dark').pop()
both(ear)

# ══ THE SKIN ═════════════════════════════════════════════════════════════════
ENAMEL = np.array([.375, .408, .434], np.float32); INK = np.array([.012, .014, .018], np.float32); CREAM = np.array([.560, .490, .410], np.float32)
class Path:                                                                                              # a smooth line through points, side view: distance to it
    def __init__(self, pts):
        P_ = np.array(pts, float); Q_ = np.concatenate([[2 * P_[0] - P_[1]], P_, [2 * P_[-1] - P_[-2]]]); t = np.linspace(0, 1, 10, endpoint=False)[:, None]
        self.P = np.concatenate([.5 * (2 * Q_[i] + (Q_[i + 1] - Q_[i - 1]) * t + (2 * Q_[i - 1] - 5 * Q_[i] + 4 * Q_[i + 1] - Q_[i + 2]) * t * t + (3 * Q_[i] - Q_[i - 1] - 3 * Q_[i + 1] + Q_[i + 2]) * t ** 3) for i in range(1, len(Q_) - 2)] + [P_[-1:]]).astype(np.float32)
    def __call__(self, u, v):
        d = np.full(u.shape, 1e9, np.float32)
        for a, b in zip(self.P[:-1], self.P[1:]): e = b - a; t = np.clip(((u - a[0]) * e[0] + (v - a[1]) * e[1]) / (e @ e), 0, 1); d = np.minimum(d, (u - a[0] - e[0] * t) ** 2 + (v - a[1] - e[1] * t) ** 2)
        return np.sqrt(d)
PIN = Path([(-.02, 5.6), (-.02, 5.2), (.0, 4.85), (.14, 4.48), (.64, 4.10), (1.50, 3.62), (2.38, 3.12), (2.98, 2.70), (3.28, 2.44)])
CRM = Path([(-3.0, 4.36), (-2.0, 4.35), (-1.2, 4.28), (-.4, 4.10), (.3, 3.82), (1.05, 3.44), (2.1, 2.92), (2.8, 2.46), (3.22, 2.06)])
RND = lambda *a: a[0] if len(a) == 1 else I(a[0], RND(*a[1:]), .10)                                     # an inner line turns its corners
INSET = dict(doorA=lambda p: RND(PF(p) + .27, .07 - DK(p), .07 - PV(p), .07 - PH(p)), doorB=lambda p: RND(PE(p) + .16, .07 - DK(p), PV(p) + .07, .07 - PH(p)), doorC=lambda p: RND(PF(p) + .27, .42 - p[0], .07 - PV(p), PH(p) + .07), doorD=lambda p: RND(PE(p) + .16, .42 - p[0], PV(p) + .07, PH(p) + .07))
YZ = lambda o: (lambda p: o(p[1], p[2])); XY = lambda o: (lambda p: o(ab(p[0]), p[1]))
LENS = dict(deck=XY(Outline([(.30, -4.00, .08), (.58, -4.04, .12), (.68, -4.50, .3), (.62, -4.94, .08), (.40, -4.80, .3)])), tray=YZ(Outline([(-3.10, 1.12, .04), (-3.26, 1.27, .06), (-3.95, 1.31, .4), (-4.42, 1.24, .04), (-3.95, 1.05, .5)])))   # two long cream lenses
CUTS = dict(prow=[YZ(Path([(3.30, 2.55), (3.62, 2.15), (3.55, 1.75), (3.15, 1.30), (2.9, 1.0)])), YZ(Path([(.80, 3.44), (1.15, 3.32), (2.1, 2.88), (2.8, 2.46), (3.36, 1.98)]))], hump=[YZ(Outline([(-1.24, 4.56, .06), (-1.96, 4.54, .06), (-1.92, 4.96, .06), (-1.28, 4.98, .06)]))],
            inner=[YZ(Path([(-.28, 3.3), (-.36, 2.35), (-.10, 1.2)])), YZ(Path([(1.2, 2.16), (.2, 2.30), (-1.4, 2.42), (-3, 2.50)])), YZ(Path([(-1.10, 2.40), (-1.36, 1.5)]))], tray=[YZ(Path([(-2.92, 1.8), (-3.02, 1.25), (-2.9, .6)]))], **{d: [INSET[d]] for d in INSET})
SLOTS = [(.03, .28, -3.02 - .23 * i, -3.18 - .23 * i) for i in range(4)] + [(.42, .60, -3.05, -3.14), (.42, .60, -3.22, -3.31)]                 # vents in the deck: x0, x1, y1, y0
BOLTS = dict(hump=[(-1.29, 4.60), (-1.90, 4.59), (-1.87, 4.91), (-1.33, 4.93)], spine=[(.66, 3.52), (.62, 3.9), (-.92, 3.98), (-.94, 4.55)], prow=[(.92, 3.32), (.94, 1.5), (.98, 1.2), (3.42, 2.42), (2.98, 1.12)], belly=[(.52, 1.30), (.48, 1.08)],
             doorA=[(-2.27, 3.30), (-3.36, 3.02), (-3.62, 3.62), (-2.45, 3.92)], doorB=[(-3.62, 2.86), (-3.88, 3.40), (-4.86, 2.36), (-4.80, 2.66)], doorC=[(-2.28, 2.98), (-3.32, 2.64), (-3.18, 1.62), (-2.34, 1.80)], doorD=[(-3.54, 2.52), (-4.84, 2.05), (-3.44, 1.60), (-4.7, 1.72)],
             inner=[(-.45, 2.38), (-1.02, 2.46), (-.48, 1.8), (-1.18, 2.30)], tray=[(-2.72, 1.44), (-2.86, 1.40), (-3.10, 1.46), (-4.3, 1.45)], deck=[(.88, -2.6), (.88, -3.3), (.90, -4.2), (.90, -4.9), (.34, -2.6), (.34, -5.2), (.08, -5.2)])
RED = np.array([.560, .050, .038], np.float32)
def marks(kd, y, z, x, nx, nz):
    """stencils in the notation, small and few: ink, red (coverage)"""
    ink, red = np.zeros(len(y), np.float32), np.zeros(len(y), np.float32); fl = np.abs(nx) > .3
    def tx(lay, u, v, g, h, m=fl, **q): np.maximum(lay, text(u, v, g, h, **q) * m, out=lay)
    def bars(lay, u, v, w, h, pitch, m=fl): np.maximum(lay, ((u > 0) & (u < w) & (v > 0) & (v < h) & (np.mod(u / pitch, 1) < .62)) * m * 1., out=lay)
    slope = lambda y0, z0, a: ((y0 - y) * math.cos(rad(a)) + (z - z0) * math.sin(rad(a)), (z - z0) * math.cos(rad(a)) - (y0 - y) * math.sin(rad(a)))          # a line of text that climbs towards the tail
    if kd == 'prow':
        tx(ink, 3.42 - y, z - 2.02, [6, 12], .185, w=.62); tx(ink, 3.42 - y, z - 1.78, [14, 6], .185, w=.62); tx(red, 3.42 - y, z - 2.27, [7, 12, 9, 7], .055, w=.6); bars(red, 3.42 - y, z - 2.35, .22, .022, .3)
        for i in range(6): tx(ink, 3.00 - y, z - 2.16 + i * .062, [(i * 5 + j * 3) % 16 for j in range(7 - i % 3)], .030)
        u, v = slope(2.05, 2.62, 26); tx(ink, u, v, [6, 0, 12, 7, -1, 13, 10, 6, 0, 1, 7], .062, w=.55); tx(ink, u, v + .055, [3, 7, 9, 0, -1, 14, 8, 1, 12, 5, -1, 2, 6, 10, 15, 3, 8, 0, 4], .030)
        u, v = slope(2.62, 2.79, 27); bars(ink, u, v, .30, .055, .043); u, v = slope(1.62, 3.33, 25); tx(ink, u, v, [6, 7, 12, 0, -1, 10, 6], .062, w=.6)
    if kd == 'hump': o = np.hypot(y + 1.66, z - 4.74); np.maximum(red, ss(.012, .006, np.abs(o - .072)) * fl, out=red); tx(red, -1.70 - y + .055, z - 4.715, [4], .05, w=.5); bars(red, -1.52 - y, z - 4.84, .17, .055, .028)
    if kd == 'doorA': tx(ink, -2.45 - y, z - 3.42, [11, -1, 5], .050, w=.55); bars(red, -2.42 - y, z - 4.0, .05, .06, .06)
    if kd == 'doorC': tx(ink, -1.95 - y, z - 2.50, [6, 0, 12, 5, 7], .032)
    if kd == 'doorD': bars(red, -3.42 - y, z - 1.62, .24, .016, .4); [bars(red, -3.42 - y, z - 1.655 - i * .026 + .10, .24 - .03 * i, .015, .4) for i in range(3)]
    if kd == 'deck': m = nz > .2; bars(red, -4.42 - y, x - .12, .20, .15, .030, m); tx(ink, -4.05 - y, x - .10, [5, 13], .09, m)
    if kd == 'inner': tx(ink, -.52 - y, z - 2.44, [6, 12], .07, w=.5); tx(red, .02 - y, z - 2.12, [0, 7], .035)
    if kd == 'tray': tx(red, -2.62 - y, z - 1.26, [4], .07, w=.4); tx(ink, -2.55 - y, z - 1.15, [7, 0, 12, 3, 9], .030)
    return ink, red
def paint1(T):
    x, y, z, nx, ny, nz, ao, kind, inner_ = [T[q] for q in ('x', 'y', 'z', 'nx', 'ny', 'nz', 'ao', 'kind', 'inner')]; n = len(x); on = lambda *q: np.isin(kind, q); p = (x, y, z)
    n1, n2 = fbm(x, y, z, 1.1, 4), fbm(x, y, z, 9., 3); enamel = ~on('frame'); H = np.zeros(n, np.float32)
    base = np.tile(ENAMEL, (n, 1)) * (.97 + .06 * n1)[:, None]; rough = .105 + .03 * n2; metal = np.zeros(n, np.float32)
    def line(d, w, mask, col, a=1.):
        nonlocal base; k_ = ss(w + .003, w - .003, np.abs(d)) * mask * a; base = mix(base, col, k_)
    out = ~inner_ & (T['conv'] < .5)
    up = on('prow', 'spine') & ~inner_ & (T['conv'] < .4)
    line(PIN(y, z), .034, up, INK); line(CRM(y, z), .040, on('prow', 'spine', 'hump') & ~inner_ & (T['conv'] < .4), CREAM, .85)
    # panel lines, lenses, vents, stencils
    cut = np.full(n, 1., np.float32); ink, red, lens, slot = [np.zeros(n, np.float32) for _ in range(4)]; skin_ = ~inner_ & (T['conv'] < .5)
    for d_ in set(kind.tolist()):
        i = np.where((kind == d_) & skin_)[0]
        if not len(i): continue
        q = (x[i], y[i], z[i])
        for f in CUTS.get(d_, []): cut[i] = np.minimum(cut[i], np.abs(f(q)))
        if d_ in LENS: f = LENS[d_](q); lens[i] = ss(.003, -.003, f); cut[i] = np.minimum(cut[i], np.abs(f - .010))
        if d_ == 'deck':
            slot[i] = ss(-.10, -.20, pod0(q)) * ss(-4.30, -4.05, y[i])                                                 # the hole each channel starts in
            for x0, x1, y1, y0 in SLOTS: slot[i] = np.maximum(slot[i], ss(.006, -.002, np.maximum(np.abs(x[i] - (x0 + x1) / 2) - (x1 - x0) / 2, np.abs(y[i] - (y0 + y1) / 2) - (y1 - y0) / 2)))
        ink[i], red[i] = marks(d_, y[i], z[i], x[i], nx[i], nz[i])
    base = mix(base, INK, ink * .88); base = mix(base, RED, red * .9); base = mix(base, np.array([.560, .500, .400], np.float32), lens); rough = rough + (.22 - rough) * lens
    groove = ss(.0095, .0050, cut); H = H - ss(.0130, .0030, cut) * .008 - slot * .012
    for d_, pts in BOLTS.items():
        i = np.where((kind == d_) & skin_)[0]
        for a, b in pts:                                                                                 # a flush screw: a ring cut round it, a dome, a slot across
            u, v = (x[i], y[i]) if d_ == 'deck' else (y[i], z[i]); o = np.hypot(u - a, v - b); j = i[o < .03]; o = o[o < .03]
            if len(j): c_ = ss(.0045, .0015, np.abs(o - .0165)); H[j] = H[j] - c_ * .004 + ss(.014, .004, o) * .0022; base[j] = mix(base[j], INK, c_ * .8); base[j] = mix(base[j], ENAMEL * .55, ss(.014, .011, o) * .5)
    base = np.where(on('inner')[:, None], base * .62, base); base = mix(base, np.array([.022, .024, .027], np.float32), on('inner') * ss(-.35, .30, y + .35 * (z - 2.2)) * .95)                          # the second skin runs back into the dark
    base = mix(base, INK, np.maximum(groove * .9, slot)); rough = np.maximum(rough, np.maximum(groove * .8, slot * .6))
    base = mix(base, np.array([.030, .031, .033], np.float32), on('frame') * 1.); rough = np.where(on('frame'), .38 + .12 * n2, rough)
    base = mix(base, np.array([.030, .032, .034], np.float32), inner_ * 1.); rough = np.where(inner_, .6, rough)
    occ = np.clip(1 - ao, 0, 1); base = mix(base, np.array([.10, .09, .08], np.float32), ss(.35, .95, occ) * .35 * enamel)
    return np.clip(base, .004, .9), np.clip(rough, .07, .95), metal, H, np.clip(ao, 0, 1)

# ══ HOW IT MOVES, COMES TOGETHER AND COMES APART ════════════════════════════
def pair(n, d, r, g, w, dw=.05):                                                                        # d, r, g in the game's axes (x right, y up, z back), right side
    return {n + 'R': dict(d=d, r=r, g=g, w=w), n + 'L': dict(d=[-d[0], d[1], d[2]], r=[r[0], -r[1], -r[2]], g=[-g[0], g[1], g[2]], w=round(w + dw, 3))}
gp = lambda x, y, z: c3((x, y, z))
DOORS = ['door' + a + s for a in 'ABCD' for s in 'RL']
SPEC = dict(
    mid=gp(0, -.6, 2.6), main='chassis', heavy=dict(chassis=9, cockpit=5, nozR=3, nozL=3, spine=2.2, prowR=1.8, prowL=1.8, tray=1.6, deck=1.2),
    hold=dict(seat='cockpit', pilot='cockpit', canopy='frame', hoseR='chassis', gun='chassis', inner='chassis'),
    home={'chassis': 0, 'inner': .10, 'cockpit': .14, 'nozR': .18, 'nozL': .22, 'seat': .24, 'pilot': .24, 'hoseR': .28, 'hoseL': .31, 'gun': .36, 'tray': .38, 'belly': .42, **{n: .46 + .02 * i for i, n in enumerate(DOORS)}, 'prowR': .56, 'prowL': .58, 'spine': .60, 'hump': .63, 'deck': .65, 'frame': .68, 'canopy': .70},
    lose=[[.42, 'doorDR'], [.56, 'doorAL'], [.80, 'hump'], [.93, 'doorBR']],
    dart={**pair('doorA', [.13, .06, -.02], [0, -.05, -.05], gp(1.2, -1.9, 3.6), .0), **pair('doorB', [.12, .05, .13], [0, .04, -.04], gp(1.2, -3.6, 3.2), .14), **pair('doorC', [.12, -.05, -.02], [0, -.05, .05], gp(1.2, -1.9, 2.0), .08), **pair('doorD', [.11, -.05, .13], [0, .04, .04], gp(1.2, -3.6, 1.9), .22),
          'deck': dict(d=[0, .11, .08], w=.10), 'tray': dict(d=[0, -.09, .12], w=.16), 'hump': dict(d=[0, .05, -.05], w=.02), **pair('noz', [.05, 0, .36], [0, 0, 0], gp(.53, -4.6, 2.06), .40, .08), 'gun': dict(d=[0, 0, -.22], w=.3)},
    drives=[dict(at=gp(.53, -5.05, 2.06), on='nozR', R=.33, L=4.4), dict(at=gp(-.53, -5.05, 2.06), on='nozL', R=.33, L=4.4, sick=True)], torch=gp(0, -7.6, 2.1),
    guns=['gun', 'gun'], hinge=dict(parts=['canopy'], a=.72), pilot='pilot',
    cab=dict(at=gp(0, 3.5, 4.3), z=[-.2, -.8], c=[1, .86, .66]),
# ponytail: glass.at sits under the canopy so GLASS_FRAG lays almost no dust on it; it also aims the shard burst. A dust amount in the spec would be the clean way
    glass=dict(at=gp(0, 3.0, 1.4), hit=gp(.7, 4.4, 4.5), body=[.045, .018, .012], glow=[.60, .36, .20], crack=[.40, .35, .30], a=[.05, .28], through=[.92, .715, .625]),
    scorch=[[*gp(-1.9, -2.6, 2.4), 2.0], [*gp(1.4, 2.4, 2.4), 1.8], [*gp(.6, -3.2, 4.2), 1.6], [*gp(-1.0, 3.2, 1.6), 1.5], [*gp(1.8, -2.2, 2.0), 1.4]], thin=['frame'])
build('nave1', P, glass, k.arrays(), paint1, SPEC, dict(seat=c3((0, 2.9, 3.7)), keel=c3((0, -.6, .82)), lamp=dict(o=c3((0, 4.95, 2.05)), n=[0, -.08, -.997]), muzzle=[c3((0, 6.36, 1.86))] * 2), pivot=dict(canopy=(0, .62, 5.1)))
