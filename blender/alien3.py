# VOID: L.I.N.E — subject "alien3": oxblood lacquer over a teal-black suit, a cowl round a pointed helmet, long pauldrons, a pale cape.
# Run: Blender -b -P blender/alien3.py             → src/models/avatar-alien3.glb
#      … -- --preview (rough occlusion, faster) · --render DIR (VIEWS=front,side,back,head,poses)
# Method as avatar1.py: every volume is a signed distance (sdf.py), every joint a ball or a drum centred on its joint.
# Plates are shells grown off the body under them and cut by an outline, so they keep one gap and one edge.
# Blender space: x = the body's right, y = forward, z = up. Joints are the ones of avatar.glb.
import bpy, bmesh, os, sys, math, json, time, subprocess, tempfile, shutil
import numpy as np
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
from sdf import U, I, D, smin, egg, box, plane, cyl, capsule, norm, Outline, ev, grad, mesh as sdf_mesh, F, POOL
from paint import vn, fbm, ss, text
T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f}]', *a, flush=True)
ARG = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PREVIEW = '--preview' in ARG; RENDER = ARG[ARG.index('--render') + 1] if '--render' in ARG else None
RES = int(os.environ.get('RES', 1024 if PREVIEW else 2048)); OUT = os.path.join(ROOT, 'src/models/avatar-alien3.glb')
bpy.ops.wm.read_factory_settings(use_empty=True); scene = bpy.context.scene

# ── joints (body space) and hierarchy
J = {'pelvis': (0, 0, 1.0), 'belly': (0, 0, 1.0), 'chest': (0, 0, 1.177), 'neck': (0, -.008, 1.452), 'head': (0, .024, 1.550),
     'shoulder': (.157, -.025, 1.384), 'arm_upper': (.214, -.0265, 1.3345), 'arm_lower': (.409, -.0595, 1.3415), 'hand': (.643, -.0265, 1.3345),
     'leg_upper': (.088, -.001, .905), 'leg_lower': (.090, -.024, .515), 'foot': (.088, -.070, .148)}
J['pauldron'], J['tabard'] = J['arm_upper'], (0, -.001, .905)      # two loose plates: nodes `shoulder.R_xp` and `pelvis_xt`, posed by the subject module
UPOF = {'pauldron': 'shoulder', 'tabard': 'pelvis', 'belly': 'pelvis', 'chest': 'belly', 'neck': 'chest', 'head': 'neck', 'shoulder': 'chest', 'arm_upper': 'shoulder', 'arm_lower': 'arm_upper',
        'hand': 'arm_lower', 'leg_upper': 'pelvis', 'leg_lower': 'leg_upper', 'foot': 'leg_lower'}
PAIR = ('shoulder', 'pauldron', 'arm_upper', 'arm_lower', 'hand', 'leg_upper', 'leg_lower', 'foot')
A0, A1, A2 = J['arm_upper'], J['arm_lower'], J['hand']; H0, H1, H2 = J['leg_upper'], J['leg_lower'], J['foot']
RUBBER, SATIN, GLOSS, METAL, DOME = range(5)                 # the first four share the atlas; the dome is a clean material of its own

# ── helpers
def ell(p, c, r, n=2.0): return egg(p, c, r, r, n)
def chain(p, pts, k=.02):                                    # a limb: tapered capsules melted together
    d = None
    for a, b in zip(pts, pts[1:]):
        q = capsule(p, a[:3], b[:3], a[3], b[3]); d = q if d is None else smin(d, q, k)
    return d
def ax(p): return (np.abs(p[0]), p[1], p[2])
_TAB = {}
def lerp(t, K, V):                                            # through the keys without a corner (monotone cubic, tabulated)
    k = (tuple(K), tuple(V))
    if k not in _TAB:
        X_, Y_ = np.array(K, float), np.array(V, float); h = np.diff(X_); s = np.diff(Y_) / h; m = np.zeros(len(X_)); m[0], m[-1] = s[0], s[-1]
        for i in range(1, len(s)): m[i] = 0 if s[i - 1] * s[i] <= 0 else 2 / (1 / s[i - 1] + 1 / s[i])
        T = np.linspace(X_[0], X_[-1], 129); j = np.clip(np.searchsorted(X_, T, 'right') - 1, 0, len(s) - 1); u = (T - X_[j]) / h[j]
        _TAB[k] = T, (2 * u ** 3 - 3 * u ** 2 + 1) * Y_[j] + (u ** 3 - 2 * u ** 2 + u) * h[j] * m[j] + (3 * u ** 2 - 2 * u ** 3) * Y_[j + 1] + (u ** 3 - u ** 2) * h[j] * m[j + 1]
    return np.interp(t, *_TAB[k]).astype(F)
def bump(x, w): return np.exp(-(x / w) ** 2)
def catmull(P, n=10):
    P = np.array(P, float); Q = np.concatenate([[2 * P[0] - P[1]], P, [2 * P[-1] - P[-2]]]); out = []
    for i in range(1, len(Q) - 2):
        for t in np.linspace(0, 1, n, endpoint=False): out.append(.5 * (2 * Q[i] + (Q[i + 1] - Q[i - 1]) * t + (2 * Q[i - 1] - 5 * Q[i] + 4 * Q[i + 1] - Q[i + 2]) * t * t + (3 * Q[i] - Q[i - 1] - 3 * Q[i + 1] + Q[i + 2]) * t ** 3))
    return np.array(out + [Q[-2]])
OL = lambda *pts: Outline(pts, .012)
def shells(d, L, r=.0035, inset=.009):
    """plates: (outline distance, height over the body) each; one gap, one edge radius, a chamfered lip"""
    out = None
    for e, t in L:
        q = I(I(d - t, e, r), (d - t + e + .0045) * .7071, .001); out = q if out is None else np.minimum(out, q)
    return np.maximum(out, -(d + inset))
def line(d, e, depth=.0026, w=.0020): return d + depth * bump(e, w)          # an engraved seam: the texels' normals carry it
def disc(p, c, k, r, h):                                     # a hinge cover: rim, a ring let in, a boss with a dimple
    i, j = [q for q in range(3) if q != k]; a = np.hypot(p[i] - c[i], p[j] - c[j]) / r
    H = h - .0050 * (ss(.84, .79, a) - ss(.56, .51, a)) - .0035 * ss(.24, .19, a) + .0015 * ss(.95, .86, a)
    return I((a - 1) * r, np.abs(p[k] - c[k]) - H, .0022)

