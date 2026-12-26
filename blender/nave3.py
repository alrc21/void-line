# VOID: L.I.N.E — nave3, grown rather than built: bone shells laid over one another round a red light. Run: /Applications/Blender.app/Contents/MacOS/Blender -b -P blender/nave3.py   (RES=1024 AO=12 for a quick one, ONLY=part,part rebuilds those shells, ONLY=none none)
# Metres. x right, +y nose, z up, z = 0 the ground under it at rest. Drawn for x ≥ 0; hull.py mirrors it.
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
bpy.ops.wm.read_factory_settings(use_empty=True)
import kit
from kit import *
from hull import *
from paint import fbm, vn, ss, mix, text
kit.LOD = .62
ab = lambda x: np.sqrt(x * x + 1e-5)     # |x| without the crease
class Curve:
    """z = f(y), side view: signed distance, > 0 above"""
    def __init__(s, pts): s.f = spline(*zip(*pts)); s.lo, s.hi = min(p[0] for p in pts), max(p[0] for p in pts)
    def z(s, y): return s.f(np.clip(y, s.lo, s.hi))
    def __call__(s, y, z): k = (s.z(y + .02) - s.z(y - .02)) / .04; return (z - s.z(y)) / np.sqrt(1 + k * k)
    def pts(s, n=60, dz=0): y = np.linspace(s.lo, s.hi, n); return np.stack([y, s.z(y) + dz], 1)

# ══ THE LINES OF THE DRAWING (y, z), side view ═══════════════════════════════
CAP = Curve([(5.40, 1.86), (4.58, 2.50), (3.75, 3.17), (2.92, 3.82), (2.08, 4.36), (1.25, 4.80), (.42, 5.08), (-.42, 5.22), (-1.25, 5.27), (-2.4, 5.24), (-3.3, 5.12), (-4.6, 4.86)])       # where the carapace ends
BAND = Curve([(5.25, 1.62), (4.58, 2.02), (3.75, 2.56), (2.92, 3.12), (2.08, 3.61), (1.25, 4.04), (.42, 4.33), (-.42, 4.50), (-1.25, 4.60), (-2.0, 4.70), (-2.6, 4.86), (-3.3, 5.12)])      # where the fluted one under it ends
NEON = Curve([(3.60, 2.42), (2.92, 2.93), (2.08, 3.43), (1.25, 3.79), (.42, 4.00), (-.42, 4.10), (-1.25, 4.13), (-2.0, 4.12), (-2.75, 4.06)])                                           # the light
WTOP = Curve([(4.5, 1.62), (4.0, 2.00), (3.6, 2.33), (2.92, 2.84), (2.08, 3.33), (1.25, 3.69), (.42, 3.90), (-.42, 4.00), (-1.25, 4.03), (-2.0, 4.02), (-3.0, 3.94)])
RIDGE = Curve([(4.5, 1.70), (3.33, 2.34), (2.08, 2.80), (1.25, 2.98), (.2, 3.08), (-1.0, 3.02), (-2.2, 2.82), (-3.2, 2.58), (-4.3, 2.34), (-5.5, 2.1)])                                  # wall | belly
NOTCH = Outline([(-2.98, 4.7), (-2.80, 4.02, .10), (-2.10, 3.62, .55), (-2.52, 2.98, .9), (-4.10, 2.50, 1.5), (-5.6, 1.95), (-7, 2.6), (-7, 4.7)])                                       # the bite behind the wall
LIP = Outline([(3.9, 2.40), (2.92, 3.00, 2), (2.08, 3.50, 3), (1.25, 3.86, 4), (.42, 4.07, 6), (-1.25, 4.20, 6), (-2.7, 4.14, 3), (-3.5, 4.32, 2), (-4.35, 4.70, .02), (-3.62, 5.00, .30), (-3.12, 4.66, .25), (-2.2, 4.47, 2), (-.6, 4.40, 3), (.6, 4.27, 4), (1.6, 3.96, 4), (2.9, 3.26, 4), (3.9, 2.60)])   # the thin third one, a blade curling up behind

# ══ MASTER SURFACES ══════════════════════════════════════════════════════════
def loft(st, n=2.3):
    """hull.py's, with top and bottom blended at the widest point: these shells are offsets of one another, and its scale jumps there"""
    st = np.array(st, float); zt, zb, zw, w = [spline(st[:, 0], st[:, i]) for i in (1, 2, 3, 4)]
    def f(p):
        y = np.asarray(p[1], float); a, b, c, d = zt(y), zb(y), zw(y), np.maximum(w(y), .02); v = p[2] - c; q = .5 + .5 * np.tanh(v / (.22 * (a - b) + .01)); h = np.maximum((a - c) * q + (c - b) * (1 - q), .02)
        return (((np.abs(p[0]) / d) ** n + (np.abs(v) / h) ** n + 1e-9) ** (1 / n) - 1) * np.minimum(d, h)
    return norm(f)
