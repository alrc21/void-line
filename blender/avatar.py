# VOID: L.I.N.E — the avatar + its motion. Run: npm run avatar  (add -- --shots for check renders)
# Body: Blender "Human Base Meshes" bundle v1.4.1 (CC0), primitive male realistic: an articulated mannequin,
# each part's origin sits on its joint. Over it, a pressure suit built here (cloth with folds, rubber at the joints,
# hard shells, a back unit), and a sculpted head from the same bundle inside a glass dome (the dome is made in avatar.js).
# Vertex colour = what it is made of: R 0 cloth · .5 rubber · 1 shell, G occlusion, B 1 = lamp / the red thread. Motion: three.js example Xbot (Mixamo idle/walk/run), skeleton only.
import bpy, os, sys, math, bmesh
from mathutils import Vector, Matrix
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VEND = os.path.join(ROOT, 'blender/vendor')
BUNDLE = os.path.join(VEND, 'hbm/human-base-meshes-bundle-v1.4.1/human_base_meshes_bundle.blend')
OUT = os.path.join(ROOT, 'src/models')
SHOTS = os.environ.get('OUT', os.path.join(ROOT, 'verify'))
SUF = '_male_primitive_realistic'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

HEAD = 'GEO-head_animation_realistic'
with bpy.data.libraries.load(BUNDLE, link=False) as (src, dst):
    dst.objects = [n for n in src.objects if SUF in n or n in (HEAD, HEAD + '.sclera.L', HEAD + '.sclera.R')]
heads = [o for o in dst.objects if o.name.startswith(HEAD)]
for ob in dst.objects:
    scene.collection.objects.link(ob)
bpy.context.view_layer.update()

DROP = ('ear', 'eye')                    # a mask, not a face: keep only the nose ridge
MERGE = {'nose': 'head', 'nose_bridge': 'head', 'finger': 'hand', 'thumb': 'hand', 'toe': 'foot', 'teo': 'foot'}
def short(ob):
    n = ob.name.replace(SUF, '').replace('GEO-', '').replace('foot.005', 'foot')
    return n

LEVEL = int(os.environ.get('AV_LEVEL', '2'))
parts = {}
for ob in list(scene.objects):
    if ob in heads: continue
    n = short(ob)
    if any(n.startswith(d) for d in DROP):
        bpy.data.objects.remove(ob); continue
    for m in ob.modifiers:
        if m.type == 'SUBSURF': m.levels = LEVEL; m.render_levels = LEVEL
    parts[n] = ob

# apply modifiers, bake world transforms of the merged bits into their owners
dg = bpy.context.evaluated_depsgraph_get()
for n, ob in list(parts.items()):
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    ob.modifiers.clear()
    ob.data = me
bpy.context.view_layer.update()
for n, ob in list(parts.items()):
    key = next((k for k in MERGE if n.startswith(k)), None)
    if not key: continue
    side = n[-2:] if n.endswith(('.L', '.R')) else ''
    owner = parts[MERGE[key] + side]
    ob.data.transform(owner.matrix_world.inverted() @ ob.matrix_world)
    bm = bmesh.new(); bm.from_mesh(owner.data); bm.from_mesh(ob.data); bm.to_mesh(owner.data); bm.free()
    for c in list(ob.children):
        c.parent = owner
    bpy.data.objects.remove(ob); del parts[n]
bpy.context.view_layer.update()

# T-pose, to match the motion rig's bind pose (Mixamo): arms straight out to the side, palms down
for side in ('.L', '.R'):
    up = parts['arm_upper' + side]
    p0 = up.matrix_world.translation.copy()
    d = (parts['hand' + side].matrix_world.translation - p0).normalized()
    q = d.rotation_difference(Vector((1 if d.x > 0 else -1, 0, 0)))
    up.matrix_world = Matrix.Translation(p0) @ q.to_matrix().to_4x4() @ Matrix.Translation(-p0) @ up.matrix_world
    bpy.context.view_layer.update()
    # legs straight down (the mannequin stands a little wide)
    lg = parts['leg_upper' + side]
    p0 = lg.matrix_world.translation.copy()
    d = (parts['foot' + side].matrix_world.translation - p0)
    d.y = 0; d.normalize()
    q = d.rotation_difference(Vector((0, 0, -1)))
    lg.matrix_world = Matrix.Translation(p0) @ q.to_matrix().to_4x4() @ Matrix.Translation(-p0) @ lg.matrix_world
    bpy.context.view_layer.update()

