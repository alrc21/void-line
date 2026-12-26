# VOID: L.I.N.E — subject "avatar1": a display mannequin that is also a body. White ceramic shells over a black
# under-body, an inflated vinyl yoke, webbing, carbon forearms and shins.
# Run: Blender -b -P blender/avatar1.py            → src/models/avatar-avatar1.glb
#      … -- --preview (rough occlusion, faster) · --render DIR (the reference's framing, full front and back; VIEWS=front,full,back,side,head)
# Every volume is a signed distance (sdf.py): the swollen forms melt into each other, each shell has a real edge, and
# every joint is a ball centred on its joint, so nothing opens when it turns. Hands: the CC0 bundle avatar.py uses.
# Blender space: x = the body's right, y = forward, z = up. Joints are the ones of avatar.glb.
import bpy, bmesh, os, sys, math, json, time, subprocess, tempfile
import numpy as np
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
from sdf import U, I, D, smin, egg, box, plane, capsule, norm, Outline, ev, grad, mesh as sdf_mesh, F, POOL
from paint import vn, fbm, ss, text
T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f}]', *a, flush=True)
ARG = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PREVIEW = '--preview' in ARG; RENDER = ARG[ARG.index('--render') + 1] if '--render' in ARG else None
RES = int(os.environ.get('RES', 2048)); OUT = os.path.join(ROOT, 'src/models/avatar-avatar1.glb')
bpy.ops.wm.read_factory_settings(use_empty=True); scene = bpy.context.scene

# ── joints (body space) and hierarchy
J = {'pelvis': (0, 0, 1.0), 'belly': (0, 0, 1.0), 'chest': (0, 0, 1.177), 'neck': (0, -.008, 1.452), 'head': (0, .024, 1.550),
     'shoulder': (.157, -.025, 1.384), 'arm_upper': (.214, -.0265, 1.3345), 'arm_lower': (.409, -.0595, 1.3415), 'hand': (.643, -.0265, 1.3345),
     'leg_upper': (.088, -.001, .905), 'leg_lower': (.090, -.024, .515), 'foot': (.088, -.070, .148)}
UPOF = {'belly': 'pelvis', 'chest': 'belly', 'neck': 'chest', 'head': 'neck', 'shoulder': 'chest', 'arm_upper': 'shoulder', 'arm_lower': 'arm_upper',
        'hand': 'arm_lower', 'leg_upper': 'pelvis', 'leg_lower': 'leg_upper', 'foot': 'leg_lower'}
PAIR = ('shoulder', 'arm_upper', 'arm_lower', 'hand', 'leg_upper', 'leg_lower', 'foot')
A0, A1, A2 = J['arm_upper'], J['arm_lower'], J['hand']; H0, H1, H2 = J['leg_upper'], J['leg_lower'], J['foot']
WHITE, VINYL, CLOTH, WEB, RUBBER, PLASTIC, CARBON = range(7)

# ── helpers
def ell(p, c, r, n=2.0): return egg(p, c, r, r, n)
def chain(p, pts, k=.02):                                    # a limb: tapered capsules melted together
    d = None
    for a, b in zip(pts, pts[1:]):
        q = capsule(p, a[:3], b[:3], a[3], b[3]); d = q if d is None else smin(d, q, k)
    return d
def dent(d, p, c, r, k=.012): return -smin(-d, np.sqrt((p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2) - r, k)
def press(d, p, pts, r, k=.03): return -smin(-d, chain(p, [(*q, r) for q in pts], .02), k)
def groove(d, p, line, w, dep):                                # a soft furrow (dep < 0: a ridge) along a line lying on the surface
    q = chain(p, [(*c, 0.) for c in line], .004); return d + dep * np.exp(-(np.maximum(q, 0) / w) ** 2)
def onto(f, line, n=12):                                      # that line, dropped on to a volume
    P = np.array(line, float)
    for _ in range(n): P = P - grad(f, P, .002) * np.clip(ev(f, P), -.02, .02)[:, None]
    return [tuple(q) for q in P]
def ax(p): return (np.abs(p[0]), p[1], p[2])
def catmull(P, n=10):
    P = np.array(P, float); Q = np.concatenate([[2 * P[0] - P[1]], P, [2 * P[-1] - P[-2]]]); out = []
    for i in range(1, len(Q) - 2):
        for t in np.linspace(0, 1, n, endpoint=False): out.append(.5 * (2 * Q[i] + (Q[i + 1] - Q[i - 1]) * t + (2 * Q[i - 1] - 5 * Q[i] + 4 * Q[i + 1] - Q[i + 2]) * t * t + (3 * Q[i] - Q[i - 1] - 3 * Q[i + 1] + Q[i + 2]) * t ** 3))
    return np.array(out + [Q[-2]])
class Sweep:                                                  # an inflated cushion along a path: half width w, half thickness h, facing nrm
    def __init__(s, pts, nrm, w, h, n=2.4, seg=9):
        s.P, s.N, s.n = catmull(pts, seg), catmull(nrm, seg), n; k = len(s.P); u = np.linspace(0, len(pts) - 1, k)
        s.w, s.h = np.interp(u, range(len(pts)), w), np.interp(u, range(len(pts)), h)
        T = np.gradient(s.P, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True); s.N -= T * (s.N * T).sum(1, keepdims=True); s.N /= np.linalg.norm(s.N, axis=1, keepdims=True)
        s.T, s.B = T, np.cross(T, s.N); s.L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(s.P, axis=0), axis=1))])
    def local(s, p):
        """along (m), across / w, off / h, beyond the ends"""
        best = np.full(np.shape(p[0]), 1e9, F); al, uu, vv, ee = [np.zeros(best.shape, F) for _ in range(4)]
        for i in range(len(s.P) - 1):
            a, b = s.P[i], s.P[i + 1]; e = b - a; L2 = e @ e; q = [p[k] - F(a[k]) for k in range(3)]
            t0 = sum(q[k] * F(e[k]) for k in range(3)) / F(L2); t = np.clip(t0, 0, 1); r = [q[k] - t * F(e[k]) for k in range(3)]; d = r[0] ** 2 + r[1] ** 2 + r[2] ** 2; m = d < best
            fr = lambda A: [F(A[i][k]) * (1 - t) + F(A[i + 1][k]) * t for k in range(3)]
            Bn, Nn = fr(s.B), fr(s.N); w, h = s.w[i] * (1 - t) + s.w[i + 1] * t, s.h[i] * (1 - t) + s.h[i + 1] * t
            best = np.where(m, d, best); al = np.where(m, s.L[i] + t * math.sqrt(L2), al)
            uu = np.where(m, (r[0] * Bn[0] + r[1] * Bn[1] + r[2] * Bn[2]) / w, uu); vv = np.where(m, (r[0] * Nn[0] + r[1] * Nn[1] + r[2] * Nn[2]) / h, vv)
            ee = np.where(m, np.where((i == 0) & (t0 < 0) | (i == len(s.P) - 2) & (t0 > 1), (t0 - t) * math.sqrt(L2) / h, 0), ee)
        return al, uu, vv, ee
    def __call__(s, p):
        al, u, v, e = s.local(p); hh = np.interp(al, s.L, s.h).astype(F); n = s.n
        return ((np.abs(u) ** n + np.abs(v) ** n + np.abs(e) ** n + 1e-9) ** (1 / n) - 1) * hh

# ── the volumes (right side; paired ones are mirrored) ───────────────────────────────────────────
BR = .106
def ball(p, less): return np.sqrt((p[0] - A0[0]) ** 2 + (p[1] - A0[1]) ** 2 + (p[2] - A0[2]) ** 2) - (BR - less)     # the arm's
def hipball(p): return ell(p, (.097, H0[1], H0[2]), (.085, .107, .124))                        # the hip is the thigh's: one shell, round about its axis, so it turns without opening
def glute(p): return ell(p, (.096, -.052, .852), (.080, .066, .084))
def torso(p):                                                 # the overbuilt wedge: ribcage, lats, traps, and nothing under them
    q = ax(p)
    d = ell(p, (0, -.018, 1.352), (.160, .112, .160), 2.2)
    d = smin(d, ell(q, (.092, -.075, 1.362), (.092, .074, .118)), .05)       # scapula and lat
    d = smin(d, ell(q, (.094, .040, 1.340), (.096, .074, .098)), .04)        # pec
    d = smin(d, ell(q, (.090, -.040, 1.462), (.108, .066, .068)), .05)       # trapezius: straight up into the collar
    return d
PEC = Outline([(.090, 1.60), (.074, 1.44), (.058, 1.345), (.084, 1.268, .006), (.092, 1.241, .006), (.107, 1.256, .005), (.124, 1.229, .006), (.146, 1.246, .01), (.30, 1.215), (.30, 1.60)], .01)
BLADE = Outline([(.095, 1.60), (.088, 1.47, .02), (.030, 1.395, .03), (.027, 1.312, .02), (.050, 1.276, .012), (.086, 1.246, .02), (.122, 1.212, .012), (.30, 1.216), (.30, 1.60)], .01)
def chest_cut(p):
    q = ax(p); w = ss(-.03, .03, p[1]); return BLADE(q[0], q[2]) * (1 - w) + PEC(q[0], q[2]) * w
