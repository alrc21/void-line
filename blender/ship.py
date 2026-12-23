# VOID: L.I.N.E — the ship. Run: npm run ship   (-- --clay: form check renders only)
# Metres. Blender axes: x right, +y nose, z up, z=0 the ground when it stands on its gear.
import bpy, bmesh, math, os, sys, time
import numpy as np
from mathutils import Vector, Matrix, Quaternion
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'blender'))
from sdf import *
import mech
ARG = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
TMP = os.environ.get('SHIP_TMP', '/tmp/ship'); os.makedirs(TMP, exist_ok=True)
CLAY = '--clay' in ARG
VOX = 0.0125 if CLAY else 0.0125
T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f}]', *a, flush=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rad = math.radians
ab = lambda x: np.sqrt(x * x + 1e-5)     # |x| without the crease
mir = lambda f: (lambda p: f((-p[0], p[1], p[2])))

# ══ MASTER SURFACES ══════════════════════════════════════════════════════════
def tri(p, planes, r):                            # a faceted volume: half-spaces (normal, point) with rounded edges
    d = None
    for n, o in planes:
        k = plane(p, n, o); d = k if d is None else I(d, k, r)
    return d
HC = (0, 1.75, 2.62)
def head_(p):
    q = rot_x(p, rad(-12), HC)
    k = 1 - 0.035 * (q[1] - HC[1])
    return egg((q[0] / k, q[1], q[2]), HC, (1.52, 1.95, 1.70), (1.52, 3.42, 1.68), 2.2)
head = head_
def jaw(p):                                       # the blunt lower jaw the glass sits in: flat planes, tight edges
    x = ab(p[0])
    return tri((x, p[1], p[2]), [((1, .05, .12), (1.56, 3.0, 1.5)), ((.60, .80, .05), (1.12, 4.62, 1.5)), ((.05, 1, .22), (0, 5.12, 1.45)),
                                 ((0, .16, 1), (0, 4.0, 1.86)), ((.10, .55, -.82), (0, 4.62, 1.02)), ((.62, .0, -.78), (1.32, 3, 1.04)), ((0, -.02, -1), (0, 3, .80)), ((0, -1, 0), (0, .2, 1))], .07)
def lower_(p):
    d = smin(head(p) - 0.11, jaw(p), 0.20)
    x = ab(p[0])
    d = I(d, plane((x, p[1], p[2]), (0.62, 0.0, -0.78), (1.32, 3, 1.04)), 0.07)      # chine: turns in under
    d = I(d, plane((x, p[1], p[2]), (1, .03, .06), (1.60, 2.0, 2.0)), 0.16)          # the flank is flat, the light runs along it
    return d
lower = lower_
def hood_(p): return head(p) - 0.085
hood = hood_
COWL_S = Outline([(-1.44, 3.70, .10), (-2.05, 4.08, .7), (-3.4, 3.92, 2.5), (-4.98, 3.32, .10), (-4.62, 2.26, .12), (-2.7, 2.40, .5), (-1.72, 2.92, .25)])
def cowl_(p):
    x = ab(p[0]); y, z = p[1], p[2]
    d = I(egg(p, (0, -2.7, 2.7), (1.06, 3.4, .9), (1.06, 1.9, 1.38), 2.6), COWL_S(y, z), 0.09)
    d = I(d, plane((x, y, z), (0.78, 0.02, 0.62), (0.60, -2.7, 3.72)), 0.05)         # shoulder crease
    d = I(d, plane((x, y, z), (0.95, -.10, -0.32), (0.98, -3.0, 2.75)), 0.05)        # the flank leans in under it
    return d
cowl = cowl_
NAC_S = Outline([(-0.86, 1.84, .16), (-1.42, 2.42, .40), (-2.3, 2.70, 1.2), (-4.62, 2.46, .10), (-4.32, 1.16, .14), (-1.72, 1.02, .5)])
NAC_T = Outline([(1.36, -0.7, .3), (1.98, -0.7, .45), (2.46, -2.2, 2.5), (2.34, -4.8, .1), (1.30, -4.8, .1), (1.22, -2.4, 1.5)])
def nac_(p):                                      # right side; the left is its mirror
    d = I(NAC_S(p[1], p[2]), NAC_T(p[0], p[1]), 0.10)
    d = I(d, plane(p, (0.80, 0.04, 0.60), (2.16, -2.5, 2.42)), 0.06)
    d = I(d, plane(p, (0.74, 0.0, -0.68), (2.22, -2.5, 1.36)), 0.06)
    d = I(d, plane(p, (-0.6, 0.0, 0.8), (1.42, -2.5, 2.56)), 0.08)
    return d
nac = nac_
KEEL_S = Outline([(1.05, 1.12, .05), (0.55, .78, .5), (-0.7, .60, 1.5), (-2.5, .66, 1.5), (-3.75, 1.06, .06), (-3.7, 1.3), (1.05, 1.3)])
KEEL_T = Outline([(-.40, 1.05, .15), (.40, 1.05, .15), (.80, -.9, 1.2), (.46, -3.7, .15), (-.46, -3.7, .15), (-.80, -.9, 1.2)])
def keel_(p):
    d = I(KEEL_S(p[1], p[2]), KEEL_T(p[0], p[1]), 0.06)
    return I(d, plane((ab(p[0]), p[1], p[2]), (0.55, 0, -0.83), (0.44, -1, 0.72)), 0.06)
keel = keel_

# ══ PANELS ═══════════════════════════════════════════════════════════════════
def skin(m, cut, t=0.09, gap=0.012, r=0.03, ri=0.012):
    """a plate: master surface m, cut to `cut` (distance, <0 inside), t thick, edges rounded r outside"""
    return I(I(m, cut + gap, r), -(m + t), ri)
mx = lambda *a: np.maximum(a[0], mx(*a[1:]) if len(a) > 2 else a[1])
BROW = Outline([(5.9, 0.4), (5.9, 5.2), (1.72, 5.2), (1.18, 3.42, .55), (2.25, 2.42, .8), (3.45, 1.90, .9), (5.9, 1.52)])
def brow(p):       # the glass opening: a hood with a peak over the middle
    return BROW(p[1] - 0.50 * np.clip(1 - ab(p[0]) / 1.3, 0, 1) ** 1.6 * np.clip((p[2] - 3.1) / 0.9, 0, 1), p[2])
