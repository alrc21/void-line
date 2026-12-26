# VOID: L.I.N.E — subject "alien2": black articulated armour, a faceless gloss dome, discs on the hinges, a hooded cape.
# Run: Blender -b -P blender/alien2.py             → src/models/avatar-alien2.glb
#      … -- --preview (rough occlusion, faster) · --render DIR (the reference's three views; VIEWS=front,side,back,head)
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
RES = int(os.environ.get('RES', 1024 if PREVIEW else 2048)); OUT = os.path.join(ROOT, 'src/models/avatar-alien2.glb')
bpy.ops.wm.read_factory_settings(use_empty=True); scene = bpy.context.scene

# ── joints (body space) and hierarchy
J = {'pelvis': (0, 0, 1.0), 'belly': (0, 0, 1.0), 'chest': (0, 0, 1.177), 'neck': (0, -.008, 1.452), 'head': (0, .024, 1.550),
     'shoulder': (.157, -.025, 1.384), 'arm_upper': (.214, -.0265, 1.3345), 'arm_lower': (.409, -.0595, 1.3415), 'hand': (.643, -.0265, 1.3345),
     'leg_upper': (.088, -.001, .905), 'leg_lower': (.090, -.024, .515), 'foot': (.088, -.070, .148)}
UPOF = {'belly': 'pelvis', 'chest': 'belly', 'neck': 'chest', 'head': 'neck', 'shoulder': 'chest', 'arm_upper': 'shoulder', 'arm_lower': 'arm_upper',
        'hand': 'arm_lower', 'leg_upper': 'pelvis', 'leg_lower': 'leg_upper', 'foot': 'leg_lower'}
PAIR = ('shoulder', 'arm_upper', 'arm_lower', 'hand', 'leg_upper', 'leg_lower', 'foot')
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
def lerp(t, K, V): return np.interp(t, K, V).astype(F)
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
def hipball(p): return egg(p, H0, (.080, .100, .100), (.100, .100, .100), 2.0)
# head: one smooth body, a tapered egg lying from the back of the crown to the chin
EC, EL, ERX, ERY = (0, .030, 1.627), .188, .0790, .0960; ED = np.array([0, .50, -.866]); ED /= np.linalg.norm(ED)
def egg_(p, g=0.):
    y, z = p[1] - EC[1], p[2] - EC[2]; s = (y * ED[1] + z * ED[2]) / (EL - g); v = (-y * ED[2] + z * ED[1]); t = np.maximum(1 - .36 * s - .05 * s * s, .15)
    return (np.sqrt((p[0] / ((ERX - g) * t)) ** 2 + (v / ((ERY - g) * t)) ** 2 + s * s + 1e-9) - 1) * .07
SEAM = lambda p: plane(p, (0, -1, .10), (0, -.030, 1.70))    # behind this the skull is open
JAW = lambda p: plane(p, (0, -.62, -.785), (0, .030, 1.572))    # and under this
def dome_(p):
    d = I(egg_(p), SEAM(p), .003); d = I(d, JAW(p) + .10 * np.abs(p[0]), .003)
    return I(d, 1.496 - p[2] + .10 * (p[1] - .12), .004)
def skull_(p):
    q = ax(p); d = egg_(p, .0065); d = I(d, 1.512 - p[2], .004)
    d = smin(d, ell(q, (.030, -.066, 1.690), (.024, .020, .030)), .012)                                  # two lobes at the back
    d = line(d, q[0], .003, .002); d = line(d, p[2] - 1.735 + .3 * q[0], .002)
    return smin(d, chain(q, [(.052, .000, 1.640, .016), (.046, .045, 1.575, .013), (.022, .088, 1.522, .010)], .02), .010)        # the jaw
def neck_(p):
    d = chain(p, [(0, -.026, 1.42, .056), (0, -.006, 1.50, .046), (0, .010, 1.610, .040)], .02)
    return d + .0016 * np.sin(p[2] * 520) * ss(-.02, .02, p[1])
def struts_(p):                                                # two broad struts from behind the jaw down into the collar
    q = ax(p); d = chain(q, [(.050, .006, 1.640, .016), (.053, .018, 1.560, .0165), (.049, .034, 1.490, .0185), (.040, .042, 1.440, .018)], .015); d = np.maximum(d, q[0] - .0655 + .10 * np.maximum(1.56 - p[2], 0))
    d = line(d, p[1] - .020 + .22 * (p[2] - 1.56), .003, .002); return line(d, p[2] - 1.492, .003, .002)
def tendons_(p):                                               # the cables of the nape
    q = ax(p); c = np.minimum(chain(q, [(.018, -.064, 1.680, .0085), (.022, -.088, 1.620, .0085), (.022, -.092, 1.550, .0085), (.026, -.094, 1.470, .0085)], .01),
                   chain(q, [(.046, -.040, 1.670, .0080), (.052, -.066, 1.610, .0080), (.052, -.074, 1.540, .0080), (.060, -.080, 1.460, .0080)], .01))
    return c
# trunk
def torso(p):
    q = ax(p); d = ell(p, (0, -.018, 1.330), (.160, .108, .175), 2.3)
    d = smin(d, ell(q, (.090, -.070, 1.355), (.088, .072, .118)), .05)       # scapula and lat
    d = smin(d, ell(q, (.080, .036, 1.352), (.100, .068, .090), 2.3), .035)  # pec: a slab
    d = smin(d, ell(q, (.062, -.045, 1.450), (.088, .060, .052)), .05)       # trapezius
    return smin(d, ell(p, (0, -.006, 1.205), (.138, .098, .085), 2.3), .03)
def frontal(p, *L):                                            # outlines drawn on the front (y > 0) or, with neg, on the back
    q = ax(p); return [(np.maximum(o(q[0], q[2]), .004 - p[1]), t) for o, t in L]
def dorsal(p, *L):
    q = ax(p); return [(np.maximum(o(q[0], q[2]), .004 + p[1]), t) for o, t in L]