def chest_w(p):
    d = torso(p); q = ax(p)
    d = smin(d, ell(q, (.118, .022, 1.345), (.094, .074, .092)), .04)
    d = smin(d, ell(q, (.160, -.028, 1.394), (.105, .084, .066)), .05)                                   # the shoulder climbs to the yoke
    d = press(d, q, [(.040, -.170, 1.46), (.030, -.165, 1.34), (.045, -.150, 1.22)], .016, .03)
    d = press(d, q, [(.175, -.145, 1.27), (.115, -.165, 1.245), (.070, -.170, 1.30)], .010, .03)       # under the blade
    d = smin(d, ball(q, .0015), .03)                                                                     # flows into the arm
    d = I(I(d, chest_cut(p), .005), q[0] - .226, .016)
    for c, r in (((.096, .098, 1.262), .006), ((.113, .100, 1.268), .007), ((.136, .096, 1.258), .006), ((.150, .090, 1.292), .005)): d = dent(d, q, c, r)
    return d
def vest_(p):                                                 # black cloth under the shells, short, open at the front
    q = ax(p); d = torso(p) + .0075
    d = smin(d, ell(p, (0, -.008, 1.205), (.132, .100, .075), 2.4), .03)
    d = smin(d, ell(p, (0, -.045, 1.478), (.105, .078, .055)), .03)                                    # the collar closes under the yoke
    w = fbm(p[0] * 1., p[1] * 1., p[2] * 2.2, 9., 3) - .5
    d = d - .006 * np.exp(-((p[2] - 1.158) / .010) ** 2) + .010 * w * ss(1.33, 1.20, p[2])
    d = I(d, 1.150 + .010 * np.sin(q[0] * 22) - p[2] - .012 * ss(0, -.08, p[1]), .004)
    d = I(d, p[2] - 1.532, .01)
    fr = np.maximum(q[0] - .010 - .040 * ss(1.245, 1.150, p[2]), p[2] - 1.246)                       # the zip, half undone
    return I(d, -np.maximum(fr, .02 - p[1]), .003)
YP = [(-.082, -.128, 1.574), (0, -.148, 1.575), (.082, -.128, 1.574), (.139, -.050, 1.554), (.150, .034, 1.496), (.108, .102, 1.424), (.072, .134, 1.378)]
YN = [(-.48, -.78, .38), (0, -.92, .34), (.48, -.78, .38), (.86, -.12, .48), (.76, .44, .46), (.36, .89, .28), (.18, .97, .14)]
YOKE = Sweep(YP, YN, [.074, .075, .074, .075, .075, .066, .054], [.043, .042, .043, .049, .055, .050, .038], 3.0, 22)
def yoke_(p):
    q = ax(p); al, u, v, e = YOKE.local(q); hh = np.interp(al, YOKE.L, YOKE.h).astype(F); n = 3.0; al = np.maximum(al - F(YOKE.L[22]), 0)      # the path starts on the other side, so it crosses the middle square
    d = ((np.abs(u) ** n + np.abs(v) ** n + np.abs(e) ** n + 1e-9) ** (1 / n) - 1) * hh; Lm = YOKE.L[-1] - YOKE.L[22]
    bend = .04 + np.exp(-((al - .150) / .045) ** 2) + .8 * np.exp(-((al - .285) / .040) ** 2) + .35 * np.exp(-((al - Lm + .012) / .030) ** 2) + .2 * np.exp(-(al / .03) ** 2)
    wr = np.abs(vn(al * 24 + u * 2.6, u * .8 + 4, v * .9) - .5) * 2                                                 # long creases where it turns and where the strap pulls
    mid = ss(0, .06, al)                                                                                             # nothing may kink on the centre line
    d = d + .0048 * mid * bend * (1 - wr) ** 3 * ss(1.05, .3, np.abs(u)) - .0035 * mid * (vn(al * 6, u * .9, 3.1) - .5)
    seam = np.exp(-(v / .30) ** 2) * ss(.62, .92, np.abs(u)); d = d + .0022 * seam * bend / 2 * (.5 + .5 * np.sin(al * 260 + 6 * vn(al * 25, u, 2.))) ** 2      # gathered along the weld
    return d - .0048 * np.exp(-(v / .075) ** 2) * ss(.70, .95, np.abs(u))                                              # the welded edge
def neck_(p):
    d = chain(p, [(0, -.020, 1.43, .062), (0, -.006, 1.50, .054), (0, .010, 1.575, .050)], .02)
    return d + .0010 * np.sin(p[2] * 900) * ss(1.60, 1.54, p[2])
def skull(p): return egg(p, (0, .002, 1.668), (.0640, .080, .110), (.0640, .078, .066), 2.05)
def mask_(p):                                                  # flat planes meeting at a ridge that runs down to a blunt chin
    q = ax(p); r = .0030
    d = plane(p, (0, .80, .60), (0, .098, 1.6395))                                       # the brow plane, tilted up
    d = I(d, plane(p, (0, .966, -.26), (0, .1235, 1.600)), r)                            # the ridge, a narrow strip
    d = I(d, plane(q, (.790, .585, -.180), (.0150, .1235, 1.600)), r)                    # the cheeks
    d = I(d, (q[0] - .0628 + .46 * np.maximum(1.622 - p[2], 0)) * .91, r)                # the outline draws in to the chin
    d = I(d, 1.5075 - p[2] + .20 * (p[1] - .10), r)                                      # the chin, cut off
    d = I(d, plane(p, (0, -.16, .987), (0, .088, 1.6700)) - .10 * q[0], r)               # the ledge the cranium rises from
    return I(d, .030 + .50 * np.maximum(1.60 - p[2], 0) - p[1], r)
def head_w(p): return np.minimum(skull(p), mask_(p))
def head_k(p):                                                 # the black jaw under the mask, a pad over each ear
    q = ax(p); d = ell(p, (0, .006, 1.600), (.0600, .074, .070), 2.4)
    d = smin(d, chain(p, [(0, .044, 1.565, .034), (0, .076, 1.523, .0165)], .01), .02)
    d = smin(d, ell(q, (.0600, .006, 1.621), (.0138, .037, .038), 2.4), .008)
    return d + .0016 * np.exp(-((np.hypot(p[1] + .004, p[2] - 1.620) - .020) / .002) ** 2) * (q[0] > .06)
def shoulder_(p): return ball(p, .0045)                         # between the two shells, seen only when the arm lifts
def arm_w(p):                                                  # hanging, +x here points down and +z out
    d = smin(ball(p, 0), ell(p, (.194, -.034, 1.352), (.102, .096, .092)), .03)               # a ball on the joint, and the deltoid's head: hanging, it stands above it
    d = smin(d, ell(p, (.286, -.036, 1.350), (.122, .096, .084), 2.1), .05)                 # the deltoid runs right down the arm
    d = smin(d, ell(p, (.340, -.066, 1.340), (.080, .054, .058)), .04)                      # triceps
    d = smin(d, ell(p, (.342, -.012, 1.333), (.076, .050, .054)), .03)                      # biceps
    d = press(d, p, [(.262, .078, 1.300), (.325, .056, 1.300), (.375, .026, 1.306)], .008, .03)
    d = smin(d, ell(p, (A1[0] - .004, A1[1] - .008, A1[2]), (.066, .0600, .0600)), .032)      # the cup behind the elbow: it covers the point when the arm folds
    a = np.arctan2(p[2] - A1[2], p[1] - A1[1]); bk = ss(.030, -.022, p[1] - A1[1])
    d = I(d, p[0] - (.394 + .068 * bk + .009 * np.sin(a * 3 + .6) * (1 - bk)), .005)
    d = I(d, -chain(p, [(A1[0], A1[1], A1[2], .0485), (.480, -.053, 1.342, .0500)], .01), .003)   # the opening the elbow turns in
    return dent(d, p, (.350, .010, 1.386), .005)
def elbow_(p):
    d = capsule(p, (A1[0], A1[1] - .004, A1[2]), (A1[0], A1[1] + .004, A1[2]), .0450)
    return d                                                   # nothing behind the joint: it would swing out when the arm folds
def fore_(p):                                                  # carbon: long cords that wind round each other and run on over the wrist
    d = chain(p, [(.408, -.058, 1.342, .0415), (.455, -.056, 1.343, .0430), (.520, -.047, 1.340, .0350), (.600, -.031, 1.336, .0265), (.672, -.0265, 1.3345, .0275)], .03)
    d = smin(d, chain(p, [(.405, -.044, 1.370, .016), (.465, -.028, 1.363, .0250), (.535, -.020, 1.349, .0200), (.610, -.021, 1.340, .013)], .04), .016)
    d = smin(d, chain(p, [(.418, -.086, 1.337, .016), (.485, -.084, 1.333, .0230), (.555, -.062, 1.331, .0175), (.615, -.040, 1.332, .012)], .04), .016)
    d = press(d, p, [(.430, -.003, 1.334), (.500, .010, 1.320), (.56, .006, 1.318)], .007, .016)
    d = groove(d, p, [(.470, -.055, 1.386), (.540, -.050, 1.374), (.600, -.032, 1.363)], .006, .0035)
    return I(d, p[0] - .664 - .012 * np.cos(np.arctan2(p[2] - A2[2], p[1] - A2[1]) * 2), .004)