# ── the volumes (right side; paired ones are mirrored) ───────────────────────────────────────────
def sph(p, c): return np.sqrt((p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2)
def prism(u, v, L, r=.0035):                                   # a faceted limb: flat sides (degrees from +v towards +u, distance to the axis), crisp ridges between them
    d = None
    for a, k in L: q = u * F(math.sin(math.radians(a))) + v * F(math.cos(math.radians(a))) - k; d = q if d is None else I(d, q, r)
    return d
def skin(d, e, t=.007, r=.0016, ch=.004): return I(I(I(d, e, r), (d + e + ch) * .7071, .001), -(d + t), .001)     # a plate of its own form: thickness t, chamfered edge
# head: a pointed crown with a keel, its brow drawn down into a V over the visor
BROW = lambda p: 1.662 + .92 * np.abs(p[0]) - 1.5 * np.maximum(.020 - p[1], 0)
VIS = OL((-.04, 1.655), (0, 1.655), (.095, 1.742), (.095, 1.722), (.066, 1.690, .02), (.040, 1.615, .02), (.0125, 1.545, .004), (-.04, 1.545))
def helm(p, r=.006):
    x_ = np.abs(p[0]); d = egg((x_ + .020, p[1], p[2]), (0, .020, 1.715), (.104, .100, .220), (.104, .112, .130), 2.1)
    d = I(d, .950 * (x_ - .0225) - .312 * (p[2] - 1.530), r)                       # the cheeks run in to the chin
    d = I(d, .975 * (p[1] - .124) - .222 * (p[2] - 1.660) + .16 * x_, r); return I(d, plane(p, (0, -.36, -.933), (0, .090, 1.523)), r)
def visor_(p): return I(helm(p, .010) + .0035, VIS(np.abs(p[0]), p[2]) - .004, .002)
def helm_p(p):
    h = helm(p); b = BROW(p); q = np.abs(p[0])
    crown = I(I(h - .0050, b - p[2], .0026), (h - .0050 + b - p[2] + .005) * .7071, .001); crown = line(crown, q - .034 - .10 * (p[2] - 1.70), .0016, .0014)
    face = I(I(h, -np.where(p[1] > .0, VIS(q, p[2]), 1.) + .0012, .0015), p[2] - b + .0030, .001)
    face = line(face, np.where(q > .015, p[1] - .030 - .55 * (p[2] - 1.62), 1.), .003, .0018); face = line(face, np.where(p[1] < .03, p[2] - 1.640 - .3 * p[1], 1.), .002, .0016)
    return np.minimum(crown, face)
def ear_(p): return disc(ax(p), (.066, .006, 1.692), 0, .0125, .0170)
# the cowl: a bell standing round the head, cut by one slanting plane; it turns with the neck, its skirt inside the wings
CZ = [1.44, 1.50, 1.56, 1.62, 1.68, 1.74, 1.79, 1.822, 1.845]; CX = [.122, .140, .150, .145, .131, .109, .083, .053, .015]; CY = [.094, .110, .124, .129, .127, .115, .094, .062, .018]; CC = [-.026, -.026, -.025, -.023, -.021, -.019, -.018, -.018, -.018]
def bell(p, X_, Y_, C_, K, a=.030):
    x_, v = np.abs(p[0]) + a, p[1] - lerp(p[2], K, C_); w, h = lerp(p[2], K, X_) + a, lerp(p[2], K, Y_)
    return (np.sqrt((x_ / w) ** 2 + (v / h) ** 2 + 1e-9) - 1) * np.minimum(w, h)
CUT = OL((-.05, 1.462), (.006, 1.462), (.046, 1.535, .04), (.097, 1.650, .06), (.104, 1.735, .05), (.070, 1.812, .03), (.030, 1.850), (-.05, 1.850))
RIM = lambda p: -np.maximum(CUT(np.abs(p[0]), p[2]), -.050 - p[1])
def cowl_(p):
    d = bell(p, CX, CY, CC, CZ); e = RIM(p); d = d - .0035 * ss(-.017, -.013, e); w = p[2] - .55 * np.abs(p[0]); lap = np.maximum(ss(1.499, 1.5035, w) * ss(1.580, 1.500, w), np.maximum(ss(1.589, 1.5935, w) * ss(1.665, 1.590, w), ss(1.674, 1.6785, w) * ss(1.750, 1.675, w))); d = d - .0050 * lap * ss(-.030, -.034, e) * ss(.02, -.01, p[1])     # three lames down the back
    d = I(I(I(d, e, .002), np.maximum(1.448 - p[2], p[2] - 1.832), .002), -(d + .008), .001)
    q = np.abs(p[0]); return line(d, np.where(q > .02, p[1] + .020 + .25 * (p[2] - 1.6), 1.), .0024, .0018)
def cowl_u(p): d = bell(p, CX, CY, CC, CZ) + .0055; return I(I(I(d, RIM(p) + .006, .002), np.maximum(1.465 - p[2], p[2] - 1.826), .002), -(d + .006), .001) + .0008 * np.sin(p[2] * 330)
def neck_(p): return chain(p, [(0, -.024, 1.42, .054), (0, -.006, 1.50, .044), (0, .006, 1.610, .040)], .02) + .0016 * np.sin(p[2] * 520)
def cords_(p):                                                 # what shows in the pit of the neck
    q = ax(p); c = chain(q, [(.012, .040, 1.600, .0075), (.014, .046, 1.530, .0080), (.009, .062, 1.450, .0080)], .008)
    return np.minimum(c, chain(q, [(.034, .024, 1.610, .0085), (.038, .034, 1.530, .0095), (.026, .056, 1.450, .0090)], .008)) + .0008 * np.sin(p[2] * 700)
# trunk: a lean suit, its folds running from the pit of the neck out under the arms
def torso(p):
    q = ax(p); d = ell(p, (0, -.018, 1.320), (.148, .100, .172), 2.3); d = smin(d, ell(q, (.086, -.062, 1.345), (.082, .062, .110)), .05)
    d = smin(d, ell(q, (.070, .026, 1.345), (.095, .062, .085), 2.2), .035); d = smin(d, ell(q, (.066, -.040, 1.440), (.084, .058, .052)), .05); return smin(d, ell(p, (0, -.006, 1.205), (.120, .092, .085), 2.3), .03)
def chest_u(p):
    q = ax(p); d = torso(p); d = smin(d, ell(q, (.150, -.010, 1.352), (.062, .062, .048)), .03); d = smin(d, sph(q, A0) - .054, .03)
    w = p[2] + .62 * q[0]; f = np.abs(np.sin(w * 160 + .9 * np.sin(w * 61) + 8 * p[1])) ** .7; d = d - (.0065 * f - .003) * ss(-.02, .02, p[1]) * ss(1.24, 1.30, p[2]) * ss(.012, .03, q[0])
    d = d + .0018 * np.sin((q[0] - .30 * p[2]) * 520) * ss(1.27, 1.23, p[2]); return I(d, 1.150 - p[2], .01)
KZ, KY = [.93, 1.0, 1.1, 1.18, 1.25, 1.34, 1.42], [.103, .108, .113, .120, .129, .134, .098]
def keel(p, w): q = np.abs(p[0]); return (p[1] - lerp(p[2], KZ, KY) + .20 * q + .42 * np.maximum(q - w, 0)) * .92
BPC = OL((-.05, 1.424), (.004, 1.424), (.056, 1.392, .004), (.116, 1.343, .006), (.108, 1.255, .02), (.087, 1.178), (.0, 1.148), (-.05, 1.148)); BPB = OL((-.05, 1.206), (.090, 1.206), (.078, 1.150), (.057, 1.065, .02), (.032, .995, .01), (.0, .944), (-.05, .944))
RB1 = OL((.112, 1.262), (.121, 1.318), (.150, 1.340, .004), (.200, 1.322, .006), (.172, 1.236, .006), (.092, 1.160, .003), (.097, 1.214)); RB2 = OL((.092, 1.150), (.150, 1.216, .006), (.160, 1.180, .006), (.118, 1.085, .02), (.066, .985, .003), (.044, .978), (.069, 1.065, .02))
SCAP = OL((.030, 1.460, .01), (.100, 1.455, .02), (.140, 1.400, .02), (.146, 1.320, .01), (.060, 1.270, .01), (.030, 1.330, .01)); SPINE = OL((-.03, 1.46), (.022, 1.46), (.022, 1.17), (-.03, 1.17))
def frontal(p, *L): q = ax(p); return [(np.maximum(o(q[0], q[2]), .004 - p[1]), t) for o, t in L]
def dorsal(p, *L): q = ax(p); return [(np.maximum(o(q[0], q[2]), .004 + p[1]), t) for o, t in L]
def seams(d, q, z):                                            # the long cuts of the breast, running with its edges
    d = line(d, np.where(z < 1.335, q - .046 - .16 * (z - 1.15), 1.), .0018, .0014); d = line(d, np.where(q < .062, z - 1.335 - .42 * q, 1.), .0018, .0014); return line(d, np.where((q > .046) & (z > 1.20), z - 1.262 + .55 * (q - .05), 1.), .0018, .0014)
def chest_p(p):
    q, z = np.abs(p[0]), p[2]; b = seams(skin(keel(p, .030 + .14 * (z - 1.15)), BPC(q, z), .012), q, z)
    b = line(b, np.hypot(q - .078, z - 1.222) - .0065, .0016, .0013); s = shells(torso(p), frontal(p, (RB1, .013)) + dorsal(p, (SCAP, .008), (SPINE, .008))); s = line(s, np.where(p[1] > 0, z - 1.285 - .5 * (q - .14), 1.), .0024, .0016)
    return np.minimum(b, s)
WZ, WX, WY, WC = [1.48, 1.54, 1.60, 1.67, 1.70], [.250, .232, .200, .164, .150], [.150, .152, .150, .142, .134], [-.032, -.032, -.028, -.024, -.022]
def wings_(p):                                                 # the plates standing outside the cowl
    q, z = np.abs(p[0]), p[2]; d = bell(p, WX, WY, WC, WZ, .0); a = np.degrees(np.arctan2(q, p[1] + .028)); top = z - 1.662 + .0011 * np.maximum(a - 85, 0) + .0040 * np.maximum(72 - a, 0); top = top + .00045 * np.maximum(a - 150, 0) * 0; low = 1.528 + .0009 * np.maximum(70 - a, 0) - .0007 * np.maximum(a - 140, 0) - z
    out = None
    for a0, a1, h in ((52, 104, .003), (106.5, 200, 0)): e = np.maximum(np.maximum((a0 - a) * .0030, (a - a1) * .0030), np.maximum(top, low)); s = skin(d - h, e, .008); out = s if out is None else np.minimum(out, s)
    out = line(out, np.where(a > 104, a * .0025 - .360, 1.), .0022, .0016); return line(out, np.where(a < 104, z - 1.592 + .0018 * (a - 80), 1.), .0024, .0016)
def shoulder_u(p): return smin(ell(p, (.120, -.036, 1.392), (.074, .066, .050)), sph(p, A0) - .0575, .04)
# the pauldron: a hollow spindle from the neck to a point beyond the shoulder. The upper shell laps over the lower along one ridge
PS = np.array([.030, .075, .150, .215, .280, .325, .347]); PCZ = [1.476, 1.462, 1.446, 1.440, 1.443, 1.450, 1.455]
def spindle(p):
    k = lambda *v: lerp(p[0], PS, v); u, v = p[1] - k(-.030, -.028, -.026, -.026, -.030, -.034, -.036), p[2] - k(*PCZ)
    return prism(u, v, [(36, k(.052, .062, .064, .061, .039, .013, .003)), (99, k(.082, .094, .098, .090, .056, .018, .004)), (-40, k(.030, .052, .070, .067, .042, .013, .003)), (-101, k(.040, .070, .090, .086, .054, .017, .004))], .003)
PLO = OL((.034, 1.452), (.100, 1.404, .02), (.186, 1.340, .008), (.216, 1.342, .01), (.290, 1.390, .03), (.346, 1.449), (.346, 1.54), (.034, 1.54))
def pauldron_(p):
    s = spindle(p); x_, z = p[0], p[2]; rz = lerp(x_, PS, PCZ) + .006; fr = p[1] > -.03; bk = .030 * ss(-.020, -.060, p[1]) * ss(.31, .24, x_)
    lo_ = skin(s, np.maximum(z - rz - .010, PLO(x_, z - bk)), .007); k_ = np.where(fr, x_ - .118 - .9 * (z - rz) - .3 * np.abs(p[1] - .02), x_ - .165 + .8 * (z - rz)); up = skin(s - .0065 * ss(.345, .295, x_) - .0045 * ss(.0015, -.0025, k_), rz - z, .008)      # two plates, the inner over the outer
    up = line(up, np.where(fr & (x_ > .12), z - rz - .026 + .16 * (x_ - .12), 1.), .0020, .0016)
    lo_ = line(lo_, np.where(fr & (x_ > .06), z - rz + .032 - .11 * (x_ - .06) - .10 * np.abs(x_ - .19), 1.), .0020, .0016)
    lo_ = np.minimum(lo_, I(I(s + .0010, .285 - x_, .002), PLO(x_, z) + .001, .002))                      # the point itself is solid
    return np.maximum(np.minimum(up, lo_), np.maximum(.034 - x_, x_ - .343))
# arm, hanging: +x here points down, +z out, +y forward
AXY = lambda x_: lerp(x_, [.214, .300, .409], [-.0265, -.040, -.0595])
def arm_b(p): return smin(chain(p, [(.225, -.030, 1.336, .050), (.300, -.040, 1.338, .044), (.352, -.050, 1.341, .042), (.382, -.056, 1.3415, .040)], .03), ell(p, (.318, -.020, 1.334), (.058, .038, .040)), .02)
BIC = OL((.262, .030), (.262, .108), (.335, .106, .01), (.368, .080, .004), (.352, .034, .006)); TRI = OL((.262, .020), (.352, .024, .006), (.374, -.020, .004), (.362, -.100, .01), (.262, -.100))
SLV = OL((.176, .122), (.262, .116, .01), (.350, .056, .03), (.446, .004), (.398, -.042, .03), (.330, -.090, .02), (.258, -.118, .01), (.176, -.122))
def elbowcut(p, r): return -(np.hypot(p[0] - A1[0], p[1] - A1[1]) - r)
def sleeve(p):                                                 # the long pointed plate that hangs down the outside of the arm: (its form, its outline)
    x_ = p[0]; u, v = p[1] - AXY(x_), p[2] - 1.338; k = lambda *w: lerp(x_, [.215, .30, .37, .44], w)
    return prism(u, v, [(33, k(.0640, .070, .081, .096)), (-33, k(.0640, .070, .081, .096)), (84, k(.063, .068, .072, .070)), (-84, k(.063, .068, .072, .070))], .003), SLV(x_, np.arctan2(u, v) * .070)
def arm_p(p):
    f, e = sleeve(p); d = skin(f, e, .006); u = np.arctan2(p[1] - AXY(p[0]), p[2] - 1.338) * .07
    d = line(d, np.where(p[0] > .25, np.abs(u + .004) - .034 + .16 * (p[0] - .25), 1.), .0018, .0015); d = line(d, p[0] - .285 - .30 * np.abs(u), .0018, .0015)
    c = np.arctan2(p[1] + .046, p[2] - 1.339) * .048; return np.minimum(d, I(shells(arm_b(p), [(BIC(p[0], c), .0075), (TRI(p[0], c), .0070)]), elbowcut(p, .047), .002))
def arm_u(p):
    a = np.arctan2(p[1] + .046, p[2] - 1.339); d = smin(sph(p, A0) - .0600, arm_b(p) + .0020 * np.sin(a * 11 + p[0] * 60), .02); d = I(I(d, p[0] - .398, .004), elbowcut(p, .0415), .002)
    f, e = sleeve(p); return np.minimum(d, skin(f + .0062, e - .006, .004))
def elbow_(p): return disc(p, (A1[0], A1[1], A1[2]), 2, .0320, .0420)
def fore_b(p, g=0.):
    x_ = p[0]; t = lambda *w: lerp(x_, [.41, .46, .54, .62, .67], w); u, v = p[1] - lerp(x_, [.409, .50, .643], [-.0595, -.046, -.0265]), p[2] - lerp(x_, [.409, .643], [1.3415, 1.3345])
    a, b = t(.036, .0455, .0400, .0300, .0275), t(.0365, .0470, .0400, .0290, .0260); return prism(u, v, [(27, a), (-27, a), (92, b), (-92, b), (180, t(.036, .041, .034, .025, .023))], .003), np.arctan2(u, v) * .044
FO = OL((.424, .000), (.452, .038, .004), (.590, .036, .01), (.632, .022, .004), (.672, .000), (.632, -.022, .004), (.590, -.036, .01), (.452, -.038, .004)); FI = OL((.452, .046), (.590, .044, .008), (.614, .062, .004), (.570, .092, .01), (.460, .100, .01)); FB = OL((.452, -.046), (.590, -.044, .008), (.614, -.062, .004), (.570, -.092, .01), (.460, -.100, .01))
def fore_u(p):
    d = chain(p, [(A1[0], A1[1], A1[2], .0395), (.455, -.054, 1.343, .0420), (.520, -.044, 1.340, .0370), (.590, -.032, 1.336, .0285), (.640, -.0265, 1.3345, .0250)], .03)
    return I(d + .0014 * np.sin(np.arctan2(p[1] + .045, p[2] - 1.339) * 10 + p[0] * 45) * ss(.44, .46, p[0]), p[0] - .640, .004)
def fore_p(p):
    b, a = fore_b(p); d = shells(b, [(FO(p[0], a), .0075), (FI(p[0], a), .0040), (FB(p[0], a), .0040)]); d = line(d, np.where(np.abs(a) < .04, a - .016 + .22 * np.abs(p[0] - .52), 1.), .0018, .0015); d = line(d, np.where(np.abs(a) < .04, p[0] - .600 - .4 * np.abs(a), 1.), .0018, .0015)
    return I(d, elbowcut(p, .047), .002)
# belly and pelvis turn about the same point
def belly_b(p):
    q = ax(p); d = ell(p, (0, -.006, 1.095), (.110, .084, .185), 2.4); return smin(d, chain(q, [(.048, -.050, 1.19, .026), (.048, -.058, 1.10, .034), (.048, -.056, 1.00, .032)], .03), .012)
BSP = OL((-.03, 1.24), (.020, 1.24), (.020, .98), (-.03, .98)); BSD = OL((.030, 1.20), (.090, 1.18, .01), (.100, 1.06, .02), (.060, 1.00, .01), (.030, 1.00))
def belly_p(p):
    q, z = np.abs(p[0]), p[2]; b = skin(keel(p, .030 + .14 * (z - 1.15)) + .0095, BPB(q, z), .012); b = line(b, np.where(q > .006, q - .022 - .17 * (z - 1.02), 1.), .0018, .0014)
    s = shells(belly_b(p), frontal(p, (RB2, .013)) + dorsal(p, (BSP, .009), (BSD, .006))); return np.minimum(b, line(s, np.where(p[1] > 0, z - 1.100 - .9 * (q - .10), 1.), .0024, .0016))
def belly_u(p):
    q = ax(p); w = q[0] - .26 * p[2] + .25 * p[1]; f = np.abs(np.sin(w * 200 + .9 * np.sin(w * 71))) ** .7; d = belly_b(p) - (.0070 * f - .003) * ss(.03, .05, q[0]) * ss(-.09, -.05, p[1]); return I(d, .952 - p[2], .02)
def brief_b(p):
    q = ax(p); d = ell(p, (0, -.010, .965), (.118, .088, .100), 2.4); return smin(d, I(np.hypot(p[1] - H0[1], p[2] - H0[2]) - .0960, q[0] - .096, .02), .015)
def brief_(p):
    q = ax(p); leg = plane(q, (.655, .10, -.755), (.045, 0, .838)); back = plane(q, (.80, -.10, -.60), (.052, 0, .840)); w = ss(-.03, .03, p[1]); f = np.abs(np.sin((q[0] - .55 * p[2]) * 210)) ** .7
    return I(I(brief_b(p) - (.0040 * f - .002) * ss(.03, .05, q[0]) * ss(-.03, .02, p[1]), leg * w + back * (1 - w), .004), .790 - p[2], .006)
GRO = OL((.034, .985), (.062, 1.020, .006), (.090, 1.000, .006), (.080, .955, .006), (.046, .895, .004), (.034, .915)); SAC = OL((-.05, 1.04), (.066, 1.03, .01), (.050, .950, .02), (.020, .890, .01), (-.05, .880))
def pelvis_p(p): d = shells(brief_b(p), frontal(p, (GRO, .0075)) + dorsal(p, (SAC, .008))); return line(d, np.where(p[1] > 0, p[2] - .955 - .8 * (np.abs(p[0]) - .06), 1.), .002, .0016)
# the tabard: a long blade hung on the axis of the hips (it rides on the higher thigh, see src/subjects/alien3.js)
TZ, TY = [.44, .55, .70, .85, .95, 1.02], [.108, .122, .134, .137, .127, .112]
def blade(p): q = np.abs(p[0]); return (p[1] - lerp(p[2], TZ, TY) + .22 * q + .50 * np.maximum(q - .034, 0)) * .92
TAB = OL((-.03, .876), (0, .876), (.016, .938), (.038, 1.006), (.060, .985, .004), (.066, .900, .02), (.063, .800, .03), (.043, .620, .02), (.024, .498, .004), (0, .447), (-.03, .447))
def tabard_(p):
    q, z = np.abs(p[0]), p[2]; d = skin(blade(p), TAB(q, z), .008); d = line(d, np.where(z < .872, q, 1.), .0022, .0016); d = line(d, np.where(z < .94, q - .040 - .05 * (z - .75), 1.), .0018, .0015); d = line(d, np.hypot(q - .044, z - .850) - .0060, .0016, .0013); return line(d, z - .520 - .7 * q, .0024, .0016)
def tabard_u(p): return skin(blade(p) + .0075, TAB(np.abs(p[0]), p[2]) - .0055, .006)
# legs: long faceted plates, a ridge down the front of the thigh, the outer one rising to a point beside the waist
def hipball(p): return sph(p, H0) - .0950
LZ = [.48, .54, .60, .70, .80, .88, .96, 1.04]
def thigh_b(p):
    k = lambda *w: lerp(p[2], LZ, w); u, v = p[0] - k(.090, .091, .096, .103, .106, .101, .096, .096), p[1] - k(-.024, -.021, -.016, -.005, .001, .000, -.001, -.004)
    return prism(u, v, [(12, k(.047, .0500, .059, .077, .092, .094, .084, .064)), (60, k(.048, .0520, .060, .074, .088, .094, .076, .040)), (108, k(.048, .0515, .059, .073, .086, .092, .074, .038)), (180, k(.047, .0490, .058, .073, .087, .096, .088, .060)), (-128, k(.046, .0480, .054, .066, .076, .080, .076, .060)), (-58, k(.046, .0480, .055, .066, .076, .081, .074, .058))], .004), np.arctan2(u, v)
FP = OL((-.044, .925), (.004, .972, .003), (.070, .950), (.072, .80, .03), (.048, .595), (.006, .545), (-.026, .600), (-.046, .78, .03)); OP = OL((.050, .944, .004), (.104, .978, .004), (.150, .940, .02), (.186, .86, .02), (.180, .72, .02), (.096, .536, .006), (.040, .588), (.056, .80, .03))
IP = OL((-.051, .870), (-.051, .76, .02), (-.027, .622), (-.084, .600, .01), (-.128, .70, .02), (-.124, .815, .01)); HB = OL((-.056, .796), (.056, .796), (.066, .70, .02), (.040, .604, .01), (-.040, .604, .01), (-.066, .70, .02)); GL = OL((-.085, .925, .01), (.060, .925, .01), (.056, .808, .006), (-.056, .808, .006))
def kneecut(p, r): return -(np.hypot(p[1] - H1[1], p[2] - H1[2]) - r)
def thigh_p(p):
    b, a = thigh_b(p); z = p[2]; u, w = a * .086, (np.mod(a, math.tau) - math.pi) * .086
    d = np.minimum(shells(b, [(FP(u, z), .0075), (IP(u, z), .0055), (HB(w, z), .0060), (GL(w, z), .0060)]), skin(b - .0105 - .0045 * ss(-.0020, .0020, z - .770 + .55 * (u - .14)), OP(u, z), .012))
    d = line(d, np.where(np.abs(u) < .050, u - .018 + .10 * np.abs(z - .76), 1.), .0018, .0015); d = line(d, np.where(u > .06, u - .112 - .20 * np.abs(z - .82), 1.), .0020, .0016); d = line(d, np.where(np.abs(u) < .050, z - .700 - .9 * np.abs(u - .010), 1.), .0018, .0015)
    return I(I(d, np.where(p[1] > H1[1] + .01, kneecut(p, .0680), kneecut(p, .0515)), .002), .004 - p[0], .002)
def thigh_u(p):
    b, a = thigh_b(p); d = smin(hipball(p), I(I(b + .003 + .0014 * np.sin(a * 14), p[2] - .93, .02), .560 - p[2], .004), .01); d = np.minimum(d, chain(p, [(.095, -.012, .640, .0440), (.090, -.020, .560, .0425)], .02))
    return I(I(d, kneecut(p, .0465), .002), .004 - p[0], .004)
def knee_(p): return disc(p, H1, 0, .0310, .0425)
CAP = OL((-.02, .072), (0, .072), (.034, .040, .004), (.048, .004, .006), (.036, -.034, .004), (0, -.062), (-.02, -.062))
def shin_b(p):
    k = lambda *w: lerp(p[2], [.14, .18, .25, .35, .43, .50], w); u, v = p[0] - k(.088, .088, .089, .091, .092, .091), p[1] - k(-.070, -.070, -.067, -.056, -.043, -.026)
    f, s = k(.0310, .0325, .0390, .0480, .0530, .0480), k(.0300, .0315, .0370, .0485, .0540, .0500); return prism(u, v, [(34, f), (-34, f), (88, s), (-88, s), (140, k(.031, .034, .041, .058, .062, .048)), (-140, k(.031, .034, .041, .058, .062, .048))], .003), np.arctan2(u, v)
SF = OL((-.02, .468), (0, .468), (.036, .438, .004), (.047, .37, .02), (.034, .205, .01), (0, .160), (-.02, .160)); SO = OL((.044, .444), (.090, .474, .006), (.116, .41, .02), (.106, .27, .02), (.086, .190, .006), (.042, .206), (.054, .37, .02)); SK = OL((-.034, .440, .01), (.034, .440, .01), (.044, .37, .02), (.034, .24, .01), (.018, .196, .006), (-.018, .196, .006), (-.034, .24, .01), (-.044, .37, .02))
def shin_p(p):
    b, a = shin_b(p); z = p[2]; u, w = a * .054, (np.mod(a, math.tau) - math.pi) * .054; d = np.minimum(shells(b, [(SO(np.abs(u), z), .0060), (SK(w, z), .0055)]), skin(b - .0085 - .0045 * ss(-.0020, .0020, z - .300 - .55 * np.abs(u)), SF(np.abs(u), z), .012))
    d = line(d, np.where(np.abs(u) > .05, z - .350 + .5 * (np.abs(u) - .08), 1.), .0020, .0016); d = I(I(d, kneecut(p, .0500), .002), .0425 - np.hypot(p[1] - H2[1], p[2] - H2[2]), .002)
    y_, z_ = p[1] - H1[1], p[2] - H1[2]; rr = np.hypot(y_, z_); q = np.abs(p[0] - H1[0]); c = skin(rr - .0650 + .20 * q, CAP(q, np.arctan2(z_, y_) * .058), .0100); return np.minimum(d, line(c, np.where(q < .03, z_ - .004 - .5 * q, 1.), .0018, .0015))
def shin_u(p):
    b, a = shin_b(p); d = np.minimum(I(b + .0025 + .0012 * np.sin(a * 14), p[2] - .490, .01), np.minimum(cyl(p, H1, 0, .0445, .034, .006), capsule(p, (H1[0], H1[1], H1[2] - .012), (.092, -.040, .430), .0425, .0500))); return I(d, .152 - p[2], .004)
PLAN = Outline([(.088, -.138, .02), (.113, -.128, .020), (.114, -.060, .05), (.121, .010, .05), (.134, .070, .05), (.126, .122, .03), (.100, .164, .006), (.070, .122, .03), (.052, .070, .05), (.060, -.010, .05), (.061, -.070, .05), (.063, -.128, .020)], .006)
SIDE_ = Outline([(-.150, -.02), (-.146, .022, .02), (-.130, .058, .02), (-.116, .110, .02), (-.112, .20), (-.036, .20), (-.034, .122, .02), (.012, .078, .02), (.070, .047, .02), (.130, .030, .02), (.170, .016, .006), (.172, -.02)], .006)
def foot_b(p): return I(PLAN(p[0], p[1]), SIDE_(p[1], p[2]) + .55 * np.abs(p[0] - .092 - .05 * np.maximum(p[1], 0)) * ss(-.09, -.02, p[1]) - .008, .006)       # a ridge down the instep
def sole(p): return .0005 + .10 * np.maximum(p[1] - .095, 0) + .0030 * bump(p[1] + .018, .035) - p[2]                                  # flat from heel to the ball at y = .095: the gait rolls there
def foot_p(p):
    y, z = p[1], p[2]; d = foot_b(p); c = np.abs(p[0] - .094)
    for i, e in enumerate((y - .108 + .5 * c, y - .064 + .5 * c, y - .020 + .5 * c, y + .092 - .3 * (z - .05))): d = d + .0060 * bump(e, .0020) - .0028 * ss(-.018, 0, e) * ss(.0005, 0, e)     # lames, each lapping the next
    d = d - .0020 * ss(.0150, .0130, z) + .0035 * bump(z - .0165, .0020); d = I(d, z - .152 + .55 * np.maximum(y + .07, 0), .004); d = I(d, .0345 - np.hypot(y - H2[1], z - H2[2] + .004) - .8 * np.maximum(.110 - z, 0), .002); return I(d, sole(p), .002)
def foot_u(p):
    d = I(foot_b(p) + .005, p[2] - .118, .01); d = smin(d, capsule(p, (H2[0], H2[1], .180), (H2[0], H2[1] + .004, .080), .0270, .0310), .012); return I(d + .0012 * np.sin(p[2] * 600), sole(p) + .002, .002)
def ankle_(p): return disc(p, (H2[0], H2[1], H2[2] - .002), 0, .0265, .0315)
# hand: a plated back, four fingers of three links and a thumb, every knuckle a pin. Origin at the wrist, x along it, +z its back
def fingers():
    for y, L, r, sp in ((.0320, (.040, .027, .022), .0098, .10), (.0108, (.045, .030, .023), .0100, .02), (-.0106, (.042, .028, .022), .0096, -.06), (-.0310, (.033, .022, .020), .0086, -.16)): yield (.096 - abs(y - .008) * .16, y, .000), L, r, sp, (.10, .34, .58)
    yield (.030, .034, -.010), (.040, .031, .025), .0108, .82, (.30, .34, .42)
LINKS, PINS = [], []
for o_, L_, r_, sp_, cu_ in fingers():
    a_ = np.array(o_)
    for i_, (l_, c_) in enumerate(zip(L_, cu_)):
        d_ = np.array([math.cos(c_) * math.cos(sp_), math.cos(c_) * math.sin(sp_), -math.sin(c_)]); s_ = np.array([-math.sin(sp_), math.cos(sp_), 0]); b_ = a_ + d_ * l_
        PINS.append((a_ - s_ * r_ * .84, a_ + s_ * r_ * .84, r_ * (.74 - .06 * i_))); LINKS.append((a_ + d_ * r_ * .62, b_ - d_ * r_ * (.62 if i_ < 2 else .1), r_ * (1 - .10 * i_), d_, np.cross(d_, s_))); a_ = b_
def loc(p): return (p[0] - A2[0], p[1] - A2[1], p[2] - A2[2])
PALM = OL((.006, -.026, .008), (.050, -.041, .01), (.088, -.038, .008), (.097, .000, .03), (.092, .040, .008), (.052, .036, .01), (.006, .024, .008))
def hand_p(p):
    q = loc(p); d = None
    for a_, b_, r, t_, n_ in LINKS:
        c = capsule(q, a_, b_, r, r * .92); e = sum((q[i] - (a_[i] + b_[i]) / 2) * F(t_[i]) for i in range(3)); h = np.linalg.norm(b_ - a_) / 2 + r * .20; c = I(c, np.abs(e) - h, .0016)
        w = sum((q[i] - a_[i]) * F(n_[i]) for i in range(3)); c = I(c, np.abs(w) - r * .80, .0016); d = c if d is None else np.minimum(d, c)
    b = I(PALM(q[0], q[1]), np.abs(q[2] - .004 + .5 * q[1] ** 2 / .06) - .0125, .006); b = I(b, -.004 - q[2], .003)
    b = line(b, np.abs(q[1] + .001) - .0105 - .06 * q[0], .003, .0018); b = line(b, q[0] - .030, .003, .0018)
    return np.minimum(d, b)
def hand_u(p):
    q = loc(p); d = I(PALM(q[0], q[1]) + .002, np.abs(q[2] + .004) - .0135, .007); return smin(d, capsule(q, (.022, .020, -.008), (.038, .040, -.012), .0135, .0110), .012)
def hand_k(p):
    q = loc(p); d = chain(q, [(-.021, 0, 0, .0245), (.012, 0, 0, .0205)], .01)
    for a_, b_, r in PINS: d = np.minimum(d, capsule(q, a_, b_, r))
    return d
# ── the cape: one sheet, a grid. cape(u, v): u = 0…1 from the body's right to its left; v = 0 along the lower edge of the wings, where it is
# clamped across the back of both shoulders; 1 at the hem; below 0 the hidden strip inside the wings. At rest it hangs clear of the arms, slit below the hips.
SLIT = .60; NU, NV, NH = 44, 36, 4                             # columns, rows of cloth, rows inside the wings
def hem(s):
    a = np.abs(s); return np.interp(a, [0, .10, .25, .45, .62, .80, 1], [.33, .27, .22, .235, .28, .34, .42]) + np.where(s > 0, .03, 0) + .018 * np.sin(s * 9 + 1) + .030 * (vn(s * 14 + 40, s * 0 + 3.3, s * 0) - .5)
def cape(u, v):
    u, v = np.asarray(u, float), np.asarray(v, float); s = 2 * u - 1; a = np.abs(s); X = -s; k = np.maximum(v, 0); h = np.clip(-v, 0, 1)
    z0 = 1.536 + .016 * h; xw = .170 * a; y0 = lerp(z0, WZ, WC) - (lerp(z0, WZ, WY) - .021) * np.sqrt(np.maximum(1 - (xw / lerp(z0, WZ, WX)) ** 2, 0)); L_ = 1.536 - hem(s); t = k * L_
    f = 1 - np.exp(-t / .060); yy_ = y0 + (-.192 + .020 * a ** 2 - y0) * f - .075 * (t / 1.2) ** 1.25; zz_ = z0 - t
    w = np.interp(t, [0, .10, .30, .60, 1.30], [.170, .184, .198, .214, .262]); A_ = (.0015 + .034 * ss(.0, .60, t)) * (.35 + .65 * ss(.0, .45, a)); ph = u * math.tau * 6.2 + 1.6 * np.sin(u * 8 + 1) + .6 * np.sin(t * 2.9 + u * 7) * ss(0, .3, t) + .6 * np.sin(u * 17 + 2)
    c_ = np.cos(ph); fold = np.power(.5 + .5 * c_, 1.7) * 1.5 + .30 * ss(.1, .5, t) * np.cos(ph * 2.0 + 2 + t * 2)                    # a deep pleat, a shallow one beside it
    x_ = X * w + .55 * A_ * np.sin(ph) * (1 - a ** 4); yy_ = yy_ - A_ * (.1 + fold) + (.010 * (vn(u * 6, t * 4, 1.7 + 0 * u) - .5) + .006 * np.sin(t * 13 + 7 * s + 3 * np.sin(u * 9)) * ss(.0, .2, t) * ss(.9, .3, t)) * (k > 0)
    x_ = x_ + np.sign(X) * .018 * ss(SLIT, 1., k) * ss(.5, .0, a)
    sh = (.40 + .60 * ss(-.15, 1.0, fold)) * (.50 + .50 * ss(.0, .14, t)); g_ = ss(.50, 1.0, k + .45 * (vn(u * 11, t * 3.2, 5.5 + 0 * u) - .5) + .25 * (vn(u * 26, t * 9, 2.2 + 0 * u) - .5)); m_ = .30 * ss(.55, .80, vn(u * 5 + 9, t * 3.5, 8.8 + 0 * u))
    g_ = np.clip(g_ * .92 + m_, 0, 1)[..., None]; col = sh[..., None] * (1 - g_ * (1 - np.array([.36, .270, .200])))                                          # it has dragged: mud and rust climb from the hem
    return np.stack([x_, yy_, zz_], -1), col, np.where(v < 0, -h * .05, t)
SOLIDS = [                                                     # part, material, function, box, voxel, triangles
    ('chest', SATIN, chest_p, (-.21, -.17, 1.12), (.21, .16, 1.50), .0026, 4000), ('chest', SATIN, wings_, (-.29, -.23, 1.48), (.29, .16, 1.70), .0026, 2600), ('chest', RUBBER, chest_u, (-.29, -.17, 1.13), (.29, .13, 1.52), .0036, 2000),
    ('neck', SATIN, cowl_, (-.20, -.19, 1.44), (.20, .14, 1.87), .0026, 4000), ('neck', RUBBER, cowl_u, (-.20, -.18, 1.46), (.20, .13, 1.85), .0026, 600), ('neck', RUBBER, neck_, (-.08, -.10, 1.35), (.08, .08, 1.67), .003, 300), ('neck', GLOSS, cords_, (-.07, -.01, 1.42), (.07, .09, 1.64), .002, 700),
    ('head', DOME, visor_, (-.10, -.12, 1.50), (.10, .15, 1.76), .0018, 2400), ('head', SATIN, helm_p, (-.10, -.12, 1.49), (.10, .15, 1.86), .0020, 4200), ('head', GLOSS, ear_, (-.10, -.02, 1.66), (.10, .04, 1.72), .0014, 250),
    ('belly', SATIN, belly_p, (-.18, -.13, .92), (.18, .14, 1.26), .0026, 2400), ('belly', RUBBER, belly_u, (-.15, -.12, .92), (.15, .11, 1.30), .0034, 1200),
    ('pelvis', SATIN, pelvis_p, (-.13, -.13, .86), (.13, .11, 1.06), .0030, 500), ('pelvis', RUBBER, brief_, (-.16, -.13, .77), (.16, .13, 1.09), .0036, 800),
    ('tabard', SATIN, tabard_, (-.09, .02, .43), (.09, .16, 1.03), .0024, 1400), ('tabard', RUBBER, tabard_u, (-.09, .02, .42), (.09, .16, 1.03), .0026, 250),
    ('shoulder', RUBBER, shoulder_u, (.02, -.13, 1.25), (.30, .06, 1.47), .004, 250), ('pauldron', SATIN, pauldron_, (.02, -.16, 1.31), (.37, .10, 1.56), .0024, 2900),
    ('arm_upper', SATIN, arm_p, (.10, -.16, 1.23), (.46, .08, 1.45), .0024, 2000), ('arm_upper', RUBBER, arm_u, (.12, -.16, 1.24), (.46, .08, 1.45), .0030, 900),
    ('arm_lower', SATIN, fore_p, (.40, -.14, 1.27), (.70, .05, 1.42), .0022, 1200), ('arm_lower', GLOSS, elbow_, (.36, -.11, 1.27), (.46, .00, 1.41), .0024, 250), ('arm_lower', RUBBER, fore_u, (.35, -.13, 1.27), (.67, .05, 1.41), .003, 450),
    ('hand', SATIN, hand_p, (.63, -.09, 1.23), (.86, .10, 1.37), .0018, 900), ('hand', RUBBER, hand_u, (.63, -.09, 1.29), (.76, .04, 1.36), .0026, 120), ('hand', GLOSS, hand_k, (.59, -.09, 1.23), (.84, .09, 1.37), .0020, 350),
    ('leg_upper', SATIN, thigh_p, (-.01, -.14, .50), (.24, .14, 1.06), .0028, 3000), ('leg_upper', RUBBER, thigh_u, (-.01, -.13, .50), (.22, .13, 1.02), .004, 500),
    ('leg_lower', SATIN, shin_p, (.01, -.15, .13), (.17, .07, .60), .0025, 1800), ('leg_lower', GLOSS, knee_, (.01, -.08, .46), (.17, .03, .57), .0024, 220), ('leg_lower', RUBBER, shin_u, (.02, -.15, .13), (.17, .04, .58), .0036, 400),
    ('foot', SATIN, foot_p, (.03, -.17, -.02), (.16, .19, .17), .0024, 1000), ('foot', GLOSS, ankle_, (.03, -.12, .10), (.15, -.02, .20), .0024, 200), ('foot', RUBBER, foot_u, (.03, -.17, -.02), (.16, .19, .22), .0034, 250),
]
# ── records: one solid each
R = []
def add(part, mat, V, Fc, N, f=None, loc=None, side=0): R.append(dict(part=part, mat=mat, V=np.asarray(V, float), F=np.asarray(Fc, int), N=np.asarray(N, float), f=f, loc=loc, side=side)); return R[-1]
def solid(part, mat, f, lo, hi, vox, tris):
    g = norm(f)
    ob = sdf_mesh(part, g, lo, hi, vox, int(tris)); me = ob.data; n = len(me.vertices); V = np.empty(n * 3); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3)
    Fc = np.empty(len(me.polygons) * 3, np.int32); me.polygons.foreach_get('vertices', Fc); bpy.data.objects.remove(ob); bpy.data.meshes.remove(me)
    return add(part, mat, V, Fc.reshape(-1, 3), grad(g, V, .0015), g)