CHEEK = Outline([(4.05, 0.5), (4.05, 2.2), (3.45, 2.2), (0.9, 3.42, .1), (0.16, 3.42, .16), (0.02, 2.95, .3), (0.86, 1.72, .35), (0.52, 0.5)])
CHIN = Outline([(4.05, 0.4), (4.05, 3.0), (5.8, 3.0), (5.8, 0.4)])
# frames on a surface: a point pushed onto the master, its normal, and a direction along it
class Fr:
    def __init__(self, m, at, along=(0, 1, 0), lift=0.0, turn=0.0):
        p = snap(m, np.array([at], float), 0.5, 8); n = grad(m, p)[0]; p = p[0]
        u = np.array(along, float); u = u - n * (u @ n); u /= np.linalg.norm(u); v = np.cross(n, u)
        c, k = math.cos(rad(turn)), math.sin(rad(turn)); u, v = u * c + v * k, v * c - u * k
        self.o, self.u, self.v, self.n = p + n * lift, u, v, n
    def __call__(self, p):
        q = [p[i] - self.o[i] for i in range(3)]
        return tuple(sum(q[i] * a[i] for i in range(3)) for a in (self.u, self.v, self.n))
    def mirror(self):
        f = Fr.__new__(Fr); m = np.array([-1, 1, 1.]); f.o, f.u, f.v, f.n = self.o * m, self.u * m, -self.v * m, self.n * m
        return f
    def mat(self): return np.array([[*self.u, 0], [*self.v, 0], [*self.n, 0], [*self.o, 1]]).T
def slot(p, f, L, W, deep=0.06, r=None, lip=0.012):
    """a recess: L long, W wide, rounded ends, a soft lip"""
    u, v, n = f(p); r = min(L, W) / 2 - 1e-3 if r is None else r
    d = np.hypot(np.maximum(np.abs(u) - L / 2 + r, 0), np.maximum(np.abs(v) - W / 2 + r, 0)) + np.minimum(np.maximum(np.abs(u) - L / 2, np.abs(v) - W / 2) + r, 0) - r
    return np.maximum(d, np.abs(n) - deep)
def poly(p, f, out, deep=0.06):
    u, v, n = f(p); return np.maximum(out(u, v), np.abs(n) - deep)
def cutters(d, *cs, r=0.012):
    for c in cs: d = D(d, c, r)
    return d
TRI = Outline([(-.20, -.17, .07), (.20, -.17, .07), (0, .20, .07)], .02)

# ── where things sit (right side; the left mirrors them unless it differs)
FT = dict(
    lampA=Fr(lower, (1.18, 4.62, 1.52), (-.8, .6, 0)), lampB=Fr(lower, (1.18, 4.62, 1.36), (-.8, .6, 0)),
    nose=Fr(lower, (0, 5.2, 1.42), (1, 0, 0)),
    vent=[Fr(lower, (1.6, 1.02 + .115 * i, 1.74 + .012 * i), (0, .32, 1)) for i in range(5)],
    grip=Fr(lower, (1.55, .72, 3.02), (0, 1, -.25)), foot=Fr(lower, (1.6, 2.0, 1.30), (0, 1, 0)),
    hatch=Fr(lower, (1.6, 2.55, 1.62), (0, 1, -.13)),
    hoodv=[Fr(hood, (-.62 - .0 * i, .98 - .13 * i, 4.4), (1, 0, 0)) for i in range(3)],
    port=Fr(cowl, (1.0, -3.55, 2.98), (0, 1, 0)), gill=[Fr(cowl, (1.0, -2.02 - .14 * i, 3.02 - .01 * i), (0, .35, 1)) for i in range(4)],
    cowlh=Fr(cowl, (.5, -2.0, 3.9), (0, 1, 0)),
    nslot=Fr(nac, (2.4, -3.35, 1.52), (0, 1, 0)), ngrip=Fr(nac, (2.4, -2.45, 2.12), (0, 1, 0)), nvent=[Fr(nac, (2.05, -3.45 - .16 * i, 2.52), (1, 0, -.6)) for i in range(4)],
    intake=Fr(nac, (1.8, -.75, 1.82), (1, 0, 0)), nchin=Fr(nac, (2.0, -1.2, 1.40), (1, .5, 0)),
)
def glasscut(p, g=0.055): return np.maximum(brow(p) - g, head(p) - 0.17)       # only where the shell hugs the glass
P = {}
P['canopy'] = (lambda p: I(I(head(p), brow(p) - 0.03, 0.01), -(head(p) + 0.03), 0.01), (-1.7, 0.8, 1.2), (1.7, 5.5, 4.8), 6000, 'glass')
P['frame'] = (lambda p: I(I(head(p) - 0.035, np.abs(brow(p) + 0.03) - 0.075, 0.015), -(head(p) + 0.05), 0.01), (-1.8, 0.7, 1.2), (1.8, 5.5, 4.9), 6500, 'dark')
def hoodf(p):
    d = skin(hood(p), mx(0.055 - brow(p), 3.43 - p[2], 0.42 + (p[2] - 4.2) * -0.42 - p[1]), 0.11, r=.035)
    return cutters(d, *[slot(p, f, .34 - .05 * i, .055, .2) for i, f in enumerate(FT['hoodv'])])
P['hood'] = (hoodf, (-1.8, -0.4, 3.2), (1.8, 3.0, 4.9), 7000, 'white')
def cheek(p):
    d = D(skin(lower(p), mx(CHEEK(p[1], p[2]), 0.42 - p[0]), 0.13, r=0.035), glasscut(p), 0.03)
    return cutters(d, *[slot(p, f, .42 - .03 * i, .052, .2) for i, f in enumerate(FT['vent'])], slot(p, FT['grip'], .30, .105, .055, .03), slot(p, FT['foot'], .46, .075, .05))
P['cheekR'] = (cheek, (0.2, -0.5, 0.4), (1.9, 4.5, 3.9), 8500, 'white')
P['cheekL'] = (mir(cheek), (-1.9, -0.5, 0.4), (-0.2, 4.5, 3.9), 8500, 'white')
NOTCH = Outline([(-.42, .16, .05), (.42, .16, .05), (.26, -.20, .05), (-.26, -.20, .05)], .02)
def chin(p):
    d = D(skin(lower(p), CHIN(p[1], p[2]), 0.13, r=0.035), glasscut(p), 0.03)
    q = (ab(p[0]), p[1], p[2])
    return cutters(d, slot(q, FT['lampA'], .66, .075, .09, .02), slot(q, FT['lampB'], .66, .075, .09, .02), poly(p, FT['nose'], NOTCH, .11))