def ends(f, a, b): return lambda p: I(f(p), mx(a - p[1], p[1] - b), .06)                                  # a loft runs on for ever past its last station
husk = ends(loft([(5.50, 1.90, 1.55, 1.72, .08), (5.2, 2.34, 1.48, 1.86, .34), (4.58, 3.14, 1.62, 2.30, .74), (3.75, 4.00, 1.95, 2.90, 1.08), (2.92, 4.67, 2.35, 3.46, 1.33), (2.08, 5.17, 2.75, 3.92, 1.50), (1.25, 5.55, 3.05, 4.26, 1.60), (.42, 5.83, 3.25, 4.48, 1.65), (-.42, 6.00, 3.35, 4.60, 1.65), (-1.33, 6.07, 3.42, 4.66, 1.61), (-2.25, 6.02, 3.46, 4.66, 1.53), (-3.2, 5.82, 3.50, 4.62, 1.40), (-4.2, 5.52, 3.6, 4.58, 1.24), (-5.0, 5.2, 3.7, 4.5, 1.08)], 2.15), -9, 5.46)
def flute(p):                                                                                          # the band is folded: three lamellae that start under the carapace and run out at both ends
    a, b = CAP.z(p[1]), BAND.z(p[1]); u = np.clip((a - p[2]) / np.maximum(a - b, .05), -.5, 1.3); w = np.clip((a - b) / .5, 0, 1)
    def fold(c, s, k): return s * (1 / (1 + np.exp(-(u - c) / k)))
    return w * (fold(.14, .165, .038) + fold(.30, .080, .017) + fold(.56, .100, .020) - .12 * np.clip(u, 0, 1))
def band_m(p): return husk(p) + .315 - flute(p)
def lip_m(p): return husk(p) + .285 - .30 * ss(-2.0, -3.7, p[1])                                      # it slips out from under the band and stands clear of the engine
seed = ends(loft([(4.52, 1.70, 1.56, 1.63, .05), (4.25, 1.90, 1.46, 1.67, .20), (3.7, 2.20, 1.42, 1.80, .33), (3.0, 2.52, 1.47, 1.98, .44), (2.08, 2.84, 1.55, 2.18, .55), (1.25, 3.03, 1.48, 2.26, .66), (.42, 3.13, 1.18, 2.20, .77), (-.42, 3.14, .86, 2.08, .86), (-1.25, 3.05, .73, 2.0, .89), (-2.1, 2.88, .78, 1.95, .84), (-2.92, 2.67, .95, 1.90, .72), (-3.8, 2.40, 1.20, 1.87, .53), (-4.6, 2.16, 1.44, 1.84, .34), (-5.2, 1.98, 1.63, 1.82, .17), (-5.5, 1.89, 1.73, 1.81, .07)], 2.1), -5.45, 4.5)
def pod0(p): return seed((p[0] - np.interp(p[1], [-5.6, -3.8, -1.2, 1.2, 3.3, 4.6], [1.22, 1.24, 1.18, 1.06, .88, .74]), p[1], p[2]))      # the lower one: a seed, set off to the side
neck = loft([(4.3, 2.10, 1.3, 1.65, .30), (3.6, 2.9, 1.45, 2.1, .56), (2.9, 3.6, 1.55, 2.7, .76), (2.08, 4.2, 1.65, 3.2, .88), (1.25, 4.6, 1.75, 3.6, .96), (.42, 4.85, 1.8, 3.8, 1.02), (-1.25, 5.0, 1.8, 3.9, 1.04), (-2.4, 5.0, 1.9, 3.9, 1.02), (-3.0, 4.4, 1.9, 3.1, .80), (-3.6, 2.9, 1.7, 2.2, .32), (-4.2, 2.1, 1.6, 1.8, .05)], 2.6)
def saddle(p): return smin(neck(p), pod0(p), .95)                                                       # and the hollow flank that climbs from it to the light
def pod_m(p): return saddle(p) + .075
jaw_m = ends(loft([(4.55, .84, .74, .79, .04), (4.2, 1.10, .72, .92, .19), (3.4, 1.52, .92, 1.28, .46), (2.5, 1.70, 1.16, 1.46, .55), (1.6, 1.85, 1.34, 1.6, .50), (.8, 1.9, 1.48, 1.7, .36), (.2, 1.9, 1.62, 1.75, .10)], 2.2), .25, 4.5)

# ══ CUTS ═════════════════════════════════════════════════════════════════════
wob = lambda p, a=.045, s=.9: a * (fbm(p[0], p[1], p[2], s, 2) - .5) * 2                                  # nothing grown has a ruled edge
cap = lambda p: CAP(p[1], p[2])
seamA = lambda p: p[1] - 2.55 - .42 * np.clip((p[2] - 4.0) / 1.0, -1, 1.2) - .10 * ab(p[0])               # carapace: nose | middle
seamB = lambda p: p[1] - .10 - .30 * np.clip((p[2] - 5.1) / .8, -1, 1.2) + .16 * ab(p[0])                  # middle | back
def back(p):                                                                                             # the slot the engine comes out of, between two long points: > 0 outside it
    y = -p[1]; h = 1.16 * np.sqrt(np.clip((y - 2.55) / 1.95, 0, 9)); return np.where(y > 2.55, (ab(p[0]) - h) * .8, np.hypot(ab(p[0]), 2.55 - y))
def plate(p, m, open_, seams, t, ro=.05, rs=.016, gap=.007):
    """a shell: rolled over where it ends in the open (ro), tight where it meets its neighbour (rs)"""
    return I(I(I(m, open_, ro), seams + gap, rs), -(m + t), .014)