# feet on z=0, centred, facing -Y (Blender front) → three.js -Z after Y-up export? (Blender -Y → glTF +Z). Turn to face +Y so glTF faces -Z.
pel = parts['pelvis']
lo = min((o.matrix_world @ Vector(c)).z for o in parts.values() for c in o.bound_box)
pel.matrix_world = Matrix.Translation((-pel.matrix_world.translation.x, -pel.matrix_world.translation.y, -lo)) @ pel.matrix_world
bpy.context.view_layer.update()
pel.matrix_world = Matrix.Rotation(math.pi, 4, 'Z') @ pel.matrix_world
bpy.context.view_layer.update()
# bake every rotation/scale (the .R side is mirrored with scale -1) into the meshes: each part keeps
# only its joint position, axes = world axes, so the runtime rest rotation is identity everywhere
W = {n: ob.matrix_world.copy() for n, ob in parts.items()}
P = {n: ob.parent for n, ob in parts.items()}
for n, ob in parts.items():
    ob.parent = None
for n, ob in parts.items():
    rs = W[n].to_3x3().to_4x4()
    ob.data.transform(rs)
    if rs.determinant() < 0:
        ob.data.flip_normals()
    ob.matrix_world = Matrix.Translation(W[n].translation)
bpy.context.view_layer.update()
for n, ob in parts.items():
    if P[n]:
        ob.parent = P[n]
        ob.matrix_parent_inverse = P[n].matrix_world.inverted()
bpy.context.view_layer.update()

# hands: the base mesh's fingers stand open like a claw. Close them into one relaxed blade:
# past the knuckles the fingers draw together and curl toward the palm (a circular bend), the thumb tucks in.
# Local axes now = world: fingers along ±X, palm down (-Z), front = +Y.
KNUCKLE, CURL = 0.092, float(os.environ.get('AV_CURL', '6.5'))
for n in ('hand.L', 'hand.R'):
    me = parts[n].data
    s = 1 if sum(v.co.x for v in me.vertices) > 0 else -1
    ys = [v.co.y for v in me.vertices if abs(v.co.x) > KNUCKLE]
    yc = (min(ys) + max(ys)) / 2
    for v in me.vertices:
        x, y, z = v.co
        t = abs(x) - KNUCKLE
        if t > 0:
            y = yc + (y - yc) * (0.8 - 0.38 * min(1, t / 0.07))  # the fan closes toward the tips
            r = 1 / CURL + z                     # bend around a line below the palm
            ph = CURL * t
            x = s * (KNUCKLE + r * math.sin(ph))
            z = -1 / CURL + r * math.cos(ph)
        elif y > yc + 0.035:                     # the thumb: in toward the index, under the palm a little
            k = min(1, (y - yc - 0.035) / 0.05)
            y -= 0.022 * k
            z -= 0.012 * k
        v.co = (x, y, z)
    print('HAND', n, 'side', s, 'yc', round(yc, 3), 'x', round(min(v.co.x for v in me.vertices), 3), round(max(v.co.x for v in me.vertices), 3))

# ── the suit ───────────────────────────────────────────────────────────────
import numpy as np
from mathutils import noise
JP = {n: ob.matrix_world.translation.copy() for n, ob in parts.items()}
CLOTH, RUBBER, SHELL = 0.0, 0.5, 1.0
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1, max(0, (x - a) / (b - a))))

# cloth: every part swells a little and creases across the limb, harder toward its joints
SWELL = {'pelvis': .030, 'belly': .010, 'chest': .026, 'neck': .004, 'shoulder': .014, 'arm_upper': .021, 'arm_lower': .018,
         'hand': .007, 'leg_upper': .021, 'leg_lower': .022, 'foot': .014}