PEC1 = OL((.041, 1.446), (.080, 1.482, .006), (.142, 1.432, .02), (.182, 1.352, .008), (.151, 1.320, .006))
PEC2 = OL((.0165, 1.420), (.034, 1.438), (.142, 1.313, .004), (.122, 1.294, .006), (.050, 1.284, .012), (.0165, 1.312, .006))
STERN = OL((-.03, 1.412), (.0105, 1.412), (.0105, 1.322), (-.03, 1.322)); HEX = OL((-.03, 1.302), (.026, 1.302), (.047, 1.277, .004), (.029, 1.232), (-.03, 1.232))
RIB1 = OL((.037, 1.232), (.055, 1.272, .004), (.125, 1.283, .012), (.150, 1.262, .006), (.110, 1.232, .02), (.078, 1.204, .02), (.027, 1.176, .003), (.024, 1.205))
RIB2 = OL((.158, 1.252), (.120, 1.228, .02), (.094, 1.202, .02), (.104, 1.178, .01), (.150, 1.196, .01), (.170, 1.240))
def chest_p(p):                                                # the plates
    d = shells(torso(p), frontal(p, (PEC1, .0125), (PEC2, .0120), (STERN, .003), (HEX, .008), (RIB1, .010), (RIB2, .008)) +
               dorsal(p, (SCAP, .010), (LAT, .008), (SPINE, .008)))
    return d
SCAP = OL((.030, 1.470, .01), (.100, 1.475, .02), (.140, 1.420, .02), (.150, 1.340, .01), (.060, 1.290, .01), (.030, 1.350, .01))
LAT = OL((.030, 1.330), (.056, 1.276, .01), (.152, 1.328, .01), (.160, 1.240, .02), (.120, 1.186, .01), (.050, 1.180, .01), (.030, 1.200)); SPINE = OL((-.03, 1.46), (.022, 1.46), (.022, 1.17), (-.03, 1.17))
def chest_u(p):                                                # the suit under them, and the socket the arm's ball turns in
    q = ax(p); d = torso(p); d = smin(d, sph(q, A0) - .087, .035)
    d = d + .0007 * np.sin(p[2] * 420) * ss(1.30, 1.25, p[2])
    return I(d, 1.150 - p[2], .01)
def collar_(p):                                                # blocks that carry the neck: a gorget, open at the front, and the clasps of the cape
    q = ax(p); d = chain(q, [(.044, .062, 1.446, .015), (.078, .020, 1.480, .019), (.086, -.030, 1.506, .019), (.052, -.082, 1.506, .017), (0, -.094, 1.500, .016)], .012)
    d = line(d, q[0] - .050, .003, .002); d = line(d, p[1] + .002, .003, .002)
    d = np.minimum(d, box(p, (0, .080, 1.436), (.017, .014, .012), .004)); d = np.minimum(d, disc(q, (.104, .046, 1.466), 1, .0165, .020))
    return np.minimum(d, box(q, (.106, .030, 1.466), (.020, .020, .017), .004))
def shoulder_u(p): return smin(ell(p, (.120, -.038, 1.405), (.080, .076, .056)), sph(p, A0) - .0915, .05)
TRAP = OL((.058, -.105, .01), (.058, .018, .01), (.092, .046, .01), (.150, .036, .02), (.176, -.02, .02), (.166, -.105, .02))
def shoulder_p(p):
    b = ell(p, (.112, -.036, 1.408), (.082, .080, .060)); d = shells(b, [(np.maximum(TRAP(p[0], p[1]), 1.42 - p[2]), .007)])
    return line(d, p[1] + .020 - .5 * (p[0] - .11), .003, .002)
# arm, hanging: +x here points down, +z out, +y forward. phi runs round it from the outside to the front
def dell(p): return smin(sph(p, A0) - .0985, ell(p, (.262, -.030, 1.352), (.082, .083, .073)), .05)
PA = OL((.128, .034), (.288, .078, .006), (.270, .128, .012), (.215, .160, .02), (.128, .165)); PO = OL((.128, .024), (.304, .070, .008), (.322, .030, .014), (.322, -.030, .014), (.302, -.062, .008), (.128, -.062))
PB = OL((.128, -.072), (.296, -.073, .008), (.268, -.135, .02), (.210, -.165, .02), (.128, -.165))
PU = OL((.226, -.098, .01), (.262, -.100, .01), (.296, -.070, .01), (.300, .070, .01), (.262, .100, .01), (.226, .098, .01))      # the one the raised arm shows
def arm_b(p): return smin(chain(p, [(.225, -.030, 1.336, .066), (.300, -.040, 1.338, .052), (.352, -.050, 1.341, .046), (.382, -.056, 1.3415, .043)], .03), ell(p, (.325, -.018, 1.334), (.062, .042, .043)), .02)
BIC = OL((.292, .028), (.292, .112), (.345, .108, .01), (.372, .080, .008), (.366, .026, .006)); TRI = OL((.306, .016), (.360, .016, .006), (.370, -.030, .01), (.378, -.066, .008), (.362, -.112, .01), (.306, -.106))
def elbowcut(p, r): return -(np.hypot(p[0] - A1[0], p[1] - A1[1]) - r)
def arm_p(p):
    a = np.arctan2(p[1] - A0[1], p[2] - A0[2]) * .09; b = dell(p); d = shells(b, [(PA(p[0], a), .0075), (PO(p[0], a), .0110), (PB(p[0], a), .0075), (PU(p[0], (np.mod(a / .09, math.tau) - math.pi) * .09), .0060)])
    d = line(d, np.where(np.abs(a) < .05, p[0] - .286 - .25 * np.abs(a), 1.), .0018)
    c = np.arctan2(p[1] + .046, p[2] - 1.339) * .052; e = shells(arm_b(p), [(BIC(p[0], c), .0075), (TRI(p[0], c), .0075)])
    return I(np.minimum(d, e), elbowcut(p, .047), .002)
def arm_u(p):
    d = smin(sph(p, A0) - .094, arm_b(p), .03) + .0005 * np.sin(p[0] * 560) * ss(.30, .32, p[0]); return I(I(d, p[0] - .398, .004), elbowcut(p, .0415), .002)
def elbow_(p): return disc(p, (A1[0], A1[1], A1[2]), 2, .0375, .0520)
def fore_b(p):
    d = chain(p, [(A1[0], A1[1], A1[2], .0395), (.455, -.056, 1.343, .0460), (.510, -.047, 1.340, .0420), (.590, -.032, 1.336, .0325), (.640, -.0265, 1.3345, .0275)], .03)
    d = smin(d, chain(p, [(.440, -.036, 1.366, .020), (.500, -.030, 1.358, .024), (.560, -.026, 1.347, .018)], .04), .02)
    return smin(d, chain(p, [(.445, -.086, 1.335, .018), (.500, -.076, 1.334, .021), (.565, -.055, 1.332, .016)], .04), .02)