P, CUT = {}, {}; NOSEAM = lambda p: np.full_like(p[0], -9.)
def shell(n, m, open_, seams, lo, hi, tris, t, ro=.05, **k): P[n] = dict(f=lambda p: plate(p, m(p), open_(p), seams(p), t, ro), lo=lo, hi=hi, tris=int(tris * .88), m=m, t=t, **k); CUT[n] = open_
TC = .125
shell('capF', husk, lambda p: -cap(p) + wob(p), lambda p: -seamA(p), (-.05, 1.8, 1.7), (1.8, 5.6, 5.4), 6200, TC, .055)
shell('capM', husk, lambda p: -cap(p) + wob(p), lambda p: mx(seamA(p), -seamB(p)), (-.05, -.5, 3.6), (1.9, 3.4, 6.2), 5200, TC, .055)
shell('capR', husk, lambda p: mx(-cap(p) + wob(p), -back(p)), seamB, (-.05, -5.3, 4.4), (1.9, .7, 6.2), 6600, TC, .055)
BF = lambda p: p[1] - 1.55 + .8 * (p[2] - 4.0)                                                           # band: front | back, a slanted joint
in_band = lambda p: mx(-BAND(p[1], p[2]) + wob(p, .03), cap(p) - .13 + .09 * ss(-1.2, -2.6, p[1]))
shell('bandF', band_m, in_band, lambda p: -BF(p), (-.05, .2, 1.4), (1.6, 5.5, 5.2), 6000, .105, .035, pair=True)
shell('bandR', band_m, in_band, BF, (.2, -3.6, 3.6), (1.7, 2.0, 5.6), 5600, .105, .035, pair=True)
shell('lip', lip_m, lambda p: LIP(p[1], p[2]) + wob(p, .015), NOSEAM, (.2, -4.5, 2.2), (1.6, 4.0, 5.2), 5000, .065, .026, pair=True, uv=1.2)
ridge = lambda p: RIDGE(p[1], p[2])
in_wall = lambda p: mx(WTOP(p[1], p[2]) + wob(p, .02), -ridge(p) + wob(p, .03), -NOTCH(p[1], p[2]), .30 - p[0] + 1.05 * np.clip(-2.45 - p[1], 0, 2))
shell('wall', saddle, in_wall, NOSEAM, (.2, -5.0, 1.8), (2.2, 4.3, 4.2), 7000, .10, .045, pair=True)
POF = lambda p: p[1] - 1.05 - .22 * np.clip((p[2] - 1.9), -1, 1)                                          # belly: front | back
in_pod = lambda p: mx(ridge(p) - .16 - 1.5 * np.clip(-3.3 - p[1], 0, 1), .34 - p[0] + .5 * np.clip(-2.8 - p[1], 0, .5))
shell('podF', pod_m, in_pod, lambda p: -POF(p), (.2, .5, 1.3), (1.9, 4.7, 3.4), 5200, .10, .05, pair=True)
shell('podR', pod_m, in_pod, POF, (.2, -5.6, .6), (2.3, 1.5, 3.5), 7000, .10, .05, pair=True)
shell('jaw', jaw_m, lambda p: p[2] - 1.62 + wob(p, .02), NOSEAM, (-.05, .1, .6), (.7, 4.7, 1.9), 3200, .07, .035)

# ══ WHAT IS INSIDE ═══════════════════════════════════════════════════════════
MATS = dict(void=((.020, .018, .018), .70, 0, 0), gun=((.050, .047, .046), .34, .85, 0), dark=((.026, .025, .026), .50, .3, 0), black=((.020, .019, .020), .30, .2, 0), steel=((.26, .25, .24), .30, 1, 0), iron=((.13, .12, .115), .32, 1, 0), tendon=((.055, .036, .032), .42, .1, 0), rib=((.095, .080, .070), .55, 0, 0),
            pad=((.070, .042, .038), .60, 0, 0), leather=((.050, .024, .018), .50, 0, 0), lamp=((.9, .92, .95), .4, 0, 1), neon=((1, .16, .10), .4, 0, 2), glow=((.62, .030, .018), .5, 0, 2), low=((.20, .010, .007), .5, 0, 2))
X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
k = Kit(MATS)
def both(fn):
    for s, fl in (('R', False), ('L', True)): k.flip = fl; fn(s)
    k.flip = False
EC, ER = (0, -3.95, 4.42), .86                                                                            # the engine: centre, radius
eng = lambda p, r, a, b: cyl(p, (0, (a + b) / 2, EC[2]), 1, r, abs(a - b) / 2, .05)
TUB = lambda p: egg(p, (0, 1.75, 4.05), (.92, 1.75, 1.05), (.92, 1.75, 2.6), 2.8)                          # the hollow somebody sits in
# the black mass: under the husk, in the pods, a keel between them
add_sdf(k, 'chassis', 'void', lambda p: D(D(I(husk(p) + .47, -(p[1] + 3.0), .1), TUB(p), .05), eng(p, ER + .05, -2.75, -6), .06), (-1.5, -3.1, 1.6), (1.5, 5.3, 5.8), .035, 8000)
add_sdf(k, 'chassis', 'void', lambda p: I(neck(p) + .13, mx(p[1] - 4.0, -2.95 - p[1], 1.75 - p[2], p[2] - 4.3), .10), (-1.1, -3.1, 1.6), (1.1, 4.1, 4.4), .035, 4500)
def core(p): q = (ab(p[0]), p[1], p[2]); return I(pod_m(q) + .16, mx(.22 - q[0], ridge(q) - .02), .05)
add_sdf(k, 'chassis', 'void', core, (-2.2, -5.4, .7), (2.2, 4.4, 3.3), .035, 5000)
# the tail blades under the engine, and the cradle that carries it
BL = Outline([(-1.9, .10), (-2.6, .62, .4), (-3.7, .56, .5), (-5.05, .16, .03), (-3.6, .05, .3)])
add_sdf(k, 'fin', 'dark', lambda p: I(np.abs(p[2] - 3.02 - .10 * (p[1] + 3.4)) - .075 - .03 * (p[1] + 4.9), BL(p[1], ab(p[0])), .02), (-.8, -5.2, 2.5), (.8, -1.8, 3.4), .022, 2200)
def cradle(p):
    q = (ab(p[0]), p[1], p[2])
    d = U(capsule(q, (.50, -1.9, 3.55), (.62, -4.35, 3.86), .20, .13), capsule(q, (.30, -1.9, 3.2), (.34, -3.9, 3.42), .17, .13), .08)
    d = U(d, capsule(q, (0, -1.4, 5.22), (0, -4.1, 5.10), .42, .28), .10)                                  # the arm that comes out of the slot
    hood = I(I(np.hypot(q[0], p[2] - EC[2]) - ER - .10, mx(p[1] + 2.9, -4.55 - p[1], .38 + .30 * (p[1] + 4.0) + EC[2] - p[2]), .05), .01 - (np.hypot(q[0], p[2] - EC[2]) - ER), .01)      # a black cowl over the drum
    return U(D(d, eng(p, ER - .02, -2.6, -6), .02), hood, .03)