for n, ob in parts.items():
    k = n.split('.')[0]
    if k == 'head': continue
    me = ob.data
    if k in ('hand', 'foot', 'neck'):                       # these came in at a high level: enough detail as they are
        m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = .17 if k != 'neck' else .6
        me2 = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get())); ob.modifiers.clear(); ob.data = me = me2
    me.calc_loop_triangles()
    co = [v.co.copy() for v in me.vertices]; no = [v.normal.copy() for v in me.vertices]
    axis = 0 if k.startswith(('arm', 'hand')) else 2
    lo, hi = min(c[axis] for c in co), max(c[axis] for c in co)
    seed = Vector((hash(n) % 97, len(n) * 7.3, 3.1))
    amp = {'arm_upper': .011, 'arm_lower': .010, 'leg_upper': .013, 'leg_lower': .014, 'belly': .010, 'pelvis': .009, 'chest': .005, 'shoulder': .006}.get(k, .001)
    for v, c, nn in zip(me.vertices, co, no):
        t = (c[axis] - lo) / max(hi - lo, 1e-5)
        near = 1 - smooth(0, .42, min(t, 1 - t))             # 1 at the joints
        q = c.copy(); q[axis] *= 3.2 + 2.6 * near
        w = noise.noise(q * 9 + seed) * .6 + noise.noise(q * 4.3 + seed * 2) * .8
        crease = 1 - abs(w) * 2.4                            # sharp valleys, soft hills
        v.co = c + nn * (SWELL.get(k, .015) * (1.12 - .22 * near) - amp * (.35 + .9 * near) * max(0, crease) ** 3 + amp * .5 * w)
    if k not in ('hand', 'foot', 'neck'):                   # keep what the folds need, drop the rest
        m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = .5
        me2 = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get())); ob.modifiers.clear(); ob.data = me = me2
    ob['mat'] = [CLOTH if k not in ('hand', 'neck', 'foot') else RUBBER] * len(me.vertices)

# the head: the bundle's sculpted one, sized to the mannequin's
hd = parts['head']
old = [hd.matrix_world @ v.co for v in hd.data.vertices]
bm = bmesh.new()
for h in heads:
    for m in h.modifiers:
        if m.type == 'SUBSURF': m.levels = 1 if h.name == HEAD else 0
        if m.type == 'MULTIRES': m.levels = 0
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(h.evaluated_get(dg)); me.transform(h.matrix_world)
    bm.from_mesh(me)
vs = [v.co for v in bm.verts]
top, chin_o = max(v.z for v in old), min(v.z for v in old)
htop = max(v.z for v in vs); hx = [v.x for v in vs]; cx = (max(hx) + min(hx)) / 2
wide = max(v.x for v in vs if v.z > htop - .16) - min(v.x for v in vs if v.z > htop - .16)
ow = max(v.x for v in old) - min(v.x for v in old)
print('HEAD old w/h', round(ow, 3), round(top - chin_o, 3), 'new w', round(wide, 3), 'total h', round(htop - min(v.z for v in vs), 3))
K = float(os.environ.get('AV_HEAD', '0.96'))
front = min(v.y for v in vs if v.z > htop - .16)            # it looks down -Y in the bundle: turn it to +Y
cy = (front + max(v.y for v in vs if v.z > htop - .16)) / 2
oy = [v.y for v in old]; ocy = (max(oy) + min(oy)) / 2; ocx = (max(v.x for v in old) + min(v.x for v in old)) / 2
for v in bm.verts:
    x, y, z = v.co
    v.co = Vector((-(x - cx) * K + ocx, -(y - cy) * K + ocy, (z - htop) * K + top)) - JP['head']
cut = -.115                                                  # below this it is inside the collar
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < cut], context='VERTS')
bm.to_mesh(hd.data); bm.free()
for h in heads: bpy.data.objects.remove(h)
hd['mat'] = [.25] * len(hd.data.vertices)                    # .25: skin (stone, bone)

# hard things, made in body space, given to the part that carries them
def give(owner, bm, mat, lamp=0.0, bevel=0.0, seg=2):
    if bevel: bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.calc_face_angle(0) > .6], offset=bevel, segments=seg, affect='EDGES', profile=.6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = parts[owner]; me = bpy.data.meshes.new('t'); bm.to_mesh(me); bm.free()
    me.transform(Matrix.Translation(-JP[owner]))
    n0 = len(ob.data.vertices); b2 = bmesh.new(); b2.from_mesh(ob.data); b2.from_mesh(me); b2.to_mesh(ob.data); b2.free()
    ob['mat'] = list(ob['mat']) + [mat] * (len(ob.data.vertices) - n0)
    ob['lamp'] = list(ob.get('lamp', [0.0] * n0)) + [lamp] * (len(ob.data.vertices) - n0)