for s in SOLIDS: solid(*s); log(s[0], s[2].__name__, len(R[-1]['F']))



# ── what is buried inside its own part is never seen: drop it
for part in {r['part'] for r in R}:
    S_ = [r for r in R if r['part'] == part]
    for r in S_:
        dead = np.zeros(len(r['F']), bool)
        for q in S_:
            if q is r or q['f'] is None: continue
            dead |= (ev(q['f'], r['V']) < -.004)[r['F']].all(1)
        r['F'] = r['F'][~dead]
R += [dict(r, V=r['V'] * [-1, 1, 1], N=r['N'] * [-1, 1, 1], F=r['F'][:, ::-1], f=(lambda g: (lambda p: g((-p[0], p[1], p[2]))))(r['f']) if r['f'] else None, side=-1) for r in R if r['part'] in PAIR]
for r in R:
    if r['part'] in PAIR and r['side'] == 0: r['side'] = 1
    u_, inv = np.unique(r['F'], return_inverse=True); r['F'] = inv.reshape(-1, 3)
    _, one = np.unique(np.sort(r['F'], 1), axis=0, return_index=True); r['F'] = r['F'][np.sort(one)]                 # decimation can leave a face twice
    for k in ('V', 'N', 'loc'):
        if r[k] is not None: r[k] = r[k][u_]