add_sdf(k, 'chassis', 'dark', cradle, (-1.1, -4.8, 2.8), (1.1, -1.2, 5.8), .028, 5200)
# ── the engine: a black drum, and in it rings of the same light. From behind and above this is the picture.
ef = M4(basis((0, -1, 0), (0, 0, 1)), (0, -2.85, EC[2])) @ np.diag([ER / .96, ER / .96, 1, 1]); up = lambda z: M4(None, (0, 0, z))
k.on('engine').push(ef); r = .96
k.lathe([(0, 0), (0, .62), (.10, .74), (.34, .80), (.38, .86), (.62, .88), (.66, .83), (.78, .83), (.82, .90), (1.30, .93), (1.36, r), (1.98, r), (2.08, r - .035), (2.12, r - .09), (2.08, r - .14), (1.90, r - .155), (1.60, r - .16), (1.30, r - .20), (1.30, 0)], 128, .012, 'gun')
for i in range(36): k.push(turn(2, i * 10)).push(M4(None, (.835, 0, .72))).box(.028, .055, .10, .006, 'iron').pop().pop()
for i in range(12):                                                                                       # plates over the drum, with a cable between each two
    a = i * 30 + 15; k.push(turn(2, a)).push(M4(None, (.925, 0, 1.06))).box(.035, .36, .40, .012, 'dark').pop().push(M4(None, (r + .004, 0, 1.70))).box(.020, .30, .36, .006, 'black' if i % 3 else 'iron').pop().pop()
    b = rad(a + 15); k.tube([(q * math.cos(b), q * math.sin(b), z) for q, z in ((.80, .30), (.95, .60), (.955, 1.1), (.93, 1.38))], .024, 8, .08, mat='tendon' if i % 2 else 'black')
k.push(up(1.36)).torus(r + .002, .012, 96, 6, 'steel').pop().push(up(2.115)).torus(r - .085, .013, 110, 8, 'steel').pop()
for z, q in ((1.84, r - .172), (1.62, r - .182)): k.push(up(z)).torus(q, .017, 110, 8, 'neon').pop()       # two lines of light round the inside of the mouth
k.lathe([(1.32, r - .19), (1.33, .10), (1.36, 0)], 80, 0, 'low')                                            # the back wall, dimly lit
k.lathe([(1.36, .36), (1.50, .345), (1.62, .335), (1.66, .315), (1.62, .295), (1.42, .24), (1.38, 0)], 72, .008, 'iron').push(up(1.60)).torus(.292, .013, 64, 8, 'neon').pop()      # the throat and its bulb
k.lathe([(1.44, .235), (1.385, .20), (1.385, 0)], 48, 0, 'glow').lathe([(1.38, .12), (1.52, .105), (1.64, .06), (1.68, 0)], 36, .01, 'neon')
for i in range(6): k.push(turn(2, i * 60)).push(M4(None, (.215, 0, 1.50))).box(.16, .018, .14, .004, 'gun').pop().pop()
k.pop()
def ring(part, R0, R1, z, n, tilt, mat='gun'):
    """a ring that turns: a lit groove, vanes that break it"""
    w = R1 - R0; k.on(part).push(ef).push(up(z))
    k.lathe([(0, R0), (0, R1), (.16, R1), (.20, R1 - w * .16), (.20, R1 - w * .30), (.13, R1 - w * .36), (.13, R1 - w * .60), (.20, R1 - w * .66), (.20, R1 - w * .84), (.16, R0), (0, R0)], 110, .006, mat)
    q, a = R1 - w * .48, np.linspace(rad(6), rad(110), 22)
    for i in range(3): k.push(turn(2, i * 120 + tilt)).tube(np.stack([q * np.cos(a), q * np.sin(a), np.full(22, .150)], 1), w * .105, 8, 9., mat='neon', smooth=False).pop()      # three broken arcs of light: this is what shows it turning
    for i in range(n): k.push(turn(2, i * 360 / n)).push(M4(None, ((R0 + R1) / 2, 0, .185))).box(w * .96, .020, .035, .005, 'iron').pop().pop()
    k.pop().pop()
ring('ring1', .575, .745, 1.60, 27, 0); ring('ring2', .385, .535, 1.50, 19, 40, 'dark')
# ── the light at the seam, and what is behind it
def on_neck(y, z):                                                                                         # x on the neck at (y, z)
    x = np.full(len(y), .9)
    for _ in range(12): x = np.clip(x - neck((x, y, z)), .1, 1.6)
    return x
