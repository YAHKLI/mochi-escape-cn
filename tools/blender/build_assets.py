# Procedural asset builder for "The Great Mochi Escape" (2.5D version).
# Run:  blender -b --factory-startup --python tools/blender/build_assets.py
# Units: 1 Blender unit = 1 maze cell (60 game px). Models face -Y (glTF +Z = toward camera).
import bpy, bmesh, math, random, os
from mathutils import Vector, Matrix, Quaternion

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'assets', 'models')
ICONS = os.path.join(ROOT, 'assets', 'ui')
os.makedirs(OUT, exist_ok=True)
os.makedirs(ICONS, exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


MATS = {}


def mat(name, rgb, rough=0.8, emit=None, metal=0.0):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = 1.0
    MATS[name] = m
    return m


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)


def obj_from_bm(bm, name, material, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = smooth
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(material)
    return o


def activate(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def apply_mods(o):
    activate(o)
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def bevel(o, w, seg=3, harden=True):
    m = o.modifiers.new('bev', 'BEVEL')
    m.width = w
    m.segments = seg
    m.limit_method = 'NONE'
    m.harden_normals = harden
    apply_mods(o)


def box(name, size, loc, material, bev=0.0, seg=3, jitter=0.0, rnd=None, smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if jitter and rnd:
            v.co += Vector((rnd.uniform(-jitter, jitter), rnd.uniform(-jitter, jitter), rnd.uniform(-jitter, jitter) * 0.7))
    o = obj_from_bm(bm, name, material, smooth)
    o.location = loc
    if bev:
        bevel(o, bev, seg)
    return o


def sphere(name, r, loc, material, scale=(1, 1, 1), seg=24, rings=16):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * r * scale[0], v.co.y * r * scale[1], v.co.z * r * scale[2]))
    o = obj_from_bm(bm, name, material)
    o.location = loc
    return o


def ico(name, r, loc, material, scale=(1, 1, 1), sub=2, jitter=0.0, rnd=None):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
    for v in bm.verts:
        j = 1 + (rnd.uniform(-jitter, jitter) if rnd and jitter else 0)
        v.co = Vector((v.co.x * r * scale[0] * j, v.co.y * r * scale[1] * j, v.co.z * r * scale[2] * j))
    o = obj_from_bm(bm, name, material)
    o.location = loc
    return o


def cyl(name, r, depth, loc, material, verts=24, rot=(0, 0, 0), r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    o = obj_from_bm(bm, name, material)
    o.location = loc
    o.rotation_euler = rot
    return o


def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    activate(o)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o


def box_uv(o, scale=1.0, off=(0, 0)):
    me = o.data
    uvl = me.uv_layers.new(name='UVMap') if not me.uv_layers else me.uv_layers[0]
    for p in me.polygons:
        n = p.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if ax == 0:
                u, v = co.y, co.z
            elif ax == 1:
                u, v = co.x, co.z
            else:
                u, v = co.x, co.y
            uvl.data[li].uv = (u * scale + off[0], v * scale + off[1])


def export(o, fname):
    activate(o)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, fname), export_format='GLB', use_selection=True,
                              export_apply=True, export_yup=True, export_texcoords=True, export_normals=True,
                              export_materials='EXPORT', export_cameras=False, export_lights=False)
    print('EXPORTED', fname)


def place_on(o, center, radii, az, el, roll=0.0):
    """Put a small decal-ish part on an ellipsoid surface, local Z along the surface normal."""
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    p = Vector((center[0] + radii[0] * d.x, center[1] + radii[1] * d.y, center[2] + radii[2] * d.z))
    n = Vector((d.x / radii[0], d.y / radii[1], d.z / radii[2])).normalized()
    q = n.to_track_quat('Z', 'Y')
    q = q @ Quaternion((0, 0, 1), roll)
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = q
    o.location = p
    return o