n_ = sum(len(r['F']) for r in R); log('solids', len(R), 'tris', n_); assert n_ + 2 * NU * (NV + NH) <= 60000


# ── skin: one atlas for everything but the dome ───────────────────────────────────────────────
TMP = tempfile.mkdtemp(prefix='alien3-')
A = [r for r in R if r['mat'] != DOME]; off = np.cumsum([0] + [len(r['V']) for r in A]); foff = np.cumsum([0] + [len(r['F']) for r in A])
V = np.concatenate([r['V'] for r in A]); N = np.concatenate([r['N'] for r in A]); F_ = np.concatenate([r['F'] + o for r, o in zip(A, off)]); FR = np.repeat(np.arange(len(A)), [len(r['F']) for r in A])
me = bpy.data.meshes.new('atlas'); me.from_pydata(V.tolist(), [], F_.tolist()); ob = bpy.data.objects.new('atlas', me); scene.collection.objects.link(ob); me.uv_layers.new(name='uv')
bpy.context.view_layer.objects.active = ob; ob.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=.0, area_weight=.3); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
uv = np.empty(len(F_) * 6); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 3, 2)
me.uv_layers[0].data.foreach_set('uv', uv.ravel()); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=.0016, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
uv = np.empty(len(F_) * 6); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 3, 2); bpy.data.objects.remove(ob)
E1, E2 = V[F_[:, 1]] - V[F_[:, 0]], V[F_[:, 2]] - V[F_[:, 0]]; d1, d2 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]
log('uv fill %.2f · %.0f texels/m' % (np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]).sum() / 2, RES * math.sqrt(np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]).sum() / np.linalg.norm(np.cross(E1, E2), axis=1).sum())))