nl = NEON.pts(46, .015); NEONP = np.stack([on_neck(nl[:, 0], nl[:, 1]) + .02, nl[:, 0], nl[:, 1]], 1)
def seam(s):
    k.on('neon' + s).tube(NEONP[1:-1], .024, 10, .09, mat='neon')
    k.on('chassis')
    for y, z in NEON.pts(27, .20)[1:-1]:                                                                    # ribs across the gap above the light, like the inside of a gill
        x = on_neck(np.array([y]), np.array([z]))[0]; sl = float(NEON.z(y + .1) - NEON.z(y - .1)) / .2
        k.at((x + .02, y, z), (0, -sl, 1), X).box(.17, .045, .34, .014, 'rib').pop()
    for dz, r_, o in ((.10, .030, .10), (.17, .022, .15), (.25, .036, .09)): q = NEON.pts(20, dz)[4:]; k.tube(np.stack([on_neck(q[:, 0], q[:, 1]) + o, q[:, 0], q[:, 1]], 1), r_, 8, .12, mat='tendon' if dz != .17 else 'black')
    # the black pocket behind the band, over the blade: boxes, pipes, a coupling
    k.at((1.10, -2.95, 4.72), X).can(.20, .16, 0, 32, .02, 'gun').can(.12, .06, .15, 24, .012, 'iron').bolts(.16, 8, .012, .16).pop()
    for i in range(5): k.at((1.12, -2.35, 4.52 + .085 * i), Y).can(.032, .55, -.3, 12, .006, 'iron' if i % 2 else 'dark').pop()
    k.tube([(1.0, -2.2, 4.95), (1.18, -2.8, 4.98), (1.12, -3.3, 4.80), (.9, -3.7, 4.55)], .050, 12, .06, .034, 'black'); k.tube([(.90, -2.2, 4.42), (.98, -2.9, 4.46), (.97, -3.5, 4.40), (.9, -3.9, 4.30)], .036, 10, .06, mat='tendon')
    # tendons from the bite to the engine
    for a in (((.85, -1.9, 3.75), (.98, -2.8, 3.72), (.95, -3.5, 3.86), (.80, -4.1, 4.0)), ((.80, -1.8, 3.40), (.92, -2.6, 3.34), (.86, -3.4, 3.56), (.70, -4.0, 3.80)), ((.70, -1.8, 3.1), (.78, -2.7, 3.02), (.62, -3.4, 3.30), (.50, -3.9, 3.62))): k.tube(a, .062, 12, .06, .036, 'black')
    k.at((.98, -2.55, 3.55), (0, -1, .1)).lathe([(0, 0), (0, .15), (.08, .19), (.42, .19), (.46, .15), (.62, .15), (.64, .11), (.9, .10), (.9, 0)], 40, .012, 'gun').push(up(.12)).fins(.185, .205, 5, .055, .02, 36, 'iron').pop().pop()
both(seam)
def gill(s):                                                                                               # under the carapace: ribs and one long line of light, for when it stands open
    def on_husk(y, z):
        x = np.full(len(y), 1.)
        for _ in range(14): x = np.clip(x - husk((x, y, z)) - .435, .05, 1.6)
        return x
    k.on('chassis'); q = CAP.pts(60, .42); q = q[(q[:, 0] > .2) & (q[:, 0] < 4.3)][::3]
    k.tube(np.stack([on_husk(q[:, 0], q[:, 1]) + .02, q[:, 0], q[:, 1]], 1), .016, 8, .10, mat='neon')
    for y in np.arange(.35, 4.3, .24): z = np.linspace(float(CAP.z(y)) - .22, float(CAP.z(y)) + .72, 6); yy = y - .12 * (z - z[0]); k.tube(np.stack([on_husk(yy, z) + .005, yy, z], 1), .034, 8, .10, mat='rib')
both(gill)
# the slot on top, seen from the chase camera: vertebrae down the middle
for i in range(9):
    y = -2.35 - i * .22; z = 5.60 - .038 * i
    k.on('chassis').at((0, y, z), (0, .10, 1), X).box(.30 - .012 * i, .15, .12, .03, 'gun').box(.10, .10, .10, .025, 'iron', (0, 0, .08)).pop()
    for s in (-1, 1): k.at((s * (.27 - .008 * i), y, z - .04), (s * .5, .1, 1), X).box(.20, .085, .06, .018, 'rib').pop()
for s in (-1, 1): k.tube([(s * .16, -2.0, 5.60), (s * .17, -3.0, 5.52), (s * .16, -4.1, 5.36)], .030, 10, .08, mat='tendon'); k.tube([(s * .40, -2.2, 5.43), (s * .50, -3.0, 5.30), (s * .54, -3.8, 5.14)], .045, 10, .06, .03, 'black')
# ── the nose: a black snout under the shells, two small eyes
def snout(p): q = (ab(p[0]), p[1], p[2]); return U(U(egg(p, (0, 4.55, 1.52), (.34, 1.2, .34), (.34, .72, .30), 2.6), capsule(q, (.18, 4.4, 1.30), (.13, 5.14, 1.42), .13, .09), .06), box(p, (0, 4.2, 1.20), (.22, .5, .20), .06), .05)
add_sdf(k, 'chassis', 'dark', snout, (-.6, 3.2, .8), (.6, 5.5, 2.0), .02, 2600)
for s in (-1, 1): k.on('chassis').at((s * .13, 5.13, 1.42), (s * .10, 1, -.10)).pipe(.098, .018, .10, 0, 28, .006, 'gun').can(.070, .03, .01, 24, .005, 'lamp').pop(); k.at((s * .29, 4.75, 1.55), (s, .3, 0)).can(.09, .05, 0, 20, .008, 'iron').can(.05, .03, .04, 16, .005, 'black').pop()
for s in (-1, 1):
    for i in range(3): k.at((s * .345, 4.62 - i * .20, 1.50), (s, 0, 0)).box(.13, .20, .05, .014, 'gun' if i % 2 else 'black').pop()
    k.tube([(s * .10, 5.02, 1.70), (s * .30, 4.86, 1.72), (s * .36, 4.5, 1.70), (s * .34, 4.0, 1.76)], .030, 10, .05, .026, 'tendon'); k.tube([(s * .22, 4.95, 1.28), (s * .32, 4.65, 1.22), (s * .30, 4.2, 1.16)], .024, 8, .06, mat='iron')
