# VOID: L.I.N.E — geometry. Run: npm run model
# Blender = geometry only; the look (crystal, grain, hatching) lives in the runtime shaders.
import bpy, bmesh, math, os, sys
from mathutils import Vector, Quaternion

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'src', 'models')
SHOTS = os.path.join(ROOT, 'verify')
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def link(ob):
    scene.collection.objects.link(ob)
    return ob


def lathe(name, prof, segs=4, caps=True):
    """prof: [(z, r)] top→bottom. r is the corner radius of a square whose corners sit on the axes."""
    bm = bmesh.new()
    rings = []
    for z, r in prof:
        if r == 0:
            rings.append([bm.verts.new((0, 0, z))] * segs)
        else:
            rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / segs), r * math.sin(2 * math.pi * i / segs), z)) for i in range(segs)])
    for a, b in zip(rings, rings[1:]):
        for i in range(segs):
            j = (i + 1) % segs
            vs = []
            for v in (a[i], a[j], b[j], b[i]):
                if v not in vs:
                    vs.append(v)
            if len(vs) >= 3:
                bm.faces.new(vs)
    if caps:
        if len(set(rings[0])) > 2:
            bm.faces.new(rings[0])
        if len(set(rings[-1])) > 2:
            bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(bpy.data.objects.new(name, me))


def bevel(ob, width, segs=2):
    m = ob.modifiers.new('bevel', 'BEVEL')
    m.width = width
    m.segments = segs
    m.limit_method = 'ANGLE'
    m.angle_limit = math.radians(20)
    m.harden_normals = True
    return ob


# ── THE STRUCTURE ────────────────────────────────────────────────
# Read from the sketch: mirrored ziggurat on a wide pointed blade, cube + diamond terminals.
half = [
    (262, 104),             # plinth top
    (236, 130), (236, 156),  # plinth wall, ledge
    (178, 196), (178, 236),  # tier A
    (120, 280), (120, 318),  # tier B
    (88, 346), (88, 410),    # tier C onto the blade's top face
    (14, 508),               # blade slope
    (5, 494),                # the groove that holds THE LINE
]
prof = half + [(-z, r) for z, r in reversed(half)]
body = bevel(lathe('Structure', prof), 0.9)

cube_r, cube_lo, cube_hi = 92, 262, 392
for s, nm in ((1, 'Top'), (-1, 'Bottom')):
    c = lathe(f'Pedestal{nm}', [(s * cube_hi, cube_r), (s * cube_lo, cube_r)] if s > 0 else [(s * cube_lo, cube_r), (s * cube_hi, cube_r)])
    bevel(c, 0.7)
    oc = 422 * s
    o = lathe(f'Diamond{nm}', [(oc + 78, 0), (oc, 76), (oc - 78, 0)])
    bevel(o, 0.5)
    o.location = (0, 0, 0)

slit = lathe('Line', [(3.2, 495.5), (-3.2, 495.5)], caps=False)


def export(path, names):
    bpy.ops.object.select_all(action='DESELECT')
    for n in names:
        scene.objects[n].select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True,
                              export_apply=True, export_yup=True, export_materials='NONE',
                              export_normals=True, export_texcoords=False)


STRUCT = ['Structure', 'PedestalTop', 'PedestalBottom', 'DiamondTop', 'DiamondBottom', 'Line']
export(os.path.join(OUT, 'structure.glb'), STRUCT)

# figures: see blender/figures.py (npm run figures)

# ── CHECK RENDERS (orthographic, workbench) ─────────────────────
if '--shots' in sys.argv:
    w = bpy.data.worlds.new('w')
    w.color = (0.02, 0.02, 0.03)
    scene.world = w
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'SINGLE'
    scene.display.shading.single_color = (0.85, 0.85, 0.88)
    scene.display.shading.show_cavity = True
    scene.render.resolution_x = 1000
    scene.render.resolution_y = 1000
    cam = link(bpy.data.objects.new('cam', bpy.data.cameras.new('cam')))
    cam.data.type = 'ORTHO'
    cam.data.clip_end = 20000
    scene.camera = cam

    def shot(fname, show, loc, rot, scale):
        for ob in scene.objects:
            if ob.type == 'MESH':
                ob.hide_render = ob.name not in show
        cam.location = loc
        cam.rotation_euler = [math.radians(a) for a in rot]
        cam.data.ortho_scale = scale
        scene.render.filepath = os.path.join(SHOTS, fname)
        bpy.ops.render.render(write_still=True)

    shot('bl-front.png', STRUCT, (0, -3000, 0), (90, 0, 0), 1150)
    shot('bl-three-quarter.png', STRUCT, (2000, -2000, 700), (73, 0, 45), 1300)
print('VOID:LINE build ok')