FO = OL((.440, .020, .006), (.440, -.030, .006), (.480, -.052, .01), (.600, -.032, .008), (.622, -.006), (.600, .030, .01), (.480, .044, .01)); FI = OL((.446, .040), (.480, .056, .008), (.600, .042, .008), (.612, .070), (.560, .098, .01), (.450, .114, .01))
FB = OL((.450, -.040), (.480, -.064, .008), (.598, -.044, .008), (.608, -.074), (.560, -.104, .01), (.452, -.114, .01))
def fore_u(p): return I(fore_b(p) + .0005 * np.sin(p[0] * 700), p[0] - .640, .004)
def fore_p(p):
    a = np.arctan2(p[1] - lerp(p[0], [.41, .643], [-.058, -.0265]), p[2] - lerp(p[0], [.41, .643], [1.342, 1.3345])) * .046; b = fore_b(p)
    d = shells(b, [(FO(p[0], a), .0085), (FI(p[0], a), .0065), (FB(p[0], a), .0065)]); d = line(d, np.where(np.abs(a) < .05, a - .35 * (p[0] - .52), 1.), .0018)
    return np.minimum(d, shells(b, [(np.abs(p[0] - .632) - .0085, .0085)]))
# belly and pelvis turn about the same point
def belly_b(p):
    q = ax(p); d = ell(p, (0, -.006, 1.095), (.122, .092, .185), 2.4); return smin(d, chain(q, [(.050, -.056, 1.19, .026), (.050, -.066, 1.10, .036), (.050, -.062, 1.00, .034)], .03), .012)
B1 = OL((.050, 1.170), (.064, 1.186, .006), (.128, 1.232, .01), (.140, 1.195, .01), (.100, 1.140, .02), (.066, 1.096), (.031, 1.096)); AB = OL((.0035, 1.192), (.040, 1.170), (.0225, 1.096), (.0035, 1.096))
LB = OL((.0035, 1.088), (.026, 1.088), (.0165, .984, .003), (.0035, .984)); LB2 = OL((.034, 1.088), (.074, 1.088), (.098, 1.118, .004), (.104, 1.075, .01), (.048, .982, .004), (.024, .984)); BSP = OL((-.03, 1.24), (.020, 1.24), (.020, .98), (-.03, .98)); BSD = OL((.030, 1.20), (.090, 1.18, .01), (.100, 1.06, .02), (.060, 1.00, .01), (.030, 1.00))
def belly_p(p):
    b = belly_b(p); d = shells(b, frontal(p, (B1, .010), (AB, .009), (LB, .011), (LB2, .009)) + dorsal(p, (BSP, .009), (BSD, .006)))
    z = p[2]; return np.where(p[1] < 0, d + .003 * bump(np.mod(z, .034) - .017, .002) * (np.abs(p[0]) < .024), d)
FL = [(.112, -.012, 1.185, .030), (.120, .016, 1.110, .034), (.110, .040, 1.050, .034), (.084, .060, .992, .030), (.058, .072, .940, .022)]
def flank_(p):                                                  # the two sheaths that cross from the ribs into the groin
    q = ax(p); d = chain(q, FL, .03); s = p[2] - .45 * p[1]; d = line(d, s - 1.115, .003, .002); return line(d, s - 1.030, .003, .002)
def belly_u(p): return I(belly_b(p) + .0007 * np.sin(p[2] * 420), .952 - p[2], .02)
def brief_b(p):
    q = ax(p); d = ell(p, (0, -.010, .965), (.128, .092, .105), 2.4)
    d = smin(d, I(np.hypot(p[1] - H0[1], p[2] - H0[2]) - .1000, q[0] - .100, .02), .015); return smin(d, chain(q, FL[3:], .03), .010)
def brief_(p):
    q = ax(p); leg = plane(q, (.655, .10, -.755), (.045, 0, .838)); back = plane(q, (.80, -.10, -.60), (.052, 0, .840)); w = ss(-.03, .03, p[1])
    return I(I(brief_b(p), leg * w + back * (1 - w), .004), .790 - p[2], .006)
COD = OL((-.05, .972), (.026, .972), (.034, .958, .004), (.031, .930, .006), (.018, .920), (-.05, .920)); GRO = OL((.044, .975), (.060, 1.030, .01), (.086, 1.040, .01), (.090, 1.000, .01), (.052, .915, .006), (.040, .925))
COD2 = OL((-.05, .912), (.024, .912, .004), (.018, .850, .01), (-.05, .835))
def pelvis_p(p):
    q = ax(p); d = shells(brief_b(p), frontal(p, (COD, .012), (GRO, .011), (COD2, .007)) + dorsal(p, (SAC, .008)))
    r = np.sqrt((p[1] - H0[1]) ** 2 + (p[2] - H0[2]) ** 2 + (np.maximum(q[0] - H0[0], 0) * 1.0) ** 2)                      # the hip's housing: hollowed round the joint's own centre
    f = I(I(smin(smin(ell(q, (.104, -.006, .950), (.0840, .098, .088), 2.2), ell(q, (.070, -.008, 1.030), (.072, .078, .050), 2.2), .05), brief_b(p) - .004, .02), .1078 - r, .002), np.maximum(FEN(p[1], p[2]), .086 - q[0]), .003)
    return np.minimum(d, line(line(f, p[1] - .010 - .3 * (p[2] - .95), .003, .002), p[2] - 1.012 + .35 * p[1] * np.sign(p[1]), .003, .002))
SAC = OL((-.05, 1.06), (.070, 1.05, .01), (.050, .960, .02), (.020, .900, .01), (-.05, .890)); FEN = OL((-.085, 1.09), (.080, 1.09), (.115, .952, .006), (.074, .926, .006), (.050, .950, .02), (-.050, .950, .02), (-.074, .926, .006), (-.115, .950, .006))
# legs
def thigh_b(p):
    d = smin(hipball(p), chain(p, [(.104, .002, .880, .083), (.108, .004, .790, .0850), (.103, .000, .690, .0755), (.095, -.012, .600, .0580), (.090, -.020, .540, .0470)], .04), .02)
    d = smin(d, ell(p, (.106, .026, .765), (.076, .070, .125)), .04); d = smin(d, ell(p, (.097, -.040, .730), (.066, .054, .115)), .04)
    return I(smin(d, ell(p, (.094, -.046, .852), (.080, .062, .080)), .03), .004 - p[0], .02)