def wrist_(p): return chain(p, [(.622, -.029, 1.3345, .0225), (.672, -.0265, 1.3345, .0235)], .01)
APRON = Outline([(-.03, 1.30), (.058, 1.30), (.078, 1.17, .03), (.083, 1.09, .03), (.066, 1.055, .012), (.072, 1.026, .012), (.048, .985, .02), (.030, .952, .008), (-.03, .934)], .01)
def belly_w(p):
    q = ax(p); d = ell(p, (0, .000, 1.085), (.100, .090, .170), 2.4)
    d = press(d, p, [(0, .118, 1.20), (0, .112, 1.10), (0, .105, 1.00)], .010, .030)
    d = dent(d, p, (0, .0945, 1.068), .006, .010)
    return I(d, np.maximum(APRON(q[0], q[2]), .005 - p[1]), .005)
TUBE = [(.080, .018, 1.215, .034), (.092, .026, 1.120, .0375), (.092, .040, 1.055, .0385), (.076, .060, .990, .036), (.052, .076, .930, .030), (.034, .080, .880, .022)]
def belly_c(p):                                                # the black trunk and the two tubes that cross the flanks into the groin
    q = ax(p); d = ell(p, (0, -.018, 1.100), (.101, .082, .185), 2.4)
    d = press(d, p, [(0, -.120, 1.24), (0, -.114, 1.10), (0, -.110, .98)], .010, .035)
    d = smin(d, chain(q, TUBE[:4], .03), .010)
    d = smin(d, chain(q, [(.052, -.056, 1.19, .026), (.050, -.066, 1.10, .036), (.050, -.062, 1.00, .034)], .03), .012)     # erectors
    return I(d, .952 - p[2], .02)
def brief_(p):                                                 # the pelvis: carbon, cut high on the leg, pointed between the thighs and closed under the cup
    q = ax(p); d = ell(p, (0, -.010, .965), (.118, .092, .105), 2.4)
    hip = I(np.hypot(p[1] - H0[1], p[2] - H0[2]) - .1050, q[0] - .098, .02)                 # a drum on the hip axis: the thigh's shell turns round it
    d = smin(d, hip, .015)
    d = smin(d, chain(q, TUBE[2:], .03), .010)
    leg = plane(q, (.735, .0, -.678), (.045, 0, .838)); back = plane(q, (.80, -.10, -.60), (.050, 0, .840)); w = ss(-.03, .03, p[1])
    d = I(d, -np.maximum(APRON(q[0], q[2]) - .0025, .020 - p[1]), .003)                       # the white belly comes down through it
    return I(I(d, leg * w + back * (1 - w), .004), .826 - p[2], .010)
def cod_(p):
    d = egg(p, (0, .074, .900), (.0440, .06, .060), (.0440, .054, .044), 2.3); return d + .0016 * np.exp(-((np.abs(p[0]) - .024 - .10 * (p[2] - .90)) / .0016) ** 2)
def thigh0(p):                                                 # one white shell from the hip bone to the knee
    d = hipball(p)
    d = smin(d, chain(p, [(.100, .000, .880, .084), (.101, .002, .790, .0830), (.104, .000, .700, .0690), (.099, -.012, .605, .0545), (.090, -.020, .520, .0515)], .04), .03)
    d = smin(d, ell(p, (.112, .034, .765), (.066, .072, .130)), .035)                        # quad
    d = smin(d, ell(p, (.076, .034, .640), (.034, .042, .062)), .025)                        # the teardrop over the knee
    d = smin(d, ell(p, (.128, .012, .660), (.040, .050, .095)), .03)                         # outer sweep
    d = smin(d, ell(p, (.100, -.044, .715), (.056, .054, .110)), .035)                       # hamstring
    d = smin(d, glute(p), .025)
    z = p[2]; return I(d, .0085 + .075 * np.maximum(.768 - z, 0) + .5 * np.maximum(.655 - z, 0) * ss(.655, .60, z) * .3 - p[0], .02)      # daylight between the legs
CUTS_ = [(onto(thigh0, l), w, d_) for l, w, d_ in (
    ([(.150, .080, .960), (.110, .108, .850), (.060, .098, .740), (.040, .060, .650)], .022, .0062),      # the long strap muscle, hip to inner knee
    ([(.104, .108, .720), (.100, .080, .640), (.096, .060, .585)], .020, .0032),                          # between the two heads of the quad
    ([(.178, .000, .860), (.176, -.010, .740), (.150, -.014, .610)], .022, .0040),                        # the band down the outside
    ([(.030, -.090, .800), (.090, -.112, .776), (.150, -.092, .800)], .015, .0085),                       # the fold under the buttock
    ([(.100, -.105, .730), (.098, -.085, .650), (.094, -.070, .590)], .020, .0035))]
def thigh_(p):
    d = thigh0(p)
    for l, w, k in CUTS_: d = groove(d, p, l, w, k)
    bk = ss(.02, -.05, p[1] - H1[1]); a = np.arctan2(p[1] - H1[1], p[0] - H1[0])
    d = I(d, .518 + .008 * np.sin(a * 3 + 1.2) + .055 * bk + .062 * ss(-.004, -.050, p[0] - H1[0]) - p[2], .005)      # lower in front, open behind and on the inside
    d = I(d, -chain(p, [(H1[0], H1[1], .590, .040), (H1[0], H1[1], .500, .056)], .01), .003)
    return dent(d, p, (.096, .052, .566), .005)
def core_(p): return chain(p, [(.095, -.010, .665, .044), (.091, -.018, .600, .0430), (H1[0], H1[1], H1[2], .0430)], .02) + .0014 * np.sin(p[2] * 520) * ss(.60, .58, p[2])
def knee_(p):
    d = capsule(p, (H1[0] - .008, H1[1], H1[2]), (H1[0] + .008, H1[1], H1[2]), .0465)
    return smin(d, ell(p, (H1[0], H1[1] + .034, H1[2] - .006), (.030, .020, .040), 2.3), .010)
def shin_(p):
    d = chain(p, [(H1[0], H1[1] - .004, .498, .0430), (.092, -.046, .425, .0485), (.091, -.060, .335, .0415), (.089, -.068, .240, .0300), (.088, -.070, .160, .0265)], .03)
    d = smin(d, chain(p, [(.092, .000, .470, .018), (.090, -.015, .36, .019), (.088, -.040, .22, .0145), (.088, -.050, .165, .012)], .03), .012)      # the blade of the shin
    d = smin(d, chain(p, [(.112, -.052, .470, .020), (.114, -.066, .390, .0235), (.103, -.076, .28, .017), (.093, -.076, .19, .012)], .05), .026)
    d = smin(d, chain(p, [(.068, -.058, .460, .020), (.068, -.074, .375, .0235), (.076, -.080, .26, .0165), (.084, -.078, .18, .012)], .05), .026)
    return I(d, .152 + .010 * np.sin(np.arctan2(p[1] - H2[1], p[0] - H2[0]) * 2 + .8) - p[2], .004)
PLAN = Outline([(.088, -.140, .02), (.118, -.132, .022), (.118, -.060, .06), (.121, .000, .06), (.136, .060, .05), (.126, .118, .028), (.092, .136, .02), (.062, .118, .028), (.050, .055, .05), (.064, -.010, .06), (.058, -.070, .06), (.060, -.132, .022)], .006)
SIDE_ = Outline([(-.150, -.02), (-.146, .022, .02), (-.122, .066, .05), (-.106, .130, .03), (-.108, .20), (-.036, .20), (-.036, .135, .05), (.010, .083, .06), (.070, .049, .06), (.150, .030, .02), (.160, -.02)], .006)
def foot_(p):                                                  # slim, black, a boot last with a toe
    d = I(PLAN(p[0], p[1]), SIDE_(p[1], p[2]), .026)
    d = smin(I(d, p[2] - .150, .01), capsule(p, (H2[0], H2[1], .168), (H2[0], H2[1] + .002, .100), .0280, .0310), .018)
    d = d - .0020 * ss(.0175, .0155, p[2]) + .0020 * np.exp(-((p[2] - .0175) / .0014) ** 2)                      # the sole's line
    d = d + .0022 * np.exp(-((p[1] - .056 - .35 * (p[2] - .05)) / .0018) ** 2) * ss(.020, .026, p[2])
    d = d + .0022 * np.exp(-((p[2] - .092 - .55 * (p[1] + .07)) / .0018) ** 2)
    d = I(d, .34 * np.maximum(p[1] - .088, 0) + .0005 - p[2], .004)                                                 # toe spring: the gait rolls over a point .165 ahead of the ankle
    return I(d, .0005 - p[2] + .004 * np.exp(-((p[1] + .012) / .03) ** 2), .003)