P['chin'] = (chin, (-1.8, 3.9, 0.5), (1.8, 5.5, 2.4), 8000, 'white')
DR = (0, -4.62, 2.44)                              # the main drive sits in the cowling's mouth
def cowlr(p, port=True):
    d = D(skin(cowl(p), mx(0.03 - p[0], 2.30 - p[2] - .0 * p[1]), 0.09), cyl(p, (0, -4.9, DR[2]), 1, .74, 1.2), 0.03)
    if port: return cutters(d, poly(p, FT['port'], TRI, .16), *[slot(p, f, .40, .05, .2) for f in FT['gill']])
    return cutters(d, *[slot(p, f, .40, .05, .2) for f in FT['gill']], slot(p, FT['port'], .62, .22, .055, .04))
P['cowlR'] = (cowlr, (-0.1, -5.4, 2.0), (1.3, -0.9, 4.4), 7000, 'white')
P['cowlL'] = (mir(lambda p: cowlr(p, False)), (-1.3, -5.4, 2.0), (0.1, -0.9, 4.4), 6500, 'white')
def nacO(p):
    d = skin(nac(p), mx(1.66 - p[0], p[1] + 1.92 + 0.30 * (p[2] - 1.8), -4.26 - p[1] + 0.22 * (p[2] - 1.8)), 0.09, r=0.03)
    return cutters(d, slot(p, FT['nslot'], .95, .085, .2), slot(p, FT['ngrip'], .30, .10, .05, .03), *[slot(p, f, .26, .06, .2) for f in FT['nvent']])
def nacI(p): return skin(nac(p), mx(p[0] - 1.50, p[1] + 1.92 + 0.30 * (p[2] - 1.8), -3.9 - p[1] + 0.22 * (p[2] - 1.8)), 0.07, r=0.03)
def nacF(p): return cutters(skin(nac(p), -(p[1] + 1.80 + 0.30 * (p[2] - 1.8)), 0.09, r=0.03), slot(p, FT['intake'], .50, .15, .16, .05))
for s, w in (('R', lambda f: f), ('L', mir)):
    bx = (lambda lo, hi: (lo, hi)) if s == 'R' else (lambda lo, hi: ((-hi[0], *lo[1:]), (-lo[0], *hi[1:])))
    P['nacO' + s] = (w(nacO), *bx((1.4, -4.9, 0.8), (2.7, -1.0, 2.9)), 6500, 'white')
    P['nacI' + s] = (w(nacI), *bx((1.0, -4.9, 0.8), (1.7, -1.0, 2.9)), 2200, 'white')
    P['nacF' + s] = (w(nacF), *bx((1.0, -2.1, 0.8), (2.7, -0.2, 2.9)), 4500, 'white')
PATCH = Outline([(-3.62, 2.50, .04), (-2.72, 2.44, .04), (-2.60, 1.98, .04), (-2.95, 1.70, .04), (-3.55, 1.78, .04)], .03)
P['patch'] = (mir(lambda p: I(I(nac(p) - 0.028, PATCH(p[1], p[2]), 0.01), -(nac(p) - 0.004), 0.004)), (-2.7, -3.8, 1.6), (-1.9, -2.4, 2.75), 1500, 'white')
P['keel'] = (lambda p: skin(keel(p), p[2] - 1.08, 0.08), (-1.0, -4.0, 0.4), (1.0, 1.4, 1.4), 4000, 'white')
SAD = Outline([(0.75, 2.75), (0.75, 3.35, .1), (0.10, 3.06, .5), (-0.70, 2.80, .6), (-1.28, 3.05, .35), (-1.46, 3.76, .08), (-1.66, 3.76, .08), (-1.65, 2.75, .3), (-0.8, 2.50, .3), (0.1, 2.6, .3)])
P['saddle'] = (lambda p: I(SAD(p[1], p[2]), ab(p[0]) - 0.42 + 0.14 * np.clip((p[2] - 2.9) / 0.5, 0, 1), 0.09), (-0.6, -2.0, 2.3), (0.6, 1.0, 3.9), 4000, 'blue')