def tang(p): return np.arctan2(p[0] - lerp(p[2], [.52, .7, .9], [.090, .100, .100]), p[1] - lerp(p[2], [.52, .7, .9], [-.022, -.006, -.002]))
HF = OL((-.040, .950), (.000, .992, .004), (.062, .984, .006), (.092, .930, .006), (.066, .916), (-.004, .930)); FP = OL((-.010, .920), (.058, .906, .004), (.066, .870, .02), (.050, .74, .03), (.022, .614), (-.018, .614), (-.040, .74, .03), (-.046, .880, .01))
OP = OL((.078, .885, .006), (.104, .850, .01), (.176, .850, .01), (.204, .790, .02), (.176, .630, .01), (.110, .588, .01), (.034, .616), (.062, .740, .03)); IP = OL((-.056, .868), (-.050, .75, .02), (-.030, .622), (-.090, .600, .01), (-.128, .70, .02), (-.122, .820, .01))
HB = OL((-.056, .796), (.056, .796), (.066, .70, .02), (.040, .604, .01), (-.040, .604, .01), (-.066, .70, .02)); GL = OL((-.085, .925, .01), (.070, .925, .01), (.056, .808, .006), (-.056, .808, .006))
def kneecut(p, r): return -(np.hypot(p[1] - H1[1], p[2] - H1[2]) - r)
def thigh_p(p):
    a = tang(p); u, w = a * .086, (np.mod(a, math.tau) - math.pi) * .086; b = thigh_b(p)
    d = shells(b, [(HF(u, p[2]), .0070), (FP(u, p[2]), .0070 + .0050 * ss(.90, .84, p[2])), (OP(u, p[2]), .0070), (IP(u, p[2]), .0060), (HB(w, p[2]), .0070), (GL(w, p[2]), .0065)])
    d = line(d, np.where(np.abs(u - .005) < .05, u - .030 + .10 * (p[2] - .62), 1.), .0016); d = line(d, np.where(u > .09, p[2] - .735 + .6 * (u - .14), 1.), .0018)
    k = KNEE(p[0] - H1[0], p[2]); y = p[1] - H1[1]                                                                                    # the knee's block: on the thigh, clear of the shin's drum
    n = I(I(k, y - .083 + .20 * np.abs(p[2] - .552) + .55 * np.maximum(.515 - p[2], 0) + .35 * np.maximum(np.abs(p[0] - H1[0]) - .020, 0), .002), .030 - y, .002); n = I(n, kneecut(p, .0535), .002)
    return I(np.minimum(d, line(n, p[2] - .562, .0025, .0016)), kneecut(p, .0515), .002)
KNEE = OL((-.028, .606, .004), (.028, .606, .004), (.043, .566, .004), (.040, .500, .004), (.024, .477, .004), (-.024, .477, .004), (-.040, .500, .004), (-.043, .566, .004))
def thigh_u(p):
    d = np.minimum(I(thigh_b(p), .560 - p[2], .004), chain(p, [(.095, -.012, .640, .050), (.090, -.020, .560, .043)], .02)); return I(d + .0005 * np.sin(p[2] * 560) * ss(.66, .62, p[2]), kneecut(p, .0465), .002)
def hipdisc_(p): return disc(p, (.150, H0[1], H0[2]), 0, .0430, .0500)
def knee_(p): return disc(p, H1, 0, .0390, .0610)
def shin_b(p):
    d = chain(p, [(H1[0], H1[1], H1[2] - .012, .0425), (.092, -.040, .430, .0555), (.091, -.056, .345, .0490), (.089, -.067, .240, .0370), (.088, -.070, .178, .0330)], .03)
    d = smin(d, chain(p, [(.091, -.004, .440, .018), (.090, -.018, .35, .017), (.088, -.040, .22, .012), (.088, -.046, .17, .010)], .03), .010)          # its edge
    return smin(d, chain(p, [(.092, -.080, .440, .026), (.092, -.096, .380, .030), (.090, -.088, .29, .018)], .05), .03)
SF = OL((-.044, .466, .004), (0, .438, .006), (.044, .466, .004), (.056, .41, .01), (.044, .190, .006), (-.044, .190, .006), (-.056, .41, .01)); SO = OL((.058, .452), (.100, .474, .01), (.128, .40, .02), (.110, .24, .02), (.100, .196, .006), (.054, .196, .006), (.064, .40, .01))
SK = OL((-.034, .440, .01), (.034, .440, .01), (.038, .37, .02), (.030, .24, .01), (.018, .196, .006), (-.018, .196, .006), (-.030, .24, .01), (-.038, .37, .02))
def shin_p(p):
    a = np.arctan2(p[0] - .090, p[1] - lerp(p[2], [.15, .45], [-.068, -.040])); u, w = a * .054, (np.mod(a, math.tau) - math.pi) * .054; b = shin_b(p)
    d = shells(b, [(SF(u, p[2]), .0090), (SO(np.abs(u), p[2]), .0070), (SK(w, p[2]), .0065), (np.abs(p[2] - .1740) - .0110, .0120)])
    d = line(d, np.where(np.abs(u) < .06, p[2] - .300 + .25 * np.abs(u), 1.), .0018)
    return I(I(d, kneecut(p, .0500), .002), .0425 - np.hypot(p[1] - H2[1], p[2] - H2[2]), .002)
def shin_u(p):
    d = shin_b(p) + .0005 * np.sin(p[2] * 560); d = np.minimum(d, cyl(p, H1, 0, .0445, .030, .008)); return I(d, .152 - p[2], .004)