# ------------------------------------------------------------------ wall blocks
def build_blocks():
    stone = mat('Stone', srgb('#e9b77a'), 0.9)
    variants = []
    # A: one chunky stone
    rnd = random.Random(3)
    a = box('blockA', (0.94, 0.94, 0.84), (0, 0, 0.42), stone, bev=0.13, seg=3, jitter=0.025, rnd=rnd)
    variants.append(('block_a.glb', a))
    # B: two courses (bottom slab + slightly offset top slab)
    rnd = random.Random(7)
    b1 = box('b1', (0.96, 0.95, 0.4), (0.01, 0, 0.2), stone, bev=0.09, seg=3, jitter=0.02, rnd=rnd)
    b2 = box('b2', (0.92, 0.92, 0.42), (-0.015, 0.01, 0.62), stone, bev=0.1, seg=3, jitter=0.02, rnd=rnd)
    variants.append(('block_b.glb', join([b1, b2], 'blockB')))
    # C: bottom slab + two half bricks on top
    rnd = random.Random(11)
    c1 = box('c1', (0.96, 0.96, 0.42), (0, 0, 0.21), stone, bev=0.09, seg=3, jitter=0.02, rnd=rnd)
    c2 = box('c2', (0.46, 0.92, 0.42), (-0.235, 0.0, 0.63), stone, bev=0.08, seg=3, jitter=0.02, rnd=rnd)
    c3 = box('c3', (0.46, 0.9, 0.4), (0.24, 0.01, 0.62), stone, bev=0.08, seg=3, jitter=0.02, rnd=rnd)
    variants.append(('block_c.glb', join([c1, c2, c3], 'blockC')))
    for i, (fn, o) in enumerate(variants):
        box_uv(o, 0.9, (i * 0.31, i * 0.17))
        export(o, fn)


# ------------------------------------------------------------------ mochi
def build_mochi(happy=False):
    body = mat('MochiBody', srgb('#8fd06a'), 0.55)
    ink = mat('Ink', srgb('#1f3320'), 0.6)
    blush = mat('Blush', srgb('#ff8f9f'), 0.7)
    shine = mat('Shine', (1, 1, 1), 0.3)
    mouth = mat('Mouth', srgb('#b4404c'), 0.6)
    R = (0.45, 0.43, 0.36)
    b = sphere('mochi', 1.0, (0, 0, 0), body, scale=R, seg=40, rings=24)
    for v in b.data.vertices:
        if v.co.z < -0.12:
            v.co.z = -0.12 + (v.co.z + 0.12) * 0.35
            v.co.x *= 1.04
            v.co.y *= 1.04
    zmin = min(v.co.z for v in b.data.vertices)
    for v in b.data.vertices:
        v.co.z -= zmin
    C = (0, 0, -zmin)
    parts = [b]
    for s in (-1, 1):
        if happy:
            # closed happy eyes: little arches (^ ^)
            for k, (dx, ang) in enumerate(((-0.06, -0.6), (0.06, 0.6))):
                e = box('eye', (0.075, 0.022, 0.024), (0, 0, 0), ink, bev=0.009, seg=2)
                place_on(e, C, R, s * 0.33 + dx, 0.47, roll=ang)
                parts.append(e)
        else:
            e = sphere('eye', 1.0, (0, 0, 0), ink, scale=(0.055, 0.068, 0.026), seg=12, rings=8)
            place_on(e, C, R, s * 0.31, 0.45)
            parts.append(e)
            # angry brows slanting down toward the middle
            br = box('brow', (0.14, 0.034, 0.03), (0, 0, 0), ink, bev=0.012, seg=2)
            place_on(br, C, R, s * 0.31, 0.68, roll=s * 0.45)
            parts.append(br)
            gl = sphere('glint', 1.0, (0, 0, 0), shine, scale=(0.016, 0.018, 0.014), seg=8, rings=6)
            place_on(gl, C, R, s * 0.31 - 0.04, 0.5)
            parts.append(gl)
        bl = sphere('blush', 1.0, (0, 0, 0), blush, scale=(0.075, 0.045, 0.012), seg=16, rings=8)
        place_on(bl, C, R, s * 0.72, 0.3)
        parts.append(bl)
    if happy:
        m = sphere('mouth', 1.0, (0, 0, 0), mouth, scale=(0.05, 0.035, 0.015), seg=12, rings=8)
        place_on(m, C, R, 0.0, 0.3)
        parts.append(m)
    hl = sphere('hl', 1.0, (0, 0, 0), shine, scale=(0.09, 0.05, 0.02), seg=16, rings=8)
    place_on(hl, C, R, -0.55, 1.05, roll=0.5)
    parts.append(hl)
    o = join(parts, 'mochi_happy' if happy else 'mochi')
    export(o, 'mochi_happy.glb' if happy else 'mochi.glb')
    return o