# the parts as objects: `name` wears the lacquer, `name_x1`… the suit (same atlas, no coat) and the visor
def shade(name, V, N, Fc, uvc=None):
    me = bpy.data.meshes.new(name); me.from_pydata(V.tolist(), [], Fc.tolist())
    if uvc is not None: me.uv_layers.new(name='uv').data.foreach_set('uv', uvc.astype(F).ravel())
    me.shade_smooth(); me.normals_split_custom_set_from_vertices(N.tolist()); return me
OBJ = {}
def node(name, part, side, me, parent):
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o); j = Vector(J[part]); j.x *= side or 1; o.location = j - (Vector(parent['j']) if parent else Vector())
    me.transform(Matrix.Translation(-j)); o['j'] = j[:]; o.parent = parent; OBJ[name] = o; return o
def cat(rs, k): return np.concatenate([r[k] for r in rs])
KIND_ = ['suit', 'lacquer', 'suit', 'suit', 'visor']; LOOSE = {'pauldron': 'shoulder%s_xp', 'tabard': 'pelvis%s_xt'}
def build(part, side):
    sfx = {0: '', 1: '.R', -1: '.L'}[side]; up = UPOF.get(part); par = OBJ[up + (sfx if up in PAIR else '')] if up else None; made = []
    for kind in ('lacquer', 'suit', 'visor'):
        dome = kind == 'visor'; rr = [r for r in R if r['part'] == part and r['side'] == side and KIND_[r['mat']] == kind]
        if not rr: continue
        o = np.cumsum([0] + [len(r['V']) for r in rr]); Fc = np.concatenate([r['F'] + k for r, k in zip(rr, o)])
        ids = [] if dome else [next(k for k, q in enumerate(A) if q is r) for r in rr]
        name = LOOSE.get(part, part + '%s') % sfx; m = shade(name, cat(rr, 'V'), cat(rr, 'N'), Fc, None if dome else np.concatenate([uv[foff[k]:foff[k + 1]] for k in ids]))
        if not made: ob = node(name, part, side, m, par)
        else: ob = bpy.data.objects.new(name + '_x' + str(len(made)), m); scene.collection.objects.link(ob); m.transform(Matrix.Translation(-Vector(made[0]['j']))); ob.parent = made[0]; OBJ[ob.name] = ob
        ob['m'] = kind; ob['fam'] = part + sfx; made.append(ob)