# ── records: one solid each
R = []
def add(part, mat, V, Fc, N, f=None, loc=None, side=0): R.append(dict(part=part, mat=mat, V=np.asarray(V, float), F=np.asarray(Fc, int), N=np.asarray(N, float), f=f, loc=loc, side=side)); return R[-1]
def solid(part, mat, f, lo, hi, vox, tris):
    g = norm(f)
    ob = sdf_mesh(part, g, lo, hi, vox, int(tris)); me = ob.data; n = len(me.vertices); V = np.empty(n * 3); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3)
    Fc = np.empty(len(me.polygons) * 3, np.int32); me.polygons.foreach_get('vertices', Fc); bpy.data.objects.remove(ob); bpy.data.meshes.remove(me)
    return add(part, mat, V, Fc.reshape(-1, 3), grad(g, V, .0015), g)
SOLIDS = [
    ('chest', WHITE, chest_w, (-.33, -.20, 1.14), (.33, .16, 1.58), .004, 4700), ('chest', CLOTH, vest_, (-.20, -.17, 1.12), (.20, .14, 1.55), .004, 2600),
    ('chest', VINYL, yoke_, (-.26, -.24, 1.29), (.26, .24, 1.70), .004, 5600),
    ('neck', CLOTH, neck_, (-.08, -.10, 1.36), (.08, .08, 1.64), .003, 1300),
    ('head', WHITE, head_w, (-.08, -.10, 1.49), (.08, .15, 1.75), .0022, 3000), ('head', RUBBER, head_k, (-.09, -.09, 1.48), (.09, .12, 1.69), .003, 1500),
    ('belly', WHITE, belly_w, (-.12, -.03, .92), (.12, .12, 1.29), .003, 1500), ('belly', CARBON, belly_c, (-.17, -.13, .93), (.17, .11, 1.31), .004, 3000),
    ('pelvis', CARBON, brief_, (-.16, -.13, .77), (.16, .13, 1.09), .004, 2800), ('pelvis', VINYL, cod_, (-.05, .01, .82), (.05, .14, .96), .003, 700),
    ('shoulder', WHITE, shoulder_, (.09, -.15, 1.21), (.34, .10, 1.46), .005, 420),
    ('arm_upper', WHITE, arm_w, (.09, -.15, 1.21), (.48, .10, 1.46), .004, 2900),
    ('arm_lower', RUBBER, elbow_, (.29, -.12, 1.28), (.47, .01, 1.40), .003, 700), ('arm_lower', CARBON, fore_, (.35, -.13, 1.27), (.70, .05, 1.41), .003, 2300), ('hand', RUBBER, wrist_, (.58, -.06, 1.30), (.70, .01, 1.37), .003, 260),
    ('leg_upper', WHITE, thigh_, (-.01, -.14, .49), (.22, .14, 1.05), .004, 4000),
    ('leg_upper', RUBBER, core_, (.02, -.09, .46), (.16, .06, .70), .003, 900), ('leg_lower', RUBBER, knee_, (.02, -.09, .45), (.16, .05, .62), .003, 900), ('leg_lower', CARBON, shin_, (.02, -.13, .12), (.17, .04, .56), .004, 2400),
    ('foot', RUBBER, foot_, (.03, -.17, -.02), (.16, .16, .21), .003, 1700),
]
for s in SOLIDS: solid(*s); log(s[0], s[2].__name__, len(R[-1]['F']))

# ── hands from the bundle: palm white, fingers black (same curl as avatar.py: a soft blade, not a claw)
SUF = '_male_primitive_realistic'; BUNDLE = os.path.join(HERE, 'vendor/hbm/human-base-meshes-bundle-v1.4.1/human_base_meshes_bundle.blend')
with bpy.data.libraries.load(BUNDLE, link=False) as (src, dst): dst.objects = [n for n in src.objects if SUF in n and '.R' in n and any(k in n for k in ('hand', 'finger', 'thumb', 'arm_upper'))]
hb = [o for o in dst.objects]
for o in hb: scene.collection.objects.link(o)
for o in hb:
    for m in o.modifiers:
        if m.type == 'SUBSURF': m.levels = m.render_levels = 1
bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get()
nm = lambda o: o.name.replace(SUF, '').replace('GEO-', '')
print('HAND parts', [nm(o) for o in hb])
hand = next(o for o in hb if nm(o).startswith('hand')); up = next(o for o in hb if nm(o).startswith('arm_upper'))
hp, u0 = hand.matrix_world.translation.copy(), up.matrix_world.translation.copy(); d_ = (hp - u0).normalized()
Q = Matrix.Rotation(math.pi, 4, 'Z') @ d_.rotation_difference(Vector((1 if d_.x > 0 else -1, 0, 0))).to_matrix().to_4x4() @ Matrix.Translation(-hp)
KN, CURL = .092, 6.5; HV = []
for o in hb:
    if o is up: continue
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); me.transform(Q @ o.matrix_world)
    if (Q @ o.matrix_world).to_3x3().determinant() < 0: me.flip_normals()
    HV.append((nm(o), me))
sg = 1 if sum(v.co.x for v in HV[0][1].vertices) > 0 else -1
ys = [v.co.y for _, m in HV for v in m.vertices if abs(v.co.x) > KN]; yc = (min(ys) + max(ys)) / 2
for n, me in HV:
    for v in me.vertices:
        x, y, z = v.co; t = abs(x) - KN
        if t > 0: y = yc + (y - yc) * (.86 - .34 * min(1, t / .07)); r = 1 / CURL + z; x = sg * (KN + r * math.sin(CURL * t)); z = -1 / CURL + r * math.cos(CURL * t)
        elif y > yc + .035: k = min(1, (y - yc - .035) / .05); y -= .022 * k; z -= .012 * k
        v.co = (x * sg * 1., y, z)
    if sg < 0: me.flip_normals()
    ob = bpy.data.objects.new('h', me); scene.collection.objects.link(ob); palm = n.startswith('hand')
    tri = sum(len(p.vertices) - 2 for p in me.polygons); m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, (760 if palm else 170) / tri); m2 = ob.modifiers.new('t', 'TRIANGULATE')
    bpy.context.view_layer.update(); me2 = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    V = np.array([v.co[:] for v in me2.vertices]); Nn = np.array([v.normal[:] for v in me2.vertices]); Fc = np.array([p.vertices[:] for p in me2.polygons])
    if palm: V = V + Nn * .0035 * ss(-.03, .02, V[:, 0])[:, None]
    add('hand', WHITE if palm else RUBBER, V * [1.18, 1.10, 1.10] + np.array(J['hand']), Fc, Nn)      # they hang lower than a man's
for o in list(scene.objects): bpy.data.objects.remove(o)
log('hands', sum(len(r['F']) for r in R if r['part'] == 'hand'))

# ── webbing, buckles, zip: laid on whatever is under them
class Field:                                                  # the trunk, sampled once: straps ask it thousands of times
    def __init__(s, f, lo, hi, v=.004): s.lo, s.v = np.array(lo), v; k = [np.arange(a, b, v) for a, b in zip(lo, hi)]; s.n = [len(a) for a in k]; s.a = ev(f, np.stack(np.meshgrid(*k, indexing='ij'), -1).reshape(-1, 3).astype(F)).reshape(s.n)
    def __call__(s, P):
        q = (P - s.lo) / s.v; i = np.clip(np.floor(q).astype(int), 0, np.array(s.n) - 2); t = np.clip(q - i, 0, 1); o = 0
        for a in (0, 1):
            for b in (0, 1):
                for c in (0, 1): o = o + s.a[i[:, 0] + a, i[:, 1] + b, i[:, 2] + c] * np.abs(1 - a - t[:, 0]) * np.abs(1 - b - t[:, 1]) * np.abs(1 - c - t[:, 2])
        return o
    def g(s, P, h=.006): e = np.eye(3) * h; g = np.stack([s(P + e[k]) - s(P - e[k]) for k in range(3)], 1); return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)