# ------------------------------------------------------------------ chef cat
def build_cat():
    fur = mat('CatFur', srgb('#f0a050'), 0.75)
    stripe = mat('CatStripe', srgb('#c46f28'), 0.8)
    cream = mat('CatCream', srgb('#fff1de'), 0.8)
    pink = mat('CatPink', srgb('#f4a3a3'), 0.7)
    nose = mat('CatNose', srgb('#e56b8a'), 0.5)
    eye = mat('CatEye', srgb('#ffd23f'), 0.4)
    ink = mat('Ink', srgb('#1f1a14'), 0.6)
    hat = mat('ChefHat', srgb('#fbfbff'), 0.9)
    parts = []
    # body (sitting loaf) + head
    parts.append(sphere('body', 1.0, (0, 0.12, 0.26), fur, scale=(0.34, 0.4, 0.28)))
    parts.append(sphere('belly', 1.0, (0, -0.12, 0.24), cream, scale=(0.22, 0.14, 0.2)))
    HC, HR = (0, -0.12, 0.66), (0.36, 0.32, 0.3)
    parts.append(sphere('head', 1.0, HC, fur, scale=HR, seg=32, rings=20))
    for s in (-1, 1):
        ear = cyl('ear', 0.12, 0.22, (s * 0.2, -0.08, 0.95), fur, verts=4, r2=0.0, rot=(0.15, s * -0.35, math.pi / 4))
        parts.append(ear)
        ein = cyl('earIn', 0.07, 0.14, (s * 0.2, -0.13, 0.93), pink, verts=4, r2=0.0, rot=(0.15, s * -0.35, math.pi / 4))
        parts.append(ein)
        # paws
        parts.append(sphere('paw', 1.0, (s * 0.14, -0.3, 0.06), cream, scale=(0.09, 0.11, 0.07)))
        # eyes (material CatEye is recoloured red when the cat is chasing)
        e = sphere('eye', 1.0, (0, 0, 0), eye, scale=(0.075, 0.07, 0.03), seg=16, rings=10)
        place_on(e, HC, HR, s * 0.36, 0.2)
        parts.append(e)
        p = sphere('pupil', 1.0, (0, 0, 0), ink, scale=(0.022, 0.06, 0.02), seg=10, rings=8)
        place_on(p, (HC[0], HC[1] - 0.012, HC[2]), HR, s * 0.36, 0.2)
        parts.append(p)
        br = box('brow', (0.13, 0.03, 0.03), (0, 0, 0), stripe, bev=0.012, seg=2)
        place_on(br, HC, HR, s * 0.35, 0.47, roll=s * 0.38)
        parts.append(br)
        for k in range(2):
            w = box('whisker', (0.2, 0.008, 0.008), (s * (0.34 + 0.06), -0.36, 0.6 - k * 0.04), cream)
            w.rotation_euler = (0, 0, s * (0.12 - k * 0.2))
            parts.append(w)
    m = sphere('muzzle', 1.0, (0, 0, 0), cream, scale=(0.16, 0.09, 0.1))
    place_on(m, HC, HR, 0, -0.18)
    parts.append(m)
    n = sphere('nose', 1.0, (0, 0, 0), nose, scale=(0.04, 0.03, 0.025))
    place_on(n, (HC[0], HC[1] - 0.06, HC[2]), HR, 0, -0.05)
    parts.append(n)
    for k in (-1, 0, 1):
        st = box('stripe', (0.03, 0.12, 0.02), (0, 0, 0), stripe, bev=0.01, seg=2)
        place_on(st, HC, HR, k * 0.18, 0.95)
        parts.append(st)
    # tail: curve tube curling up behind
    cu = bpy.data.curves.new('tail', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = 0.055
    cu.bevel_resolution = 3
    sp = cu.splines.new('BEZIER')
    pts = [(0.25, 0.42, 0.12), (0.42, 0.45, 0.3), (0.42, 0.3, 0.55)]
    sp.bezier_points.add(len(pts) - 1)
    for bp, co in zip(sp.bezier_points, pts):
        bp.co = co
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
    to = bpy.data.objects.new('tail', cu)
    bpy.context.collection.objects.link(to)
    activate(to)
    bpy.ops.object.convert(target='MESH')
    to = bpy.context.view_layer.objects.active
    to.data.materials.clear()
    to.data.materials.append(fur)
    for p in to.data.polygons:
        p.use_smooth = True
    parts.append(to)
    # chef hat
    parts.append(cyl('band', 0.24, 0.13, (0, -0.06, 0.97), hat, verts=28, rot=(-0.25, 0, 0)))
    for (x, y, z, r) in ((-0.13, 0.0, 1.13, 0.14), (0.13, 0.0, 1.13, 0.14), (0, -0.08, 1.17, 0.16), (0, 0.08, 1.15, 0.15)):
        parts.append(ico('puff', r, (x, y - 0.03, z), hat, sub=2))
    o = join(parts, 'cat')
    export(o, 'cat_chef.glb')


# ------------------------------------------------------------------ knife (points along -Y = glTF +Z)
def build_knife():
    steel = mat('Steel', srgb('#dfe6ee'), 0.25, metal=0.6)
    wood = mat('Wood', srgb('#6b3f22'), 0.8)
    gold = mat('Brass', srgb('#e2b23a'), 0.35, metal=0.5)
    parts = []
    parts.append(box('handle', (0.08, 0.18, 0.06), (0, -0.09, 0), wood, bev=0.025, seg=2))
    parts.append(box('guard', (0.11, 0.03, 0.075), (0, -0.19, 0), gold, bev=0.01, seg=2))
    bm = bmesh.new()
    # blade: tapered wedge
    vs = [bmesh.ops.create_vert(bm, co=c)['vert'][0] for c in [
        (-0.045, -0.2, -0.012), (0.045, -0.2, -0.012), (0.045, -0.2, 0.012), (-0.045, -0.2, 0.012),
        (-0.04, -0.4, -0.006), (0.0, -0.5, 0.0), (-0.04, -0.4, 0.006)]]
    faces = [(0, 1, 2, 3), (0, 4, 5, 1), (3, 2, 5, 6), (0, 3, 6, 4), (4, 6, 5), (1, 5, 2)]
    for f in faces:
        try:
            bm.faces.new([vs[i] for i in f])
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    parts.append(obj_from_bm(bm, 'blade', steel, smooth=False))
    for y in (-0.05, -0.13):
        parts.append(sphere('rivet', 0.014, (0, y, 0.032), gold, seg=8, rings=6))
    o = join(parts, 'knife')
    export(o, 'knife.glb')


# ------------------------------------------------------------------ pickups
def build_pickups():
    matcha = mat('Matcha', srgb('#7fbf3a'), 0.45)
    matcha2 = mat('MatchaDark', srgb('#4f8a26'), 0.6)
    shine = mat('Shine', (1, 1, 1), 0.3)
    leaf = mat('Leaf', srgb('#3f8a3a'), 0.6)
    parts = [ico('ball', 0.17, (0, 0, 0.17), matcha, sub=3)]
    for k in range(5):
        a = k / 5 * math.tau
        parts.append(sphere('dot', 0.022, (math.cos(a) * 0.12, math.sin(a) * 0.12, 0.27), matcha2, seg=8, rings=6))
    parts.append(sphere('hl', 1.0, (-0.06, -0.06, 0.29), shine, scale=(0.05, 0.035, 0.02), seg=12, rings=8))
    lf = sphere('leaf', 1.0, (0.03, 0.04, 0.34), leaf, scale=(0.05, 0.11, 0.015), seg=12, rings=8)
    lf.rotation_euler = (0.5, 0.2, 0.7)
    parts.append(lf)
    export(join(parts, 'filling'), 'filling.glb')

    dough = mat('Dough', srgb('#fff4f8'), 0.6)
    dust = mat('DoughDust', srgb('#ffc6dc'), 0.8)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=36, radius1=0.26, radius2=0.22, depth=0.08)
    rnd = random.Random(5)
    for v in bm.verts:
        a = math.atan2(v.co.y, v.co.x)
        r = 1 + 0.06 * math.sin(a * 6) + rnd.uniform(-0.01, 0.01)
        v.co.x *= r
        v.co.y *= r
        v.co.z += 0.04 + 0.03 * math.sin(a * 3)
    sk = obj_from_bm(bm, 'skin', dough)
    sm = sk.modifiers.new('sub', 'SUBSURF')
    sm.levels = 2
    apply_mods(sk)
    parts = [sk]
    parts.append(sphere('puff', 1.0, (0, 0, 0.1), dough, scale=(0.17, 0.15, 0.06)))
    for k in range(6):
        a = k / 6 * math.tau + 0.3
        parts.append(sphere('dust', 0.022, (math.cos(a) * 0.15, math.sin(a) * 0.15, 0.115), dust, seg=8, rings=6))
    parts.append(sphere('hl', 1.0, (-0.06, -0.05, 0.155), shine, scale=(0.05, 0.03, 0.012), seg=12, rings=8))
    export(join(parts, 'skin'), 'skin.glb')