def box(c, s, rot=None, taper=(1, 1)):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        q = Vector((v.co.x * s[0] * (taper[0] if v.co.z > 0 else 1), v.co.y * s[1] * (taper[1] if v.co.z > 0 else 1), v.co.z * s[2]))
        v.co = (rot @ q if rot else q) + Vector(c)
    return bm
def cyl(a, b, r0, r1=None, n=20, caps=True):
    a, b = Vector(a), Vector(b); d = b - a; bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, segments=n, radius1=r0, radius2=r1 if r1 is not None else r0, depth=d.length)
    q = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
    bm.transform(Matrix.Translation((a + b) / 2) @ q); return bm
def ring(c, axis, R, r, n=36, m=10, sy=1.0):
    bm = bmesh.new(); q = Vector((0, 0, 1)).rotation_difference(Vector(axis).normalized()).to_matrix()
    g = [[bm.verts.new(q @ Vector(((R + r * math.cos(j / m * math.tau)) * math.cos(i / n * math.tau), sy * (R + r * math.cos(j / m * math.tau)) * math.sin(i / n * math.tau), r * math.sin(j / m * math.tau))) + Vector(c)) for j in range(m)] for i in range(n)]
    for i in range(n):
        for j in range(m): bm.faces.new((g[i][j], g[(i + 1) % n][j], g[(i + 1) % n][(j + 1) % m], g[i][(j + 1) % m]))
    return bm
def girth(part, axis, at, half=.012):                        # centre and half-widths of a limb's section, part space
    o = [i for i in range(3) if i != axis]; V = [v.co for v in parts[part].data.vertices if abs(v.co[axis] - at) < half]
    a = [(min(v[i] for v in V) + max(v[i] for v in V)) / 2 for i in o]; r = [(max(v[i] for v in V) - min(v[i] for v in V)) / 2 for i in o]
    c = Vector((0, 0, 0)); c[axis] = at; c[o[0]], c[o[1]] = a; return c, r[0], r[1]
def band(part, at, r, grow=.0, m=RUBBER, n=30):               # a ring round a leg, following its section (vertical limbs)
    c, rx, ry = girth(part, 2, at); give(part, ring(JP[part] + c, (0, 0, 1), rx + grow, r, n, 7, sy=(ry + grow) / (rx + grow)), m)