UPPER = Field(lambda p: np.minimum.reduce([chest_w(p), vest_(p), yoke_(p), belly_w(p), belly_c(p)]), (-.24, -.24, 1.08), (.24, .24, 1.62)); LOWER = Field(lambda p: np.minimum.reduce([belly_w(p), belly_c(p), brief_(p), hipball(ax(p)), cod_(p)]), (-.20, -.17, .78), (.20, .18, 1.26))
def lay(f, pts, off=.0035, n=9, it=90, pins=(), rail=False):
    P = catmull(pts, n); X0 = P[:, 0].copy(); pin = np.zeros(len(P), bool); pin[[0, -1]] = True; hold = np.zeros(len(P), bool)
    for k in pins:                                             # held at its x and height, bridging the hollow: only its depth is found
        k *= n; sg_ = np.sign(P[k, 1]); Y = sg_ * np.arange(.23, .03, -.001); d = f(np.stack([np.full(len(Y), P[k, 0]), Y, np.full(len(Y), P[k, 2])], 1)); P[k, 1] = Y[np.argmax(d < off + .012)]; hold[k] = True
    for _ in range(25): d = f(P) - off; P = P - f.g(P) * np.where(hold, 0, np.where(pin, np.clip(d, -.01, .01), np.minimum(d, 0)))[:, None]
    pin |= hold
    for _ in range(it):
        Q = P.copy(); Q[1:-1] = (P[:-2] + P[2:]) / 2; P = np.where(pin[:, None], P, Q); P = P + f.g(P) * np.clip(off - f(P), -.0022, 1)[:, None]      # taut, but held down on what it crosses
        if rail: P[:, 0] = X0                                  # a strap that hangs does not wander sideways
    Nn = f.g(P, .014)
    for _ in range(6): Nn[1:-1] = Nn[1:-1] * .4 + (Nn[:-2] + Nn[2:]) * .3
    return P, Nn / np.linalg.norm(Nn, axis=1, keepdims=True)
def ribbon(part, P, Nn, w=.017, t=.0022, mat=WEB):
    T = np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True); B = np.cross(T, Nn); B /= np.linalg.norm(B, axis=1, keepdims=True); Nn = np.cross(B, T)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]); V, N, Fc, L = [], [], [], []
    for i in range(len(P)):
        a, b = P[i] - B[i] * w, P[i] + B[i] * w; h = Nn[i] * t; e = Nn[i] * -.004
        V += [a + h, b + h, a + h, a + e, b + h, b + e]; N += [Nn[i], Nn[i], -B[i], -B[i], B[i], B[i]]; L += [(s[i], -w), (s[i], w), (s[i], -w), (s[i], -w), (s[i], w), (s[i], w)]
        if i:
            for k in (0, 2, 4): q = [(i - 1) * 6 + k, (i - 1) * 6 + k + 1, i * 6 + k + 1, i * 6 + k]; Fc += [(q[0], q[1], q[2]), (q[0], q[2], q[3])]
    V, N, Fc = np.array(V), np.array(N), np.array(Fc); fn = np.cross(V[Fc[:, 1]] - V[Fc[:, 0]], V[Fc[:, 2]] - V[Fc[:, 0]]); bad = (fn * N[Fc[:, 0]]).sum(1) < 0; Fc[bad] = Fc[bad][:, ::-1]
    return add(part, mat, V, Fc, N, None, np.array(L))
def block(part, c, t, n, size, r=.0025, mat=PLASTIC, holes=0):
    """a moulded part: centre, along, facing, (length, width, height)"""
    t, n = np.array(t, float), np.array(n, float); n /= np.linalg.norm(n); t = t - n * (t @ n); t /= np.linalg.norm(t); M = np.stack([t, np.cross(n, t), n], 1); c = np.array(c, float); h = np.array(size) / 2
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co = [v.co[i] * h[i] * 2 for i in range(3)]
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=1, affect='EDGES', profile=.5); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.verts.ensure_lookup_table()
    V = np.array([v.co[:] for v in bm.verts]); Fc = np.array([[v.index for v in f.verts] for f in bm.faces]); bm.free()
    q = np.abs(V) / h; k = q.argmax(1); N = np.zeros_like(V); N[np.arange(len(V)), k] = np.sign(V[np.arange(len(V)), k]); keep = ~(V[Fc][:, :, 2] < -h[2] * .99).all(1)
    return add(part, mat, V @ M.T + c, Fc[keep], N @ M.T, None, V[:, :2])
def at(P, Nn, i): i = min(max(int(i), 0), len(P) - 2); return P[i], P[i + 1] - P[i], Nn[i]
def near(P, ax_, v): return int(np.abs(P[:, ax_] - v).argmin())
def buckle(part, P, Nn, i, w=.041, k=1.):                       # a side-release: body, tongue, the bar the webbing doubles through
    c, t, n = at(P, Nn, i); t = t / np.linalg.norm(t); block(part, c + n * .0045, t, n, (.030 * k, w, .011), .0028); block(part, c + n * .0075, t, n, (.020 * k, w * .56, .008), .0018)
    block(part, c + n * .0035 - t * .0205 * k, t, n, (.007, w * 1.06, .010), .002); block(part, c + n * .0035 + t * .021 * k, t, n, (.009, w * .92, .008), .002)
for s in (1, -1):                                              # the X: from the end of each lobe, across the sternum, round the opposite flank to the back
    P, Nn = lay(UPPER, [(s * .066, .200, 1.372), (s * .036, .180, 1.336), (0, .150, 1.302), (-s * .050, .140, 1.266), (-s * .100, .118, 1.226), (-s * .146, .060, 1.196), (-s * .156, -.020, 1.188), (-s * .110, -.105, 1.212), (-s * .050, -.150, 1.272), (0, -.165, 1.330)], .004, pins=(2,)); P = P + Nn * (.0022 if s < 0 else 0)
    ribbon('chest', P, Nn, .0165); buckle('chest', P, Nn, near(P[:40], 0, -s * .094)); c, t, n = at(P, Nn, 2); block('chest', c + n * .003, t, n, (.009, .045, .011), .002)
    if s > 0: c, t, n = at(P, Nn, near(P[:30], 0, 0)); block('chest', c + n * .006, t, n, (.060, .056, .014), .0035); block('chest', c + n * .0125, t, n, (.044, .040, .006), .002); [block('chest', c + n * .0155 + t * k_, t, n, (.0035, .024, .003), .0008) for k_ in (-.012, .012)]; [block('chest', c + n * .004 + t * k_, t, n, (.010, .042, .010), .002) for k_ in (-.034, .034)]
    P, Nn = lay(UPPER, [(s * .054, -.160, 1.492), (s * .032, -.170, 1.420), (0, -.165, 1.328)], .003, n=14); Nn[:4] = Nn[4]; P = P + Nn * (.0022 if s < 0 else 0); ribbon('chest', P, Nn, .0165)
    if s < 0: c, t, n = at(P, Nn, len(P) - 2); block('chest', c + n * .004, (0, 0, 1), n, (.060, .046, .014), .004); block('chest', c + n * .010, (0, 0, 1), n, (.040, .028, .008), .002)
X = .050                                                       # the one that hangs: chest, belly, pelvis each carry their length of it
P, Nn = lay(UPPER, [(X + .012, .20, 1.375), (X + .004, .18, 1.325), (X, .15, 1.26), (X - .001, .13, 1.20), (X - .003, .125, 1.150), (X - .004, .12, 1.112)], .0095, rail=True); ribbon('chest', P, Nn, .0175); buckle('chest', P, Nn, near(P, 2, 1.268), .048, 1.45)
c, t, n = at(P, Nn, 1); block('chest', c + n * .003, t, n, (.010, .047, .011), .002)
P, Nn = lay(LOWER, [(X - .002, .11, 1.200), (X - .003, .11, 1.12), (X - .006, .11, 1.05), (X - .010, .11, .970)], .0045, rail=True); ribbon('belly', P, Nn, .0172)
P, Nn = lay(LOWER, [(X - .008, .12, 1.012), (X - .011, .12, .965), (X - .014, .125, .910), (X - .017, .125, .862)], .0085, rail=True); P = np.concatenate([P, P[-1:] + np.linspace(0, 1, 7)[1:, None] * np.array([[-.004, .004, -.085]])]); Nn = np.concatenate([Nn, np.repeat([[0, 1., .05]], 6, 0)]); ribbon('pelvis', P, Nn, .0170)
for s in (1, -1): zx = [(s * .0125, .115, 1.262), (s * .020, .115, 1.225), (s * .036, .112, 1.185), (s * .048, .108, 1.152)]; P, Nn = lay(UPPER, zx, .001, it=16); ribbon('chest', P, Nn, .0035, .0022, PLASTIC)
c, t, n = at(P, Nn, len(P) - 2); block('chest', c + n * .003 + np.array([0, 0, -.012]), (0, 0, 1), n, (.034, .010, .005), .0015)
log('straps')
# print: small patches that lie on the shell and own a dense piece of the atlas. id: what paint() writes there
def decal(part, mat, f, c, n, up, w, h, id_, side=0, k=9):
    n = np.array(n, float) / np.linalg.norm(n); up = np.array(up, float); up = up - n * (up @ n); up /= np.linalg.norm(up); rt = np.cross(up, n); m = -1 if side < 0 else 1
    f = norm(f); g = (lambda p: f((-p[0], p[1], p[2]))) if m < 0 else f; u, v = [q.ravel() for q in np.meshgrid(np.linspace(0, w, k), np.linspace(0, h, k))]
    P = np.array(c) + (u - w / 2)[:, None] * rt + (v - h / 2)[:, None] * up + n * .07
    for _ in range(90): P = P - n * np.clip(ev(g, P) * .7, -.01, .02)[:, None]
    assert np.abs(ev(g, P)).max() < .002, (id_, np.abs(ev(g, P)).max())
    Nn = grad(g, P, .0015); i = np.arange(k * k).reshape(k, k); a, b, c_, d = [q.ravel() for q in (i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1])]
    r = add(part, mat, P + Nn * .0005, np.concatenate([np.stack([a, b, c_], 1), np.stack([a, c_, d], 1)]), Nn, g, np.stack([u, v], 1), side); r['decal'] = id_