for part in ('pelvis', 'tabard', 'belly', 'chest', 'neck', 'head'): build(part, 0)
for s_ in (1, -1):
    for part in PAIR: build(part, s_)
bpy.context.view_layer.update()

# occlusion: each part shades only itself (the joints move)
scene.render.engine = 'CYCLES'; scene.cycles.samples = 24 if PREVIEW else 64
try:
    pf = bpy.context.preferences.addons['cycles'].preferences; pf.compute_device_type = 'METAL'; pf.get_devices(); [setattr(d, 'use', True) for d in pf.devices]; scene.cycles.device = 'GPU'
except Exception as e: print('cpu', e)
wd = bpy.data.worlds.new('w'); scene.world = wd; wd.light_settings.distance = .09
AOR = RES // 2; img = bpy.data.images.new('ao', AOR, AOR, float_buffer=True); img.generated_color = (1, 1, 1, 1)
mb = bpy.data.materials.new('bake'); mb.use_nodes = True; tn = mb.node_tree.nodes.new('ShaderNodeTexImage'); tn.image = img; mb.node_tree.nodes.active = tn
for o in OBJ.values(): o.data.materials.append(mb); o.hide_render = True
first = True
for o in OBJ.values():
    fam = [q for q in OBJ.values() if q['fam'] == o['fam']]
    for q in fam: q.hide_render = False
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    if o['m'] != 'visor': bpy.ops.object.bake(type='AO', margin=3, use_clear=first); first = False
    for q in fam: q.hide_render = True
for o in OBJ.values(): o.hide_render = False; o.data.materials.clear()
ao = np.empty(AOR * AOR * 4, F); img.pixels.foreach_get(ao); ao = ao.reshape(AOR, AOR, 4)[::-1, :, 0].copy(); log('ao')

# ── texels: which triangle, where on it (as ship.py does)
UV = np.stack([uv[..., 0], 1 - uv[..., 1]], -1); px = UV * RES - .5
lo = np.floor(px.min(1) - .8).astype(int); hi = np.ceil(px.max(1) + .8).astype(int); w = hi - lo + 1; cnt = w[:, 0] * w[:, 1]; cum = np.cumsum(cnt)
TRI_ = np.full((RES, RES), -1, np.int32); BA = np.zeros((RES, RES, 2), F)
den = (px[:, 1, 0] - px[:, 0, 0]) * (px[:, 2, 1] - px[:, 0, 1]) - (px[:, 2, 0] - px[:, 0, 0]) * (px[:, 1, 1] - px[:, 0, 1]); den = np.where(np.abs(den) < 1e-9, 1e-9, den)
for strict in (False, True):
    s0 = 0
    while s0 < len(F_):
        s1 = max(s0 + 1, np.searchsorted(cum, (cum[s0 - 1] if s0 else 0) + 4_000_000)); ids = np.arange(s0, s1); c = cnt[ids]; t = np.repeat(ids, c); k = np.arange(c.sum()) - np.repeat(np.cumsum(c) - c, c)
        X_ = lo[t, 0] + k % w[t, 0]; Y_ = lo[t, 1] + k // w[t, 0]; dx, dy = X_ - px[t, 0, 0], Y_ - px[t, 0, 1]
        b1 = (dx * (px[t, 2, 1] - px[t, 0, 1]) - dy * (px[t, 2, 0] - px[t, 0, 0])) / den[t]; b2 = (dy * (px[t, 1, 0] - px[t, 0, 0]) - dx * (px[t, 1, 1] - px[t, 0, 1])) / den[t]
        if strict: ok = (b1 >= -1e-4) & (b2 >= -1e-4) & (b1 + b2 <= 1.0001)
        else: tol = .75 / np.sqrt(np.abs(den[t]) + 1e-6); ok = (b1 > -tol) & (b2 > -tol) & (b1 + b2 < 1 + tol) & (np.abs(den[t]) > .05)
        ok &= (X_ >= 0) & (Y_ >= 0) & (X_ < RES) & (Y_ < RES); TRI_[Y_[ok], X_[ok]] = t[ok]; BA[Y_[ok], X_[ok], 0] = b1[ok]; BA[Y_[ok], X_[ok], 1] = b2[ok]; s0 = s1
yy, xx = np.where(TRI_ >= 0); t = TRI_[yy, xx]; b = BA[yy, xx].astype(np.float64); b = np.stack([1 - b[:, 0] - b[:, 1], b[:, 0], b[:, 1]], 1)
Pt = (V[F_[t]] * b[..., None]).sum(1); Ni = (N[F_[t]] * b[..., None]).sum(1); Ni /= np.linalg.norm(Ni, axis=1, keepdims=True); Nt = Ni.copy(); rec = FR[t]
LAP = np.zeros(len(t), F)
for i, r in enumerate(A):                                      # the true normal and how sharply it bends, from the function itself
    q = np.where(rec == i)[0]
    if r['f'] is None or not len(q): continue
    p_ = Pt[q]; c0 = ev(r['f'], p_); p_ = p_ - Ni[q] * np.clip(c0, -.002, .002)[:, None]; h = .0010; c0 = ev(r['f'], p_); g = np.empty_like(p_); s = -6 * c0
    for k in range(3): e = np.eye(3)[k] * h; a_, b_ = ev(r['f'], p_ + e), ev(r['f'], p_ - e); g[:, k] = a_ - b_; s = s + a_ + b_
    Nt[q] = g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-12); LAP[q] = s / h ** 2
bad = (Nt * Ni).sum(1) < .25; Nt[bad] = Ni[bad]; log('texels', len(t))