for i in range(4): k.on('chassis').at((0, 4.95 - i * .13, 1.76 + i * .055), (0, .5, 1), X).box(.40, .05, .05, .012, 'iron').pop()
# ── the ports: short, behind a collar between nose shell and seed
def port(s): k.on('gun' + s).at((.55, 4.20, 1.98), (.02, 1, -.04)).lathe([(-.5, 0), (-.5, .085), (.10, .085), (.13, .11), (.34, .11), (.37, .085), (.52, .080), (.54, .062), (.52, .045), (.30, .040), (.30, 0)], 32, .008, 'gun').push(up(.16)).fins(.108, .122, 3, .055, .022, 28, 'iron').pop().push(up(.30)).can(.040, .01, 0, 16, 0, 'glow').pop().pop()
both(port)
# ── the hollow: a seat, ribs with light between them, a small console. Seen when the shells stand open
add_sdf(k, 'cockpit', 'pad', lambda p: I(I(TUB(p) - .02, -(TUB(p) + .05), .01), mx(p[2] - np.minimum(CAP.z(p[1]) + .10, 4.95), husk(p) + .50), .01), (-1.1, -.3, 2.8), (1.1, 3.8, 5.3), .03, 4000)
k.on('cockpit').at((0, 1.8, 3.12)).box(1.3, 2.4, .08, .03, 'dark').pop()
for i in range(9):
    y = .45 + i * .33; zt = min(float(CAP.z(y)) - .02, 4.75)
    for s in (-1, 1):
        k.tube([(s * .55, y, 3.18), (s * .80, y - .03, 3.45), (s * .86, y - .08, (3.45 + zt) / 2), (s * .80, y - .16, zt)], .040, 8, .10, mat='rib')
        if i < 8 and zt > 3.8: z0 = max(3.45, float(NEON.z(y)) + .30); k.tube([(s * .80, y + .13, z0), (s * .82, y + .09, (z0 + zt) / 2), (s * .80, y + .03, zt - .05)], .014, 6, .12, mat='neon')
def seat(p):
    q = rot_x(p, rad(24), (0, 1.35, 3.6)); q = (ab(q[0]), q[1], q[2])
    d = U(box(q, (0, .95, 4.05), (.36, .10, .62), .09), box(q, (.34, 1.06, 3.95), (.08, .16, .48), .07), .05)
    return U(U(d, box(q, (0, .98, 4.80), (.22, .10, .17), .08), .05), box(p, (0, 1.62, 3.42), (.38, .50, .11), .09), .07)
add_sdf(k, 'seat', 'leather', seat, (-.6, .0, 3.0), (.6, 2.4, 5.4), .02, 3400)
k.on('cockpit').at((0, 2.75, 3.55), (0, -.55, 1), X).box(.62, .34, .10, .04, 'black').box(.44, .20, .012, .003, 'glow', (0, 0, .056)).pop()
for s in (-1, 1): k.tube([(s * .30, 2.7, 3.45), (s * .42, 2.3, 3.55), (s * .46, 2.0, 3.72)], .035, 10, .05, mat='tendon'); k.at((s * .46, 2.0, 3.72), (0, -.2, 1)).can(.05, .16, 0, 16, .014, 'black').pop()
KIT = k.arrays()

# ══ THE LIGHT IT THROWS: summed from points along the lines, by distance and angle ═══
RL = np.array([[.72 * math.cos(a), -4.85, EC[2] + .72 * math.sin(a)] for a in np.linspace(0, 2 * np.pi, 16, endpoint=False)])
LP = [(NEONP[::2], .115, 1.7), (RL, .030, .9)]
def light(p, n):
    out = np.zeros(len(p[0]), np.float32)
    for Q_, g, far in LP:
        for m in (1, -1):
            for q in Q_:
                d = [q[0] * m - p[0], q[1] - p[1], q[2] - p[2]]; r2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2
                out += g * np.maximum(sum(d[i] * n[i] for i in range(3)) / np.sqrt(r2 + 1e-4) + .06, 0) / (r2 + .035) * np.clip(1 - r2 / far ** 2, 0, 1)
    return out
KIT['L'] = np.sqrt(np.clip(light(KIT['V'].T.astype(np.float32), KIT['N'].T.astype(np.float32)) * .55, 0, 1))