DEC = []                                                       # placed after the mirror
for a in (('arm_upper', WHITE, arm_w, (-.302, .02, 1.352), (0, 1, .25), (1, 0, 0), .064, .112, 'warn', -1), ('arm_upper', WHITE, arm_w, (.262, .03, 1.362), (0, 1, .25), (-1, 0, .16), .074, .034, 'tag', 1),
          ('leg_upper', WHITE, thigh_, (.142, .07, .972), (.45, 1, .2), (-.12, 0, 1), .024, .050, 'hip', 1), ('leg_upper', WHITE, thigh_, (-.142, -.08, .925), (-.35, -1, .0), (.1, 0, 1), .046, .062, 'rear', -1),
          ('belly', WHITE, belly_w, (-.020, .09, 1.128), (0, 1, 0), (0, 0, 1), .036, .034, 'belly'), ('chest', WHITE, chest_w, (.108, -.14, 1.372), (.2, -1, .1), (0, 0, 1), .070, .046, 'blade'),
          ('chest', VINYL, yoke_, (-.108, .15, 1.432), (-.35, .9, .3), (-.40, 0, 1), .040, .056, 'yoke'), ('chest', VINYL, yoke_, (.120, .13, 1.452), (.4, .9, .3), (.5, 0, 1), .030, .020, 'yoke2'), ('chest', VINYL, yoke_, (.050, -.19, 1.572), (.2, -.92, .34), (0, 0, 1), .062, .026, 'yoke3'),
          ('head', WHITE, head_w, (0, .12, 1.5235), (0, .966, -.26), (0, 0, 1), .0215, .0125, 'chin'), ('head', WHITE, head_w, (0, .10, 1.6185), (0, .80, .60), (0, -.6, .8), .034, .017, 'brow'), ('head', WHITE, head_w, (.036, .09, 1.590), (.79, .585, -.18), (.25, 0, 1), .014, .028, 'cheek')): decal(*a)
DEC = [r for r in R if r.get('decal')]; R = [r for r in R if not r.get('decal')]

# ── what is buried inside its own part is never seen: drop it
for part in {r['part'] for r in R}:
    S_ = [r for r in R if r['part'] == part]
    for r in S_:
        dead = np.zeros(len(r['F']), bool)
        for q in S_:
            if q is r or q['f'] is None: continue
            dead |= (ev(q['f'], r['V']) < -.004)[r['F']].all(1)
        r['F'] = r['F'][~dead]
R += [dict(r, V=r['V'] * [-1, 1, 1], N=r['N'] * [-1, 1, 1], F=r['F'][:, ::-1], f=(lambda g: (lambda p: g((-p[0], p[1], p[2]))))(r['f']) if r['f'] else None, side=-1) for r in R if r['part'] in PAIR] + DEC
for r in R:
    if r['part'] in PAIR and r['side'] == 0: r['side'] = 1
    u_, inv = np.unique(r['F'], return_inverse=True); r['F'] = inv.reshape(-1, 3)
    for k in ('V', 'N', 'loc'):
        if r[k] is not None: r[k] = r[k][u_]
log('solids', len(R), 'tris', sum(len(r['F']) for r in R))

# ── skin: one atlas for everything but the carbon ───────────────────────────────────────────────
TMP = tempfile.mkdtemp(prefix='avatar1-')
A = [r for r in R if r['mat'] != CARBON]; off = np.cumsum([0] + [len(r['V']) for r in A]); foff = np.cumsum([0] + [len(r['F']) for r in A])
V = np.concatenate([r['V'] for r in A]); N = np.concatenate([r['N'] for r in A]); F_ = np.concatenate([r['F'] + o for r, o in zip(A, off)]); FR = np.repeat(np.arange(len(A)), [len(r['F']) for r in A])
LOC = np.concatenate([r['loc'] if r['loc'] is not None else np.zeros((len(r['V']), 2)) for r in A])
me = bpy.data.meshes.new('atlas'); me.from_pydata(V.tolist(), [], F_.tolist()); ob = bpy.data.objects.new('atlas', me); scene.collection.objects.link(ob); me.uv_layers.new(name='uv')
bpy.context.view_layer.objects.active = ob; ob.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=.0, area_weight=.3); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
uv = np.empty(len(F_) * 6); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 3, 2)
uv[np.isin(FR, [i for i, r in enumerate(A) if r['part'] == 'head' and not r.get('decal')])] *= 1.6; uv[np.isin(FR, [i for i, r in enumerate(A) if r.get('decal')])] *= 3.6                         # the face is looked at from close
me.uv_layers[0].data.foreach_set('uv', uv.ravel()); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=.0016, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
uv = np.empty(len(F_) * 6); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 3, 2); bpy.data.objects.remove(ob)
E1, E2 = V[F_[:, 1]] - V[F_[:, 0]], V[F_[:, 2]] - V[F_[:, 0]]; d1, d2 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]
log('uv fill %.2f · %.0f texels/m' % (np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]).sum() / 2, RES * math.sqrt(np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]).sum() / np.linalg.norm(np.cross(E1, E2), axis=1).sum())))

# the parts as objects: `name` wears the atlas (or the carbon when it is the limb itself), `name_x` the other material
TILE = .0125
CLS = lambda r: {CARBON: 1, VINYL: 2}.get(r['mat'], 0)          # shell · carbon · vinyl (the atlas again, under a wet coat)
def carbon_uv(r):                                              # a woven sleeve: turns round the limb, metres along it
    P = r['V'][r['F']].copy(); x = P[..., 0]; part = r['part']; m = r['side'] or 1
    if part == 'arm_lower': s = np.abs(x); cy, cz = np.interp(s, [.41, .643], [-.056, -.0265]), np.interp(s, [.41, .643], [1.342, 1.3345]); a = np.arctan2(P[..., 2] - cz, P[..., 1] - cy); t = 16
    elif part == 'leg_lower': s = P[..., 2]; a = np.arctan2(P[..., 1] - np.interp(s, [.15, .42], [-.066, -.044]), np.abs(x) - .09); t = 20
    else: s = P[..., 2]; a = np.arctan2(P[..., 1] + .012, x); t = 42
    a = a - np.round((a - a[:, :1]) / math.tau) * math.tau
    return np.stack([a / math.tau * t * m, s / TILE], -1)
def shade(name, V, N, Fc, uvc, col=None):
    me = bpy.data.meshes.new(name); me.from_pydata(V.tolist(), [], Fc.tolist()); me.uv_layers.new(name='uv').data.foreach_set('uv', uvc.astype(F).ravel()); me.shade_smooth(); me.normals_split_custom_set_from_vertices(N.tolist())
    if col is not None: me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', col.astype(F).ravel())
    return me
OBJ = {}
def node(name, part, side, me, parent):
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o); j = Vector(J[part]); j.x *= side or 1; o.location = j - (Vector(parent['j']) if parent else Vector())
    me.transform(Matrix.Translation(-j)); o['j'] = j[:]; o.parent = parent; OBJ[name] = o; return o
def cat(rs, k): return np.concatenate([r[k] for r in rs])
def build(part, side):
    sfx = {0: '', 1: '.R', -1: '.L'}[side]; up = UPOF.get(part); par = OBJ[up + (sfx if up in PAIR else '')] if up else None; made = []
    for cls in ((1, 0) if part in ('arm_lower', 'leg_lower') else (0, 1, 2)):
        carbon = cls == 1
        rs = [(i, r) for i, r in enumerate(R) if r['part'] == part and (r['side'] == side) and CLS(r) == cls]
        if not rs: continue
        rr = [r for _, r in rs]; o = np.cumsum([0] + [len(r['V']) for r in rr]); Fc = np.concatenate([r['F'] + k for r, k in zip(rr, o)])
        if carbon: u_ = np.concatenate([carbon_uv(r) for r in rr])
        else: ids = [next(k for k, q in enumerate(A) if q is r) for r in rr]; u_ = np.concatenate([uv[foff[k]:foff[k + 1]] for k in ids])
        m = shade(part + sfx, cat(rr, 'V'), cat(rr, 'N'), Fc, u_)
        if not made: ob = node(part + sfx, part, side, m, par)
        else: ob = bpy.data.objects.new(part + sfx + ('_v' if cls == 2 else '_x'), m); scene.collection.objects.link(ob); m.transform(Matrix.Translation(-Vector(made[0]['j']))); ob.parent = made[0]; OBJ[ob.name] = ob
        ob['carbon'] = carbon; ob['cls'] = cls; made.append(ob)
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
    fam = [q for q in OBJ.values() if q is o or q.parent is o and q.name[-2:] in ('_x', '_v') or o.name[-2:] in ('_x', '_v') and (q is o.parent or q.parent is o.parent and q.name[-2:] in ('_x', '_v'))]
    for q in fam: q.hide_render = False
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    if o['carbon']: o.data.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT'); o.data.color_attributes.active_color_index = 0; bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    else: bpy.ops.object.bake(type='AO', margin=3, use_clear=first); first = False
    for q in fam: q.hide_render = True
