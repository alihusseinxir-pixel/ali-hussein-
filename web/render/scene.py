# مشهد استقبال العيادة: يتصير بـ Cycles كسلسلة صور تمشي ويا التمرير
import bpy, bmesh, math, os, sys, random, time
from mathutils import Vector, Matrix, Euler
R = random.Random(7)
D = bpy.utils.system_resource('DATAFILES')
HERE = os.path.dirname(os.path.abspath(__file__))
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
C = bpy.context.collection

# ---------- مواد ----------
def srgb(h):
    h = h.lstrip('#'); c = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c] + [1]
def mat(name, color, rough=.5, metal=0, coat=0, trans=0, ior=1.5, bump=None, rnoise=0, sss=0, sheen=0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n['Principled BSDF']
    b.inputs['Base Color'].default_value = srgb(color) if isinstance(color, str) else color
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = .08
    b.inputs['Transmission Weight'].default_value = trans; b.inputs['IOR'].default_value = ior
    b.inputs['Subsurface Weight'].default_value = sss; b.inputs['Subsurface Radius'].default_value = (.01, .006, .004)
    b.inputs['Sheen Weight'].default_value = sheen
    if bump or rnoise:
        tc = n.new('ShaderNodeTexCoord')
        if bump:
            scale, strength, dist = bump
            t = n.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = scale; t.inputs['Detail'].default_value = 6
            bp = n.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = strength; bp.inputs['Distance'].default_value = dist
            l.new(tc.outputs['Object'], t.inputs['Vector']); l.new(t.outputs['Fac'], bp.inputs['Height']); l.new(bp.outputs['Normal'], b.inputs['Normal'])
        if rnoise:
            t = n.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = 9; t.inputs['Detail'].default_value = 8
            r = n.new('ShaderNodeMapRange'); r.inputs['To Min'].default_value = max(0, rough - rnoise); r.inputs['To Max'].default_value = rough + rnoise
            l.new(tc.outputs['Object'], t.inputs['Vector']); l.new(t.outputs['Fac'], r.inputs['Value']); l.new(r.outputs['Result'], b.inputs['Roughness'])
    return m
WALL = mat('wall', '#1a3796', .62, bump=(130, .22, .0012), rnoise=.08)
FLUTE = mat('flute', '#1a3796', .42, bump=(60, .08, .001), rnoise=.08)
WHITE = mat('white', '#f3f1ec', .32, coat=.25, rnoise=.05)
CERAMIC = mat('ceramic', '#efeae0', .5, bump=(220, .25, .0006), rnoise=.08)
BRASS = mat('brass', '#e3b25a', .17, metal=1, rnoise=.05)
GOLDS = mat('goldsign', '#f3b843', .16, metal=1, rnoise=.04)
SIGN = mat('sign', '#fbfaf7', .28, coat=.5)
SIGNB = mat('signb', '#17338f', .22, coat=1)
ALU = mat('alu', '#b9bcc2', .3, metal=1, bump=(1400, .05, .0002))
TITAN = mat('titan', '#a59c90', .26, metal=1)
ALUD = mat('alud', '#55585f', .28, metal=1, bump=(1400, .05, .0002))
KEY = mat('key', '#101114', .5, bump=(900, .1, .0002))
BLACK = mat('black', '#050506', .12, coat=1)
RUBBER = mat('rubber', '#0b0b0c', .7)
LEAF = mat('leaf', '#4d6b4a', .48, sss=.12, bump=(80, .2, .001), rnoise=.1)
STEM = mat('stem', '#5a4630', .7)
AMBER = mat('amber', '#b4541a', .04, trans=1, ior=1.5)
CREAM = mat('cream', '#f4efe6', .35, sss=.2)
LINEN = mat('linen', '#d9cfbd', .85, bump=(700, .5, .0006), sheen=.3)
PAPER = mat('paper', '#f4f1e8', .8)
def marble():
    m = mat('marble', '#efece6', .12, coat=.6); n, l = m.node_tree.nodes, m.node_tree.links; b = n['Principled BSDF']
    tc = n.new('ShaderNodeTexCoord'); mp = n.new('ShaderNodeMapping'); mp.inputs['Rotation'].default_value = (0, 0, .6); mp.inputs['Scale'].default_value = (1.3, 2.6, 1)
    a = n.new('ShaderNodeTexNoise'); a.inputs['Scale'].default_value = 1.05; a.inputs['Detail'].default_value = 12; a.inputs['Roughness'].default_value = .62; a.inputs['Distortion'].default_value = 1.6
    r = n.new('ShaderNodeValToRGB'); e = r.color_ramp.elements
    e[0].position = .47; e[0].color = srgb('#f1eee8'); e[1].position = .53; e[1].color = srgb('#f1eee8')
    v = r.color_ramp.elements.new(.5); v.color = srgb('#c6c1ba')
    l.new(tc.outputs['Object'], mp.inputs['Vector']); l.new(mp.outputs['Vector'], a.inputs['Vector']); l.new(a.outputs['Fac'], r.inputs['Fac']); l.new(r.outputs['Color'], b.inputs['Base Color'])
    return m
MARBLE = marble()
def screen(name, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True; n, l = m.node_tree.nodes, m.node_tree.links; n.clear()
    t = n.new('ShaderNodeTexImage'); t.interpolation = 'Cubic'; t.extension = 'EXTEND'
    e = n.new('ShaderNodeEmission'); e.inputs['Strength'].default_value = strength
    g = n.new('ShaderNodeBsdfGlossy'); g.inputs['Roughness'].default_value = .06
    f = n.new('ShaderNodeFresnel'); f.inputs['IOR'].default_value = 1.35
    x = n.new('ShaderNodeMixShader'); o = n.new('ShaderNodeOutputMaterial')
    l.new(t.outputs['Color'], e.inputs['Color']); l.new(f.outputs['Fac'], x.inputs['Fac']); l.new(e.outputs[0], x.inputs[1]); l.new(g.outputs[0], x.inputs[2]); l.new(x.outputs[0], o.inputs[0])
    return m, t, e
PH, PHT, PHE = screen('phone', 1.0)
LP, LPT, LPE = screen('lap', 1.0)
def glow(name, color, s):
    m = bpy.data.materials.new(name); m.use_nodes = True; n = m.node_tree.nodes; n.clear()
    e = n.new('ShaderNodeEmission'); e.inputs['Color'].default_value = srgb(color); e.inputs['Strength'].default_value = s
    o = n.new('ShaderNodeOutputMaterial'); m.node_tree.links.new(e.outputs[0], o.inputs[0]); return m, e

# ---------- أدوات بناء ----------
def obj(me, m, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), smooth=True):
    o = bpy.data.objects.new(me.name, me); C.objects.link(o); o.location = loc; o.rotation_euler = rot
    if m: me.materials.append(m)
    if smooth: me.shade_smooth()
    o.parent = parent; return o
def empty(loc=(0, 0, 0), rot=(0, 0, 0), parent=None):
    o = bpy.data.objects.new('e', None); C.objects.link(o); o.location = loc; o.rotation_euler = rot; o.parent = parent; return o
def bevel(o, w, seg=4):
    b = o.modifiers.new('b', 'BEVEL'); b.width = w; b.segments = seg; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(40); b.harden_normals = True
    return o
def prism(pts, depth, m, bev=0, seg=4, **k):  # مضلع بمستوى XZ ينبثق على Y
    bm = bmesh.new(); vs = [bm.verts.new((x, 0, z)) for x, z in pts]; f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f]); bmesh.ops.translate(bm, verts=[v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)], vec=(0, depth, 0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); me = bpy.data.meshes.new('p'); bm.to_mesh(me); bm.free()
    o = obj(me, m, **k)
    return bevel(o, bev, seg) if bev else o
