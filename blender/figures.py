# VOID: L.I.N.E — the figures inside the drawings. Run: npm run figures  (add -- --shots for check renders)
# Both come from Blender's "Human Base Meshes" bundle v1.4.1 (CC0):
#   Curled — the articulated primitive mannequin, posed seated and folded over its knees, then voxel-remeshed
#            into one continuous surface (the joints disappear, it reads as a body, not a doll).
#   Hand   — the sculpted realistic hand (multires) on the mannequin's forearm and upper arm, fused the same way.
# Out: src/models/figures.glb with meshes "Curled" (faces -Y, sits on z=0, ~1.2 tall) and "Hand"
# (wrist at the origin, fingers down -Z, back of the hand toward +Y, the arm rising up and back behind it).
import bpy, os, sys, math, bmesh
from mathutils import Vector, Matrix, Quaternion
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUNDLE = os.path.join(ROOT, 'blender/vendor/hbm/human-base-meshes-bundle-v1.4.1/human_base_meshes_bundle.blend')
OUT = os.path.join(ROOT, 'src/models')
SHOTS = os.path.join(ROOT, 'verify')
SUF = '_male_primitive_realistic'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
vl = bpy.context.view_layer

with bpy.data.libraries.load(BUNDLE, link=False) as (src, dst):
    dst.objects = [n for n in src.objects if SUF in n or n == 'Hand  - Realistic']
for ob in dst.objects:
    scene.collection.objects.link(ob)
vl.update()
P = {ob.name.replace(SUF, '').replace('GEO-', '').replace('foot.005', 'foot'): ob for ob in dst.objects if SUF in ob.name}
for n in [n for n in P if n.startswith(('eye', 'ear'))]:
    bpy.data.objects.remove(P.pop(n))
vl.update()


def at(n):
    return P[n].matrix_world.translation.copy()


def turn(n, pivot, q):
    ob = P[n]
    ob.matrix_world = Matrix.Translation(pivot) @ q.to_matrix().to_4x4() @ Matrix.Translation(-pivot) @ ob.matrix_world
    vl.update()


def aim(n, child, target):
    """rotate part n about its joint so the joint→child-joint direction points at target (world)"""
    a, b = at(n), at(child)
    turn(n, a, (b - a).rotation_difference(Vector(target).normalized()))


def fuse(name, obs, voxel, ratio, level=2, smooth=6):
    """apply each part's subdivision, join, voxel remesh into one skin, soften, decimate"""
    dg = bpy.context.evaluated_depsgraph_get()
    bm = bmesh.new()
    for ob in obs:
        for m in ob.modifiers:
            if m.type in ('SUBSURF', 'MULTIRES'):
                m.levels = level
                if m.type == 'MULTIRES':
                    m.sculpt_levels = m.render_levels = m.total_levels
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        me.transform(ob.matrix_world)
        bm.from_mesh(me)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    out = bpy.data.objects.new(name, me)
    scene.collection.objects.link(out)
    for ob in obs:
        ob.hide_render = True
    vl.objects.active = out
    r = out.modifiers.new('remesh', 'REMESH')
    r.mode = 'VOXEL'
    r.voxel_size = voxel
    s = out.modifiers.new('smooth', 'CORRECTIVE_SMOOTH')
    s.iterations = smooth
    s.use_only_smooth = True
    d = out.modifiers.new('dec', 'DECIMATE')
    d.ratio = ratio
    dg = bpy.context.evaluated_depsgraph_get()
    me2 = bpy.data.meshes.new_from_object(out.evaluated_get(dg))
    out.modifiers.clear()
    out.data = me2
    for p in me2.polygons:
        p.use_smooth = True
    print(name, 'tris', sum(len(p.vertices) - 2 for p in me2.polygons))
    return out