# ------------------------------------------------------------------ exit door (faces -Y)
def build_door():
    stone = MATS.get('Stone') or mat('Stone', srgb('#e9b77a'), 0.9)
    wood = mat('DoorWood', srgb('#c98f56'), 0.8)
    wood2 = mat('DoorWoodDark', srgb('#8a5430'), 0.85)
    iron = mat('Iron', srgb('#5a3a28'), 0.6)
    gold = mat('Brass', srgb('#e2b23a'), 0.35, metal=0.5)
    glow = mat('DoorGlow', srgb('#ffe9a8'), 0.5, emit=srgb('#ffd27a'))
    parts = []
    W, H, R = 1.15, 0.95, 0.575
    # door leaf: box + half cylinder top
    parts.append(box('leaf', (W, 0.12, H), (0, 0, H / 2), wood, bev=0.02, seg=2))
    parts.append(cyl('arch', R, 0.12, (0, 0, H), wood, verts=40, rot=(math.pi / 2, 0, 0)))
    for i in range(1, 4):
        x = -W / 2 + i * W / 4
        parts.append(box('groove', (0.025, 0.02, H + 0.45 - abs(x) * 0.6), (x, -0.065, (H + 0.45 - abs(x) * 0.6) / 2 + 0.04), wood2))
    for z in (0.28, 0.7):
        parts.append(box('band', (W + 0.02, 0.03, 0.07), (0, -0.07, z), iron, bev=0.01, seg=2))
    parts.append(sphere('knob', 0.05, (0.36, -0.1, 0.55), gold, seg=12, rings=8))
    parts.append(box('gap', (W - 0.1, 0.02, 0.04), (0, -0.075, 0.02), glow))
    # stone frame: 3 blocks up each side + arched keystones
    rnd = random.Random(21)
    for s in (-1, 1):
        for k in range(3):
            parts.append(box('jamb', (0.26, 0.3, 0.32), (s * (W / 2 + 0.14), 0, 0.16 + k * 0.33), stone, bev=0.06, seg=2, jitter=0.015, rnd=rnd))
    for k in range(7):
        a = math.pi * (k / 6)
        x, z = math.cos(a) * (R + 0.15), H + math.sin(a) * (R + 0.15)
        st = box('voussoir', (0.26, 0.3, 0.24), (x, 0, z), stone, bev=0.05, seg=2, jitter=0.012, rnd=rnd)
        st.rotation_euler = (0, -(a - math.pi / 2), 0)
        parts.append(st)
    o = join(parts, 'door')
    export(o, 'door.glb')