def rrect(w, h, r, n=14, p=2.0):
    pts = []
    for cx, cz, a in ((w/2-r, h/2-r, 0), (-w/2+r, h/2-r, 90), (-w/2+r, -h/2+r, 180), (w/2-r, -h/2+r, 270)):
        for i in range(n + 1):
            t = math.radians(a + 90 * i / n); c, s = math.cos(t), math.sin(t)
            pts.append((cx + r * math.copysign(abs(c) ** (2/p), c), cz + r * math.copysign(abs(s) ** (2/p), s)))
    return pts
def box(w, d, h, m, bev=.003, **k):
    me = bpy.data.meshes.new('b'); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts); bm.to_mesh(me); bm.free()
    return bevel(obj(me, m, **k), bev, 4)
def ball(r, m, **k):
    me = bpy.data.meshes.new('s'); bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=64, v_segments=40, radius=r); bm.to_mesh(me); bm.free(); return obj(me, m, **k)
def lathe(pts, m, n=72, **k):
    bm = bmesh.new(); rings = []
    for r, z in pts: rings.append([bm.verts.new((max(r, 1e-5) * math.cos(2*math.pi*i/n), max(r, 1e-5) * math.sin(2*math.pi*i/n), z)) for i in range(n)])
    for a, b in zip(rings, rings[1:]):
        for i in range(n): bm.faces.new((a[i], a[(i+1) % n], b[(i+1) % n], b[i]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('l'); bm.to_mesh(me); bm.free(); return bevel(obj(me, m, **k), .0008, 3)
def tube(pts, r, m, **k):
    cu = bpy.data.curves.new('t', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 10; cu.use_fill_caps = True
    s = cu.splines.new('POLY'); s.points.add(len(pts) - 1)
    for p, q in zip(s.points, pts): p.co = (*q, 1)
    s.use_smooth = True
    o = bpy.data.objects.new('t', cu); C.objects.link(o); cu.materials.append(m)
    o.location = k.get('loc', (0, 0, 0)); o.rotation_euler = k.get('rot', (0, 0, 0)); o.parent = k.get('parent'); return o
def plane_uv(pts, m, w, h, **k):  # وجه بإحداثيات صورة كاملة
    me = bpy.data.meshes.new('u'); bm = bmesh.new(); f = bm.faces.new([bm.verts.new((x, 0, z)) for x, z in pts]); uv = bm.loops.layers.uv.new()
    if f.normal.y > 0: f.normal_flip()
    for lp in f.loops: lp[uv].uv = (lp.vert.co.x / w + .5, lp.vert.co.z / h + .5)
    bm.to_mesh(me); bm.free(); return obj(me, m, smooth=False, **k)

# ---------- الغرفة ----------
WY = .62; TOP = .76
box(9, .1, 5, WALL, 0, loc=(1.5, WY + .07, 1.6))
# ألواح محززة على جهة المشهد، والجهة الثانية حايط سادة للكتابة
for i in range(64):
    x = -2.9 + i * .042
    pts = [(.0205 * math.cos(math.pi * j / 14), .013 * math.sin(math.pi * j / 14)) for j in range(15)]
    me = bpy.data.meshes.new('f'); bm = bmesh.new(); a = [bm.verts.new((px, -pz, 0)) for px, pz in pts]; b = [bm.verts.new((px, -pz, 1.02)) for px, pz in pts]
    for j in range(14): bm.faces.new((a[j], a[j+1], b[j+1], b[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); obj(me, FLUTE, loc=(x, WY + .02, .1))
box(2.75, .05, .022, BRASS, .002, loc=(-1.575, WY, 1.13))
STRIP, STRIPE = glow('strip', '#ffd9a0', 0)
box(2.7, .012, .006, STRIP, 0, loc=(-1.575, WY + .012, 1.145))
# الميز
prism(rrect(2.5, .04, .012), .82, MARBLE, .0025, loc=(-.35, -.38, TOP - .02))
box(2.36, .66, .68, WHITE, .01, loc=(-.35, .05, .38))
box(2.37, .665, .012, BRASS, .001, loc=(-.35, .05, .705))

# ---------- اللوجو على الحايط ----------
U = .52 / 440
SG = empty((-.12, WY + .02, 1.66))
q = lambda x, y: ((x - 240) * U, (240 - y) * U)
def arc(cx, cy, r, a, b, n=22): return [q(cx + r * math.cos(math.radians(a + (b - a) * i / n)), cy + r * math.sin(math.radians(a + (b - a) * i / n))) for i in range(n + 1)]
outline = arc(134, 134, 114, 180, 270) + arc(346, 134, 114, 270, 360) + [q(460, 440), q(459, 450), q(453, 457), q(444, 460), q(435, 458)] + [q(382, 416)] + arc(134, 302, 114, 90, 180)
prism(outline, -.03, SIGN, .0035, 5, parent=SG, loc=(0, -.035, 0))
HALO, HALOE = glow('halo', '#ffcf8a', 0)
prism([(x * .9, z * .9) for x, z in outline], .004, HALO, parent=SG, loc=(0, -.02, 0))
for x in (-.12, .12): box(.02, .04, .02, ALUD, 0, parent=SG, loc=(x, -.018, 0))
def stroke(cx, t1, t2):
    p = [(cx + 60, t1), (cx + 60, 276)] + [(cx + 60 * math.cos(math.pi * i / 30), 276 + 60 * math.sin(math.pi * i / 30)) for i in range(1, 31)] + [(cx - 60, t2)]
    o = tube([(q(*a)[0], 0, q(*a)[1]) for a in p], 27 * U, SIGNB, parent=SG, loc=(0, -.066, 0)); o.scale = (1, .55, 1)
    for a in (p[0], p[-1]):
        s = ball(27 * U, SIGNB, parent=SG, loc=(q(*a)[0], -.066, q(*a)[1])); s.scale = (1, .55, 1)
stroke(300, 218, 246); stroke(180, 246, 230)
for x, y in ((281, 148), (240, 91), (199, 148)): ball(31 * U, GOLDS, parent=SG, loc=(q(x, y)[0], -.085, q(x, y)[1]))

# ---------- الموبايل على حامل ----------
PG = empty((.06, -.13, TOP + .092), (math.radians(-14), 0, math.radians(4)))
W, H, T = .0735, .152, .0082
prism(rrect(W, H, .0128, 18, 2.3), T, TITAN, .0011, 5, parent=PG, loc=(0, -T/2, 0))
prism(rrect(W - .0022, H - .0022, .0118, 18, 2.3), .0004, BLACK, 0, parent=PG, loc=(0, -T/2 - .0003, 0))
sw, sh = W - .0062, H - .0062
plane_uv(rrect(sw, sh, .0098, 18, 2.3), PH, sw, sh, parent=PG, loc=(0, -T/2 - .00045, 0))
plane_uv(rrect(.0205, .0058, .0029, 10), BLACK, 1, 1, parent=PG, loc=(0, -T/2 - .0006, H/2 - .0088))
for z, h in ((.03, .012), (.012, .012), (.048, .007)): box(.0009, .003, h, TITAN, .0004, parent=PG, loc=(-W/2 - .0003, 0, z))
box(.0009, .003, .02, TITAN, .0004, parent=PG, loc=(W/2 + .0003, 0, .02))
# الحامل
prism(rrect(.05, .05, .0249, 16), .006, ALU, .001, parent=PG, loc=(0, T/2 + .0003, .012))
tube([(.06, -.112, TOP + .006), (.06, -.108, TOP + .05), (.06, -.112, TOP + .1)], .0055, ALU)
lathe([(0, 0), (.044, 0), (.046, .002), (.046, .007), (.043, .009), (0, .009)], ALU, loc=(.06, -.112, TOP))

# ---------- اللابتوب ----------
LG = empty((-.42, .06, TOP), (0, 0, math.radians(15)))
LW, LD = .356, .248
def slab(w, d, h, r, m, bev, loc, parent):
    return prism(rrect(w, d, r), -h, m, bev, 4, parent=parent, loc=loc, rot=(math.radians(-90), 0, 0))
slab(LW, LD, .0105, .013, ALU, .0016, (0, 0, .003), LG)
for x in (-.15, .15):
    for y in (-.1, .1): lathe([(0, 0), (.008, 0), (.008, .003), (0, .003)], RUBBER, 24, parent=LG, loc=(x, y, 0))
KZ = .003 + .0105
box(.29, .112, .0006, RUBBER, .0002, parent=LG, loc=(0, .035, KZ))
for r, row in enumerate(([1]*14, [1]*13 + [1.5], [1.5] + [1]*13, [1.8] + [1]*11 + [1.8], [2.3] + [1]*10 + [2.3], [1, 1, 1, 1.3, 5.2, 1.3, 1, 1, 1, 1])):
    u = (.286 - .0028 * (len(row) - 1)) / sum(row); x = -.143
    for w in row:
        kw = u * w; hh = .0092 if r == 0 else .0152
        box(kw, hh, .0014, KEY, .0006, parent=LG, loc=(x + kw/2, .083 - (0 if r == 0 else .0152 + (r - 1) * .018), KZ + .0009)); x += kw + .0028
KL = mat('legend', '#e8eaee', .5); _n, _l = KL.node_tree.nodes, KL.node_tree.links; _t = _n.new('ShaderNodeTexImage'); _t.image = bpy.data.images.load(HERE + '/ui/keys.png')
_l.new(_t.outputs['Alpha'], _n['Principled BSDF'].inputs['Alpha'])
plane_uv([(-.143, -.056), (.143, -.056), (.143, .056), (-.143, .056)], KL, .286, .112, parent=LG, loc=(0, .0345, KZ + .00166), rot=(math.radians(-90), 0, 0))
slab(.132, .082, .0004, .005, ALU, .0002, (0, -.072, KZ - .0001), LG)
LID = empty((0, LD/2 - .004, KZ + .001), (math.radians(-17), 0, 0), LG)
prism(rrect(LW, LD - .004, .012), .0052, ALU, .0012, parent=LID, loc=(0, 0, LD/2))
prism(rrect(LW - .003, LD - .007, .0108), .0004, BLACK, 0, parent=LID, loc=(0, -.0003, LD/2))
lw = LW - .014; lh = lw * 1000/1600
plane_uv(rrect(lw, lh, .005), LP, lw, lh, parent=LID, loc=(0, -.0006, LD/2 + .001))
tube([(-.14, 0, .0), (.14, 0, .0)], .0042, ALUD, parent=LID, loc=(0, .001, 0))

# ---------- تفاصيل على الميز ----------
V = (-.86, .27, TOP)
lathe([(0, 0), (.05, 0), (.062, .006), (.082, .05), (.088, .1), (.078, .15), (.05, .19), (.034, .215), (.033, .24), (.039, .25), (.036, .251), (.029, .24), (.03, .215), (.045, .19), (.07, .15), (.08, .1), (.074, .05), (0, .012)], CERAMIC, loc=V)
def leafmesh():
    bm = bmesh.new(); N = 12; g = []
    for i in range(N + 1):
        t = i / N; w = .0125 * math.sin(math.pi * t ** .8) ** .9 + .0002; z = -.02 * t * t
        g.append([bm.verts.new((s * w, t * .062, z + abs(s) * w * .35)) for s in (-1, -.5, 0, .5, 1)])
    for a, b in zip(g, g[1:]):
        for j in range(4): bm.faces.new((a[j], a[j+1], b[j+1], b[j]))
    me = bpy.data.meshes.new('leaf'); bm.to_mesh(me); bm.free(); me.materials.append(LEAF); me.shade_smooth(); return me
LM = leafmesh()
for b in range(9):
    a = b * 2.399 + .4; lean = .18 + .5 * R.random(); L = .3 + .2 * R.random(); pts = []
    for i in range(17):
        t = i / 16; r = lean * L * (t ** 1.7); pts.append(Vector((V[0] + math.cos(a) * r, V[1] + math.sin(a) * r * .55 - .02 * t, V[2] + .16 + L * t * (1 - .22 * lean * t))))
    tube(pts, .0016, STEM)
    for i in range(6, 17):
        d = (pts[i] - pts[i-1]).normalized()
        for side in (0, 1):
            o = bpy.data.objects.new('lf', LM); C.objects.link(o); o.location = pts[i]
            ang = i * 1.57 + side * math.pi + R.uniform(-.4, .4); perp = d.orthogonal().normalized(); perp.rotate(Matrix.Rotation(ang, 3, d))
            o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = (perp * .85 + d * .5).to_track_quat('Y', 'Z'); s = R.uniform(.75, 1.15) * (1.1 - .35 * i / 16); o.scale = (s, s, s)
# عبوات العناية
B = (.3, .06, TOP)
lathe([(0, 0), (.0165, 0), (.019, .002), (.019, .058), (.016, .066), (.009, .07), (.009, .078), (.0078, .078), (.0078, .069), (.0148, .064), (.0174, .057), (.0174, .004), (0, .003)], AMBER, loc=B)
lathe([(0, .004), (.0172, .0042), (.0172, .042), (0, .042)], mat('serum', '#c9782a', .05, trans=1, ior=1.36), loc=B)
lathe([(0, .074), (.0112, .074), (.0112, .09), (.0098, .092), (0, .092)], BRASS, loc=B)
lathe([(0, .092), (.0066, .092), (.0078, .1), (.0074, .114), (.004, .12), (0, .121)], RUBBER, loc=B)
lathe([(0, 0), (.029, 0), (.031, .002), (.031, .026), (.029, .028), (0, .028)], CREAM, loc=(.375, -.03, TOP))
lathe([(0, .0285), (.0315, .0285), (.0325, .03), (.0325, .042), (.031, .044), (0, .044)], BRASS, loc=(.375, -.03, TOP))
# دفتر وقلم وثلاث كرات نحاس
nb = empty((-.13, -.24, TOP), (0, 0, math.radians(-12)))
box(.148, .21, .003, LINEN, .001, parent=nb, loc=(0, 0, .0015)); box(.143, .205, .009, PAPER, .0006, parent=nb, loc=(.001, 0, .0075)); box(.148, .21, .003, LINEN, .001, parent=nb, loc=(0, 0, .0135))
tube([(-.02, -.07, .0195), (.035, .06, .0195)], .0042, BRASS, parent=nb); tube([(-.0225, -.076, .0195), (-.02, -.07, .0195)], .002, ALUD, parent=nb)
for x, y, z in ((.2, .2, 0), (.262, .205, 0), (.231, .2, .0537)): ball(.031, BRASS, loc=(x, y, TOP + .031 + z))

# ---------- الإضاءة ----------
def area(name, loc, target, w, h, color, spread=180):
    d = bpy.data.lights.new(name, 'AREA'); d.shape = 'RECTANGLE'; d.size = w; d.size_y = h; d.color = srgb(color)[:3]; d.spread = math.radians(spread)
    o = bpy.data.objects.new(name, d); C.objects.link(o); o.location = loc; o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return d
KEYL = area('key', (-2.6, -1.9, 2.7), (-.2, .3, 1), 1.6, 1.6, '#ffffff')
RIM = area('rim', (1.9, -.7, 2.3), (-.1, .1, .8), .7, 1.4, '#ffffff')
WASH = area('wash', (.6, .1, 3.3), (.7, WY, 1.5), 3.2, .3, '#ffffff')
SUND = bpy.data.lights.new('sun', 'SUN'); SUND.angle = math.radians(1.2); SUND.color = srgb('#ffe2b8')[:3]
SUN = bpy.data.objects.new('sun', SUND); C.objects.link(SUN); SUN.rotation_euler = Vector((1.5, 2.0, -1.25)).to_track_quat('-Z', 'Y').to_euler()
# شباك وستارة: يرسمون خطوط الشمس على الحايط
GOBO = mat('gobo', '#8a8a8a', .8)
gz = empty((-1.9, -1.95, 2.35), (0, 0, math.radians(-10)))
for i in range(15): box(2.4, .075, .004, GOBO, 0, parent=gz, loc=(0, 0, -.95 + i * .135), rot=(math.radians(28), 0, 0))
for x in (-1.28, 1.28): box(.3, .05, 3.2, GOBO, 0, parent=gz, loc=(x, 0, 0))
for x in (0,): box(.05, .05, 2.4, GOBO, 0, parent=gz, loc=(x, -.05, 0))
box(3, .05, 1.2, GOBO, 0, parent=gz, loc=(0, 0, 1.62)); box(3, .05, 1.2, GOBO, 0, parent=gz, loc=(0, 0, -1.6))
for o in gz.children: o.visible_camera = False; o.visible_glossy = False; o.visible_diffuse = False
wd = bpy.data.worlds.new('w'); S.world = wd; wd.use_nodes = True; n, l = wd.node_tree.nodes, wd.node_tree.links
en = n.new('ShaderNodeTexEnvironment'); en.image = bpy.data.images.load(D + '/studiolights/world/interior.exr')
mp = n.new('ShaderNodeMapping'); mp.inputs['Rotation'].default_value = (0, 0, math.radians(150)); tc = n.new('ShaderNodeTexCoord')
l.new(tc.outputs['Generated'], mp.inputs['Vector']); l.new(mp.outputs['Vector'], en.inputs['Vector']); l.new(en.outputs['Color'], n['Background'].inputs['Color'])

# ---------- الكاميرا والزمن ----------
cam = bpy.data.cameras.new('c'); CO = bpy.data.objects.new('c', cam); C.objects.link(CO); S.camera = CO; cam.sensor_fit = 'VERTICAL'; cam.sensor_height = 24; cam.dof.use_dof = True
seg = lambda a, b, t: min(1, max(0, (t - a) / (b - a)))
def ease(a, b, t): x = seg(a, b, t); return x*x*x*(x*(x*6 - 15) + 10)
lerp = lambda a, b, x: a + (b - a) * x
SGP = (-.12, WY, 1.66); PHP = (.06, -.13, TOP + .092); LPP = (-.45, .19, TOP + .13)
# (زمن، موقع الكاميرا، نقطة النظر، البعد البؤري، إزاحة أفقية وعمودية للإطار، فتحة العدسة)
WIDE = [
 (0.0, (-.05, -1.95, 1.62), SGP, 45, .33, 0, 4),
 (0.3, (-.05, -1.95, 1.6), (-.12, WY, 1.62), 45, .33, 0, 4),
 (1.1, (.19, -.68, .985), (.055, -.13, .866), 46, .31, 0, 3.2),
 (2.0, (.14, -.6, .95), (.055, -.13, .864), 48, .31, 0, 3.4),
 (2.35, (.0, -.52, .92), (.057, -.13, .856), 50, .31, 0, 3.5),
 (3.02, (.02, -.5, .915), (.057, -.13, .856), 50, .31, 0, 3.5),
 (3.45, (-.29, -.55, 1.03), LPP, 38, .3, 0, 4),
 (4.0, (-.33, -.42, .99), (-.455, .19, TOP + .12), 38, .3, 0, 4.5),
 (4.55, (.1, -2.35, 1.4), (-.27, .1, 1.27), 38, .26, 0, 5.6),
 (5.0, (.02, -2.25, 1.37), (-.27, .1, 1.27), 38, .26, 0, 5.6)]
TALL = [
 (0.0, (-.05, -2.95, 1.62), SGP, 45, 0, .26, 4),
 (0.3, (-.05, -2.95, 1.6), (-.12, WY, 1.62), 45, 0, .26, 4),
 (1.1, (.17, -.88, 1.0), (.06, -.13, .872), 46, 0, .15, 3.2),
 (2.0, (.13, -.82, .97), (.06, -.13, .872), 48, 0, .15, 3.2),
 (2.35, (.0, -.72, .925), (.06, -.13, .868), 50, 0, .15, 3.5),
 (3.02, (.02, -.7, .92), (.06, -.13, .866), 50, 0, .15, 3.5),
 (3.45, (-.29, -1.0, 1.05), LPP, 38, 0, .14, 4),
 (4.0, (-.31, -.95, 1.03), LPP, 38, 0, .14, 4),
 (4.55, (.05, -2.62, 1.34), (-.2, .1, 1.18), 36, 0, .19, 5.6),
 (5.0, (.0, -2.54, 1.31), (-.2, .1, 1.18), 36, 0, .19, 5.6)]
def pose(t, keys):
    i = 0
    while i < len(keys) - 2 and t > keys[i+1][0]: i += 1
    a, b = keys[i], keys[i+1]; x = ease(a[0], b[0], t)
    p = Vector(a[1]).lerp(Vector(b[1]), x); k = Vector(a[2]).lerp(Vector(b[2]), x)
    CO.location = p; CO.rotation_euler = (k - p).to_track_quat('-Z', 'Y').to_euler()
    cam.lens = lerp(a[3], b[3], x); cam.shift_x = lerp(a[4], b[4], x) ; cam.shift_y = lerp(a[5], b[5], x)
    cam.dof.focus_distance = (k - p).length; cam.dof.aperture_fstop = lerp(a[6], b[6], x)
    day = ease(4.02, 4.6, t); on = ease(.2, 1, t)
    KEYL.energy = lerp(lerp(46, 21, on), 26, day); KEYL.color = Vector(srgb('#fff4e6')[:3]).lerp(Vector(srgb('#cfdaff')[:3]), on * (1 - day))
    RIM.energy = lerp(lerp(14, 13, on), 8, day); RIM.color = Vector(srgb('#ffe0b8')[:3])
    WASH.energy = lerp(lerp(26, 9, on), 14, day); WASH.color = Vector(srgb('#dfe8ff')[:3])
    SUND.energy = 7.5 * day
    n['Background'].inputs['Strength'].default_value = lerp(lerp(.5, .26, on), .85, day)
    HALOE.inputs['Strength'].default_value = lerp(16, 7, day); STRIPE.inputs['Strength'].default_value = lerp(13, 5, day)
    PHE.inputs['Strength'].default_value = lerp(1.7, 2.0, day); LPE.inputs['Strength'].default_value = lerp(1.65, 2.0, day)

def setup(w, h, samples):
    S.render.engine = 'CYCLES'; c = S.cycles; c.device = 'CPU'; c.samples = samples; c.use_adaptive_sampling = True; c.adaptive_threshold = .03
    c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
    c.max_bounces = 7; c.diffuse_bounces = 3; c.glossy_bounces = 3; c.transmission_bounces = 6; c.caustics_reflective = False; c.caustics_refractive = False; c.sample_clamp_indirect = 4
    c.use_light_tree = True; S.render.use_persistent_data = True
    S.render.resolution_x = w; S.render.resolution_y = h; S.render.resolution_percentage = 100
    S.view_settings.view_transform = os.environ.get('VT', 'AgX'); 
    try: S.view_settings.look = os.environ.get('LOOK', 'AgX - Medium High Contrast')
    except TypeError: S.view_settings.look = 'None'
    S.view_settings.exposure = float(os.environ.get("EXP", ".15"))
    S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_depth = '8'

if __name__ == '__main__':
    mode, w, h, samples, outdir = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
    import json; ts = json.loads(sys.argv[6]); todo = json.loads(sys.argv[7]) if len(sys.argv) > 7 else range(len(ts)); limit = float(os.environ.get('LIMIT', '1e9'))
    setup(w, h, samples); keys = WIDE if mode == 'wide' else TALL; t0 = time.time(); os.makedirs(outdir, exist_ok=True)
    for i in todo:
        out = f'{outdir}/{i:03d}.png'
        if os.path.exists(out): continue
        if time.time() - t0 > limit: print('PAUSE at', i); break
        for tex, k in ((PHT, 'p'), (LPT, 'l')):
            f = f'{HERE}/{os.environ.get("UID_","ui")}/{k}{i:03d}.png'; old = tex.image; tex.image = bpy.data.images.load(f)
            if old: bpy.data.images.remove(old)
        pose(ts[i], keys); S.render.filepath = out + '.tmp.png'; a = time.time(); bpy.ops.render.render(write_still=True); os.rename(out + '.tmp.png', out)
        print(f'FRAME {i} t={ts[i]:.3f} {time.time()-a:.1f}s', flush=True)