# ── paint: at the texel's own point in space. The lacquer: dark where it pools, rubbed to a warm red clay on the edges, pale where it is scratched
x, y, z = Pt.T.astype(F); KIND = np.array([r['mat'] for r in A])[rec]; PART = np.array([r['part'] for r in A])[rec]; occ = ao[yy // 2, xx // 2]
par = lambda fn, *a: np.concatenate(list(POOL.map(lambda s: fn(*[q[s:s + 200_000] for q in a]), range(0, len(a[0]), 200_000))))
n1, n2, n3 = par(lambda a, b_, c: fbm(a, b_, c, 6., 4), x, y, z), par(lambda a, b_, c: fbm(a, b_, c, 30., 4), x, y, z), par(lambda a, b_, c: fbm(a, b_, c, 170., 3), x, y, z)
sat, glo, rub = KIND == SATIN, KIND == GLOSS, KIND == RUBBER
base = np.array([[.0042, .0170, .0190], [.049, .0100, .0080], [.0075, .0100, .0110], [.09, .088, .085]], F)[KIND] * (.75 + .5 * n2)[:, None]
rough = np.array([.56, .46, .26, .36], F)[KIND] + np.array([.10, .16, .10, .1], F)[KIND] * (n2 - .5) * 2 + sat * .10 * ss(.45, .70, n1)
metal = np.zeros(len(t), F); H = rub * .0002 * (n3 - .5)
mix = lambda a, c, k: a + (np.asarray(c, F) - a) * k[:, None]
hard = ~rub; edge = ss(110, 330, LAP) * hard; sunk = ss(-90, -420, LAP)
wear = edge * (.16 + .84 * ss(.45, .60, .5 * n1 + .5 * n2 + .15 * (n3 - .5))) * np.where(sat, .90, .30)
chip = sat * ss(.722, .738, .50 * n3 + .50 * n2 + .05 * (n1 - .5))                                       # nicks
sc = np.zeros(len(t), F)                                       # scuffs: short, in a few directions, in patches
for (a, b_, c), s_ in (((.8, .3, .5), 95.), ((.3, .2, -.93), 120.), ((-.6, .5, .62), 80.)):
    al, ac = x * a + y * b_ + z * c, x * c - z * a + y * .4; sc = np.maximum(sc, par(lambda p, q, k: ss(.88, .94, vn(p * s_ * 4.0, q * 16., k * 12. + s_)) * ss(.58, .74, vn(q * 11 + s_, p * 13, k * 7.)), ac, al, y))
sc = np.maximum(sc, 1.4 * par(lambda p, q, k: ss(.95, .975, vn(p * 330., q * 9., k * 60.)) * ss(.55, .70, vn(p * 9 + 3, q * 7., k * 7.)), x, z, y)); sc = sc * sat * .7                        # and long ones, straight down
bare = np.clip(np.maximum.reduce([wear, chip * .8, sc * .55]), 0, 1); seam_ = sunk * sat * ss(.55, .63, .6 * n2 + .4 * n1); base = mix(base, (.150, .050, .034), wear * sat); base = mix(base, (.270, .210, .180), np.maximum(np.maximum(chip * .7, sc * 1.2), seam_ * .75)); base = mix(base, (.09, .10, .10), wear * glo); rough = rough + (.52 - rough) * bare; H -= (chip * .0005 + sc * .0001)
base = mix(base, (.0075, .0030, .0030), sunk * sat * (1 - bare) * (1 - seam_) * .92); base = mix(base, (.0022, .0045, .0050), sunk * ~sat * .8); rough = rough + (.85 - rough) * sunk * (1 - bare) * .8
dust = ss(.80, .35, occ) * ss(.35, .65, n2); base = mix(base, (.020, .0062, .0054), dust * .5 * sat); road = ss(.42, .02, z) * (.35 + .65 * n2) * .45; base = mix(base, (.075, .058, .046), road); rough = rough + (.8 - rough) * road; rough = np.where(PART == 'foot', rough + .12, rough) + dust * .18 * hard; log('painted', 'worn %.3f' % bare.mean())

# ── normals in the frame three.js derives from the UVs; then the maps
def grid(v, fill=0.0): a = np.full((RES, RES), fill, F); a[yy, xx] = v; return a
cov = grid(np.ones(len(t)))
def spread(im, it):
    c = cov.copy()
    for _ in range(it):
        s, k = 0, 0
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)): r = np.roll(c, (dy, dx), (0, 1)); k = k + r; s = s + np.roll(im, (dy, dx), (0, 1)) * r[..., None]
        new = (c == 0) & (k > 0); im[new] = s[new] / k[new][:, None]; c[new] = 1
    return im
hy, hx = np.gradient(spread(grid(H)[..., None], 2)[..., 0]); hx, hy = hx[yy, xx] * RES, hy[yy, xx] * RES
e1, e2 = E1[t], E2[t]; U1, U2 = (UV[:, 1] - UV[:, 0])[t], (UV[:, 2] - UV[:, 0])[t]; fN = np.cross(e1, e2)
q1, q0 = np.cross(e2, Ni), np.cross(Ni, e1); Tn, Bn = q1 * U1[:, :1] + q0 * U2[:, :1], q1 * U1[:, 1:] + q0 * U2[:, 1:]; dn = np.maximum((fN * Ni).sum(1, keepdims=True), 1e-9)
nw = Nt - np.clip(Tn / dn * hx[:, None] + Bn / dn * hy[:, None], -.8, .8); nw /= np.linalg.norm(nw, axis=1, keepdims=True)
sc_ = 1 / np.sqrt(np.maximum(np.maximum((Tn ** 2).sum(1), (Bn ** 2).sum(1)), 1e-20))[:, None]; Tn, Bn = Tn * sc_, Bn * sc_
tt, bb, tb, nt_, nb_ = (Tn * Tn).sum(1), (Bn * Bn).sum(1), (Tn * Bn).sum(1), (nw * Tn).sum(1), (nw * Bn).sum(1); dt = np.maximum(tt * bb - tb ** 2, 1e-4)
nts = np.stack([(nt_ * bb - nb_ * tb) / dt, -(nb_ * tt - nt_ * tb) / dt, np.maximum((nw * Ni).sum(1), .05)], 1); nts /= np.linalg.norm(nts, axis=1, keepdims=True)    # glTF: +Y up
srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 1e-6), 1 / 2.4) - .055)
def image(name, im, colour=False):                             # im: rows from the top
    g = bpy.data.images.new(name, im.shape[1], im.shape[0]); q = np.ones((*im.shape[:2], 4), F); q[..., :3] = np.clip(im[::-1], 0, 1); g.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    g.pixels.foreach_set(q.ravel()); g.filepath_raw = os.path.join(TMP, name + '.png'); g.file_format = 'PNG'; g.save(); return g