# ── CURLED: seated on the ground, knees drawn up together, folded over them, arms wrapped round the shins.
#    From behind it is a heart (the artist's note): the lobes are the shrugged shoulders with the upper arms bulging
#    out at the sides, the bowed head sits in the dip between them, the back tapers down to the seat: the point.
SHRUG, KNEE, HEAD = 45, -0.12, 50
BELLY, CHEST, NECK = (0, -0.55, 0.83), (0, -0.8, 0.6), (0, -0.7, 0.5)
ELBOW = (0.8, -0.3, -0.52)
TAPER = (0.65, 1.18, 0.1, 0.75)   # x scale at the seat, x scale at the shoulders, between these heights (0..1)
REST = {n: ob.matrix_basis.copy() for n, ob in P.items()}
for s in ('.L', '.R'):
    x = 1 if s == '.L' else -1
    turn('shoulder' + s, Vector((at('neck').x, at('shoulder' + s).y, at('shoulder' + s).z)),
         Quaternion(Vector((0, 1, 0)), math.radians(-x * SHRUG)))       # shrugged up toward the ears
    aim('leg_upper' + s, 'leg_lower' + s, (x * KNEE, -0.45, 0.89))         # knees up together in front of the chest
    aim('leg_lower' + s, 'foot' + s, (0, -0.15, -0.99))                 # shins down, feet flat before the seat
for n, c, t in (('belly', 'chest', BELLY), ('chest', 'neck', CHEST), ('neck', 'head', NECK)):
    aim(n, c, t)
turn('head', at('head'), Quaternion(Vector((1, 0, 0)), math.radians(HEAD)))  # face down into the knees
for s in ('.L', '.R'):
    x = 1 if s == '.L' else -1
    aim('arm_upper' + s, 'arm_lower' + s, (x * ELBOW[0], ELBOW[1], ELBOW[2]))  # elbows out wide at the sides: the lobes
    aim('arm_lower' + s, 'hand' + s, (-x * 0.8, -0.55, -0.25))         # forearms wrapped round the front of the shins
    turn('hand' + s, at('hand' + s), Quaternion(Vector((0, 0, 1)), math.radians(-x * 30)))  # palms wrap the far knee
    for f in [k for k in P if k.endswith(s) and k.startswith(('finger', 'thumb'))]:
        ax = (at('hand' + s) - at('arm_lower' + s)).normalized().cross(Vector((0, 0, 1)))
        turn(f, at(f), Quaternion(ax.normalized() if ax.length > 1e-3 else Vector((1, 0, 0)), math.radians(55)))
body = [ob for n, ob in P.items()]
curled = fuse('Curled', body, 0.0055, 0.045, smooth=60)  # smoothed hard: no seams between the parts
# sit it on z=0, centred, 1.2 tall
bb = [curled.matrix_world @ Vector(c) for c in curled.bound_box]
lo = Vector((min(v.x for v in bb), min(v.y for v in bb), min(v.z for v in bb)))
hi = Vector((max(v.x for v in bb), max(v.y for v in bb), max(v.z for v in bb)))
k = 1.2 / (hi.z - lo.z)
curled.data.transform(Matrix.Scale(k, 4) @ Matrix.Translation(Vector((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))))
# a little of the artist's hand: narrower at the seat, broader across the shoulders, so the back reads as the heart
for v in curled.data.vertices:
    t = min(max((v.co.z / 1.2 - TAPER[2]) / (TAPER[3] - TAPER[2]), 0), 1)
    v.co.x *= TAPER[0] + (TAPER[1] - TAPER[0]) * t * t * (3 - 2 * t)

# ── HAND: the sculpted hand on a straight arm (from the rest pose, so it does not depend on Curled) ──
for n, m in REST.items():
    P[n].matrix_basis = m