for o in OBJ.values(): o.hide_render = False; o.data.materials.clear()
ao = np.empty(AOR * AOR * 4, F); img.pixels.foreach_get(ao); ao = ao.reshape(AOR, AOR, 4)[::-1, :, 0].copy(); log('ao')
for o in OBJ.values():
    if o['carbon']:
        at_ = o.data.color_attributes['Color']; c = np.empty(len(at_.data) * 4, F); at_.data.foreach_get('color', c); c = c.reshape(-1, 4); c[:, :3] = .25 + .75 * c[:, :1]; at_.data.foreach_set('color', c.ravel())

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
Pt = (V[F_[t]] * b[..., None]).sum(1); Ni = (N[F_[t]] * b[..., None]).sum(1); Ni /= np.linalg.norm(Ni, axis=1, keepdims=True); Lt = (LOC[F_[t]] * b[..., None]).sum(1); Nt = Ni.copy(); rec = FR[t]
for i, r in enumerate(A):                                      # the true normal, from the function itself: creases the mesh is too coarse for
    q = np.where(rec == i)[0]
    if r['f'] is None or not len(q): continue
    p_ = Pt[q]; p_ = p_ - grad(r['f'], p_, .0012) * np.clip(ev(r['f'], p_), -.002, .002)[:, None]; Nt[q] = grad(r['f'], p_, .0060 if r['mat'] == VINYL else .0010)      # the yoke is a polyline underneath: look at it from further off
bad = (Nt * Ni).sum(1) < .25; Nt[bad] = Ni[bad]; log('texels', len(t))