def full(arr, fill): im = np.full((RES, RES, 3), fill, F); im[yy, xx] = arr; return spread(im, 6)
aof = np.clip(.30 + .70 * occ, 0, 1)
I_base, I_nrm = image('a3-base', srgb(full(base * (.45 + .55 * occ)[:, None], .3)), True), image('a3-normal', full(nts * .5 + .5, (.5, .5, 1)))
half = lambda im: (im[::2, ::2] + im[1::2, ::2] + im[::2, 1::2] + im[1::2, 1::2]) / 4
I_orm = image('a3-orm', half(full(np.stack([aof, np.clip(rough, .10, .95), metal], 1), .5))); log('maps')
# ── the cape's mesh
vs = np.concatenate([-np.linspace(1, 0, NH, endpoint=False), np.linspace(0, 1, NV + 1) ** 1.0]); us = np.linspace(0, 1, NU + 1); CV, CF, idx = [], [], {}
def cv(i, j, half):                                            # below the slit the middle column is two: one for each tail
    key = (i, j, half if i == NU // 2 and vs[j] > SLIT + 1e-6 else 0)
    if key not in idx: idx[key] = len(CV); CV.append((us[i] + (1e-5 * key[2]), vs[j]))
    return idx[key]
for j in range(len(vs) - 1):
    for i in range(NU): h_ = -1 if i < NU // 2 else 1; a_, b_, c_, d_ = cv(i, j, h_), cv(i + 1, j, h_), cv(i + 1, j + 1, h_), cv(i, j + 1, h_); CF += [(a_, b_, c_), (a_, c_, d_)] if (i + j) % 2 else [(a_, b_, d_), (b_, c_, d_)]
CV, CF = np.array(CV), np.array(CF); P_, sh_, along = cape(CV[:, 0], CV[:, 1])
e = 1.5e-3; du = cape(np.clip(CV[:, 0] + e, 0, 1), CV[:, 1])[0] - cape(np.clip(CV[:, 0] - e, 0, 1), CV[:, 1])[0]; top = CV[:, 1] <= 0; dv = cape(CV[:, 0], np.where(top, np.minimum(CV[:, 1] + 8 * e, -1e-6), CV[:, 1] + 4 * e))[0] - cape(CV[:, 0], np.where(top, CV[:, 1] - 8 * e, np.maximum(CV[:, 1] - 4 * e, 0)))[0]
CN = np.cross(du, dv); CN /= np.maximum(np.linalg.norm(CN, axis=1, keepdims=True), 1e-9); fn = np.cross(P_[CF[:, 1]] - P_[CF[:, 0]], P_[CF[:, 2]] - P_[CF[:, 0]])
low = np.where(CV[:, 1] > .2)[0]; CN *= 1 if CN[low, 1].mean() < 0 else -1; CF = CF[:, ::-1] if (fn * CN[CF[:, 0]]).sum(1).mean() < 0 else CF
last = np.where(CV[:, 1] > .999)[0]; P_[last, 2] += np.random.default_rng(7).uniform(-.020, .022, len(last))               # torn, not cut
me = shade('cape', P_, CN, CF, None); lp = CF.ravel(); TILE = .012
me.uv_layers.new(name='uv').data.foreach_set('uv', np.stack([CV[lp, 0] * .46 / TILE, along[lp] / TILE], -1).astype(F).ravel())
me.uv_layers.new(name='cape').data.foreach_set('uv', np.stack([CV[lp, 0], 1 - CV[lp, 1]], -1).astype(F).ravel())       # glTF flips v: this comes out as (u, v) in TEXCOORD_1
me.uv_layers['uv'].active_render = True; me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', np.concatenate([np.clip(sh_, 0, 1), np.ones((len(sh_), 1))], 1).astype(F).ravel())
me.transform(Matrix.Translation(-Vector(J['chest']))); ob = bpy.data.objects.new('cape', me); scene.collection.objects.link(ob); ob.parent = OBJ['chest']; ob['m'] = 'cloth'; OBJ['cape'] = ob; log('cape', len(CF))
# its weave: 2/2 twill, eight threads to the tile, with the nap of wool
K = 256; g_ = (np.arange(K) + .5) / K * 8; gx, gy = np.meshgrid(g_, g_); ci, cj = np.floor(gx).astype(int), np.floor(gy).astype(int); warp = ((ci - cj) % 4) < 2
fx, fy = gx - ci - .5, gy - cj - .5; a_ = np.where(warp, fx, fy); nx_, ny_ = np.where(warp, a_ * 1.05, 0), np.where(warp, 0, a_ * 1.05)
rg = np.random.default_rng(3); fz = np.fft.ifft2(np.fft.fft2(rg.standard_normal((K, K))) * np.exp(-((np.fft.fftfreq(K)[:, None] ** 2 + np.fft.fftfreq(K)[None] ** 2) / .010))).real; fz /= fz.std()
nx_, ny_ = nx_ * .34 + .10 * fz, ny_ * .34 + .10 * np.roll(fz, 91, 0); nz = 1 / np.sqrt(1 + nx_ ** 2 + ny_ ** 2)
cb = np.where(warp, .40, .34) * (.55 + .45 * ss(.5, .30, np.abs(a_))) * (1 + .12 * fz)
I_cb, I_cn = image('a3-weave', srgb(np.clip(np.stack([cb * 1.04, cb * .965, cb * .83], -1), 0, 1)), True), image('a3-weave-n', np.stack([nx_ * nz, -ny_ * nz, nz], -1) * .5 + .5)

def material(name, bi, ni, oi=None, rough=.4, vcol=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; bs = nt.nodes['Principled BSDF']; L = nt.links.new
    def tex(i): n = nt.nodes.new('ShaderNodeTexImage'); n.image = i; return n
    n = tex(ni); nm_ = nt.nodes.new('ShaderNodeNormalMap'); L(n.outputs[0], nm_.inputs['Color']); L(nm_.outputs[0], bs.inputs['Normal'])
    bt = tex(bi); src = bt.outputs[0]
    if vcol: a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Color'; mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1; L(src, mx.inputs[6]); L(a.outputs[0], mx.inputs[7]); src = mx.outputs[2]
    L(src, bs.inputs['Base Color']); bs.inputs['Roughness'].default_value = rough; bs.inputs['Metallic'].default_value = 0
    if oi:
        n = tex(oi); sp = nt.nodes.new('ShaderNodeSeparateColor'); L(n.outputs[0], sp.inputs[0]); L(sp.outputs[1], bs.inputs['Roughness']); L(sp.outputs[2], bs.inputs['Metallic'])
        gr = bpy.data.node_groups.get('glTF Material Output') or bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
        if not gr.interface.items_tree: gr.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
        g = nt.nodes.new('ShaderNodeGroup'); g.node_tree = gr; L(sp.outputs[0], g.inputs['Occlusion'])
    return m
M_ = {'lacquer': material('lacquer', I_base, I_nrm, I_orm), 'suit': material('suit', I_base, I_nrm, I_orm), 'cloth': material('cloth', I_cb, I_cn, None, .88, True)}
bs = M_['lacquer'].node_tree.nodes['Principled BSDF']; bs.inputs['Coat Weight'].default_value = .70; bs.inputs['Coat Roughness'].default_value = .24; bs.inputs['Coat IOR'].default_value = 1.5
m = M_['visor'] = bpy.data.materials.new('visor'); m.use_nodes = True; bs = m.node_tree.nodes['Principled BSDF']; bs.inputs['Base Color'].default_value = (.0035, .0045, .0050, 1); bs.inputs['Roughness'].default_value = .16
bs.inputs['Coat Weight'].default_value = 1; bs.inputs['Coat Roughness'].default_value = .05; bs.inputs['Coat IOR'].default_value = 1.5
for m in M_.values(): m.use_backface_culling = m.name != 'cloth'
for o in OBJ.values(): o.data.materials.append(M_[o['m']])

# ── out
for o in OBJ.values():
    for k in list(o.keys()): del o[k]
tris = sum(len(o.data.polygons) for o in OBJ.values()); log('TRIS', tris, {n: len(o.data.polygons) for n, o in OBJ.items() if not n.endswith('.L')})
assert tris <= 60000 and all(len(o.data.materials) == 1 for o in OBJ.values())
bpy.ops.object.select_all(action='SELECT')
def slim(path):                                                # normals in bytes, atlas UVs in shorts (KHR_mesh_quantization, which three.js reads); the dome and the cape stay whole
    b = open(path, 'rb').read(); n = int.from_bytes(b[12:16], 'little'); G = json.loads(b[20:20 + n]); bin_ = b[28 + n:]; mats = [m['name'] for m in G['materials']]; AC = G['accessors']; new = {}
    for m in G['meshes']:
        for q in m['primitives']:
            if mats[q['material']] not in ('lacquer', 'suit'): continue
            for k, ct in (('NORMAL', 5120), ('TEXCOORD_0', 5123)):
                a = AC[q['attributes'][k]]; v = G['bufferViews'][a['bufferView']]; w = 3 if k == 'NORMAL' else 2; o = v.get('byteOffset', 0) + a.get('byteOffset', 0); x = np.frombuffer(bin_, '<f4', a['count'] * w, o).reshape(-1, w)
                if k == 'NORMAL': y = np.zeros((len(x), 4), np.int8); y[:, :3] = np.round(x * 127); v['byteStride'] = 4
                else: assert x.min() >= 0 and x.max() <= 1; y = np.round(x * 65535).astype('<u2')
                new[a['bufferView']] = y.tobytes(); a.update(componentType=ct, normalized=True); a.pop('min', 0); a.pop('max', 0)
    out = b''
    for i, v in enumerate(G['bufferViews']): d = new.get(i) or bin_[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]; v.update(byteOffset=len(out), byteLength=len(d)); out += d + b'\0' * (-len(d) % 4)
    G['buffers'][0]['byteLength'] = len(out)
    for k in ('extensionsUsed', 'extensionsRequired'): G[k] = sorted(set(G.get(k, [])) | {'KHR_mesh_quantization'})
    j = json.dumps(G, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
    open(path, 'wb').write(b'glTF' + (2).to_bytes(4, 'little') + (28 + len(j) + len(out)).to_bytes(4, 'little') + len(j).to_bytes(4, 'little') + b'JSON' + j + len(out).to_bytes(4, 'little') + b'BIN\0' + out)
for Q in (80, 72, 64, 56, 48):
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=False, export_yup=True, export_materials='EXPORT', export_normals=True, export_texcoords=True, export_animations=False,
                          export_image_format='WEBP', export_image_quality=Q, export_vertex_color='MATERIAL', export_all_vertex_colors=False)
    slim(OUT); log('GLB', Q, os.path.getsize(OUT))
    if os.path.getsize(OUT) <= 2_480_000: break

if RENDER:                                                     # the reference's three views: arms hanging a little out, a soft box each side, warm grey paper
    rot = lambda n, ax_, d: setattr(OBJ[n], 'rotation_euler', [math.radians(d) if i == ax_ else OBJ[n].rotation_euler[i] for i in range(3)])
    for s_, q in ((1, '.R'), (-1, '.L')): rot('shoulder' + q, 1, 5 * s_); rot('arm_upper' + q, 1, 62 * s_); rot('arm_lower' + q, 1, 8 * s_); rot('arm_lower' + q, 2, 14 * s_); rot('leg_upper' + q, 1, -3 * s_); rot('foot' + q, 1, 3 * s_)
    wd.use_nodes = True; bg = wd.node_tree.nodes.get('Background') or wd.node_tree.nodes.new('ShaderNodeBackground'); bg.inputs[0].default_value = (.215, .235, .25, 1); lp = wd.node_tree.nodes.new('ShaderNodeLightPath'); mr = wd.node_tree.nodes.new('ShaderNodeMapRange'); mr.inputs[3].default_value = .35; mr.inputs[4].default_value = .75; wd.node_tree.links.new(lp.outputs[0], mr.inputs[0]); wd.node_tree.links.new(mr.outputs[0], bg.inputs[1])
    def area(loc, to, size, e): l = bpy.data.lights.new('l', 'AREA'); l.size = size; l.energy = e; o = bpy.data.objects.new('l', l); scene.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return o
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam; cam.data.sensor_fit = 'VERTICAL'; cam.data.sensor_height = 36
    scene.view_settings.view_transform = 'Standard'; scene.cycles.samples = 40; scene.cycles.use_denoising = True; scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 88
    lights = []
    def shot(name, deg, to=(0, 0, .925), fov_h=1.96, W_=640, H_=1340, up=.15, dist=8):
        for l in lights: bpy.data.objects.remove(l)
        a = math.radians(deg); d = Vector((math.sin(a), math.cos(a), 0)); s = Vector((d.y, -d.x, 0)); to = Vector(to); loc = to + d * dist + Vector((0, 0, up))
        lights[:] = [area(to + d * 2.0 + s * 1.6 + Vector((0, 0, 2.4)), to + Vector((0, 0, .3)), 1.1, 150), area(to - d * 1.4 - s * 2.4 + Vector((0, 0, 1.2)), to, 1.4, 170), area(to - d * 1.6 + s * 2.4 + Vector((0, 0, 1.3)), to, 1.2, 130)]
        cam.location = loc; cam.rotation_euler = (to - loc).to_track_quat('-Z', 'Y').to_euler(); cam.data.angle = 2 * math.atan(fov_h / 2 / dist)
        scene.render.resolution_x, scene.render.resolution_y = W_, H_; scene.render.filepath = os.path.join(RENDER, name + '.jpg'); bpy.ops.render.render(write_still=True)
    want = os.environ.get('VIEWS', 'ref,front,side,back,head,poses').split(',')
    if 'ref' in want: shot('alien3-ref', -13, (0, 0, 1.241), 1.632, 800, 1200, .1)
    if 'front' in want: shot('alien3-front', 0)
    if 'side' in want: shot('alien3-side', 48)
    if 'back' in want: shot('alien3-back', 205)
    if 'head' in want: shot('alien3-head', -28, (0, 0, 1.58), .56, 900, 900)
    if 'poses' in want:                                        # the joints, bent as far as the game bends them
        rot('leg_upper.R', 0, 105); rot('leg_lower.R', 0, -115); rot('pelvis_xt', 0, 105); shot('alien3-j-hip', 60, (0, .1, .95), 1.0, 700, 700); shot('alien3-j-knee', 95, (0, .4, .85), .7, 700, 700)
        rot('arm_lower.L', 2, -115); shot('alien3-j-elbow', -60, (-.3, .05, 1.2), .6, 700, 700)
        rot('arm_upper.R', 1, -40); rot('arm_lower.R', 2, 60); rot('shoulder.R_xp', 1, -30); shot('alien3-j-arm', 25, (.2, 0, 1.45), .8, 700, 700); shot('alien3-j-arm-back', 200, (.2, 0, 1.45), .8, 700, 700)
    log('renders')
shutil.rmtree(TMP, ignore_errors=True)
print('VOID:LINE alien3 ok')