# ══ THE SKIN: bone ═══════════════════════════════════════════════════════════
BONE = np.array([.505, .492, .458], np.float32); STAIN = np.array([.150, .112, .078], np.float32); SOOT = np.array([.030, .026, .023], np.float32); INK = np.array([.020, .018, .016], np.float32)
YZ = lambda c: (lambda p: c(p[1], p[2]))
HAIR = dict(capM=[YZ(Outline([(.95, 4.0), (1.02, 5.0, .5), (.10, 5.62, .8), (-3, 5.85), (-3, 9), (6, 9), (6, 4)]))], capR=[YZ(Outline([(-1.05, 4), (-1.0, 5.3, .5), (-.55, 6.6), (-9, 6.6), (-9, 4)]))],
            wall=[YZ(Curve([(4.3, 1.9), (2.08, 3.05), (.6, 3.33), (-1.0, 3.28), (-2.2, 3.05), (-4.6, 2.2)]))], podR=[YZ(Curve([(1.5, 2.45), (.2, 2.62), (-1.5, 2.55), (-3.2, 2.2), (-5.4, 1.8)])), lambda p: p[1] + 4.45], podF=[YZ(Curve([(4.5, 1.65), (3, 1.98), (1.0, 2.35)]))])
def paint3(T):
    x, y, z, nx, ny, nz, ao, kind, inner_ = [T[q] for q in ('x', 'y', 'z', 'nx', 'ny', 'nz', 'ao', 'kind', 'inner')]; n = len(x)
    n1, n2, n3 = fbm(x, y, z, .9, 4), fbm(x, y, z, 7., 4), fbm(x, y, z, 38., 3); out = ~inner_; H = np.zeros(n, np.float32)
    # distance to the open edge, and to the hairlines
    e, hair = np.full(n, 9., np.float32), np.full(n, 9., np.float32)
    for d_ in set(kind.tolist()):
        i = np.where(kind == d_)[0]; q = (x[i], y[i], z[i]); e[i] = -CUT[d_](q)
        for f in HAIR.get(d_, []): hair[i] = np.minimum(hair[i], np.abs(f(q)))
    base = np.tile(BONE, (n, 1)) * (.86 + .28 * n1)[:, None]; base = mix(base, BONE * np.array([1.06, 1.0, .88], np.float32), ss(.45, .7, fbm(x, y, z, .5, 3)) * .5)       # some of it older than the rest
    rough = .29 + .22 * n2 + .10 * (n1 - .5)
    # streaks: dirt drawn out from the edges across the shell, and along it by the air
    st = fbm(y + z * .35, x * .08, z * .10, 21., 4); al = fbm(x * 5, y * .35, z * 5, 1.6, 4)
    near = np.exp(-np.maximum(e, 0) / .16); far = np.exp(-np.maximum(e, 0) / .55)
    dirt = (1 - .35 * (kind == 'lip')) * np.clip(near * (.22 + 1.0 * ss(.36, .72, st)) + far * ss(.48, .76, st) * .50 + ss(.54, .78, al) * .30, 0, 1)
    occ = np.clip(1 - ao, 0, 1); dirt = np.clip(dirt + ss(.35, .92, occ) * .60 + T['conc'] * np.where(np.isin(kind, ('capF', 'capM', 'capR', 'podF', 'podR')), .12, .55), 0, 1) * (.55 + .7 * n2)
    base = mix(base, STAIN, np.clip(dirt * .72, 0, .82)); rough = rough + dirt * .22
    # pitting and cracks
    pit = ss(.66, .80, fbm(x, y, z, 26., 2)) * ss(.42, .62, n1 + .25 * dirt); H = H - pit * .0022 + (n3 - .5) * .0009 + (n2 - .5) * .0024; base = mix(base, STAIN * .7, pit * .40)
    w1, w2 = (fbm(x, y, z, 1.7, 2) - .5) * .5, (fbm(x + 9, y, z, 1.7, 2) - .5) * .5; cr = np.abs(fbm(x + w1, (y + w2) * .45, z + w1, 1.3, 4, .45) - .5); crk = ss(.0034, .0008, cr) * ss(.57, .64, fbm(x + 4, y, z, .8, 2)); H = H - crk * .003; base = mix(base, INK, crk * .60)
    # hairlines where two plates of the same shell have grown together
    g = ss(.0085, .0040, hair) * out; H = H - g * .004; base = mix(base, INK, g * .85); base = mix(base, STAIN, np.exp(-hair / .03) * out * .35 * ss(.4, .6, st))
    ink = np.zeros(n, np.float32); fl = (nx > .25) & out                                               # its marks, few, half worn away
    for d_, y0, z0, a, h, g_ in (('podR', -2.55, 2.12, -12, .15, [6, 12]), ('podR', -2.55, 2.00, -12, .035, [3, 0, 7, -1, 9, 5, 12, 1]), ('capF', 4.52, 2.72, 40, .10, [7, 0, 12, 3]), ('capF', 3.96, 3.24, 40, .05, [9, 5, -1, 6]), ('podF', 2.3, 2.02, 8, .05, [4, 11, 0]), ('wall', .2, 3.62, 2, .035, [5, 13, 2, -1, 8, 0])):
        c_, s_ = math.cos(rad(a)), math.sin(rad(a)); u, v = (y0 - y) * c_ + (z - z0) * s_, (z - z0) * c_ - (y0 - y) * s_; ink = np.maximum(ink, text(u, v, g_, h) * fl * (kind == d_))
    base = mix(base, INK, ink * ss(.30, .52, n2 + .12) * .8)
    # rims worn pale, and burnt round the engine
    base = mix(base, BONE * 1.12, ss(.25, .8, T['conv']) * .55); rough = rough - ss(.25, .8, T['conv']) * .08
    b_ = np.sqrt(x ** 2 + ((y + 4.9) * .75) ** 2 + (z - EC[2]) ** 2); sc = ss(2.25, 1.05, b_ + (n1 - .5) * 1.1 + (al - .5) * .9); base = mix(base, SOOT, sc * .78); rough = rough + sc * .25
    base = mix(base, STAIN * .45, inner_ * .80); rough = np.where(inner_, .62, rough)
    L = light(p := (x, y, z), (nx, ny, nz)) * (.35 + .65 * ao)
    under = np.where(np.isin(kind, ('bandF', 'bandR')), ss(.05, .13, CAP(y, z)), 0) + inner_ * np.isin(kind, ('capF', 'capM')) * .6 * ss(.25, .7, e)      # what only shows when the shells stand open: lit from in there, not black
    L = np.maximum(L * np.where(inner_ & np.isin(kind, ('capF', 'capM', 'capR')), .25, 1), under * .14); ao = np.maximum(ao, under * .45)
    return np.clip(base, .004, .9), np.clip(rough, .16, .95), np.sqrt(np.clip(L * .55, 0, 1)), H, np.clip(ao, 0, 1)