vl.update()
H = bpy.data.objects['Hand  - Realistic']
vs = [H.matrix_world @ v.co for v in H.data.vertices]
wrist_z = max(v.z for v in vs)                      # the hand hangs: wrist on top, fingers down
wr = [v for v in vs if v.z > wrist_z - 0.012]
wrist = sum(wr, Vector()) / len(wr)
# the mannequin's right arm, straightened to hang, its wrist moved onto the sculpted wrist
for n in [k for k in P if k.endswith('.R') and k.startswith(('hand', 'finger', 'thumb'))]:
    P[n].hide_render = True
aim('arm_upper.R', 'arm_lower.R', (0, 0, -1))
aim('arm_lower.R', 'hand.R', (0, 0, -1))
mw = at('hand.R')
for n in ('arm_upper.R', 'arm_lower.R'):
    P[n].matrix_world = Matrix.Translation(wrist + Vector((0, 0.004, 0.012)) - mw) @ P[n].matrix_world
vl.update()
hand = fuse('Hand', [H, P['arm_lower.R'], P['arm_upper.R']], 0.0028, 0.04, level=2)
# wrist to origin, scale so wrist→fingertip ≈ 0.46 (the old figure's proportion), then the arm leans back and up
tip = min((v.co.z for v in hand.data.vertices))
k = 0.46 / (wrist.z - tip)
hand.data.transform(Matrix.Rotation(math.radians(-22), 4, 'X') @ Matrix.Scale(k, 4) @ Matrix.Translation(-wrist))

for ob in list(scene.objects):
    ob.select_set(ob.name in ('Curled', 'Hand'))
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'figures.glb'), export_format='GLB', use_selection=True,
                          export_apply=True, export_yup=True, export_materials='NONE', export_normals=True,
                          export_texcoords=False)

if '--shots' in sys.argv:
    w = bpy.data.worlds.new('w'); w.color = (0.02, 0.02, 0.03); scene.world = w
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'SINGLE'
    scene.display.shading.single_color = (0.85, 0.85, 0.88)
    scene.display.shading.show_cavity = True
    scene.render.resolution_x = scene.render.resolution_y = 900
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam)
    cam.data.type = 'ORTHO'; scene.camera = cam
    for ob in scene.objects:
        if ob.type == 'MESH': ob.hide_render = ob.name not in ('Curled', 'Hand')
    def shot(fname, show, loc, rot, scale):
        for ob in scene.objects:
            if ob.name in ('Curled', 'Hand'): ob.hide_render = ob.name != show
        cam.location = loc; cam.rotation_euler = [math.radians(a) for a in rot]; cam.data.ortho_scale = scale
        scene.render.filepath = os.path.join(SHOTS, fname)
        bpy.ops.render.render(write_still=True)
    shot('fig-curled-side.png', 'Curled', (4, 0, 0.6), (90, 0, 90), 1.6)
    shot('fig-curled-back.png', 'Curled', (0, 4, 0.6), (90, 0, 180), 1.6)
    shot('fig-curled-34.png', 'Curled', (-3, -3, 1.8), (68, 0, -45), 1.7)
    shot('fig-hand.png', 'Hand', (0, -4, 0.2), (90, 0, 0), 1.6)
    shot('fig-hand-side.png', 'Hand', (4, 0, 0.2), (90, 0, 90), 1.6)
    # chapter I as framed from its mark (interior.js: scale 5.8, eye 6 at 10.7 behind, looking at 2.8, 55° vertical fov)
    cam.data.type = 'PERSP'; cam.data.sensor_fit = 'VERTICAL'; cam.data.angle = math.radians(55)
    scene.render.resolution_x = 1555
    cam.location = (0, 10.7 / 5.8, 6 / 5.8)
    cam.rotation_euler = (Vector((0, 0, 2.8 / 5.8)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    for ob in scene.objects:
        if ob.name in ('Curled', 'Hand'): ob.hide_render = ob.name != 'Curled'
    scene.render.filepath = os.path.join(SHOTS, 'fig-curled-mark.png')
    bpy.ops.render.render(write_still=True)
print('figures ok')