# ══ LOOK (check renders) ═════════════════════════════════════════════════════
def mat(name, col, rough=0.4, metal=0.0, coat=0.0, alpha=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat; b.inputs['Alpha'].default_value = alpha
    return m
M = {'white': mat('white', (.72, .71, .68), .38, 0, .3), 'glass': mat('glass', (.015, .05, .055), .06, 0, 1, .62), 'dark': mat('dark', (.035, .037, .042), .45, .6),
     'steel': mat('steel', (.45, .45, .46), .28, 1), 'blue': mat('blue', (.09, .13, .19), .6), 'skin': mat('skin', (.35, .36, .4), .6)}
OBJ = {}
CACHE = os.path.join(TMP, 'cache'); os.makedirs(CACHE, exist_ok=True)
ONLY = [q for q in os.environ.get('ONLY', '').split(',') if q]
def from_arrays(n, V, F_, N, m):
    me = bpy.data.meshes.new(n); me.from_pydata(V, [], F_); me.shade_smooth(); me.normals_split_custom_set_from_vertices(N.tolist())
    if m: me.materials.append(m)
    ob = bpy.data.objects.new(n, me); scene.collection.objects.link(ob); return ob
def to_arrays(me):
    n = len(me.vertices); V = np.empty(n * 3); me.vertices.foreach_get('co', V); F_ = np.empty(len(me.polygons) * 3, np.int32); me.polygons.foreach_get('vertices', F_)
    return V.reshape(-1, 3), F_.reshape(-1, 3)
for n, (f, lo, hi, tris, m) in P.items():
    c = os.path.join(CACHE, n + '.npz')
    if os.path.exists(c) and n not in ONLY and ONLY: z = np.load(c); OBJ[n] = from_arrays(n, z['V'], z['F'], z['N'], M[m]); continue
    OBJ[n] = mesh(n, f, lo, hi, VOX, tris, M[m]); V_, F_ = to_arrays(OBJ[n].data); np.savez(c, V=V_, F=F_, N=grad(f, V_, .004))
log('shells', sum(len(o.data.polygons) for o in OBJ.values()))
KIT = mech.build(FT, head, lower).arrays()
log('mech', len(KIT['V']), 'v', len(KIT['F']), 't')
def mech_object():
    ob = from_arrays('mech', KIT['V'], KIT['F'], KIT['N'], None); me = ob.data
    for an, arr in (('Col', np.concatenate([KIT['C'], np.ones((len(KIT['C']), 1))], 1)), ('Srf', np.concatenate([KIT['S'], np.ones((len(KIT['C']), 1))], 1))):
        at = me.attributes.new(an, 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', arr.astype(np.float32).ravel())
    m = bpy.data.materials.new('mech'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    c = nt.nodes.new('ShaderNodeAttribute'); c.attribute_name = 'Col'; s_ = nt.nodes.new('ShaderNodeAttribute'); s_.attribute_name = 'Srf'; x = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(s_.outputs['Color'], x.inputs[0]); nt.links.new(c.outputs['Color'], b.inputs['Base Color']); nt.links.new(x.outputs[0], b.inputs['Roughness']); nt.links.new(x.outputs[1], b.inputs['Metallic'])
    g = nt.nodes.new('ShaderNodeMath'); g.operation = 'GREATER_THAN'; g.inputs[1].default_value = .5; nt.links.new(x.outputs[2], g.inputs[0]); g2 = nt.nodes.new('ShaderNodeMath'); g2.operation = 'MULTIPLY'; g2.inputs[1].default_value = 5; nt.links.new(g.outputs[0], g2.inputs[0])
    nt.links.new(c.outputs['Color'], b.inputs['Emission Color']); nt.links.new(g2.outputs[0], b.inputs['Emission Strength']); me.materials.append(m)
    return ob
def prim(kind, loc, m, rot=(0, 0, 0), **k):
    getattr(bpy.ops.mesh, 'primitive_' + kind + '_add')(location=loc, rotation=rot, **k)
    o = bpy.context.object; o.data.materials.append(M[m]); o.data.shade_smooth() if kind != 'cube' else None
    return o
if CLAY: OBJ['mech'] = mech_object()


def human(x, y):
    def b(loc, s): prim('uv_sphere', (x + loc[0], y + loc[1], loc[2]), 'skin', radius=1, scale=s)
    b((0, 0, 1.98), (.11, .13, .17)); b((0, 0, 1.45), (.24, .15, .36)); b((.12, 0, .52), (.1, .11, .54)); b((-.12, 0, .52), (.1, .11, .54)); b((.31, 0, 1.2), (.06, .07, .42)); b((-.31, 0, 1.2), (.06, .07, .42))


def shots(tag, views=None, w=1200, h=760, spp=40):
    wd = bpy.data.worlds.new('w'); wd.use_nodes = True; nt = wd.node_tree; bg = nt.nodes['Background']
    tc = nt.nodes.new('ShaderNodeTexCoord'); gr = nt.nodes.new('ShaderNodeSeparateXYZ'); cr = nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(tc.outputs['Generated'], gr.inputs[0]); mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs[1].default_value = -1
    nt.links.new(gr.outputs['Z'], mr.inputs[0]); nt.links.new(mr.outputs[0], cr.inputs[0]); nt.links.new(cr.outputs[0], bg.inputs[0])
    cr.color_ramp.elements[0].color = (.10, .13, .16, 1); cr.color_ramp.elements[1].color = (.42, .52, .60, 1); cr.color_ramp.elements.new(.5).color = (.30, .37, .43, 1)
    scene.world = wd; bg.inputs[1].default_value = 0.9
    def area(loc, size, e, col=(1, 1, 1)):
        l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.size = size; l.color = col; o = bpy.data.objects.new('l', l); scene.collection.objects.link(o)
        o.location = loc; o.rotation_euler = (Vector((0, 0, 2)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    area((7, 9, 11), 5, 1700, (1, .97, .92)); area((-9, -7, 7), 4, 900, (.8, .9, 1)); area((-4, 10, 3), 3, 250)
    prim('plane', (0, 0, 0), 'skin', size=80); human(2.6, 3.4)
    scene.render.engine = 'CYCLES'; pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'METAL'; pr.get_devices()
    for d in pr.devices: d.use = True
    scene.cycles.device = 'GPU'; scene.cycles.samples = spp; scene.cycles.use_denoising = True; scene.cycles.max_bounces = 5
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.view_settings.view_transform = 'AgX'
    scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 85
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
    V = {'front34': ((7.6, 11.2, 2.6), (0, .5, 2.15), 36), 'side': ((20, 0, 2.6), (0, 0, 2.3), 30), 'rear34': ((8.2, -10.4, 5.0), (0, -.3, 2.0), 36), 'gearf': ((2.6, 5.6, .8), (0, 3.0, .6), 34), 'top': ((0.01, -.01, 24), (0, 0, 2), 34),
         'chase': ((0, -21, 6.4), (0, 30, 9), 50), 'front': ((0, 16, 2.0), (0, 0, 2.3), 24), 'left34': ((-7.0, -9.5, 2.2), (0, -.4, 2.1), 36), 'low': ((3.4, 9.0, 1.5), (0, 1, 2.5), 50), 'waist': ((5.2, -.2, 2.5), (0, -.5, 2.1), 34), 'back': ((1.6, -4.2, 5.4), (0, .4, 2.9), 40), 'pit': ((3.0, 5.4, 3.6), (0, 2.0, 2.2), 36), 'under': ((4.2, 3.6, .5), (0, .2, 1.2), 50)}
    for n in views or V:
        loc, at, fov = V[n]
        cam.data.type = 'PERSP'; cam.location = loc; cam.data.clip_start = .05; cam.data.angle = rad(fov * 1.35); cam.rotation_euler = (Vector(at) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        if n == 'top': cam.rotation_euler = (0, 0, rad(-90))
        if n == 'chase': cam.data.angle = 2 * math.atan(math.tan(rad(25)) * w / h)
        scene.render.filepath = os.path.join(TMP, f'{tag}-{n}.jpg'); bpy.ops.render.render(write_still=True)
    log('shots', tag)
if CLAY:
    tag = ARG[ARG.index('--clay') + 1]
    shots(tag, ARG[ARG.index('--clay') + 2:] or None, spp=28)
    sys.exit(0)

# ══ BAKE AND EXPORT ══════════════════════════════════════════════════════════
import paint, json, struct
RES = int(os.environ.get('RES', '4096')); HOVER = 3.1 * 1.55; Q = 6.5
MAST = {**{n: (hood, .11) for n in ('hood',)}, 'cheek': (lower, .13), 'chin': (lower, .13), 'cowl': (cowl, .09), 'nacO': (nac, .09), 'nacI': (nac, .07), 'nacF': (nac, .09), 'keel': (keel, .08), 'frame': (lambda p: head(p) - .035, .085)}
kindof = lambda n: n[:-1] if n[-1] in 'LR' and n[:-1] in MAST else n
sideof = lambda n: 0 if n[-1] not in 'LR' or n[:-1] not in MAST else (1 if n[-1] == 'R' else -1)
SH = [n for n in P if n != 'canopy']
PARTS = SH + [n for n in dict.fromkeys(KIT['P'].tolist()) if n not in SH] + ['canopy']
PID = {n: i for i, n in enumerate(PARTS)}
# ── one shell mesh
Vs, Fs, Ns, Ps, inn = [], [], [], [], []; o = 0
for n in SH:
    V_, F_ = to_arrays(OBJ[n].data); N_ = grad(P[n][0], V_, .004); C_ = V_[F_].mean(1); k = kindof(n)
    if k in MAST: m, t = MAST[k]; m = mir(m) if n[-1] == 'L' and k.startswith('nac') else m; inner = ev(m, C_) < -.55 * t
    else: inner = np.zeros(len(F_), bool)
    Vs.append(V_); Fs.append(F_ + o); Ns.append(N_); Ps += [PID[n]] * len(F_); inn.append(inner); o += len(V_)
V, F_, N, FP, INN = np.concatenate(Vs), np.concatenate(Fs), np.concatenate(Ns), np.array(Ps), np.concatenate(inn)
for n in SH: OBJ[n].hide_render = True
sob = from_arrays('shell', V, F_, N, None); sme = sob.data
sme.uv_layers.new(name='uv'); bpy.context.view_layer.objects.active = sob; sob.select_set(True)
UVC = os.path.join(CACHE, f'uv{len(F_)}-{abs(hash((float(V.sum()), 3))) % 10 ** 8}.npy')
bpy.context.scene.tool_settings.use_uv_select_sync = True
def sel(mask): bpy.ops.object.mode_set(mode='OBJECT'); sme.polygons.foreach_set('select', mask); bpy.ops.object.mode_set(mode='EDIT')
bpy.context.scene.tool_settings.mesh_select_mode = (False, False, True)
# charts follow the master surface, not the faces: a vent or a grip stays inside the chart of the panel it is cut into
LAB = np.zeros(len(F_), int); C_ = V[F_].mean(1)
for n in SH:
    k = kindof(n); i = np.where(FP == PID[n])[0]; m = MAST[k][0] if k in MAST else P[n][0]; m = mir(m) if n[-1] == 'L' and k.startswith('nac') else (mir(nac) if n == 'patch' else m)
    g = grad(m, C_[i], .02) * np.array({'hood': (.8, .7, 1.35), 'saddle': (1, .6, 1.2), 'cowl': (1.1, 1, 1), 'frame': (1, .8, 1)}.get(k, (1.15, 1, 1))); ax_ = np.abs(g).argmax(1)
    LAB[i] = FP[i] * 16 + ax_ * 2 + (g[np.arange(len(i)), ax_] > 0) + 8 * INN[i]
    if n == 'patch': LAB[i] = FP[i] * 16 + 8 * (ev(m, C_[i]) < .016)                             # a thin plate: front and back
me_, mf = np.empty(len(sme.loops), np.int32), np.repeat(np.arange(len(F_)), 3); sme.loops.foreach_get('edge_index', me_)
o_ = np.argsort(me_, kind='stable'); es, fs = me_[o_], mf[o_]; pr_ = np.where(es[1:] == es[:-1])[0]; fa, fb = fs[pr_], fs[pr_ + 1]; ar_ = np.linalg.norm(np.cross(V[F_[:, 1]] - V[F_[:, 0]], V[F_[:, 2]] - V[F_[:, 0]]), axis=1) / 2
for _ in range(12):
    cc = np.arange(len(F_)); sm = LAB[fa] == LAB[fb]; a1, b1 = fa[sm], fb[sm]
    while True:                                                  # connected charts by label propagation
        mn = np.minimum(cc[a1], cc[b1]); nw_ = cc.copy(); np.minimum.at(nw_, a1, mn); np.minimum.at(nw_, b1, mn); nw_ = np.minimum(nw_, nw_[nw_])
        if (nw_ == cc).all(): break
        cc = nw_
    ca = np.bincount(cc, ar_, len(F_)); small = ca[cc] < .035; df = ~sm; x_, y_ = np.concatenate([fa[df], fb[df]]), np.concatenate([fb[df], fa[df]])
    g_ = small[x_] & (ca[cc[y_]] > ca[cc[x_]]); x_, y_ = x_[g_], y_[g_]
    if not len(x_): break
    best = np.full(len(F_), -1); w_ = np.argsort(ca[cc[y_]]); best[cc[x_[w_]]] = LAB[y_[w_]]; ch = best[cc] >= 0; LAB[ch] = best[cc][ch]
INN = (LAB // 8) % 2 == 1
log('charts', len(np.unique(cc))); lo_, hi_ = np.full(len(sme.edges), 1 << 30), np.full(len(sme.edges), -1)
np.minimum.at(lo_, me_, LAB[mf]); np.maximum.at(hi_, me_, LAB[mf]); sme.edges.foreach_set('use_seam', lo_ != hi_)
sel(np.ones(len(F_), bool)); bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=.0); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
uv = np.empty(len(F_) * 6); sme.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 3, 2)
uv[INN] *= .28; uv[np.isin(FP, [PID['keel'], PID['nacIR'], PID['nacIL']]) & ~INN] *= .7
sme.uv_layers[0].data.foreach_set('uv', uv.ravel()); sel(np.ones(len(F_), bool)); bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=.0022, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
u_ = np.empty(len(F_) * 6); sme.uv_layers[0].data.foreach_get('uv', u_); uv = u_.reshape(-1, 3, 2)
e1, e2 = V[F_[:, 1]] - V[F_[:, 0]], V[F_[:, 2]] - V[F_[:, 0]]; A3 = np.linalg.norm(np.cross(e1, e2), axis=1) / 2
d1, d2 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]; Auv = np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]) / 2
log('uv: fill %.2f, outer %.0f m2, %.0f texel/m' % (Auv.sum(), A3[~INN].sum(), math.sqrt(Auv[~INN].sum() / A3[~INN].sum()) * RES))

# ── ambient occlusion: shells to an image, machine parts to their vertices
mob = mech_object(); scene.world = bpy.data.worlds.new('w'); scene.world.light_settings.distance = 1.1
for n in ('pilot',): pass
scene.render.engine = 'CYCLES'; pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'METAL'; pr.get_devices()
for d in pr.devices: d.use = True
scene.cycles.device = 'GPU'; scene.cycles.samples = int(os.environ.get('AO', '48')); scene.cycles.use_denoising = False
AOR = min(RES, 2048)
img = bpy.data.images.new('ao', AOR, AOR, float_buffer=True); m = bpy.data.materials.new('b'); m.use_nodes = True; t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img; m.node_tree.nodes.active = t; sme.materials.append(m)
def only(ob):
    for q in scene.objects: q.select_set(False)
    ob.select_set(True); bpy.context.view_layer.objects.active = ob
only(sob); bpy.ops.object.bake(type='AO', margin=4, use_clear=True); ao = np.empty(AOR * AOR * 4, np.float32); img.pixels.foreach_get(ao); ao = ao.reshape(AOR, AOR, 4)[::-1, :, 0].copy(); log('ao shell')
scene.world.light_settings.distance = .5; only(mob); mm = mob.data; at = mm.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT'); mm.color_attributes.active_color = at
bpy.ops.object.bake(type='AO', target='VERTEX_COLORS'); mao = np.empty(len(mm.vertices) * 4, np.float32); at.data.foreach_get('color', mao); mao = .22 + .78 * mao.reshape(-1, 4)[:, 0] ** .75; log('ao mech', mao.min(), mao.mean())

# ── texels: which triangle, where on it
UV = np.stack([uv[..., 0], 1 - uv[..., 1]], -1); px = UV * RES - .5                      # three: v runs down with flipY = false
lo = np.floor(px.min(1) - .8).astype(int); hi = np.ceil(px.max(1) + .8).astype(int); w = hi - lo + 1; cnt = w[:, 0] * w[:, 1]
TRI_ = np.full((RES, RES), -1, np.int32); BA = np.zeros((RES, RES, 2), np.float32); order = np.arange(len(F_)); cum = np.cumsum(cnt); s0 = 0
den = (px[:, 1, 0] - px[:, 0, 0]) * (px[:, 2, 1] - px[:, 0, 1]) - (px[:, 2, 0] - px[:, 0, 0]) * (px[:, 1, 1] - px[:, 0, 1]); den = np.where(np.abs(den) < 1e-9, 1e-9, den)
for strict in (False, True):
    s0 = 0
    while s0 < len(F_):
        s1 = max(s0 + 1, np.searchsorted(cum, (cum[s0 - 1] if s0 else 0) + 6_000_000)); ids = order[s0:s1]; c = cnt[ids]; t = np.repeat(ids, c); k = np.arange(c.sum()) - np.repeat(np.cumsum(c) - c, c)
        X_ = lo[t, 0] + k % w[t, 0]; Y_ = lo[t, 1] + k // w[t, 0]; dx, dy = X_ - px[t, 0, 0], Y_ - px[t, 0, 1]
        b1 = (dx * (px[t, 2, 1] - px[t, 0, 1]) - dy * (px[t, 2, 0] - px[t, 0, 0])) / den[t]; b2 = (dy * (px[t, 1, 0] - px[t, 0, 0]) - dx * (px[t, 1, 1] - px[t, 0, 1])) / den[t]
        if strict: ok = (b1 >= -1e-4) & (b2 >= -1e-4) & (b1 + b2 <= 1.0001)
        else: tol = .75 / np.sqrt(np.abs(den[t]) + 1e-6); ok = (b1 > -tol) & (b2 > -tol) & (b1 + b2 < 1 + tol) & (np.abs(den[t]) > .05)
        ok &= (X_ >= 0) & (Y_ >= 0) & (X_ < RES) & (Y_ < RES)
        TRI_[Y_[ok], X_[ok]] = t[ok]; BA[Y_[ok], X_[ok], 0] = b1[ok]; BA[Y_[ok], X_[ok], 1] = b2[ok]; s0 = s1
yy, xx = np.where(TRI_ >= 0); t = TRI_[yy, xx]; b = BA[yy, xx].astype(np.float64); b = np.stack([1 - b[:, 0] - b[:, 1], b[:, 0], b[:, 1]], 1)
log('texels', len(t))
n8 = np.round(N * 127) / 127                                                                       # the normals the GPU will really have
Pt = (V[F_[t]] * b[..., None]).sum(1); Ni = (n8[F_[t]] * b[..., None]).sum(1); Ni /= np.linalg.norm(Ni, axis=1, keepdims=True)
Nt = np.zeros_like(Pt); lap = np.zeros(len(t)); inT = np.zeros(len(t), bool)
for n in SH:                                                                                       # true normal and curvature from the function itself
    i = np.where(FP[t] == PID[n])[0]; f = P[n][0]; h = .009; q = Pt[i]; f0 = ev(f, q); g = np.empty_like(q); L = -6 * f0
    for a in range(3):
        e = np.zeros(3); e[a] = h; fp, fm = ev(f, q + e), ev(f, q - e); g[:, a] = fp - fm; L += fp + fm
    Nt[i] = g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-12); lap[i] = L / h ** 2
    k = kindof(n); inT[i] = INN[t[i]] if k not in MAST else ev(mir(MAST[k][0]) if n[-1] == 'L' and k.startswith('nac') else MAST[k][0], q) < -.62 * MAST[k][1]   # inside or outside: asked at the texel, so the paint line on a rim is clean
bad = (Nt * Ni).sum(1) < .2; Nt[bad] = Ni[bad]
def grid(v, fill=0.0): a = np.full((RES, RES), fill, np.float32); a[yy, xx] = v; return a
cov = grid(np.ones(len(t)))
def blur(a, k):                                                                                    # box, only over covered texels
    def bx(z):
        for ax_ in (0, 1): c = np.cumsum(np.pad(z, [(k + 1, k) if q == ax_ else (0, 0) for q in (0, 1)], mode='edge'), ax_, dtype=np.float64); z = (np.take(c, range(2 * k + 1, c.shape[ax_]), ax_) - np.take(c, range(0, c.shape[ax_] - 2 * k - 1), ax_)) / (2 * k + 1)
        return z
    return bx(a * cov) / np.maximum(bx(cov), 1e-3)
def spread(imgs, it):                                                                              # grow the islands into the gutter
    c = cov.copy()
    for _ in range(it):
        s, k = 0, 0
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            r = np.roll(c, (dy, dx), (0, 1)); k = k + r; s = s + np.roll(imgs, (dy, dx), (0, 1)) * r[..., None]
        new = (c == 0) & (k > 0); imgs[new] = (s[new] / k[new][:, None]); c[new] = 1
    return imgs
kap = grid(np.clip(lap / 38, -1.2, 1.4)); kb = blur(np.maximum(kap, 0), max(2, RES // 700)); kc = blur(np.maximum(-kap, 0), max(2, RES // 500))
aot = np.kron(ao, np.ones((RES // AOR,) * 2)) if RES > AOR else ao
names = np.array(PARTS); fp = FP[t]; kinds = np.array([kindof(n) for n in PARTS])[fp]; sides = np.array([sideof(n) for n in PARTS])[fp]
T = {'x': Pt[:, 0], 'y': Pt[:, 1], 'z': Pt[:, 2], 'nx': Nt[:, 0], 'ny': Nt[:, 1], 'nz': Nt[:, 2], 'conv': np.maximum(kap[yy, xx] * .85, kb[yy, xx] * 1.15), 'conc': kc[yy, xx] * 1.6, 'ao': np.clip(aot[yy, xx] * 1.04, 0, 1)}
T = {k: v.astype(np.float32) for k, v in T.items()}; T.update(kind=kinds, side=sides, inner=inT, name=kinds)
al = np.zeros(len(t), np.float32); off = np.zeros(len(t), np.float32); i = np.where(kinds == 'frame')[0]                      # where along the canopy frame
yb = T['y'][i] - .50 * np.clip(1 - ab(T['x'][i]) / 1.3, 0, 1) ** 1.6 * np.clip((T['z'][i] - 3.1) / .9, 0, 1); best = np.full(len(i), 9.); s_ = 0
for a_, b_ in zip(BROW.P, np.roll(BROW.P, -1, 0)):
    e = b_ - a_; L = np.linalg.norm(e); u = np.clip(((yb - a_[0]) * e[0] + (T['z'][i] - a_[1]) * e[1]) / L ** 2, 0, 1); d = np.hypot(yb - a_[0] - u * e[0], T['z'][i] - a_[1] - u * e[1]); q = d < best; best[q] = d[q]; al[i[q]] = (s_ + u * L)[q]; s_ += L
off[i] = brow((T['x'][i], T['y'][i], T['z'][i])) + .03; T['along'], T['off'] = al, off
CH = 200_000; keys = [k for k in T]
def job(a): r = paint.paint({**{k: T[k][a:a + CH] for k in keys}, 'patch': PATCH}); return r
R_ = list(POOL.map(job, range(0, len(t), CH))); base, rough, metal, H, aof = [np.concatenate([r[k] for r in R_]) for k in range(5)]
log('painted')
# ── normals: what the function says plus what was painted, in the frame three.js derives from the UVs
Hg = spread(grid(H)[..., None], 2)[..., 0]; hy, hx = np.gradient(Hg); hx, hy = hx[yy, xx] * RES, hy[yy, xx] * RES
E1, E2 = e1[t], e2[t]; U1, U2 = UV[F_[:, 0] * 0 + np.arange(len(F_)), 1] - UV[:, 0], UV[:, 2] - UV[:, 0]; U1, U2 = U1[t], U2[t]; fN = np.cross(E1, E2); a2 = np.linalg.norm(fN, axis=1, keepdims=True); 
q1, q0 = np.cross(E2, Ni), np.cross(Ni, E1); Tn, Bn = q1 * U1[:, :1] + q0 * U2[:, :1], q1 * U1[:, 1:] + q0 * U2[:, 1:]
gu, gv = Tn / np.maximum((fN * Ni).sum(1, keepdims=True), 1e-9), Bn / np.maximum((fN * Ni).sum(1, keepdims=True), 1e-9)
nw = Nt - np.clip(gu * hx[:, None] + gv * hy[:, None], -.9, .9); nw /= np.linalg.norm(nw, axis=1, keepdims=True)
sc_ = 1 / np.sqrt(np.maximum(np.maximum((Tn ** 2).sum(1), (Bn ** 2).sum(1)), 1e-20))[:, None]; Tn, Bn = Tn * sc_, Bn * sc_
tt, bb, tb, nt_, nb_ = (Tn * Tn).sum(1), (Bn * Bn).sum(1), (Tn * Bn).sum(1), (nw * Tn).sum(1), (nw * Bn).sum(1); dt = np.maximum(tt * bb - tb ** 2, 1e-4)
nts = np.stack([(nt_ * bb - nb_ * tb) / dt, (nb_ * tt - nt_ * tb) / dt, np.maximum((nw * Ni).sum(1), .05)], 1); nts /= np.linalg.norm(nts, axis=1, keepdims=True)
srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 1e-6), 1 / 2.4) - .055)
def write(name, arr, fill, half=False):
    im = np.full((RES, RES, 3), fill, np.float32); im[yy, xx] = arr; im = spread(im, 8 * RES // 2048); R_ = RES
    if half and RES > 2048: im = im.reshape(RES // 2, 2, RES // 2, 2, 3).mean((1, 3)); R_ = RES // 2
    g = bpy.data.images.new(name, R_, R_); q = np.ones((R_, R_, 4), np.float32); q[..., :3] = im[::-1]; g.colorspace_settings.name = 'Non-Color'
    g.pixels.foreach_set(q.ravel()); g.filepath_raw = os.path.join(TMP, name + '.png'); g.file_format = 'PNG'; g.save()
write('ship-base', srgb(base), .4); write('ship-orm', np.stack([aof, rough, metal], 1), .5, True); write('ship-normal', nts * .5 + .5, (.5, .5, 1)); log('maps')

# ── the file: quantised attributes, one mesh per material, a part number on every vertex
def cnv(v): return np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1)
def pos(v): return np.stack([v[:, 0], v[:, 2] - HOVER, -v[:, 1]], 1)
buf = bytearray(); J = dict(asset=dict(version='2.0', generator='void-line ship.py'), extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'], scene=0, scenes=[{}], nodes=[], meshes=[], accessors=[], bufferViews=[], buffers=[{}])
def view(b_, stride=None, target=34962):
    while len(buf) % 4: buf.append(0)
    v = dict(buffer=0, byteOffset=len(buf), byteLength=len(b_), target=target)
    if stride: v['byteStride'] = stride
    buf.extend(b_); J['bufferViews'].append(v); return len(J['bufferViews']) - 1
def acc(bv, off, ct, n, ty, norm=False, **k): J['accessors'].append(dict(bufferView=bv, byteOffset=off, componentType=ct, count=n, type=ty, **({'normalized': True} if norm else {}), **k)); return len(J['accessors']) - 1
def add_mesh(name, v, nr, pid, idx, uv=None, col=None, srf=None):
    n = len(v); q = np.round(pos(v) / Q * 32767).astype(np.int16); f = [('p', '<i2', 3), ('i', '<u2')] + ([('n', '<i2', 4)] if name == 'glass' else [('n', 'i1', 4)]) + ([('u', '<u2', 2)] if uv is not None else []) + ([('c', 'u1', 4), ('s', 'u1', 4)] if col is not None else [])
    r = np.zeros(n, np.dtype(f)); r['p'] = q; r['i'] = pid; nn = cnv(nr); nn /= np.linalg.norm(nn, axis=1, keepdims=True); k = 32767 if name == 'glass' else 127; r['n'][:, :3] = np.round(nn * k)
    if uv is not None: r['u'] = np.round(np.clip(uv, 0, 1) * 65535)
    if col is not None: r['c'] = np.round(np.clip(col, 0, 1) * 255); r['s'] = np.round(np.clip(srf, 0, 1) * 255)
    st = r.dtype.itemsize; bv = view(r.tobytes(), st); o = r.dtype.fields; at = {'POSITION': acc(bv, 0, 5122, n, 'VEC3', True, min=(q.min(0) / 32767).tolist(), max=(q.max(0) / 32767).tolist()), '_PART': acc(bv, 6, 5123, n, 'SCALAR'), 'NORMAL': acc(bv, o['n'][1], 5122 if name == 'glass' else 5120, n, 'VEC3', True)}
    if uv is not None: at['TEXCOORD_0'] = acc(bv, o['u'][1], 5123, n, 'VEC2', True)
    if col is not None: at['_COL'] = acc(bv, o['c'][1], 5121, n, 'VEC4', True); at['_SRF'] = acc(bv, o['s'][1], 5121, n, 'VEC4', True)
    assert n < 65536, (name, n); ib = view(idx.astype('<u2').tobytes(), None, 34963); a = acc(ib, 0, 5123, idx.size, 'SCALAR')
    J['meshes'].append(dict(name=name, primitives=[dict(attributes=at, indices=a)])); J['nodes'].append(dict(name=name, mesh=len(J['meshes']) - 1)); log(f'  {name}: {n} v, {len(idx)} t, {(n * st + idx.size * 2) / 1e6:.2f} MB')
# shell: split vertices at the UV seams
key = np.concatenate([F_.reshape(-1, 1).astype(np.int64), np.round(UV.reshape(-1, 2) * 65535).astype(np.int64)], 1); uq, inv = np.unique(key, axis=0, return_inverse=True)
fpv = np.zeros(len(V), int); fpv[F_.ravel()] = np.repeat(FP, 3)
add_mesh('shell', V[uq[:, 0]], N[uq[:, 0]], fpv[uq[:, 0]], inv.reshape(-1, 3), uv=uq[:, 1:] / 65535)
# machine parts: two halves so the indices stay 16-bit
mp = np.array([PID[q] for q in KIT['P']]); order = [q for q in dict.fromkeys(KIT['P'].tolist())]; half = [[], []]; size = [0, 0]
for q in sorted(order, key=lambda q: -(KIT['P'] == q).sum()): j = int(size[1] < size[0]); half[j].append(PID[q]); size[j] += (KIT['P'] == q).sum()
for j in (0, 1):
    m = np.isin(mp, half[j]); re_ = np.cumsum(m) - 1; fm = m[KIT['F'][:, 0]]
    add_mesh('mech%d' % j, KIT['V'][m], KIT['N'][m], mp[m], re_[KIT['F'][fm]], col=np.concatenate([np.sqrt(np.clip(KIT['C'], 0, 1)), np.clip(mao, 0, 1)[:, None]], 1)[m], srf=np.concatenate([KIT['S'][:, :2], KIT['S'][:, 2:] / 5, np.ones((len(mp), 1))], 1)[m])
V_, F2 = to_arrays(OBJ['canopy'].data); Nc = grad(P['canopy'][0], V_, .004); keep = (ev(head, V_[F2].mean(1)) > -.012); F2 = F2[keep]; used = np.unique(F2); re_ = np.zeros(len(V_), int); re_[used] = np.arange(len(used))   # the outer skin only
add_mesh('glass', V_[used], Nc[used], np.full(len(used), PID['canopy']), re_[F2])
# parts: name, pivot, radius, surface share
c3 = lambda p: [round(float(p[0]), 4), round(float(p[2] - HOVER), 4), round(float(-p[1]), 4)]
ALLV = [(V, fpv), (KIT['V'], mp), (V_[used], np.full(len(used), PID['canopy']))]; HINGE = {'turbine': (0, *mech.TURB), 'ringM': mech.DRV, 'ringR': mech.NRG, 'ringL': (-mech.NRG[0], *mech.NRG[1:]), 'armF': mech.GEAR['F'][0], 'footF': mech.GEAR['F'][1], 'mast': (-.60, -2.28, 3.86), 'canopy': (0, 1.35, 4.12), 'frame': (0, 1.35, 4.12)}
for s, sg in (('R', 1), ('L', -1)): HINGE['arm' + s] = (sg * mech.GEAR['R'][0][0], *mech.GEAR['R'][0][1:]); HINGE['foot' + s] = (sg * mech.GEAR['R'][1][0], *mech.GEAR['R'][1][1:])
for n, (pa, a, pb, b, r) in mech.PIST.items(): HINGE[n + 'a'] = a; HINGE[n + 'b'] = b
parts = []
for n in PARTS:
    pts = np.concatenate([v[p_ == PID[n]] for v, p_ in ALLV]); lo, hi = pts.min(0), pts.max(0); c = (lo + hi) / 2
    parts.append(dict(n=n, p=c3(HINGE.get(n, c)), c=c3(c), h=[round(float(q), 3) for q in ((hi - lo) / 2)[[0, 2, 1]]]))
F1 = lambda f: dict(o=c3(f.o), n=[round(float(q), 4) for q in (f.n[0], f.n[2], -f.n[1])])
J['scenes'][0] = dict(nodes=list(range(len(J['nodes']))), extras=dict(Q=Q, parts=parts, pist=[dict(a=n + 'a', b=n + 'b', pa=pa, A=c3(a), pb=pb, B=c3(b)) for n, (pa, a, pb, b, r) in mech.PIST.items()],
    seat=c3((0, 1.40, 2.72)), lamp=F1(FT['nose']), muzzle=[c3((.31, 5.73, .775)), c3((-.31, 5.73, .775))], drives=[c3((0, -4.36, 2.44)), c3((1.82, -4.47, 1.82)), c3((-1.82, -4.47, 1.82))], keel=c3((0, -.9, .60))))
while len(buf) % 4: buf.append(0)
J['buffers'][0] = dict(byteLength=len(buf)); js = json.dumps(J, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
glb = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(buf)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(buf), 0x004E4942) + bytes(buf)
open(os.path.join(ROOT, 'src/models/ship.glb'), 'wb').write(glb); log('ship.glb %.2f MB, %d tris, %d parts' % (len(glb) / 1e6, len(F_) + len(KIT['F']) + len(F2), len(PARTS)))
import subprocess
for n, q in (('ship-base', 80), ('ship-orm', 74), ('ship-normal', 82)): subprocess.run(['/opt/homebrew/bin/cwebp', '-quiet', '-q', str(q), '-m', '6', *(['-sharp_yuv'] if n != 'ship-base' else []), os.path.join(TMP, n + '.png'), '-o', os.path.join(ROOT, 'src/models', n + '.webp')], check=True); log(n, '%.2f MB' % (os.path.getsize(os.path.join(ROOT, 'src/models', n + '.webp')) / 1e6))