# ══ HOW IT MOVES, COMES TOGETHER AND COMES APART ════════════════════════════
def pair(n, d, r, g, w, dw=.04):                                                                        # d, r, g in the game's axes (x right, y up, z back), right side
    return {n + 'R': dict(d=d, r=r, g=g, w=w), n + 'L': dict(d=[-d[0], d[1], d[2]], r=[r[0], -r[1], -r[2]], g=[-g[0], g[1], g[2]], w=round(w + dw, 3))}
gp = lambda x, y, z: c3((x, y, z))
SPEC = dict(
    mid=gp(0, -.4, 3.3), main='chassis', heavy=dict(chassis=9, cockpit=5, engine=6, capR=2.6, capM=2.2, capF=2.2, podRR=2.4, podRL=2.4, podFR=1.6, podFL=1.6, wallR=1.8, wallL=1.8),
    hold=dict(seat='cockpit', ring1='engine', ring2='engine', gunR='chassis', gunL='chassis', neonR='chassis', neonL='chassis', fin='chassis'),
    home=dict(chassis=0, cockpit=.10, engine=.14, seat=.20, fin=.22, neonR=.26, neonL=.28, ring2=.30, ring1=.33, gunR=.35, gunL=.36, jaw=.40, podRR=.42, podRL=.44, podFR=.46, podFL=.48, wallR=.51, wallL=.53, lipR=.56, lipL=.57, bandRR=.59, bandRL=.60, bandFR=.62, bandFL=.63, capR=.66, capM=.69, capF=.72),
    lose=[[.42, 'podFR'], [.56, 'bandRL'], [.80, 'capR'], [.93, 'wallR']],
    dart={'capF': dict(d=[0, .05, -.06], r=[.02, 0, 0], g=gp(0, 2.6, 5), w=.10), 'capM': dict(d=[0, .09, .0], w=.05), 'capR': dict(d=[0, .12, .08], w=0),
          **pair('bandF', [.055, .01, -.02], [0, .015, 0], gp(.9, 3, 3.2), .14), **pair('bandR', [.09, .02, .06], [0, -.02, 0], gp(1.4, 0, 4.6), .08), **pair('lip', [.06, .035, .16], [0, -.012, 0], gp(1.2, 0, 4.2), .20),
          **pair('wall', [.05, -.07, .03], [0, 0, -.03], gp(1.3, -.5, 2.9), .10), **pair('podF', [.06, -.09, -.05], [0, 0, 0], gp(1, 3, 2), .16), **pair('podR', [.09, -.12, .14], [0, .012, 0], gp(1.2, -1, 2), .12),
          'jaw': dict(d=[0, -.05, -.08], w=.2), 'engine': dict(d=[0, 0, .24], w=.35), 'ring1': dict(d=[0, 0, .33], w=.40), 'ring2': dict(d=[0, 0, .36], w=.45), 'gunR': dict(d=[0, 0, -.16], w=.3), 'gunL': dict(d=[0, 0, -.16], w=.34)},
    drives=[dict(at=gp(0, -4.45, EC[2]), on='engine', R=.46, L=6.0, sick=True, c=[1.0, .42, .30])], torch=gp(0, -7.2, EC[2]),
    spin=dict(ring1=['z', 7], ring2=['z', -11]), guns=['gunR', 'gunL'], hinge=dict(parts=['capF', 'capM'], a=.62, k=dict(capF=1, capM=.66)),
    inner=dict(c=[1, .085, .045], rest=1.5, boost=3.4),
    cab=dict(at=gp(0, 2.2, 4.5), z=[.4, -.4], c=[.40, .045, .025]),
    scorch=[[*gp(-1.7, -2.4, 2.2), 2.0], [*gp(1.2, 2.6, 3.4), 1.8], [*gp(.6, -2.6, 5.4), 1.8], [*gp(-.8, 3.4, 2.2), 1.5], [*gp(1.6, -.6, 3.0), 1.5]])
for q in [*SPEC['hinge']['parts'], *SPEC['spin'], *SPEC['guns'], *(l[1] for l in SPEC['lose']), *(d['on'] for d in SPEC['drives'])]: assert q in SPEC['home'], q       # hull.py checks the other lists
build('nave3', P, None, KIT, paint3, SPEC, dict(seat=c3((0, 1.7, 3.95)), keel=c3((0, -.6, .80)), lamp=dict(o=c3((0, 5.2, 1.42)), n=[0, -.08, -.997]), muzzle=[c3((.56, 4.78, 1.96)), c3((-.56, 4.78, 1.96))]),
      pivot=dict(capF=(0, .15, 5.75), capM=(0, .15, 5.75), ring1=(0, -4.45, EC[2]), ring2=(0, -4.45, EC[2]), engine=(0, -4.0, EC[2])))
