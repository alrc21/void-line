# What the enamel hides: chassis, turbine, drive, nacelle cores, gear, cockpit, guns. Same space as ship.py (metres, +y nose, z up).
from kit import *
from sdf import *
# colour (linear), roughness, metalness, glow group (0 none · 1 lamps · 2 amber · 3 red · 4 cockpit strips · 5 engine heat)
MATS = dict(gun=((.088, .091, .098), .48, .65, 0), dark=((.034, .035, .039), .62, .3, 0), black=((.018, .018, .020), .78, 0, 0), steel=((.34, .335, .32), .36, 1, 0), chrome=((.66, .65, .62), .16, 1, 0),
            iron=((.185, .180, .172), .44, .9, 0), brass=((.36, .23, .10), .40, 1, 0), slate=((.085, .120, .165), .52, .1, 0), white=((.56, .55, .51), .48, 0, 0), red=((.52, .055, .04), .50, 0, 0),
            burnt=((.17, .115, .085), .40, 1, 0), pad=((.030, .036, .044), .78, 0, 0), suit=((.020, .021, .024), .62, 0, 0), visor=((.010, .012, .014), .10, .4, 0),
            lamp=((.9, .92, .95), .4, 0, 1), amber=((.9, .5, .15), .4, 0, 2), redl=((.9, .12, .08), .4, 0, 3), strip=((.8, .92, .95), .4, 0, 4), heat=((.10, .085, .08), .55, .9, 5))
X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
TURB = (-.35, 1.98)                    # y, z of the turbine axis
DRV = (0, -4.62, 2.44); NRG = (1.82, -4.62, 1.82)
GEAR = {'F': ((0, 2.35, 1.02), (0, 3.53, .16)), 'R': ((.98, -1.72, 1.00), (1.16, -2.92, .16))}
SEAT = (0, 1.62, 2.02)
# pistons: part and point of the barrel's eye, part and point of the rod's eye, barrel radius
PIST = {'p1R': ('chassis', (.46, -.92, 2.64), 'coreR', (1.50, -1.96, 2.56), .062), 'p2R': ('chassis', (.50, -.78, 1.26), 'coreR', (1.44, -1.70, 1.30), .055),
        'p1L': ('chassis', (-.46, -.92, 2.64), 'coreL', (-1.50, -1.96, 2.56), .062), 'p2L': ('chassis', (-.50, -.78, 1.26), 'coreL', (-1.44, -1.70, 1.30), .055),
        'gF': ('chassis', (0, 1.98, 1.42), 'armF', (0, 3.02, .60), .050), 'gR': ('chassis', (.98, -1.30, 1.46), 'armR', (1.075, -2.36, .62), .050), 'gL': ('chassis', (-.98, -1.30, 1.46), 'armL', (-1.075, -2.36, .62), .050),
        'c1': ('cockpit', (1.10, .98, 2.86), 'frame', (1.26, 1.42, 3.18), .030), 'c2': ('cockpit', (-1.10, .98, 2.86), 'frame', (-1.26, 1.42, 3.18), .030)}


def add_sdf(k, part, mat, f, lo, hi, vox, tris):
    o = mesh('tmp', f, lo, hi, vox, tris); me = o.data; n = len(me.vertices)
    V = np.empty(n * 3); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3); F_ = np.empty(len(me.polygons) * 3, np.int32); me.polygons.foreach_get('vertices', F_)
    k.on(part); k.add(V, grad(f, V, .004), F_.reshape(-1, 3), mat); bpy.data.objects.remove(o); bpy.data.meshes.remove(me)