PLAN = Outline([(.088, -.138, .02), (.116, -.130, .022), (.116, -.060, .05), (.122, .000, .05), (.140, .070, .04), (.139, .118, .02), (.120, .146, .014), (.101, .142, .010), (.0945, .095, .004), (.088, .140, .010), (.068, .144, .014), (.049, .114, .02), (.048, .062, .04), (.060, -.010, .05), (.060, -.070, .05), (.061, -.130, .022)], .006)
SIDE_ = Outline([(-.150, -.02), (-.146, .022, .02), (-.128, .058, .04), (-.116, .110, .02), (-.112, .20), (-.036, .20), (-.036, .125, .04), (.010, .080, .05), (.070, .046, .05), (.130, .033, .02), (.152, .022, .01), (.158, -.02)], .006)
def foot_b(p): return I(PLAN(p[0], p[1]), SIDE_(p[1], p[2]), .016)
def sole(p): return .0005 + .10 * np.maximum(p[1] - .095, 0) + .0030 * bump(p[1] + .018, .035) - p[2]                                  # flat from heel to the ball at y = .095: the gait rolls there
def foot_p(p):
    b = foot_b(p); y, z = p[1], p[2]; d = b
    for e, t in ((y - .098 - .25 * np.abs(p[0] - .094), .0022), (y - .058, .0022), (y - .012 - .4 * (z - .05), .0022), (y + .092 - .3 * (z - .05), .0022)): d = d + .0065 * bump(e, t)    # it is cut across so it could bend
    d = d - .0025 * ss(.0150, .0130, z) + .0035 * bump(z - .0165, .0020)
    d = I(d, z - .152 + .55 * np.maximum(y + .07, 0), .004); d = I(d, .0345 - np.hypot(y - H2[1], z - H2[2] + .004) - .8 * np.maximum(.110 - z, 0), .002)
    return I(d, sole(p), .002)
def foot_u(p):
    d = I(foot_b(p) + .005, p[2] - .118, .01); d = smin(d, capsule(p, (H2[0], H2[1], .180), (H2[0], H2[1] + .004, .080), .0270, .0310), .012); return I(d + .0012 * np.sin(p[2] * 600), sole(p) + .002, .002)
def ankle_(p): return disc(p, (H2[0], H2[1], H2[2] - .002), 0, .0290, .0440)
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
# ── records: one solid each
R = []
def add(part, mat, V, Fc, N, f=None, loc=None, side=0): R.append(dict(part=part, mat=mat, V=np.asarray(V, float), F=np.asarray(Fc, int), N=np.asarray(N, float), f=f, loc=loc, side=side)); return R[-1]
def solid(part, mat, f, lo, hi, vox, tris):
    g = norm(f)
    ob = sdf_mesh(part, g, lo, hi, vox, int(tris)); me = ob.data; n = len(me.vertices); V = np.empty(n * 3); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3)
    Fc = np.empty(len(me.polygons) * 3, np.int32); me.polygons.foreach_get('vertices', Fc); bpy.data.objects.remove(ob); bpy.data.meshes.remove(me)
    return add(part, mat, V, Fc.reshape(-1, 3), grad(g, V, .0015), g)
SOLIDS = [
    ('chest', SATIN, chest_p, (-.21, -.18, 1.15), (.21, .14, 1.52), .0032, 7600), ('chest', RUBBER, chest_u, (-.33, -.17, 1.13), (.33, .13, 1.53), .004, 3000), ('chest', GLOSS, collar_, (-.14, -.13, 1.41), (.14, .11, 1.55), .0028, 2200),
    ('neck', RUBBER, neck_, (-.08, -.10, 1.35), (.08, .08, 1.66), .003, 1000), ('neck', GLOSS, tendons_, (-.08, -.12, 1.42), (.08, .06, 1.70), .0024, 1500), ('neck', SATIN, struts_, (-.08, -.03, 1.41), (.08, .08, 1.67), .0024, 900),
    ('head', DOME, dome_, (-.10, -.08, 1.47), (.10, .18, 1.83), .0024, 5200), ('head', GLOSS, skull_, (-.10, -.12, 1.48), (.10, .16, 1.83), .0026, 2200),
    ('belly', SATIN, belly_p, (-.16, -.13, .96), (.16, .13, 1.26), .0030, 4400), ('belly', GLOSS, flank_, (-.17, -.06, .90), (.17, .12, 1.23), .0032, 1400), ('belly', RUBBER, belly_u, (-.15, -.12, .93), (.15, .11, 1.30), .004, 1500),
    ('pelvis', SATIN, pelvis_p, (-.23, -.14, .80), (.23, .14, 1.08), .0030, 4200), ('pelvis', RUBBER, brief_, (-.16, -.13, .77), (.16, .13, 1.09), .004, 1500),
    ('shoulder', SATIN, shoulder_p, (.02, -.15, 1.39), (.23, .07, 1.50), .003, 1000), ('shoulder', RUBBER, shoulder_u, (.02, -.15, 1.22), (.33, .09, 1.48), .004, 600),
    ('arm_upper', SATIN, arm_p, (.10, -.15, 1.21), (.40, .10, 1.46), .0030, 3400), ('arm_upper', RUBBER, arm_u, (.10, -.14, 1.22), (.42, .08, 1.45), .004, 1000),
    ('arm_lower', SATIN, fore_p, (.40, -.14, 1.26), (.67, .05, 1.42), .0026, 2600), ('arm_lower', GLOSS, elbow_, (.36, -.11, 1.27), (.46, .00, 1.41), .0024, 700), ('arm_lower', RUBBER, fore_u, (.35, -.13, 1.27), (.67, .05, 1.41), .003, 800), ('hand', SATIN, hand_p, (.63, -.09, 1.23), (.86, .10, 1.37), .0018, 1500), ('hand', RUBBER, hand_u, (.63, -.09, 1.29), (.76, .04, 1.36), .0026, 220), ('hand', GLOSS, hand_k, (.59, -.09, 1.23), (.84, .09, 1.37), .0020, 620),
    ('leg_upper', SATIN, thigh_p, (-.01, -.14, .44), (.24, .14, 1.02), .0032, 4600), ('leg_upper', GLOSS, hipdisc_, (.09, -.06, .85), (.22, .06, .96), .0026, 700), ('leg_upper', RUBBER, thigh_u, (-.01, -.13, .50), (.22, .13, 1.02), .004, 1200),
    ('leg_lower', SATIN, shin_p, (.01, -.15, .13), (.17, .04, .50), .0028, 3200), ('leg_lower', GLOSS, knee_, (.01, -.08, .46), (.17, .03, .57), .0024, 760), ('leg_lower', RUBBER, shin_u, (.02, -.15, .13), (.17, .04, .58), .0036, 1000),
    ('foot', SATIN, foot_p, (.03, -.17, -.02), (.16, .17, .17), .0026, 2000), ('foot', GLOSS, ankle_, (.03, -.12, .10), (.15, -.02, .20), .0024, 560), ('foot', RUBBER, foot_u, (.03, -.17, -.02), (.16, .17, .22), .0034, 600),
]
for s in SOLIDS: solid(*s[:-1], s[-1] * (1 if s[1] == DOME else .76)); log(s[0], s[2].__name__, len(R[-1]['F']))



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
log('solids', len(R), 'tris', sum(len(r['F']) for r in R))