def hose(pts, r, ribs=90, m=9):                              # ribbed, along a smooth curve through pts
    P = [Vector(p) for p in pts]; P = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]; path = []
    for i in range(1, len(P) - 2):
        for k in range(24):
            t = k / 24; a, b, c, d = P[i - 1:i + 3]
            path.append(.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    bm = bmesh.new(); prev = None; up = Vector((0, 0, 1)); L = len(path)
    dense = [path[int(i * (L - 1) / (ribs * 2))].lerp(path[min(L - 1, int(i * (L - 1) / (ribs * 2)) + 1)], (i * (L - 1) / (ribs * 2)) % 1) for i in range(ribs * 2 + 1)]
    for i, p in enumerate(dense):
        t = (dense[min(i + 1, len(dense) - 1)] - dense[max(i - 1, 0)]).normalized(); s = t.cross(up)
        if s.length < .1: s = t.cross(Vector((1, 0, 0)))
        s.normalize(); u = s.cross(t); rr = r * (1 if i % 2 else .8)
        rng = [bm.verts.new(p + (s * math.cos(j / m * math.tau) + u * math.sin(j / m * math.tau)) * rr) for j in range(m)]
        if prev:
            for j in range(m): bm.faces.new((prev[j], prev[(j + 1) % m], rng[(j + 1) % m], rng[j]))
        prev = rng
    return bm
def ext(part, ax, sgn, zlo=None, zhi=None):                  # how far a part reaches (body space)
    M = [v.co + JP[part] for v in parts[part].data.vertices]
    if zlo is not None: M = [p for p in M if zlo < p.z < zhi]
    return max(p[ax] * sgn for p in M) * sgn

neck = JP['neck']; chest = JP['chest']; pelv = JP['pelvis']
cz = neck.z - .012                                           # the collar's height
back = ext('chest', 1, -1, chest.z, chest.z + .2); frontc = ext('chest', 1, 1, chest.z, chest.z + .2)
print('chest back/front', round(back, 3), round(frontc, 3), 'neck z', round(neck.z, 3), 'head', tuple(round(x, 3) for x in JP['head']))
hc = JP['head']; ny = hc.y * .5 + neck.y * .5
# collar: a machined ring the dome sits in, a rubber gasket under it
give('chest', ring((0, ny + .008, cz + .034), (0, .10, 1), .142, .016, 48, 10), SHELL)
give('chest', ring((0, ny + .006, cz + .010), (0, .12, 1), .147, .021, 48, 10), RUBBER)
give('chest', ring((0, ny + .004, cz - .020), (0, .14, 1), .158, .018, 48, 8), SHELL)
for i in range(8):
    a = i / 8 * math.tau + .2; give('chest', cyl((math.cos(a) * .158, ny + math.sin(a) * .158, cz + .016), (math.cos(a) * .172, ny + math.sin(a) * .172, cz + .016), .008, n=8), RUBBER)
# the back unit: old, heavy, not symmetrical
B = back - .015; bz = chest.z + .085
give('chest', box((0, B - .055, bz), (.30, .13, .40), taper=(.86, .80)), SHELL, bevel=.022, seg=3)
give('chest', box((0, B - .128, bz - .03), (.20, .03, .24), taper=(.9, 1)), SHELL, bevel=.010)
give('chest', box((0, B - .02, bz - .235), (.24, .10, .09)), RUBBER, bevel=.012)
give('chest', cyl((.188, B - .062, bz - .19), (.188, B - .062, bz + .13), .043, n=24), SHELL, bevel=.012)       # one tank on the right
give('chest', cyl((.188, B - .062, bz + .13), (.188, B - .062, bz + .175), .020, .012, n=16), RUBBER)
give('chest', ring((.188, B - .062, bz + .06), (0, 0, 1), .044, .006, 24, 6), RUBBER)
give('chest', ring((.188, B - .062, bz - .11), (0, 0, 1), .044, .006, 24, 6), RUBBER)
give('chest', box((-.178, B - .055, bz + .02), (.05, .085, .20)), RUBBER, bevel=.008)                             # a radiator on the left
for i in range(7): give('chest', box((-.200, B - .055, bz - .055 + i * .025), (.022, .088, .007)), SHELL)
give('chest', cyl((-.115, B - .07, bz + .19), (-.115, B - .085, bz + .47), .0045, .0022, n=8), RUBBER)               # a whip mast
give('chest', box((0, B - .1455, bz - .03), (.0055, .004, .205)), SHELL, lamp=1.0)                                    # the red thread
for i, (dx, dz) in enumerate(((-.07, .06), (-.07, .02), (.06, -.10))): give('chest', cyl((dx, B - .14, bz + dz), (dx, B - .148, bz + dz), .011, n=14), RUBBER)
# chest block and its hoses
F = frontc + .012
give('chest', box((.015, F + .012, chest.z + .045), (.155, .055, .105), taper=(.94, .8)), SHELL, bevel=.010)
for i in range(3): give('chest', cyl((-.035 + i * .045, F + .034, chest.z + .062), (-.035 + i * .045, F + .046, chest.z + .062), .014, n=16), RUBBER)
give('chest', box((.015, F + .040, chest.z + .018), (.10, .004, .006)), SHELL, lamp=1.0)
give('chest', hose([(.10, F + .01, chest.z + .05), (.165, F + .015, chest.z + .0), (.205, (F + B) / 2 + .02, chest.z - .035), (.19, B - .03, chest.z - .02), (.13, B - .06, bz - .16)], .0155), RUBBER)
give('chest', hose([(-.055, F + .015, chest.z + .05), (-.12, F + .035, chest.z + .10), (-.135, F + .0, chest.z + .17), (-.115, ny + .08, cz - .01)], .012, 50), RUBBER)
# straps over the shoulders
for s in (-1, 1):
    give('chest', hose([(s * .105, B - .02, bz + .17), (s * .118, B + .05, cz - .012), (s * .115, ny + .06, cz - .028), (s * .092, F - .012, chest.z + .13), (s * .07, F + .01, chest.z + .08)], .013, 10, 6), RUBBER)
# belt
pw = max(abs(ext('pelvis', 0, 1)), abs(ext('pelvis', 0, -1))); pf, pb = ext('pelvis', 1, 1), ext('pelvis', 1, -1); pt = ext('pelvis', 2, 1)
bw = [v.co + JP['pelvis'] for v in parts['pelvis'].data.vertices]; bw = [p for p in bw if p.z > pt - .10]
rx, ry, yc = max(abs(p.x) for p in bw) + .004, (max(p.y for p in bw) - min(p.y for p in bw)) / 2 + .006, (max(p.y for p in bw) + min(p.y for p in bw)) / 2
b = bmesh.new(); N = 48; V = [[b.verts.new((math.cos(i / N * math.tau) * (rx + o), yc + math.sin(i / N * math.tau) * (ry + o), pt - .085 + z)) for i in range(N)] for o, z in ((0, -.026), (.012, -.026), (.012, .026), (0, .026))]
for k in range(4):
    for i in range(N): b.faces.new((V[k][i], V[k][(i + 1) % N], V[(k + 1) % 4][(i + 1) % N], V[(k + 1) % 4][i]))
give('pelvis', b, RUBBER)
for a, sx in ((.35, .075), (1.15, .055), (2.35, .085), (3.45, .075), (4.71, .11), (5.75, .06)):
    c = Vector((math.cos(a) * (rx + .020), yc + math.sin(a) * (ry + .020), pt - .095)); give('pelvis', box(c, (sx, .045, .085), Matrix.Rotation(a - math.pi / 2, 3, 'Z')), SHELL if sx > .07 else RUBBER, bevel=.009)
# limbs: rubber rings at the joints, shells on what gets knocked
for s in ('.L', '.R'):
    sg = 1 if JP['arm_lower' + s].x > 0 else -1
    A0, A1, A2 = JP['arm_upper' + s], JP['arm_lower' + s], JP['hand' + s]
    H0, H1, H2 = JP['leg_upper' + s], JP['leg_lower' + s], JP['foot' + s]
    for i in range(4): give('arm_lower' + s, ring(A1 + Vector((sg * (-.030 + i * .020), 0, 0)), (1, 0, 0), .050 - abs(i - 1.5) * .003, .0125, 24, 7), RUBBER)
    for i in range(3): give('arm_upper' + s, ring(A0 + Vector((sg * (.030 + i * .022), 0, -.004)), (1, 0, 0), .074 - i * .006, .014, 28, 7), RUBBER)
    give('hand' + s, ring(A2 + Vector((-sg * .012, 0, 0)), (1, 0, 0), .040, .011, 28, 8), SHELL)
    give('hand' + s, ring(A2 + Vector((sg * .010, 0, 0)), (1, 0, 0), .037, .010, 28, 8), RUBBER)
    # shoulder cap
    b = bmesh.new(); bmesh.ops.create_uvsphere(b, u_segments=24, v_segments=14, radius=1)
    bmesh.ops.delete(b, geom=[v for v in b.verts if v.co.z < .12], context='VERTS')
    for v in b.verts: v.co = Vector((v.co.x * .092, v.co.y * .088, v.co.z * .070 - .004)); v.co = Matrix.Rotation(sg * .42, 3, 'Y') @ v.co; v.co += A0 + Vector((sg * .022, 0, .018))
    bmesh.ops.solidify(b, geom=b.faces[:], thickness=.008)
    give('shoulder' + s, b, SHELL)
    # knee: a cup and its strap; shin plate; boot
    b = bmesh.new(); bmesh.ops.create_uvsphere(b, u_segments=20, v_segments=12, radius=1)
    bmesh.ops.delete(b, geom=[v for v in b.verts if v.co.y < .25], context='VERTS')
    kf = max(v.co.y for v in parts['leg_lower' + s].data.vertices if v.co.z > -.06)
    for v in b.verts: v.co = H1 + Vector((v.co.x * .062, kf - .052 + v.co.y * .066, v.co.z * .082 - .012))
    bmesh.ops.solidify(b, geom=b.faces[:], thickness=.007); give('leg_lower' + s, b, SHELL)
    for z in (-.072, .004): band('leg_lower' + s, z, .010, .003)
    # the boot's shaft: a cast cuff, buckled twice
    lz = min(v.co.z for v in parts['leg_lower' + s].data.vertices); top = -.235; c0, ax, ay = girth('leg_lower' + s, 2, lz + .06, .02); c1, bx, by = girth('leg_lower' + s, 2, top, .015); lx, ly = c0.x, c0.y
    b = bmesh.new(); n_ = 30; L_ = []
    for f_, g_ in ((0, .006), (.03, .013), (.5, .013), (.94, .014), (1, .010), (1, .0), (.9, -.004)):
        c_ = c0.lerp(c1, f_); c_.z = lz + .012 + (top - lz) * f_; hx_, hy_ = ax + (bx - ax) * f_ + g_, ay + (by - ay) * f_ + g_
        L_.append([b.verts.new(H1 + c_ + Vector((math.cos(i / n_ * math.tau) * hx_, math.sin(i / n_ * math.tau) * hy_, .018 * math.sin(i / n_ * math.tau) * f_))) for i in range(n_)])
    for q_ in range(len(L_) - 1):
        for i in range(n_): b.faces.new((L_[q_][i], L_[q_][(i + 1) % n_], L_[q_ + 1][(i + 1) % n_], L_[q_ + 1][i]))
    give('leg_lower' + s, b, SHELL)
    for f_ in (.28, .70): c_ = c0.lerp(c1, f_); c_.z = lz + .012 + (top - lz) * f_; hx_, hy_ = ax + (bx - ax) * f_ + .014, ay + (by - ay) * f_ + .014; give('leg_lower' + s, ring(H1 + c_, (0, 0, 1), hx_, .007, 30, 6, sy=hy_ / hx_), RUBBER); give('leg_lower' + s, box(H1 + c_ + Vector((sg * hx_, 0, 0)), (.018, .036, .026)), RUBBER, bevel=.004)
    ft = parts['foot' + s].data.vertices; fx0, fx1 = min(v.co.x for v in ft), max(v.co.x for v in ft); fy0, fy1 = min(v.co.y for v in ft), max(v.co.y for v in ft); fz = min(v.co.z for v in ft)
    # the sole: thick, a lug pattern
    out = [(0, 0), (.30, .02), (.62, .10), (.88, .30), (1, .58), (.96, .82), (.76, .97), (.5, 1), (.24, .97), (.04, .82), (0, .58), (.10, .30)]
    b = bmesh.new(); ring0 = []
    n_ = 30; sole = []
    for i in range(n_):
        a = i / n_ * math.tau; ca, sa = math.cos(a), math.sin(a); wx = (fx1 - fx0) / 2 + .004; wy = (fy1 - fy0) / 2 + .006
        e = 2 / 2.9; sx_ = math.copysign(abs(ca) ** e, ca) * wx * (.80 + .20 * (sa > -.2) + .06 * sa); sole.append(((fx0 + fx1) / 2 + sx_, (fy0 + fy1) / 2 + math.copysign(abs(sa) ** e, sa) * wy))
    lay = [[b.verts.new((x, y, z)) for x, y in sole] for z in (fz - .014, fz - .010, fz + .018, fz + .026)]
    for q_, L_ in enumerate(lay):
        f_ = (.96, 1, 1, .95)[q_]
        for v in L_: v.co.x = (v.co.x - (fx0 + fx1) / 2) * f_ + (fx0 + fx1) / 2; v.co.y = (v.co.y - (fy0 + fy1) / 2) * f_ + (fy0 + fy1) / 2
    for q_ in range(3):
        for i in range(n_): b.faces.new((lay[q_][i], lay[q_][(i + 1) % n_], lay[q_ + 1][(i + 1) % n_], lay[q_ + 1][i]))
    b.faces.new(lay[0][::-1]); b.faces.new(lay[3]); b.transform(Matrix.Translation(JP['foot' + s])); give('foot' + s, b, RUBBER)
    give('foot' + s, box(JP['foot' + s] + Vector(((fx0 + fx1) / 2, fy1 - .040, fz + .040)), (fx1 - fx0 + .002, .085, .045), taper=(.82, .55)), SHELL, bevel=.012)
    for z in (.004, .026): band('foot' + s, z, .010, .002)
# a thigh pack on one leg only; a wrist instrument on the other side
s = '.R'; H0 = JP['leg_upper' + s]; sg = 1 if H0.x > 0 else -1
give('leg_upper' + s, box(H0 + Vector((sg * .115, -.01, -.20)), (.045, .115, .16), Matrix.Rotation(-sg * .06, 3, 'Y')), SHELL, bevel=.012)
for z in (-.145, -.255): band('leg_upper' + s, z, .007, .001)
s = '.L'; A1 = JP['arm_lower' + s]; sg = 1 if A1.x > 0 else -1
give('arm_lower' + s, box(A1 + Vector((sg * .165, 0, .052)), (.105, .066, .026)), SHELL, bevel=.007)
give('arm_lower' + s, box(A1 + Vector((sg * .165, 0, .0665)), (.060, .006, .003)), SHELL, lamp=1.0)

# the soles made it taller: put it back on the ground
lift = -min((ob.matrix_world @ v.co).z for ob in parts.values() for v in ob.data.vertices)
parts['pelvis'].matrix_world = Matrix.Translation((0, 0, lift)) @ parts['pelvis'].matrix_world
bpy.context.view_layer.update()

# occlusion, baked into the vertices in the T-pose
scene.render.engine = 'CYCLES'; scene.cycles.samples = 48
wd = bpy.data.worlds.new('ao'); scene.world = wd; wd.light_settings.distance = .16
try:
    pf_ = bpy.context.preferences.addons['cycles'].preferences; pf_.compute_device_type = 'METAL'; pf_.get_devices()
    for d in pf_.devices: d.use = True
    scene.cycles.device = 'GPU'
except Exception as e: print('cpu bake', e)
mt = bpy.data.materials.new('ao')
for n, ob in parts.items():
    me = ob.data; me.materials.clear(); me.materials.append(mt)
    for p in me.polygons: p.use_smooth = True
    a = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT'); me.color_attributes.active_color = a
for n, ob in parts.items():
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    me = ob.data; a = me.color_attributes['Color']; mats = list(ob['mat']); lamps = list(ob.get('lamp', [0.0] * len(mats)))
    if len(lamps) < len(mats): lamps += [0.0] * (len(mats) - len(lamps))
    for i, d in enumerate(a.data): d.color = (mats[i], d.color[0], lamps[i], 1)
    for k in ('mat', 'lamp'):
        if k in ob: del ob[k]
    me.materials.clear()
for n, ob in parts.items():
    # shells keep their edges, cloth and skin roll over
    bm = bmesh.new(); bm.from_mesh(ob.data); cl = bm.verts.layers.float_color['Color']
    for e in bm.edges: e.smooth = not (e.calc_face_angle(0) > (.55 if e.verts[0][cl][0] > .4 else 1.4))
    bm.to_mesh(ob.data); bm.free()
    ob.name = n; ob.data.name = n
print('TRIS', {n: sum(len(p.vertices) - 2 for p in o.data.polygons) for n, o in parts.items()})
print('AVATAR parts', len(parts), 'tris', sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in parts.values()))