def build(FT, head, lower):
    k = Kit(MATS); rng = np.random.default_rng(7)
    def fr(f, d=0.0): m = f.mat().copy(); m[:3, 3] += m[:3, 2] * d; return m
    def both(fn, *names):                      # right as drawn, left mirrored
        for s, fl in (('R', False), ('L', True)): k.flip = fl; fn(s)
        k.flip = False
    # ── chassis: two hip plates, everything else hangs on them ─────────────────────────
    hip = [(.60, 1.18), (.60, 2.66), (.18, 2.74), (-1.15, 2.36), (-2.5, 2.22), (-4.02, 2.14), (-4.02, 1.86), (-2.5, 1.60), (-1.35, 1.12)]
    holes = [circle(.50, 28, TURB), circle(.13, 14, (-1.45, 1.92)), circle(.15, 14, (-1.92, 1.92)), circle(.13, 14, (-2.38, 1.92)), circle(.10, 12, (-2.86, 1.92)), circle(.09, 12, (-3.24, 1.94)), circle(.12, 12, (.36, 1.42))]
    def hips(s):
        k.on('chassis', 'gun').push(M4(np.array([[0, 0, 1.], [1, 0, 0], [0, 1, 0]]), (.34, 0, 0))).plate(hip, .055, .008, holes).pop()
        for y, z in [(.48, 2.56), (.48, 1.30), (-.98, 2.32), (-1.2, 1.24), (-2.6, 2.12), (-2.6, 1.70), (-3.9, 2.05)]: k.at((.395, y, z), X).bolt(.024, .016).pop()
        for (y, z) in [(-1.45, 1.92), (-1.92, 1.92), (-2.38, 1.92)]: k.at((.39, y, z), X).pipe(.165, .03, .02, 0, 20, .004, 'iron').pop()
        # turbine housing: a drum through the waist, its port standing proud of the plates
        k.at((.36, *TURB), X)
        k.lathe([(0, .42), (0, .60), (.10, .60), (.12, .56), (.40, .56), (.42, .63), (.50, .63), (.54, .58), (.60, .56), (.60, .465), (.52, .45), (.30, .43), (0, .42)], 56, .010, 'gun')
        k.push(M4(None, (0, 0, .16))).fins(.55, .605, 6, .036, .016, 48, 'iron').pop()
        k.push(M4(None, (0, 0, .50))).bolts(.605, 16, .013, 0, .1).pop().push(M4(None, (0, 0, .598))).pipe(.525, .022, .014, 0, 48, .004, 'chrome').pop()
        for i in range(5):                     # stator struts, off-centre like a camera iris
            a = i * 72 + 18; k.push(turn(2, a)).push(M4(None, (.30, .06, .40))).box(.30, .035, .05, .008, 'iron').pop().pop()
        k.can(.11, .10, .36, 24, .012, 'iron').can(.06, .05, .46, 18, .01, 'steel').push(M4(None, (0, 0, .46))).bolts(.085, 6, .010).pop()
        k.pop()
        # valve block and lines on the drum
        k.at((.82, TURB[0] + .33, TURB[1] + .56), (.3, .3, 1)).box(.12, .20, .10, .012, 'gun').push(M4(None, (0, 0, .05))).conn(.10, .08, .04, 2).pop().pop()
        k.at((.70, TURB[0] - .46, TURB[1] - .40), (0, -.7, -.7)).box(.16, .14, .12, .012, 'slate').push(M4(None, (0, 0, .06))).can(.035, .05, 0, 14, .006, 'brass').pop().pop()
        # accumulators under the saddle
        for y0, z0, x0 in ((-.10, 2.52, .60), (-.34, 2.66, .40)):
            k.at((x0, y0 - .62, z0 - .11), (0, 1, .17)).lathe([(0, 0), (0, .05), (.05, .085), (.50, .085), (.56, .04), (.62, .04), (.62, 0)], 24, .008, 'iron')
            for q in (.10, .42): k.push(M4(None, (0, 0, q))).pipe(.095, .012, .03, 0, 24, .003, 'steel').pop()
            k.pop()
        # belly: rails and a sump, seen between the cheeks and the keel
        k.at((.30, 2.0, 1.02), Y).push(M4(None, (0, 0, -1.5))).box(.10, .14, 3.2, .012, 'gun', (0, 0, 1.6)).pop().pop()
        k.tube([(.40, 3.7, .92), (.44, 2.6, .86), (.44, .9, .87), (.52, .2, .98), (.60, -.5, 1.18)], .034, 10, .12, mat='chrome')
        for y in (3.0, 1.9, .9): k.at((.44, y, .862), Y).clamp(.034).pop()
        k.tube([(.22, 3.4, .90), (.20, 1.8, .84), (.30, .3, .90), (.42, -.6, 1.12), (.40, -1.2, 1.3)], .026, 8, .1, .028, 'black')
        # saddle bracket + piston lugs
        k.at((.46, -.92, 2.545), (0, 0, 1)).lug(.055, .045, .125, 'iron').pop(); k.at((.44, -.92, 2.50)).box(.20, .26, .09, .014, 'gun').pop()
        k.at((.50, -.78, 1.165), (0, 0, 1)).lug(.05, .04, .125, 'iron').pop(); k.at((.44, -.78, 1.12)).box(.24, .26, .10, .014, 'gun').pop()
        # outriggers: front yoke and rear link carry the nacelle
        k.on('out' + s)
        ob = [(.03, -.13), (.03, .13), (.36, .15), (.80, .13), (1.36, .20), (1.46, .20), (1.46, -.20), (1.36, -.20), (.80, -.11), (.36, -.14)]
        for y, z, w in ((-2.05, 2.02, .16), (-3.55, 1.94, .11)):
            k.push(M4(np.array([[1., 0, 0], [0, 0, 1], [0, 1, 0]]), (0, y - w / 2, z))).plate(ob, w, .012, [circle(.065, 14, (.58, 0)), circle(.055, 14, (.80, 0)), circle(.05, 14, (1.0, 0))], 'gun').pop()
            k.at((1.36, y, z), Z).push(M4(None, (0, 0, -.24))).can(.055, .48, 0, 18, .01, 'steel').pop().pop()
        k.on('chassis')
        k.tube([(.38, -1.62, 2.18), (.80, -1.74, 2.30), (1.20, -2.05, 2.24), (1.45, -2.3, 2.1)], .040, 9, .08, .034, 'black')
        k.tube([(.38, -2.9, 2.10), (.75, -2.85, 2.24), (1.15, -2.95, 2.18), (1.45, -3.0, 2.0)], .030, 8, .08, .028, 'black')
        k.tube([(.38, -2.6, 1.75), (.85, -2.65, 1.62), (1.3, -2.6, 1.66)], .018, 6, .1, mat='brass'); k.tube([(.38, -2.7, 1.72), (.85, -2.78, 1.58), (1.3, -2.74, 1.62)], .014, 6, .1, mat='red')
        # gear hinges and their brackets
        h = GEAR['R'][0]; k.at((h[0], h[1], h[2] - .09)).lug(.075, .075, .12, 'iron').pop(); k.at((.70, h[1] + .1, h[2] + .12)).box(.62, .34, .14, .016, 'gun').pop()
        k.at((.98, -1.30, 1.42)).box(.16, .16, .08, .012, 'gun').pop(); k.at((.72, -1.30, 1.40)).box(.62, .10, .10, .012, 'gun').pop(); k.at((.98, -1.30, 1.39)).lug(.045, .038, .10, 'iron').pop()
        # drive lines from the turbine to the main drive
        k.tube([(.30, -.75, 2.30), (.46, -1.4, 2.42), (.50, -2.2, 2.52), (.42, -2.75, 2.58)], .046, 10, .08, .036, 'black')
        k.tube([(.24, -1.3, 2.30), (.36, -1.9, 2.36), (.52, -2.6, 2.30), (.56, -3.3, 2.32), (.50, -3.8, 2.4)], .020, 7, .1, mat='chrome')
        # hoses from the back of the skull into the hips
        k.tube([(.62, .54, 3.10), (.66, .22, 3.02), (.60, -.02, 2.72), (.44, -.10, 2.45)], .048, 10, .06, .036, 'black')
        k.tube([(.84, .54, 2.72), (.92, .20, 2.66), (.86, .02, 2.45), (.74, .0, 2.30)], .036, 9, .06, .030, 'black')
        k.tube([(.96, .55, 2.30), (.98, .30, 2.18), (.90, .16, 1.80), (.72, .20, 1.40), (.50, .30, 1.2)], .040, 9, .06, .032, 'black')
        k.tube([(.70, .54, 2.42), (.74, .30, 2.36), (.70, .12, 2.20)], .014, 6, .06, mat='red'); k.tube([(.74, .54, 2.38), (.80, .28, 2.30), (.78, .10, 2.12)], .014, 6, .06, mat='brass')
        # boxes along the hips, no two alike
        for y, z, a, b, c, m in ((.30, 2.14, .14, .30, .24, 'gun'), (.30, 1.72, .18, .24, .20, 'slate'), (-1.02, 1.55, .14, .22, .22, 'gun'), (-1.25, 2.12, .12, .26, .12, 'iron'), (-3.0, 2.30, .20, .34, .14, 'gun'), (-3.45, 1.72, .14, .30, .12, 'slate')):
            k.at((.40 + a / 2, y, z)).box(a, b, c, .012, m); k.push(M4(basis(X), (a / 2, 0, 0))).box(c * .6, b * .6, .02, .006, 'dark'); k.push(M4(None, (c * .15, b * .15, .01))).can(.014, .015, 0, 10, .003, 'steel').pop().pop().pop()
    both(hips)
    k.on('chassis')
    # cross members between the plates
    for y, z, sy, sz in ((.40, 2.45, .30, .24), (-.95, 2.20, .26, .20), (-1.6, 1.62, .5, .16), (-2.3, 2.12, .6, .14), (-3.7, 1.98, .5, .22), (.3, 1.3, .5, .2)): k.at((0, y, z)).box(.66, sy, sz, .014, 'gun').pop()
    for i in range(6): k.at((0, -1.55 - i * .15, 2.20)).box(.44, .05, .05, .008, 'iron').pop()
    # a sensor pack under the turbine
    k.at((0, -.25, 1.18)).box(.52, .62, .20, .02, 'slate'); k.push(M4(None, (.1, .1, -.10))).push(turn(0, 180)).can(.09, .05, 0, 24, .01, 'iron').can(.06, .02, .05, 20, .005, 'visor').pop().pop(); k.pop()
    # belly pan, front gear bay and hinge
    k.at((0, 2.2, .98)).box(.50, 3.6, .06, .012, 'dark').pop()
    for y in (.7, 1.25, 3.55): k.at((0, y, .93)).box(.46, .22, .07, .012, 'gun').pop()
    k.at((.10, 1.25, .90), (0, 0, -1)).conn(.12, .08, .03, 3).pop()
    h = GEAR['F'][0]; k.at((0, h[1], h[2] - .09)).lug(.075, .085, .12, 'iron').pop(); k.at((0, 1.98, 1.35)).lug(.045, .038, .10, 'iron').pop()
    # the back of the skull: a bulkhead you see from the chase camera, under the hood's arch
    add_sdf(k, 'chassis', 'dark', lambda p: I(I(head(p) + .13, np.abs(p[1] - .60) - .035, .012), 1.10 - p[2], .01), (-1.6, .5, 1.0), (1.6, .72, 4.4), .02, 1400)
    k.at((0, .555, 2.72), (0, -1, 0), (0, 0, 1))      # local: x up, y → world +x… z out of the wall
    for i in range(-4, 5):
        L = 1.12 * math.sqrt(1 - (i * .235 / 1.24) ** 2); k.push(M4(None, (.22 + L / 2, i * .235, .012))).box(L, .035, .045, .010, 'gun').pop()
    k.push(M4(None, (.62, 0, .03))).box(.09, 1.96, .06, .014, 'iron').pop().push(M4(None, (.18, 0, .03))).box(.08, 2.2, .06, .014, 'iron').pop()
    for sy, r in ((-.52, .27), (.50, .22)):
        k.push(M4(None, (1.02 if sy < 0 else 1.0, sy, .05))).lathe([(0, r - .05), (0, r + .03), (.05, r + .03), (.07, r), (.07, r - .045), (.02, r - .05)], 36, .006, 'gun')
        for j in range(5): k.push(M4(None, (0, (j - 2) * r * .36, .045))).box(2 * math.sqrt(max(r * r - ((j - 2) * r * .36) ** 2, .001)) * .84, .018, .03, .004, 'iron').pop()
        k.can(r * .26, .05, .03, 18, .008, 'steel').push(M4(None, (0, 0, .05))).bolts(r + .013, 8, .009).pop().pop()
    k.push(M4(None, (1.30, .02, .05))).box(.10, .62, .07, .014, 'gun').push(M4(None, (0, 0, .036))).box(.030, .50, .012, .004, 'redl').pop().pop()      # one red bar: its tail light
    for i in range(4): k.push(M4(None, (.44, -.86 + i * .15 + (.9 if i > 1 else 0), .05))).conn(.09, .11, .04, 3).pop()
    k.pop()
    # its other face, behind the seat: stringers, padding, two bottles
    k.at((0, .640, 2.55), (0, 1, 0), (0, 0, 1))
    for z in (-1.02, -.34, .34, 1.0): k.push(M4(None, (z, 0, .02))).box(.055, 2 * math.sqrt(1.24 ** 2 - (z - .05) ** 2) - .10, .06, .012, 'gun').pop()
    for y in (-.62, .62): k.push(M4(None, (0, y, .022))).box(1.9, .05, .05, .010, 'gun').pop()
    for i, (z, y, w) in enumerate([(-.68, -.31, .52), (-.68, .31, .52), (0, -.88, .40), (0, .88, .40), (0, 0, 1.12), (.67, -.31, .52), (.67, .31, .52)]): k.push(M4(None, (z, y, .03))).box(.56, w, .055, .024, 'pad').pop()
    for y in (-.95, .93): k.push(M4(None, (-.92, y * .72, .11))).push(M4(np.array([[0, 0, 1.], [0, 1, 0], [-1, 0, 0]]), (-.05, 0, 0))).can(.075, .46, 0, 16, .03, 'iron').pop().pop()
    k.pop()
    # ── main drive: a stepped barrel under the cowling, its throat glowing ─────────────
    k.on('chassis').at((0, -2.50, DRV[2]), (0, -1, 0))
    k.lathe([(0, 0), (0, .24), (.08, .34), (.42, .34), (.46, .44), (.62, .44), (.66, .40), (1.10, .40), (1.14, .50), (1.34, .50), (1.38, .53), (1.74, .55), (1.86, .56), (1.88, .50), (1.60, .40), (1.42, .24), (1.36, 0)], 56, .010, 'iron')
    k.push(M4(None, (0, 0, .70))).fins(.39, .455, 10, .036, .016, 48, 'gun').pop()
    k.push(M4(None, (0, 0, .46))).bolts(.41, 14, .014, .16).pop()
    k.push(M4(None, (0, 0, 1.44))).fins(.52, .56, 5, .05, .024, 56, 'burnt').pop()
    k.lathe([(1.40, 0), (1.405, .22), (1.62, .39), (1.86, .488)], 40, 0, 'heat')
    for i in range(12): k.push(turn(2, i * 30)).push(M4(None, (.44, 0, 1.70))).box(.10, .016, .24, .004, 'burnt').pop().pop()
    for i in range(3): k.push(turn(2, 90 + i * 120)).push(M4(None, (.60, 0, 1.52))).box(.07, .12, .62, .014, 'gun').push(M4(None, (.036, 0, 0))).box(.012, .05, .50, .003, 'chrome').pop().pop().pop()
    k.pop()
    def ring(part, c, R, n, teeth, L_=.58):            # a drive ring: slides out and spins under boost
        k.on(part).at(c, (0, -1, 0)); w = R * .30
        k.lathe([(0, R - w * .52), (-.02, R - w * .1), (0, R), (w * .30, R + .012), (w * .36, R - .02), (w * .64, R - .02), (w * .70, R + .012), (w, R), (w + .02, R - w * .1), (w, R - w * .52), (w * .5, R - w * .62), (0, R - w * .52)], 72 if R > .5 else 56, .006, 'steel')
        for i in range(n): k.push(turn(2, i * 360 / n)).push(M4(None, (R - .006, 0, w * .5))).box(.030, 2 * math.pi * R / n * .52, w * .26, .004, 'iron' if i % (n // 3) else 'brass').pop().pop()
        for i in range(teeth): k.push(turn(2, i * 360 / teeth)).push(M4(None, (R - w * .74, 0, w * .55))).push(turn(0, 24)).box(w * .36, .010, w * .55, .003, 'burnt').pop().pop().pop()
        k.torus(R - w * .56, .012, 56, 6, 'heat'); k.pop()
        k.on('slide' + part[-1]).at(c, (0, -1, 0)).pipe(R - w * .05, w * .30, .035, -.055, 40, .005, 'gun')     # what it rides on: a collar and three rods that slide out of the housing
        for i in range(3):
            k.push(turn(2, 90 + i * 120)).push(M4(None, (R - w * .30, 0, -L_))).can(.019, L_ - .03, 0, 10, .003, 'chrome').push(M4(None, (0, 0, L_ - .12))).can(.034, .07, 0, 12, .005, 'iron').pop().pop().pop()
        k.pop()
    ring('ringM', DRV, .66, 36, 30); ring('ringR', NRG, .45, 27, 21, .72); k.flip = True; ring('ringL', NRG, .45, 27, 21, .72); k.flip = False
    # ── nacelle cores ──────────────────────────────────────────────────────────────────
    def core(s):
        k.on('core' + s).at((NRG[0], -1.05, NRG[2]), (0, -1, 0))
        k.lathe([(.10, 0), (.10, .10), (.20, .17), (.42, .24), (.55, .33), (.58, .46), (.94, .46), (.98, .40), (1.9, .40), (1.94, .45), (2.2, .45), (2.24, .40), (2.9, .40), (2.94, .44), (3.3, .425), (3.42, .40), (3.44, .36), (3.2, .29), (3.05, .18), (3.0, 0)], 48, .010, 'gun')
        k.push(M4(None, (0, 0, .62))).fins(.45, .475, 7, .042, .02, 48, 'iron').pop()
        for z, m in ((1.10, 'iron'), (1.34, 'slate'), (2.42, 'iron'), (2.70, 'iron')): k.push(M4(None, (0, 0, z))).pipe(.425, .03, .07, 0, 40, .008, m).pop()
        k.lathe([(3.0, 0), (3.005, .16), (3.2, .282), (3.42, .352)], 32, 0, 'heat')
        for i in range(8): k.push(turn(2, i * 45)).push(M4(None, (.30, 0, 3.28))).box(.08, .012, .18, .003, 'burnt').pop().pop()
        for i in range(10): k.push(turn(2, i * 36 + 8)).push(M4(None, (.43, 0, 1.62))).box(.05, .07, .42, .010, 'gun' if i % 3 else 'slate').pop().pop()
        k.tube([(.22, .24, .55), (.38, .36, 1.0), (.36, .34, 1.8), (.30, .36, 2.6), (.26, .30, 3.0)], .022, 8, .1, .024, 'black'); k.tube([(.24, .18, .55), (.44, .28, 1.2), (.40, .26, 2.0), (.38, .26, 2.9)], .013, 6, .12, mat='red')
        k.pop()
        # the yokes the outriggers hold, piston lugs
        for y, z in ((-2.05, 2.02), (-3.55, 1.94)):
            for q in (.23, -.23): k.at((1.42, y, z + q)).box(.26, .20, .05, .012, 'iron').pop()
        k.at((1.50, -1.96, 2.465)).lug(.055, .045, .125, 'iron').pop(); k.at((1.56, -1.96, 2.40)).box(.26, .22, .14, .016, 'gun').pop()
        k.at((1.44, -1.70, 1.205)).lug(.05, .04, .125, 'iron').pop(); k.at((1.52, -1.70, 1.22)).box(.12, .20, .30, .016, 'gun').pop()
    both(core)
    # ── turbine rotor: spins about x, both faces ───────────────────────────────────────
    k.on('turbine')
    for s in (1, -1):
        k.at((s * .60, *TURB), (s, 0, 0)).lathe([(0, 0), (0, .15), (.05, .13), (.10, .07), (.10, 0)], 24, .008, 'steel')
        bl = [(.12, -.035), (.12, .035), (.41, .075), (.42, -.055)]
        for i in range(13): k.push(turn(2, i * 360 / 13)).push(turn(0, 38)).push(M4(None, (0, 0, -.01))).plate(bl, .012, .004, mat='iron' if i else 'red').pop().pop().pop()
        k.pop()
    k.at((-.62, *TURB), X).can(.10, 1.24, 0, 18, .01, 'gun').pop()
    # ── gear: trailing arms on a hinge, a foot that stays level ────────────────────────
    def arm(part, foot, H, A):
        H, A = np.array(H), np.array(A); d = A - H; L = np.linalg.norm(d); w = .23 if part == 'armF' else .20
        k.on(part, 'iron').at(H, d, (1, 0, 0))   # local: x across, z along the arm
        prof = [(-.13, -.10), (.0, -.17), (L * .45, -.145), (L - .10, -.085), (L + .06, -.05), (L + .06, .05), (L - .1, .085), (L * .5, .155), (.05, .16), (-.13, .10)]
        for q in (-1, 1): k.push(M4(np.array([[0, 0, 1.], [0, 1, 0], [-1, 0, 0]]), (q * w / 2 - .014, 0, 0))).plate([(-z, y) for z, y in prof], .034, .007, [circle(.05, 12, (-L * .22, 0)), circle(.045, 12, (-L * .36, .005)), circle(.055, 12, (0, 0))], 'gun').pop()
        k.push(M4(None, (0, 0, L * .30))).box(w * .8, .20, L * .52, .018, 'slate').pop()
        k.push(M4(None, (0, 0, L * .62))).can(.078, L * .20, 0, 20, .010, 'gun').can(.054, L * .20, L * .18, 18, .004, 'chrome').pop()
        k.push(M4(basis(X), (-w / 2 - .03, 0, 0))).can(.062, w + .06, 0, 20, .008, 'steel').pop(); k.push(M4(basis(X), (-w / 2 - .03, 0, L))).can(.042, w + .06, 0, 18, .006, 'steel').pop()
        k.tube([(w * .35, .13, .1), (w * .4, .15, L * .4), (w * .3, .10, L * .8), (w * .2, .05, L * .97)], .014, 6, .08, mat='black'); k.pop()
        W, LL = (.60, .80) if part == 'armF' else (.50, .92)
        k.on(foot, 'gun').at((A[0], A[1], 0))
        k.push(M4(np.array([[0, 0, 1.], [1, 0, 0], [0, 1, 0]]), (-W / 2, 0, 0))).plate([(-LL / 2 - .06, .075), (-LL / 2, .012), (-LL / 2 + .05, 0), (LL / 2 - .05, 0), (LL / 2, .012), (LL / 2 + .06, .075), (LL / 2 + .03, .092), (LL / 2 - .06, .058), (-LL / 2 + .06, .058), (-LL / 2 - .03, .092)], W, .008, mat='iron').pop()
        for q in (-1, 1): k.push(M4(np.array([[0, 0, 1.], [1, 0, 0], [0, 1, 0]]), (q * (w / 2 + .034) - .012, 0, 0))).plate([(-.20, .05), (.20, .05), (.07, .19), (-.07, .19)], .024, .005, [circle(.04, 12, (0, A[2]))], 'gun').pop()
        for x in (-W * .34, W * .34): k.at((x, 0, .062)).box(.035, LL * .86, .03, .008, 'gun').pop()
        for x in (-W * .42, W * .42):
            for y in (-LL * .36, LL * .36): k.at((x, y, .058)).bolt(.014, .010).pop()
        k.at((0, 0, .062)).box(W * .9, .05, .028, .006, 'red' if part == 'armR' else 'gun').pop(); k.pop()
    arm('armF', 'footF', *GEAR['F']); k.flip = False; arm('armR', 'footR', *GEAR['R']); k.flip = True; arm('armL', 'footL', *GEAR['R']); k.flip = False
    # ── hydraulics: a barrel that looks at its rod, a rod that looks at its barrel ─────
    for n, (pa, a, pb, b, r) in PIST.items():
        a, b = np.array(a), np.array(b); L = np.linalg.norm(b - a)
        k.on(n + 'a').at(a, b - a, X); k.rod_eye(r * 1.0, 'iron').lathe([(.03, 0), (.03, r * .75), (.09, r), (L * .56, r), (L * .575, r * 1.18), (L * .60, r * 1.18), (L * .60, r * .5)], 24, .005, 'gun')
        k.push(M4(None, (0, 0, L * .12))).pipe(r * 1.08, .01, .02, 0, 24, .003, 'steel').pop().push(M4(None, (r * 1.15, 0, L * .33))).push(turn(1, 0)).can(r * .22, L * .34, -L * .17, 10, .003, 'chrome').pop().pop()
        k.push(M4(None, (0, 0, L * .52))).pipe(r * 1.05, .01, .03, 0, 24, .003, 'red' if n == 'p1R' else 'steel').pop().pop()
        k.on(n + 'b').at(b, a - b, X).rod_eye(r * .85, 'steel').can(r * .50, L * .74, .03, 18, .003, 'chrome').can(r * .72, .05, .03, 18, .004, 'iron').pop()
    # ── guns: two needles under the chin ───────────────────────────────────────────────
    def gun(s):
        k.on('gun' + s).at((.31, 2.55, .775), Y)
        k.box(.13, .11, .62, .014, 'gun', (0, 0, .30)).push(M4(None, (0, 0, .34))).box(.10, .13, .30, .01, 'slate').pop()
        k.lathe([(.60, 0), (.60, .046), (1.02, .046), (1.06, .034), (1.62, .030), (1.64, .040), (1.70, .040), (1.72, .026), (3.02, .020), (3.03, .032), (3.17, .032), (3.18, .022), (3.18, .012), (3.10, .010)], 20, .003, 'iron')
        k.push(M4(None, (0, 0, .66))).fins(.044, .062, 9, .036, .014, 18, 'gun').pop().tube([(0, -.052, .62), (0, -.050, 1.1), (0, -.042, 1.66)], .010, 6, .3, mat='chrome')
        for i in range(3): k.push(turn(2, i * 120)).push(M4(None, (.031, 0, 3.10))).box(.012, .010, .09, .002, 'heat').pop().pop()
        k.pop()
    both(gun)
    # ── instrument mast: port side only, and bent ──────────────────────────────────────
    k.on('mast').at((-.60, -2.28, 3.86), (-.16, -.22, 1), Y)
    k.flange(.075, .02, 6, b=.009, seg=24, mat='gun').can(.034, .20, .02, 16, .006, 'gun').can(.017, .92, .20, 12, .003, 'steel').can(.026, .06, .62, 12, .004, 'brass')
    k.push(M4(basis((0.05, .02, 1)), (0, 0, 1.10))).can(.009, .82, 0, 8, .002, 'steel').push(M4(None, (0, 0, .82))).can(.018, .05, 0, 10, .004, 'redl').pop().pop()
    k.push(M4(basis(X), (-.17, 0, .66))).can(.008, .30, 0, 8, .002, 'steel').pop().push(M4(basis(X), (-.09, 0, .86))).can(.007, .22, 0, 8, .002, 'steel').pop()
    k.push(M4(None, (.13, 0, .62))).lathe([(0, 0), (0, .03), (.10, .042), (.13, .02), (.13, 0)], 14, .004, 'white').pop().push(M4(basis(Y), (-.17, 0, .66))).pipe(.055, .008, .012, 0, 20, .002, 'gun').pop()
    k.tube([(0, .03, .05), (.02, .05, .35), (.0, .02, .62)], .007, 6, .1, mat='black'); k.pop()
    # ── set into the enamel: lamps, lenses, grips (they ride on the shell part) ─────────
    for s, fl in ((1, False), (-1, True)):
        k.flip = fl; S = 'L' if fl else 'R'
        for n in ('lampA', 'lampB'): k.on('chin').push(fr(FT[n], -.078)).box(.64, .062, .012, .003, 'dark').box(.58, .022 if n == 'lampB' else .030, .018, .004, 'lamp', (0, 0, .012)).pop()
        k.on('cheek' + S).push(fr(FT['grip'], -.045)).box(.24, .05, .014, .005, 'dark').tube([(-.115, 0, 0), (-.10, 0, .036), (.10, 0, .036), (.115, 0, 0)], .011, 8, mat='steel', smooth=False).pop()
        k.push(fr(FT['foot'], -.040)).box(.42, .05, .016, .004, 'dark'); [k.push(M4(None, (-.17 + i * .085, 0, .010))).box(.03, .045, .012, .003, 'iron').pop() for i in range(5)]; k.pop()
        k.on('nacO' + S).push(fr(FT['ngrip'], -.042)).box(.24, .05, .014, .005, 'dark').tube([(-.115, 0, 0), (-.10, 0, .036), (.10, 0, .036), (.115, 0, 0)], .011, 8, mat='steel', smooth=False).pop()
        k.on('nacF' + S).push(fr(FT['intake'], -.12)).box(.47, .13, .02, .005, 'dark'); [k.push(M4(None, (-.19 + i * .063, 0, .04))).push(turn(1, 28)).box(.012, .125, .09, .003, 'gun').pop().pop() for i in range(7)]; k.push(M4(None, (0, -.05, .05))).box(.34, .012, .02, .003, 'amber').pop().pop()
    k.flip = False
    k.on('chin').push(fr(FT['nose'], -.10)).box(.66, .26, .02, .006, 'dark'); sgn = 1
    k.push(M4(None, (.02, -.01, .0))).pipe(.115, .025, .07, 0, 32, .006, 'gun').can(.088, .03, .0, 28, .006, 'lamp').push(M4(None, (0, 0, .07))).bolts(.102, 6, .007).pop().pop()
    for x in (-.21, .23): k.push(M4(None, (x, .02, 0))).pipe(.052, .014, .06, 0, 20, .005, 'iron').can(.038, .04, .0, 18, .008, 'visor').pop()
    k.push(M4(None, (-.12, -.09, .02))).box(.05, .03, .03, .005, 'redl').pop().pop()
    k.on('cowlR').push(fr(FT['port'], -.10)).can(.17, .02, 0, 28, .004, 'dark').push(M4(None, (0, -.045, .02))).pipe(.095, .02, .055, 0, 28, .005, 'steel').can(.072, .045, 0, 24, .012, 'visor').pop().push(M4(None, (0, .09, .02))).bolt(.020).pop().pop()
    k.on('cowlL').flip = True
    k.push(fr(FT['port'], -.05)).box(.56, .17, .012, .005, 'dark').push(M4(None, (-.17, 0, .008))).conn(.13, .10, .026, 4).pop().push(M4(None, (.02, .0, .008))).pipe(.055, .010, .03, 0, 22, .004, 'steel').can(.044, .018, 0, 20, .004, 'white').pop()
    for i in range(3): k.push(M4(None, (.14 + i * .045, .035, .008))).can(.012, .022, 0, 10, .003, 'steel').pop()
    k.push(M4(None, (.185, -.035, .010))).box(.10, .022, .014, .003, 'amber').pop().pop(); k.flip = False
    # ── cockpit ────────────────────────────────────────────────────────────────────────
    k.on('cockpit')
    k.push(M4(None, (0, 0, 1.24))).plate([(-1.05, .70), (1.05, .70), (1.24, 1.8), (1.12, 3.1), (.70, 4.25), (-.70, 4.25), (-1.12, 3.1), (-1.24, 1.8)], .06, .012, mat='dark').pop()
    for y in np.arange(1.1, 4.1, .16): k.at((0, y, 1.306)).box(1.0 if y < 3.2 else .8, .05, .016, .004, 'iron').pop()
    # and its underside, that only a wreck shows
    for y, w in ((1.0, 2.0), (1.5, 2.2), (2.0, 2.3), (2.5, 2.2), (3.0, 2.1), (3.5, 1.7), (4.0, 1.35)): k.at((0, y, 1.175)).box(w, .06, .09, .012, 'gun').pop()
    for x in (-.52, .52): k.at((x, 2.4, 1.16)).box(.07, 3.2, .07, .012, 'iron').pop()
    k.at((.12, 1.75, 1.13)).box(.46, .34, .13, .02, 'slate').pop(); k.at((-.22, 2.75, 1.13)).box(.34, .38, .12, .02, 'iron').pop()
    k.tube([(-.35, 1.1, 1.13), (-.30, 1.9, 1.10), (-.22, 2.6, 1.10)], .028, 7, .1, .022, 'black'); k.tube([(.14, 1.95, 1.11), (.22, 2.8, 1.11), (.10, 3.9, 1.14)], .018, 6, .1, mat='brass')
    def side(s):
        con = [(.70, 1.28), (1.18, 1.28), (1.34, 1.92), (1.24, 2.06), (.74, 1.70)]
        k.push(M4(np.array([[1., 0, 0], [0, 0, 1], [0, 1, 0]]), (0, 1.0, 0))).plate(con, 1.95, .018, mat='gun').pop()
        k.at((.70, 2.0, 1.36), (-1, 0, 0)).box(.03, 1.8, .018, .004, 'strip').pop()          # a strip of cold light at the floor
        sl = basis((-.36, 0, .50), Y)                                                          # the sloping top of the console
        for i, (y, w, m) in enumerate(((1.22, .20, 'dark'), (1.50, .26, 'slate'), (1.86, .30, 'dark'), (2.24, .28, 'dark'), (2.58, .24, 'slate'), (2.84, .16, 'dark'))):
            k.push(M4(sl, (.99, y, 1.885))).box(w, .42, .03, .008, m)
            for u in np.arange(-w / 2 + .035, w / 2 - .02, .042):
                for v in (-.15, -.08, .02, .10, .16):
                    r = rng.random()
                    if r < .42: k.push(M4(None, (u, v, .018))).box(.020, .020, .018, .003, 'steel' if r < .1 else 'iron').pop()
                    elif r < .50: k.push(M4(None, (u, v, .018))).box(.018, .012, .010, .002, 'amber' if r < .465 else 'redl' if r < .48 else 'strip').pop()
                    elif r < .56: k.push(M4(None, (u, v, .018))).can(.006, .045, 0, 6, .001, 'chrome').pop()
            k.pop()
        # a small screen on a stalk, rails along the sill, hoses under the glass
        k.at((.98, 2.95, 2.02), (-.5, -.8, .35), X).box(.26, .17, .025, .008, 'gun').box(.22, .13, .006, .002, 'strip' if s == 'R' else 'amber', (0, 0, .014)).pop(); k.tube([(1.0, 3.02, 1.8), (1.0, 3.04, 1.92), (.99, 2.98, 2.0)], .014, 7, mat='iron')
        k.tube([(1.26, .85, 2.10), (1.36, 1.6, 2.12), (1.32, 2.4, 2.04), (1.18, 3.1, 1.86), (.90, 3.8, 1.62)], .020, 7, .15, mat='iron'); k.tube([(1.22, .85, 2.02), (1.32, 1.6, 2.04), (1.28, 2.4, 1.96), (1.14, 3.1, 1.78), (.85, 3.8, 1.55)], .024, 8, .1, .026, 'black')
        # control arm: shoulder on the console, two links, a yoke in the hand
        a, b, c = (.72, 2.72, 1.82), (.60, 2.92, 2.16), (.34, 2.34, 2.34)
        k.at(a, Z).can(.075, .06, -.03, 20, .008, 'gun').pop(); k.tube([a, b], .036, 10, mat='iron', smooth=False); k.at(b, X).can(.055, .12, -.06, 18, .008, 'gun').can(.03, .15, -.075, 14, .004, 'brass').pop(); k.tube([b, c], .028, 10, mat='gun', smooth=False); k.tube([(b[0], b[1] + .02, b[2] + .06), (.46, 2.6, 2.36), (c[0], c[1] + .06, c[2] + .05)], .008, 6, .05, mat='red')
        k.at(c, (-.1, .25, 1)).can(.026, .16, -.02, 14, .006, 'black').can(.034, .03, .13, 14, .006, 'iron').can(.010, .012, .16, 8, .002, 'redl').pop(); k.at(c, Z).can(.045, .05, -.05, 16, .006, 'gun').pop()
        # pedals
        k.at((.17, 2.98, 1.42), (0, -.8, .6), X).box(.14, .24, .025, .008, 'iron').pop(); k.tube([(.17, 3.02, 1.44), (.17, 3.2, 1.34)], .016, 7, mat='steel', smooth=False)
    both(side)
    # the dash: a low binnacle in front, three panes of figures
    k.at((0, 3.36, 1.50)).box(.92, .34, .40, .03, 'gun').pop(); k.at((0, 3.55, 1.40)).box(1.2, .5, .22, .03, 'dark').pop()
    for x, a in ((-.33, -.35), (0, 0), (.33, .35)):
        k.at((x, 3.24 - abs(x) * .18, 1.80), (-a, -1, .55), X).box(.30, .20, .03, .008, 'gun').box(.26, .155, .008, .002, 'strip', (0, 0, .016))
        for j in range(4): k.push(M4(None, (0, -.052 + j * .034, .022))).box(.20 - .04 * ((j * 7) % 3), .008, .003, .001, 'dark').pop()
        k.pop()
    for x in (-.52, .52): k.at((x, 3.9, 1.42), (0, -.2, 1)).lathe([(0, 0), (0, .05), (.20, .04), (.24, .02), (.24, 0)], 16, .005, 'iron').box(.018, .014, .14, .003, 'strip', (0, -.043, .11)).pop()
    k.tube([(-.4, 3.5, 1.62), (-.2, 3.78, 1.60), (.25, 3.8, 1.55), (.5, 3.5, 1.55)], .020, 7, .06, .022, 'black')
    # overhead: a sighting ring on an arm
    k.tube([(-.42, .74, 3.62), (-.44, 1.2, 3.72), (-.34, 1.7, 3.58), (-.24, 1.95, 3.42)], .024, 9, .06, mat='iron'); k.at((-.12, 2.02, 3.34), (0, 1, .1)).pipe(.13, .018, .04, 0, 32, .005, 'steel').box(.004, .22, .004, .001, 'redl', (0, 0, .02)).pop(); k.at((-.42, .74, 3.62), Y).can(.07, .05, -.02, 18, .008, 'gun').pop()
    # the wall behind the seat
    k.at((0, .66, 2.4), Y, (0, 0, 1))
    for i in (-3, -2, 2, 3): k.push(M4(None, (.1, i * .26, .04))).box(1.7 - abs(i) * .25, .06, .08, .014, 'gun').pop()
    for q, w, m in ((-.55, .8, 'gun'), (.72, .7, 'slate'), (1.12, .5, 'gun')): k.push(M4(None, (q, .0, .07))).box(.24, w, .12, .02, m).pop()
    for i in range(5): k.push(M4(None, (.95 - i * .05, -.52 + i * .03, .10))).box(.022, .20, .02, .004, 'amber' if i == 1 else 'iron').pop()
    k.pop()
    for x in (-.62, .60, .72): k.tube([(x, .72, 3.30), (x * 1.06, .98, 3.0), (x * .9, 1.0, 2.5), (x * .8, .9, 2.0), (x * .8, .8, 1.5)], .034, 8, .07, .032, 'black')
    # ── seat ───────────────────────────────────────────────────────────────────────────
    def seat(p):
        q = rot_x(p, rad(-16), SEAT); x = ab_(q[0])
        pan = box((x, q[1], q[2]), (0, 1.92, 2.00), (.27, .34, .075), .06); bol = box((x, q[1], q[2]), (.27, 1.90, 2.05), (.055, .34, .10), .05)
        r = rot_x(p, rad(-24), SEAT); bk = box((x, r[1], r[2]), (0, 1.52, 2.55), (.27, .085, .52), .07); bw = box((x, r[1], r[2]), (.27, 1.58, 2.58), (.06, .11, .42), .05)
        hd = box((x, r[1], r[2]), (0, 1.55, 3.26), (.16, .08, .13), .06)
        d = U(U(U(pan, bol, .02), U(bk, bw, .02), .03), hd, .01)
        for z in (2.30, 2.48, 2.66): d = D(d, np.maximum(np.abs(r[2] - z) - .008, 1.585 - r[1]), .006)
        return d
    add_sdf(k, 'seat', 'pad', seat, (-.45, .9, 1.7), (.45, 2.5, 3.6), .012, 3600)
    k.on('seat', 'iron').at((0, 1.78, 1.62)).box(.34, .46, .56, .03, 'gun').pop(); k.tube([(-.24, 1.20, 1.5), (-.24, 1.12, 2.4), (-.18, .98, 3.05)], .024, 8, .2, mat='steel'); k.tube([(.24, 1.20, 1.5), (.24, 1.12, 2.4), (.18, .98, 3.05)], .024, 8, .2, mat='steel')
    # ── the pilot: dark, seated, hands on the yokes ────────────────────────────────────
    def pilot(p):
        x = ab_(p[0]); q = (x, p[1], p[2])
        d = smin(capsule(q, (0, 1.62, 2.24), (0, 1.36, 2.62), .165, .20), capsule(q, (.05, 1.36, 2.66), (.19, 1.36, 2.80), .13, .095), .08)
        d = smin(d, capsule(q, (.10, 1.72, 2.20), (.155, 2.26, 2.30), .105, .085), .06); d = smin(d, capsule(q, (.155, 2.26, 2.30), (.16, 2.62, 1.80), .080, .058), .03); d = smin(d, capsule(q, (.16, 2.62, 1.72), (.165, 2.88, 1.60), .058, .045), .03)
        d = smin(d, capsule(q, (.24, 1.38, 2.80), (.37, 1.62, 2.50), .072, .056), .05); d = smin(d, capsule(q, (.37, 1.62, 2.50), (.34, 2.24, 2.38), .054, .042), .03); d = smin(d, capsule(q, (.34, 2.28, 2.38), (.335, 2.38, 2.40), .048, .042), .02)
        d = smin(d, capsule(q, (0, 1.36, 2.80), (0, 1.40, 2.96), .07, .07), .05)
        return U(d, egg(p, (0, 1.45, 3.08), (.135, .17, .165), (.135, .165, .165), 2.3), .015)
    add_sdf(k, 'pilot', 'suit', pilot, (-.6, 1.0, 1.4), (.6, 3.1, 3.4), .012, 3600)
    add_sdf(k, 'pilot', 'visor', lambda p: I(egg(p, (0, 1.45, 3.08), (.142, .17, .172), (.142, .178, .172), 2.3), I(np.abs(p[2] - 3.085) - .075, 1.50 - p[1], .02), .012), (-.2, 1.4, 2.9), (.2, 1.7, 3.3), .008, 500)
    return k
ab_ = lambda x: np.sqrt(x * x + 1e-5)