# ── skin: one atlas for everything but the dome ───────────────────────────────────────────────
TMP = tempfile.mkdtemp(prefix='alien2-')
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


# the parts as objects: `name` wears the atlas; on the head `head` is the dome and `head_x` the armour
def shade(name, V, N, Fc, uvc=None):
    me = bpy.data.meshes.new(name); me.from_pydata(V.tolist(), [], Fc.tolist())
    if uvc is not None: me.uv_layers.new(name='uv').data.foreach_set('uv', uvc.astype(F).ravel())
    me.shade_smooth(); me.normals_split_custom_set_from_vertices(N.tolist()); return me
OBJ = {}
def node(name, part, side, me, parent):
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o); j = Vector(J[part]); j.x *= side or 1; o.location = j - (Vector(parent['j']) if parent else Vector())
    me.transform(Matrix.Translation(-j)); o['j'] = j[:]; o.parent = parent; OBJ[name] = o; return o
def cat(rs, k): return np.concatenate([r[k] for r in rs])
def build(part, side):
    sfx = {0: '', 1: '.R', -1: '.L'}[side]; up = UPOF.get(part); par = OBJ[up + (sfx if up in PAIR else '')] if up else None; made = []
    for dome in (True, False):
        rr = [r for r in R if r['part'] == part and r['side'] == side and (r['mat'] == DOME) == dome]
        if not rr: continue
        o = np.cumsum([0] + [len(r['V']) for r in rr]); Fc = np.concatenate([r['F'] + k for r, k in zip(rr, o)])
        ids = [] if dome else [next(k for k, q in enumerate(A) if q is r) for r in rr]
        m = shade(part + sfx, cat(rr, 'V'), cat(rr, 'N'), Fc, None if dome else np.concatenate([uv[foff[k]:foff[k + 1]] for k in ids]))
        if not made: ob = node(part + sfx, part, side, m, par)
        else: ob = bpy.data.objects.new(part + sfx + '_x', m); scene.collection.objects.link(ob); m.transform(Matrix.Translation(-Vector(made[0]['j']))); ob.parent = made[0]; OBJ[ob.name] = ob
        ob['m'] = 'dome' if dome else 'armour'; made.append(ob)
for part in ('pelvis', 'belly', 'chest', 'neck', 'head'): build(part, 0)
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
    fam = [q for q in OBJ.values() if q is o or q.parent is o and q.name.endswith('_x') or o.name.endswith('_x') and q is o.parent]
    for q in fam: q.hide_render = False
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    if o['m'] == 'armour': bpy.ops.object.bake(type='AO', margin=3, use_clear=first); first = False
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

