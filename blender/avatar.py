# VOID: L.I.N.E — the avatar + its motion. Run: npm run avatar  (add -- --shots for check renders)
# Body: Blender "Human Base Meshes" bundle v1.4.1 (CC0), primitive male realistic: an articulated mannequin,
# each part's origin sits on its joint. Motion: three.js example Xbot (Mixamo idle/walk/run), skeleton only.
import bpy, os, sys, math, bmesh
from mathutils import Vector, Matrix
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VEND = os.path.join(ROOT, 'blender/vendor')
BUNDLE = os.path.join(VEND, 'hbm/human-base-meshes-bundle-v1.4.1/human_base_meshes_bundle.blend')
OUT = os.path.join(ROOT, 'src/models')
SHOTS = os.path.join(ROOT, 'verify')
SUF = '_male_primitive_realistic'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

with bpy.data.libraries.load(BUNDLE, link=False) as (src, dst):
    dst.objects = [n for n in src.objects if SUF in n]
for ob in dst.objects:
    scene.collection.objects.link(ob)
bpy.context.view_layer.update()

DROP = ('ear', 'eye')                    # a mask, not a face: keep only the nose ridge
MERGE = {'nose': 'head', 'nose_bridge': 'head', 'finger': 'hand', 'thumb': 'hand', 'toe': 'foot', 'teo': 'foot'}
def short(ob):
    n = ob.name.replace(SUF, '').replace('GEO-', '').replace('foot.005', 'foot')
    return n

LEVEL = int(os.environ.get('AV_LEVEL', '1'))
parts = {}
for ob in list(scene.objects):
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

# facet: collapse each part to big planes (the white reference is a carved low-poly mannequin)
RATIO = float(os.environ.get('AV_RATIO', '0.16'))
for n, ob in parts.items():
    m = ob.modifiers.new('dec', 'DECIMATE')
    m.ratio = RATIO * (1.7 if n.startswith(('hand', 'foot')) else 0.9 if n == 'head' else 1)
    m.use_collapse_triangulate = True
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    ob.modifiers.clear(); ob.data = me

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
for n, ob in parts.items():
    ob.name = n
    ob.data.name = n
    for p in ob.data.polygons: p.use_smooth = False
    ob.data.materials.clear()
print('AVATAR parts', len(parts), 'tris', sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in parts.values()))
for n in ('head', 'leg_upper.L', 'arm_upper.L', 'hand.L', 'foot.L'):
    print('JOINT', n, tuple(round(x, 3) for x in parts[n].matrix_world.translation))

def export(path, objs, anim=False):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_materials='NONE', export_normals=False, export_texcoords=False, export_animations=anim)
export(os.path.join(OUT, 'avatar.glb'), parts.values())

if '--shots' in sys.argv:
    w = bpy.data.worlds.new('w'); w.color = (0.45, 0.55, 0.65); scene.world = w
    scene.render.engine = 'BLENDER_WORKBENCH'
    sh = scene.display.shading
    sh.light = 'STUDIO'; sh.color_type = 'SINGLE'; sh.single_color = (0.82, 0.83, 0.86); sh.show_cavity = False
    scene.render.resolution_x = 700; scene.render.resolution_y = 1000
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam)
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.0; scene.camera = cam
    for fn, loc, rot in (('av-front.png', (0, -5, 0.88), (90, 0, 0)), ('av-34.png', (-3.5, -3.5, 1.5), (82, 0, -45)), ('av-side.png', (5, 0, 0.88), (90, 0, 90))):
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