# ------------------------------------------------------------------ decor
def build_decor():
    moss = mat('Moss', srgb('#6fa83a'), 0.85)
    moss2 = mat('MossDark', srgb('#4c8530'), 0.85)
    rnd = random.Random(9)
    parts = []
    for k in range(7):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0, 0.12)
        r = rnd.uniform(0.045, 0.085)
        parts.append(ico('clump', r, (math.cos(a) * d * 1.6, math.sin(a) * d * 0.7, r * 0.45), moss if k % 2 else moss2, scale=(1, 1, 0.7), sub=1, jitter=0.15, rnd=rnd))
    for k in range(3):
        lf = sphere('leaf', 1.0, (rnd.uniform(-0.14, 0.14), rnd.uniform(-0.06, 0.04), 0.07), moss, scale=(0.03, 0.08, 0.012), seg=10, rings=6)
        lf.rotation_euler = (rnd.uniform(0.6, 1.1), 0, rnd.uniform(-1.2, 1.2))
        parts.append(lf)
    export(join(parts, 'moss'), 'moss.glb')

    peb = mat('Pebble', srgb('#9a8790'), 0.9)
    peb2 = mat('PebbleLight', srgb('#c2aeb5'), 0.9)
    parts = []
    for k in range(4):
        r = rnd.uniform(0.025, 0.05)
        parts.append(ico('peb', r, (rnd.uniform(-0.12, 0.12), rnd.uniform(-0.08, 0.08), r * 0.4), peb if k % 2 else peb2, scale=(1.3, 1, 0.6), sub=1, jitter=0.12, rnd=rnd))
    export(join(parts, 'pebbles'), 'pebbles.glb')