# ── paint: at the texel's own point in space. Four blacks told apart by how they take the light, and steel where an edge is worn
x, y, z = Pt.T.astype(F); KIND = np.array([r['mat'] for r in A])[rec]; PART = np.array([r['part'] for r in A])[rec]; occ = ao[yy // 2, xx // 2]
par = lambda fn, *a: np.concatenate(list(POOL.map(lambda s: fn(*[q[s:s + 200_000] for q in a]), range(0, len(a[0]), 200_000))))
n1, n2, n3 = par(lambda a, b_, c: fbm(a, b_, c, 6., 4), x, y, z), par(lambda a, b_, c: fbm(a, b_, c, 30., 4), x, y, z), par(lambda a, b_, c: fbm(a, b_, c, 170., 3), x, y, z)
sat, glo, rub = KIND == SATIN, KIND == GLOSS, KIND == RUBBER
base = np.array([[.0085, .0083, .0082], [.0095, .0093, .0092], [.0070, .0069, .0068], [.09, .088, .085]], F)[KIND] * (.75 + .5 * n2)[:, None]
rough = np.array([.76, .42, .15, .36], F)[KIND] + np.array([.10, .16, .10, .1], F)[KIND] * (n2 - .5) * 2 + sat * .10 * ss(.45, .70, n1)
metal = np.zeros(len(t), F); H = rub * .0004 * (n3 - .5) + sat * .00010 * (n3 - .5)
mix = lambda a, c, k: a + (np.asarray(c, F) - a) * k[:, None]
hard = ~rub; edge = ss(110, 330, LAP) * hard; sunk = ss(-90, -420, LAP)
wear = edge * (.10 + .90 * ss(.45, .60, .5 * n1 + .5 * n2 + .15 * (n3 - .5))) * np.where(sat, .95, .30)
chip = sat * ss(.690, .708, .50 * n3 + .50 * n2 + .05 * (n1 - .5))                                       # nicks
sc = np.zeros(len(t), F)                                       # scuffs: short, in a few directions, in patches
for (a, b_, c), s_ in (((.8, .3, .5), 95.), ((.3, .2, -.93), 120.), ((-.6, .5, .62), 80.)):
    al, ac = x * a + y * b_ + z * c, x * c - z * a + y * .4; sc = np.maximum(sc, par(lambda p, q, k: ss(.88, .94, vn(p * s_ * 4.0, q * 16., k * 12. + s_)) * ss(.58, .74, vn(q * 11 + s_, p * 13, k * 7.)), ac, al, y))
sc = sc * sat * .7
bare = np.clip(np.maximum.reduce([wear, chip * .8, sc * .55]), 0, 1); base = mix(base, (.170, .161, .152), bare); metal = np.maximum(metal, bare * .85); rough = rough + (.36 - rough) * bare; H -= (chip * .0005 + sc * .0001)
base = mix(base, (.0028, .0028, .0028), sunk * (1 - bare) * .9); rough = rough + (.85 - rough) * sunk * (1 - bare) * .8
dust = ss(.80, .35, occ) * ss(.35, .65, n2); base = mix(base, (.020, .018, .016), dust * .5 * hard); rough = np.where(PART == 'foot', rough + .12, rough) + dust * .18 * hard; log('painted', 'worn %.3f' % bare.mean())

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
I_base, I_nrm = image('al-base', srgb(full(base * (.45 + .55 * occ)[:, None], .3)), True), image('al-normal', full(nts * .5 + .5, (.5, .5, 1)))
half = lambda im: (im[::2, ::2] + im[1::2, ::2] + im[::2, 1::2] + im[1::2, 1::2]) / 4
I_orm = image('al-orm', half(full(np.stack([aof, np.clip(rough, .10, .95), metal], 1), .5))); log('maps')
# ── the cape: hood and cloth are one sheet, a grid. cape(u, v): u = 0…1 from the body's right to its left; v = 0 at the seam on the
# shoulders, 1 at the hem, below 0 up the hood, which lies thrown back. At rest it hangs clear of the arms; a slit opens it below the hips.
HX = [1, .93, .84, .90, 1.02, 1.07, 1.03, .97, .95]; HC = [(-.130, 1.500), (-.121, 1.538), (-.114, 1.566), (-.150, 1.576), (-.206, 1.524), (-.236, 1.445), (-.232, 1.378), (-.202, 1.350), (-.184, 1.368)]
HE = [(-.010, 1.478), (-.011, 1.484), (-.018, 1.490), (-.036, 1.491), (-.058, 1.484), (-.080, 1.468), (-.096, 1.450), (-.098, 1.438), (-.092, 1.435)]
HP = catmull([(a, b[0], b[1], c[0], c[1]) for a, b, c in zip(HX, HC, HE)], 12); HU = np.linspace(0, 1, len(HP)); SLIT = .60
def hem(s):
    a = np.abs(s); return np.interp(a, [0, .10, .25, .45, .62, .80, 1], [.40, .33, .275, .30, .40, .53, .66]) + np.where(s > 0, .035, 0) + .020 * np.sin(s * 9 + 1) + .016 * (vn(s * 14 + 40, s * 0 + 3.3, s * 0) - .5)
def cape(u, v, fray=True):
    u, v = np.asarray(u, float), np.asarray(v, float); s = 2 * u - 1; a = np.abs(s); X = -s; k = np.maximum(v, 0)
    y0, z0 = -.130 + .120 * a ** 2.4, 1.500 - .022 * a ** 2.4; zh = hem(s); L_ = z0 - zh + .06; t = k * L_
    f = 1 - np.exp(-t / .045); yb = -.186 + .022 * a ** 2; yy_ = y0 + (yb - y0) * f - .085 * (t / 1.2) ** 1.25; zz_ = z0 - t + .06 * f * np.minimum(k * 4, 1) * 0 + .06 * k
    w = np.interp(t, [0, .10, .30, .60, 1.30], [.166, .186, .196, .188, .172]); A_ = (.004 + .024 * ss(.02, .55, t)) * (.22 + .78 * ss(.08, .55, a)); ph = u * math.tau * 5.2 + 1.3 * np.sin(u * 8 + 1) + .7 * np.sin(t * 2.6 + u * 6); fold = np.power(.5 + .5 * np.cos(ph), 1.5) * 1.6 + .22 * np.cos(ph * 2.3 + 2 + t * 2)
    x_ = X * w + .35 * A_ * np.sin(ph); yy_ = yy_ - A_ * (.2 + fold) + .004 * (vn(u * 9, t * 5, 1.7 + 0 * u) - .5)
    x_ = x_ + np.sign(X) * .020 * ss(SLIT, 1., k) * ss(.5, .0, a)
    h = np.clip(-v, 0, 1); m = a ** 2.4; K = [np.interp(h, HU, HP[:, i]) for i in range(5)]
    d = (.0125 * (np.abs(np.sin(h * 10.5 + s * s * 3.2 + .5 * np.sin(u * 7))) ** .8 * 2 - 1.2) + .018 * (vn(u * 7, h * 6, 9.1 + 0 * u) - .5)) * ss(.10, .30, h) * ss(1., .88, h) * (1 - .5 * m)
    hx, hy, hz = X * .166 * K[0], K[1] * (1 - m) + K[3] * m, K[2] * (1 - m) + K[4] * m; hz = hz - .012 * bump(s, .10) * ss(.3, .6, h); ny_, nz_ = hy + .11, hz - 1.45; q = np.hypot(ny_, nz_) + 1e-6
    hy, hz = hy + d * ny_ / q, hz + d * nz_ / q; up = v < 0
    shade_ = np.where(up, .62 + .38 * ss(-.012, .010, d), (.42 + .58 * ss(-.1, 1.0, fold)) * (.35 + .65 * ss(.06, .24, t)))
    return np.stack([np.where(up, hx, x_), np.where(up, hy, yy_), np.where(up, hz, zz_)], -1), shade_, np.where(up, -h * .30, t)
NU, NV, NH = 44, 36, 17                                        # columns, rows of cloth, rows of hood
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
last = np.where(CV[:, 1] > .999)[0]; P_[last, 2] += np.random.default_rng(7).uniform(-.012, .014, len(last))               # torn, not cut
me = shade('cape', P_, CN, CF, None); lp = CF.ravel(); TILE = .016
me.uv_layers.new(name='uv').data.foreach_set('uv', np.stack([CV[lp, 0] * .46 / TILE, along[lp] / TILE], -1).astype(F).ravel())
me.uv_layers.new(name='cape').data.foreach_set('uv', np.stack([CV[lp, 0], 1 - CV[lp, 1]], -1).astype(F).ravel())       # glTF flips v: this comes out as (u, v) in TEXCOORD_1
me.uv_layers['uv'].active_render = True; me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', np.repeat(np.clip(sh_, 0, 1), 4).reshape(-1, 4).astype(F).ravel())
me.transform(Matrix.Translation(-Vector(J['chest']))); ob = bpy.data.objects.new('cape', me); scene.collection.objects.link(ob); ob.parent = OBJ['chest']; ob['m'] = 'cloth'; OBJ['cape'] = ob; log('cape', len(CF))
# its weave: 2/2 twill, eight threads to the tile, with the nap of wool
K = 256; g_ = (np.arange(K) + .5) / K * 8; gx, gy = np.meshgrid(g_, g_); ci, cj = np.floor(gx).astype(int), np.floor(gy).astype(int); warp = ((ci - cj) % 4) < 2
fx, fy = gx - ci - .5, gy - cj - .5; a_ = np.where(warp, fx, fy); nx_, ny_ = np.where(warp, a_ * 1.05, 0), np.where(warp, 0, a_ * 1.05)
rg = np.random.default_rng(3); fz = np.fft.ifft2(np.fft.fft2(rg.standard_normal((K, K))) * np.exp(-((np.fft.fftfreq(K)[:, None] ** 2 + np.fft.fftfreq(K)[None] ** 2) / .010))).real; fz /= fz.std()
nx_, ny_ = nx_ * .34 + .10 * fz, ny_ * .34 + .10 * np.roll(fz, 91, 0); nz = 1 / np.sqrt(1 + nx_ ** 2 + ny_ ** 2)
cb = np.where(warp, .0230, .0165) * (.35 + .65 * ss(.5, .30, np.abs(a_))) * (1 + .22 * fz)
I_cb, I_cn = image('al-weave', srgb(np.clip(np.stack([cb * 1.03, cb, cb * .97], -1), 0, 1)), True), image('al-weave-n', np.stack([nx_ * nz, -ny_ * nz, nz], -1) * .5 + .5)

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
M_ = {'armour': material('armour', I_base, I_nrm, I_orm), 'cloth': material('cloth', I_cb, I_cn, None, .88, True)}
m = M_['dome'] = bpy.data.materials.new('dome'); m.use_nodes = True; bs = m.node_tree.nodes['Principled BSDF']; bs.inputs['Base Color'].default_value = (.0045, .0045, .0045, 1); bs.inputs['Roughness'].default_value = .20
bs.inputs['Coat Weight'].default_value = 1; bs.inputs['Coat Roughness'].default_value = .05; bs.inputs['Coat IOR'].default_value = 1.5
for m in M_.values(): m.use_backface_culling = m.name != 'cloth'
for o in OBJ.values(): o.data.materials.append(M_[o['m']])

# ── out
for o in OBJ.values():
    for k in list(o.keys()): del o[k]
tris = sum(len(o.data.polygons) for o in OBJ.values()); log('TRIS', tris, {n: len(o.data.polygons) for n, o in OBJ.items() if not n.endswith('.L')})
assert tris <= 60000 and all(len(o.data.materials) == 1 for o in OBJ.values())
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=False, export_yup=True, export_materials='EXPORT', export_normals=True, export_texcoords=True, export_animations=False,
                          export_image_format='WEBP', export_image_quality=int(os.environ.get('Q', 74)), export_vertex_color='MATERIAL', export_all_vertex_colors=False)