def export(path, objs, anim=False):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_materials='NONE', export_normals=True, export_texcoords=False, export_animations=anim,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False)
export(os.path.join(OUT, 'avatar.glb'), parts.values())

if '--shots' in sys.argv:
    w = bpy.data.worlds.new('w'); w.color = (0.45, 0.55, 0.65); scene.world = w
    scene.render.engine = 'BLENDER_WORKBENCH'; scene.render.film_transparent = False
    sh = scene.display.shading
    sh.light = 'STUDIO'; sh.color_type = 'VERTEX'; sh.show_cavity = True
    scene.render.resolution_x = 700; scene.render.resolution_y = 1000
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam)
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.0; scene.camera = cam
    for fn, loc, rot in (('av-front.png', (0, 5, 0.95), (90, 0, 180)), ('av-34.png', (-3.5, -3.5, 1.5), (82, 0, -45)), ('av-side.png', (5, 0, 0.95), (90, 0, 90)), ('av-back.png', (0, -5, 0.95), (90, 0, 0))):
        cam.location = loc; cam.rotation_euler = [math.radians(a) for a in rot]
        scene.render.filepath = os.path.join(SHOTS, fn)
        bpy.ops.render.render(write_still=True)

# ── motion: Xbot skeleton + clips, no mesh ──────────────────────────
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(VEND, 'Xbot.glb'))
for ob in list(bpy.data.objects):
    if ob.type == 'MESH': bpy.data.objects.remove(ob)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
keep = {'idle', 'walk', 'run'}
for a in list(bpy.data.actions):
    print('ACTION', a.name)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'motion.glb'), export_format='GLB', use_selection=True, export_animations=True,
                          export_animation_mode='ACTIONS', export_materials='NONE', export_skins=False)
print('VOID:LINE avatar ok')