# ------------------------------------------------------------------ HUD icons (rendered PNGs)
def heart_mesh(material):
    cu = bpy.data.curves.new('heart', 'CURVE')
    cu.dimensions = '2D'
    cu.fill_mode = 'BOTH'
    cu.extrude = 0.12
    cu.bevel_depth = 0.12
    cu.bevel_resolution = 4
    sp = cu.splines.new('BEZIER')
    pts = [((0, -1.0), 'VECTOR'), ((0.95, 0.05), 'AUTO'), ((0.5, 0.85), 'AUTO'), ((0, 0.45), 'VECTOR'), ((-0.5, 0.85), 'AUTO'), ((-0.95, 0.05), 'AUTO')]
    sp.bezier_points.add(len(pts) - 1)
    for bp, (co, t) in zip(sp.bezier_points, pts):
        bp.co = (co[0], co[1], 0)
        bp.handle_left_type = bp.handle_right_type = t
    sp.use_cyclic_u = True
    o = bpy.data.objects.new('heart', cu)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(material)
    o.rotation_euler = (math.pi / 2, 0, 0)
    return o


def setup_render(size, ortho_scale, cam_loc, cam_rot):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 64
    sc.cycles.use_denoising = False
    sc.render.resolution_x = sc.render.resolution_y = size
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = ortho_scale
    cam.location = cam_loc
    cam.rotation_euler = cam_rot
    sc.collection.objects.link(cam)
    sc.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.2
    sun.data.color = (1.0, 0.92, 0.8)
    sun.rotation_euler = (0.7, -0.5, -0.4)
    sc.collection.objects.link(sun)
    w = bpy.data.worlds.new('w')
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.75, 0.65, 0.75, 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.9
    sc.world = w


def render(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print('RENDERED', path)


def build_icons():
    for name, col in (('heart_full', '#ff7f9a'), ('heart_empty', '#e8c9a0')):
        reset()
        MATS.clear()
        setup_render(128, 2.5, (0, -6, 0), (math.pi / 2, 0, 0))
        heart_mesh(mat('H', srgb(col), 0.35))
        render(os.path.join(ICONS, name + '.png'))
    for name, happy in (('mochi_icon', True), ('mochi_big', True)):
        reset()
        MATS.clear()
        size = 128 if name == 'mochi_icon' else 512
        setup_render(size, 1.25, (0, -6, 3.3), (math.radians(62), 0, 0))
        o = build_mochi(happy=True)
        o.location.z -= 0.18
        render(os.path.join(ICONS, name + '.png'))
    print('icons done')


import sys
mode = sys.argv[-1]
if mode == 'icons':
    build_icons()
else:
    reset()
    build_blocks()
    build_mochi(False)
    build_mochi(True)
    build_cat()
    build_knife()
    build_pickups()
    build_door()
    build_decor()
    print('ALL MODELS DONE')