def slim(path):                                                # normals in bytes, atlas UVs in shorts (KHR_mesh_quantization, which three.js reads); the dome and the cape stay whole
    b = open(path, 'rb').read(); n = int.from_bytes(b[12:16], 'little'); G = json.loads(b[20:20 + n]); bin_ = b[28 + n:]; mats = [m['name'] for m in G['materials']]; AC = G['accessors']; new = {}
    for m in G['meshes']:
        for q in m['primitives']:
            if mats[q['material']] != 'armour': continue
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
slim(OUT); log('GLB', os.path.getsize(OUT))

if RENDER:                                                     # the reference's three views: arms hanging a little out, a soft box each side, warm grey paper
    rot = lambda n, ax_, d: setattr(OBJ[n], 'rotation_euler', [math.radians(d) if i == ax_ else OBJ[n].rotation_euler[i] for i in range(3)])
    for s_, q in ((1, '.R'), (-1, '.L')): rot('shoulder' + q, 1, 5 * s_); rot('arm_upper' + q, 1, 62 * s_); rot('arm_lower' + q, 1, 8 * s_); rot('arm_lower' + q, 2, 14 * s_); rot('leg_upper' + q, 1, -3 * s_); rot('foot' + q, 1, 3 * s_)
    wd.use_nodes = True; bg = wd.node_tree.nodes.get('Background') or wd.node_tree.nodes.new('ShaderNodeBackground'); bg.inputs[0].default_value = (.26, .235, .215, 1); lp = wd.node_tree.nodes.new('ShaderNodeLightPath'); mr = wd.node_tree.nodes.new('ShaderNodeMapRange'); mr.inputs[3].default_value = .35; mr.inputs[4].default_value = .75; wd.node_tree.links.new(lp.outputs[0], mr.inputs[0]); wd.node_tree.links.new(mr.outputs[0], bg.inputs[1])
    def area(loc, to, size, e): l = bpy.data.lights.new('l', 'AREA'); l.size = size; l.energy = e; o = bpy.data.objects.new('l', l); scene.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return o
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam; cam.data.sensor_fit = 'VERTICAL'; cam.data.sensor_height = 36
    scene.view_settings.view_transform = 'Standard'; scene.cycles.samples = 40; scene.cycles.use_denoising = True; scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 88
    lights = []
    def shot(name, deg, to=(0, 0, .885), fov_h=1.89, W_=640, H_=1340, up=.15, dist=8):
        for l in lights: bpy.data.objects.remove(l)
        a = math.radians(deg); d = Vector((math.sin(a), math.cos(a), 0)); s = Vector((d.y, -d.x, 0)); to = Vector(to); loc = to + d * dist + Vector((0, 0, up))
        lights[:] = [area(to + d * 2.0 + s * 1.6 + Vector((0, 0, 2.4)), to + Vector((0, 0, .3)), 1.1, 150), area(to - d * 1.4 - s * 2.4 + Vector((0, 0, 1.2)), to, 1.4, 170), area(to - d * 1.6 + s * 2.4 + Vector((0, 0, 1.3)), to, 1.2, 130)]
        cam.location = loc; cam.rotation_euler = (to - loc).to_track_quat('-Z', 'Y').to_euler(); cam.data.angle = 2 * math.atan(fov_h / 2 / dist)
        scene.render.resolution_x, scene.render.resolution_y = W_, H_; scene.render.filepath = os.path.join(RENDER, name + '.jpg'); bpy.ops.render.render(write_still=True)
    want = os.environ.get('VIEWS', 'front,side,back').split(',')
    if 'front' in want: shot('alien2-front', 0)
    if 'side' in want: shot('alien2-side', 48)
    if 'back' in want: shot('alien2-back', 205)
    if 'head' in want: shot('alien2-head', 30, (0, 0, 1.56), .52, 900, 900)
    log('renders')
shutil.rmtree(TMP, ignore_errors=True)
print('VOID:LINE alien2 ok')