# ── paint: at the texel's own point in space
x, y, z = Pt.T.astype(F); KIND = np.array([r['mat'] for r in A])[rec]; SIDE = np.array([r['side'] for r in A])[rec]; PART = np.array([r['part'] for r in A])[rec]; occ = np.where(np.array([bool(r.get('decal')) for r in A])[rec], .96, ao[yy // 2, xx // 2])      # a print is not an edge
par = lambda fn, *a: np.concatenate(list(POOL.map(lambda s: fn(*[q[s:s + 200_000] for q in a]), range(0, len(a[0]), 200_000))))
n1, n2, n3 = par(lambda a, b_, c: fbm(a, b_, c, 5., 4), x, y, z), par(lambda a, b_, c: fbm(a, b_, c, 27., 4), x, y, z), par(lambda a, b_, c: fbm(a, b_, c, 160., 3), x, y, z)
H = np.zeros(len(t), F); wht = KIND == WHITE
base = np.array([[.300, .295, .284], [.0040, .0046, .0085], [.0075, .0082, .0120], [.0068, .0068, .0076], [.0085, .0085, .0100], [.0100, .0100, .0112]], F)[KIND]
rough = np.array([.40, .16, .56, .72, .40, .36], F)[KIND]
rough[np.array([r['part'] == 'foot' for r in A])[rec]] = .62
mix = lambda a, c, k: a + (np.asarray(c, F) - a) * k[:, None]
smudge = ss(.56, .74, .55 * n1 + .45 * n2) * .55 + ss(.60, .72, n2) * .22; base = np.where(wht[:, None], mix(base * (.94 + .12 * n1)[:, None], (.20, .19, .185), smudge * .55), base * (.8 + .4 * n2)[:, None])
rough = rough + np.where(wht, .22 * smudge + .10 * (n2 - .5), .12 * (n2 - .5))
sc = np.zeros(len(t), F)                                       # scuffs: short, in a few directions, in patches
for (a, b_, c), s_ in (((.8, .3, .5), 95.), ((.3, .2, -.93), 120.), ((-.6, .5, .62), 80.)):
    al, ac = x * a + y * b_ + z * c, x * c - z * a + y * .4; sc = np.maximum(sc, par(lambda p, q, k: ss(.86, .93, vn(p * s_ * 4.0, q * 16., k * 12. + s_)) * ss(.56, .72, vn(q * 11 + s_, p * 13, k * 7.)), ac, al, y))
base = mix(base, (.10, .095, .09), sc * wht * np.where(PART == 'head', .10, .38)); rough += sc * wht * .15
web = KIND == WEB; H += web * .00045 * np.sin(Lt[:, 0] * math.tau / .0036) * (np.abs(Lt[:, 1]) < .0145); edge_ = np.abs(Lt[:, 1]); base = mix(base, (.045, .045, .050), web * ss(.0009, .0004, np.abs(edge_ - .0128)) * (np.sin(Lt[:, 0] * math.tau / .0052) > -.35) * .9); H += web * .0005 * (edge_ > .0143)      # selvedge and its stitches
cl = KIND == CLOTH; H += cl * .00035 * np.sin((x + z) * 1500) * np.sin((x - z) * 1500)
H += wht * .00045 * (n3 - .5) + (KIND == RUBBER) * .0004 * (n3 - .5)
p64 = Pt.astype(np.float64); rim_, pit = np.zeros(len(t), F), np.zeros(len(t), F)          # the lip of a shell, and where two swellings meet
for i, r in enumerate(A):
    q = np.where((rec == i) & wht)[0]
    if r['f'] is not None and len(q) and not r.get('decal'): rim_[q] = ss(-.0056, -.0030, ev(r['f'], p64[q] - Nt[q] * .006)); pit[q] = ss(.0117, .0085, ev(r['f'], p64[q] + Nt[q] * .012))
base = mix(base, (.12, .108, .095), np.clip(rim_ * (.30 + .5 * n2) + pit * (.45 + .5 * n1), 0, .8) * wht); rough += .15 * pit * wht
ink = np.zeros(len(t), F)                                      # print: bars and the project's own signs, nothing to read
def bars(u, v, W_, h, seed, m=26): k = np.random.default_rng(seed).random(64); return ((np.abs(u - W_ / 2) < W_ / 2) & (np.abs(v - h / 2) < h / 2) & (k[np.clip((u / W_ * m).astype(int), 0, 63)] > .46)) * 1.
def rows(u, v, x0, y0, n, h, lead, len_, seed): g = np.random.default_rng(seed); return np.maximum.reduce([text(u - x0, v - y0 - k * lead, [int(c) if g.random() > .16 else -1 for c in g.integers(0, 16, int(len_ * (.6 + .4 * g.random())))], h) for k in range(n)])
def p_tag(u, v):
    fr_ = lambda a, b, W_, H_, w=.0006: ss(w + .0003, w - .0002, np.abs(np.maximum(np.abs(u - a) - W_, np.abs(v - b) - H_))); X_, Y_ = u - .056, v - .017
    return np.maximum.reduce([fr_(.037, .017, .034, .0145), fr_(.056, .017, .0125, .0115), (np.maximum(np.abs(X_), np.abs(Y_)) < .010) * ss(.0013, .0007, np.abs(np.abs(X_) - np.abs(Y_))), text(u - .007, v - .016, [6, 11, 2, 8], .0095, w=.7), rows(u, v, .007, .006, 1, .0052, .006, 7, 4)])
PRINT = {
    'warn': lambda u, v: np.maximum.reduce([text(u - .003, v - .0965, [8, 1, 4, 13, 7], .0125, w=.85), rows(u, v, .003, .064, 4, .0052, .0078, 11, 1), bars(u - .003, v - .026, .058, .031, 5, 40), rows(u, v, .010, .004, 3, .0045, .0068, 11, 2)]),
    'tag': p_tag, 'hip': lambda u, v: np.maximum(bars(u - .003, v - .004, .018, .027, 9, 22), rows(u, v, .003, .034, 2, .0045, .0068, 4, 3)), 'belly': lambda u, v: np.maximum(bars(u - .003, v - .012, .030, .019, 12, 26), rows(u, v, .003, .003, 1, .0048, .006, 6, 8)),
    'rear': lambda u, v: np.maximum(bars(u - .003, v - .030, .040, .028, 15, 32), rows(u, v, .003, .005, 3, .0050, .0075, 8, 6)), 'blade': lambda u, v: np.maximum(text(u - .003, v - .026, [2, 9, 5, 14], .0145, w=.85), rows(u, v, .003, .004, 2, .0060, .0092, 11, 11)),
    'yoke': lambda u, v: np.maximum(rows(u, v, .003, .006, 6, .0045, .0078, 7, 21), bars(v - .006, u - .034, .044, .0045, 22, 34)) * .8, 'yoke2': lambda u, v: rows(u, v, .003, .003, 2, .0050, .0080, 5, 23) * .7, 'yoke3': lambda u, v: np.maximum(text(u - .003, v - .010, [4, 0, 8, 12, 3], .0115, w=.8), rows(u, v, .003, .002, 1, .0045, .006, 11, 24)) * .75,
    'chin': lambda u, v: bars(u - .0025, v - .0015, .0165, .0095, 3, 22), 'brow': lambda u, v: np.maximum(text(u - .006, v - .009, [3, 7, 0, 11, 5], .0046), rows(u, v, .003, .001, 2, .0026, .0040, 10, 31)), 'cheek': lambda u, v: rows(v, .014 - u, .002, .002, 3, .0026, .0040, 9, 33)}
for i, r in enumerate(A):
    if r.get('decal'): q = np.where(rec == i)[0]; ink[q] = PRINT[r['decal']](Lt[q, 0].astype(F), Lt[q, 1].astype(F))
wear = ss(.24, .42, .6 * n2 + .4 * n3); base = np.where(wht[:, None], mix(base, (.022, .022, .026), ink * (.86 + .13 * wear) * wht), mix(base, (.20, .21, .24), ink * ~wht * (.4 + .5 * wear)))
base = mix(base, np.array([.10, .095, .09], F), wht * ss(.75, .30, occ) * .35); log('painted')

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
I_base, I_nrm = image('a1-base', srgb(full(base * (.55 + .45 * occ)[:, None], .3)), True), image('a1-normal', full(nts * .5 + .5, (.5, .5, 1)))
I_orm = image('a1-orm', full(np.stack([aof, np.clip(rough, .10, .95), np.zeros(len(t))], 1), .5)); log('maps')
# the weave: 2/2 twill, eight tows to the tile
K = 256; g_ = (np.arange(K) + .5) / K * 8; gx, gy = np.meshgrid(g_, g_); ci, cj = np.floor(gx).astype(int), np.floor(gy).astype(int); warp = ((ci - cj) % 4) < 2
fx, fy = gx - ci - .5, gy - cj - .5; a_ = np.where(warp, fx, fy); nx_, ny_ = np.where(warp, a_ * 1.05, 0), np.where(warp, 0, a_ * 1.05)
lng = np.where(warp, (gy - ci) % 4, (gx - cj - 2) % 4); lng = np.where(lng < 2, lng - 1, 0) * .32; nx_, ny_ = nx_ + np.where(warp, 0, lng), ny_ + np.where(warp, lng, 0)
fib = .10 * np.sin(np.where(warp, gx, gy) * math.tau * 5); nx_, ny_ = nx_ + np.where(warp, fib, 0), ny_ + np.where(warp, 0, fib); nx_, ny_ = nx_ * .38, ny_ * .38; nz = 1 / np.sqrt(1 + nx_ ** 2 + ny_ ** 2)
edge = ss(.5, .34, np.abs(a_)); cb = np.where(warp, .0052, .0034) * (.4 + .6 * edge)
I_cb, I_cn = image('a1-weave', srgb(np.stack([cb, cb * 1.02, cb * 1.12], -1)), True), image('a1-weave-n', np.stack([nx_ * nz, -ny_ * nz, nz], -1) * .5 + .5)

def material(name, bi, ni, oi=None, coat=0., rough=.4, vcol=False, cr=.26):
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
    if coat: bs.inputs['Coat Weight'].default_value = coat; bs.inputs['Coat Roughness'].default_value = cr; bs.inputs['Coat IOR'].default_value = 1.5
    return m
M_ = {0: material('shell', I_base, I_nrm, I_orm), 1: material('carbon', I_cb, I_cn, None, 1., .42, True, .22), 2: material('vinyl', I_base, I_nrm, I_orm, 1., cr=.11)}
for o in OBJ.values(): o.data.materials.append(M_[o['cls']])

# ── out
for o in OBJ.values():
    for k in list(o.keys()): del o[k]
tris = sum(len(o.data.polygons) for o in OBJ.values()); log('TRIS', tris, {n: len(o.data.polygons) for n, o in OBJ.items() if not n.endswith('.L')})
assert tris <= 60000 and all(len(o.data.materials) == 1 for o in OBJ.values())
bpy.ops.object.select_all(action='SELECT')
def slim(path):                                                # normals in bytes, atlas UVs in shorts (KHR_mesh_quantization, which three.js reads); the weave repeats, so its UVs stay whole
    b = open(path, 'rb').read(); n = int.from_bytes(b[12:16], 'little'); G = json.loads(b[20:20 + n]); bin_ = b[28 + n:]; mats = [m['name'] for m in G['materials']]; AC = G['accessors']; new = {}
    for m in G['meshes']:
        for q in m['primitives']:
            for k, ct in (('NORMAL', 5120), ('TEXCOORD_0', 5123))[:1 if mats[q['material']] == 'carbon' else 2]:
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

if RENDER:                                                     # the reference's framing: arms down, soft light from the front, grey paper
    rot = lambda n, ax_, d: setattr(OBJ[n], 'rotation_euler', [math.radians(d) if i == ax_ else OBJ[n].rotation_euler[i] for i in range(3)])
    for s_, q in ((1, '.R'), (-1, '.L')): rot('shoulder' + q, 1, 6 * s_); rot('arm_upper' + q, 1, 76 * s_); rot('arm_lower' + q, 0, 0); rot('arm_lower' + q, 1, 4 * s_); rot('leg_upper' + q, 1, 0)
    wd.use_nodes = True; bg = wd.node_tree.nodes.get('Background') or wd.node_tree.nodes.new('ShaderNodeBackground'); bg.inputs[0].default_value = (.44, .445, .465, 1); bg.inputs[1].default_value = .80; lp = wd.node_tree.nodes.new('ShaderNodeLightPath'); mr = wd.node_tree.nodes.new('ShaderNodeMapRange'); mr.inputs[3].default_value = .30; mr.inputs[4].default_value = .95; wd.node_tree.links.new(lp.outputs[0], mr.inputs[0]); wd.node_tree.links.new(mr.outputs[0], bg.inputs[1])     # the paper is brighter than what it throws on the body
    def area(loc, to, size, e): l = bpy.data.lights.new('l', 'AREA'); l.size = size; l.energy = e; o = bpy.data.objects.new('l', l); scene.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return o
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam; cam.data.lens = 85; cam.data.sensor_fit = 'VERTICAL'; cam.data.sensor_height = 36
    scene.view_settings.view_transform = 'Standard'; scene.cycles.samples = 48; scene.cycles.use_denoising = True; scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 88
    lights = []
    def shot(name, loc, to, fov_h, W_, H_):
        for l in lights: bpy.data.objects.remove(l)
        d = (Vector(loc) - Vector(to)).normalized(); d.z = 0; s = Vector((-d.y, d.x, 0)); lights[:] = [area(Vector(to) + d * 3.0 + s * .9 + Vector((0, 0, 2.2)), to, 1.9, 135), area(Vector(to) + d * 2.2 - s * 2.4 + Vector((0, 0, .8)), to, 2.0, 18)]
        cam.location = loc; cam.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); cam.data.angle = 2 * math.atan(fov_h / 2 / (Vector(loc) - Vector(to)).length)
        scene.render.resolution_x, scene.render.resolution_y = W_, H_; scene.render.filepath = os.path.join(RENDER, name + '.jpg'); bpy.ops.render.render(write_still=True)
    want = os.environ.get('VIEWS', 'front,full,back').split(',')
    if 'front' in want: shot('avatar1-front', (0, 7, 1.42), (0, 0, 1.204), 1.135, 1066, 1600)
    if 'full' in want: shot('avatar1-full-front', (0, 9, 1.1), (0, 0, .88), 1.86, 1000, 1500)
    if 'back' in want: shot('avatar1-full-back', (-1.2, -9, 1.3), (0, 0, .88), 1.86, 1000, 1500)
    if 'side' in want: shot('avatar1-side', (7, 3.5, 1.4), (0, 0, .88), 1.86, 1000, 1500)
    if 'poses' in want:                                        # the joints, bent as far as the game bends them
        rot('leg_upper.R', 0, 105); rot('leg_lower.R', 0, -115); shot('avatar1-j-hip', (5, 4, 1.5), (0, .1, .95), 1.0, 800, 800); shot('avatar1-j-hip-back', (3, -6, 1.5), (0, .1, .95), 1.0, 800, 800); shot('avatar1-j-knee', (7, .5, .9), (0, .4, .80), .8, 800, 800)
        rot('arm_lower.L', 2, -115); shot('avatar1-j-elbow', (-6, -3, 1.4), (-.25, 0, 1.2), .6, 800, 800)
        rot('arm_upper.R', 1, -40); rot('arm_lower.R', 2, 60); shot('avatar1-j-arm', (2, 6, 1.7), (.15, 0, 1.45), .9, 800, 800); shot('avatar1-j-arm-back', (2, -6, 1.7), (.15, 0, 1.45), .9, 800, 800)
    if 'head' in want: shot('avatar1-head', (.7, 3, 1.72), (0, 0, 1.56), .42, 1000, 1000)
    log('renders')
import shutil; shutil.rmtree(TMP, ignore_errors=True)
print('VOID:LINE avatar1 ok')
