# 把 Poly Haven 照片扫描树烘成“可重新打光的贴图卡”：每个视角输出 固有色+透明度、法线(相机空间)+AO+叶子遮罩
# blender -b --factory-startup --python bake_tree.py -- <tree.gltf> <输出目录> <名字> [视角数=3] [像素=1024] [bare=0]
import bpy, sys, math, os
import numpy as np
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]
src, outd, name = a[0], a[1], a[2]
nviews = int(a[3]) if len(a) > 3 else 3
px = int(a[4]) if len(a) > 4 else 1024
os.makedirs(outd, exist_ok=True)
for _o in list(bpy.data.objects): bpy.data.objects.remove(_o, do_unlink=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
LEAFW = ('leaf', 'leaves', 'needle', 'flower', 'blossom', 'petal', 'foliage', 'twig')
leafmats = set()
for o in meshes:
    for s in o.material_slots:
        m = s.material
        if not m: continue
        isleaf = any(w in m.name.lower() for w in LEAFW)
        print('MAT', m.name, 'blend', m.blend_method, 'leaf' if isleaf else 'bark')
        if isleaf: leafmats.add(m.name)
        m.pass_index = 1 if isleaf else 2
def bbox(objs):
    mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3)
    for o in objs:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c); mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
    return mn, mx
multi = len(meshes) > 1
shots = []   # (要显示的物体, 角度)
if multi:
    shots = [([o], 0.0) for o in meshes]; nviews = len(meshes)
else:
    shots = [(meshes, 2 * math.pi * i / nviews) for i in range(nviews)]
# 统一画幅：取所有镜头里最大的宽高，保证每个视角像素尺寸一致
dims = []
for objs, ang in shots:
    mn, mx = bbox(objs); dims.append(mx - mn)
mn, mx = bbox(meshes)
size = Vector((max(d.x for d in dims), max(d.y for d in dims), max(d.z for d in dims))); ctr = (mn + mx) / 2
print('BBOX', tuple(round(v, 2) for v in mn), tuple(round(v, 2) for v in mx), 'views', nviews)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.use_denoising = True
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'OPTIX'; prefs.get_devices()
    for d in prefs.devices: d.use = True
    sc.cycles.device = 'GPU'
except Exception as e: print('GPU?', e)
sc.render.film_transparent = True
vl = sc.view_layers[0]
vl.use_pass_diffuse_color = True; vl.use_pass_normal = True; vl.use_pass_ambient_occlusion = True; vl.use_pass_material_index = True
vl.pass_alpha_threshold = 0.5
sc.world = bpy.data.worlds.new('w'); sc.world.use_nodes = True
sc.world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
sc.world.light_settings.distance = max(size) * 0.08  # AO 距离
# 正交相机：画面高度覆盖整棵树，宽度按树冠
W = max(size.x, size.y) * 1.04; H = size.z * 1.04
aspect = W / H
rx = int(round(px * min(1.0, aspect) / 8)) * 8 or 8
sc.render.resolution_x = max(64, int(px * aspect / 8) * 8) if aspect < 1 else px
sc.render.resolution_y = px if aspect < 1 else int(px / aspect / 8) * 8
sc.render.resolution_percentage = 100
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = max(W, H)
cam.data.sensor_fit = 'AUTO'
# 合成：用 OpenEXR 多层输出原始数据
sc.render.image_settings.media_type = 'MULTI_LAYER_IMAGE'; sc.render.image_settings.file_format = 'OPEN_EXR_MULTILAYER'; sc.render.image_settings.color_depth = '16'
info = dict(name=name, w=sc.render.resolution_x, h=sc.render.resolution_y, height_m=size.z, width_m=W, views=nviews)
bare = len(a) > 5 and a[5] == '1'
if bare:
    for o in meshes:
        for s in o.material_slots:
            if s.material and s.material.name in leafmats:
                # 叶子材质换成全透明
                m = s.material; nt = m.node_tree
                outn = [n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'][0]
                tr = nt.nodes.new('ShaderNodeBsdfTransparent'); nt.links.new(tr.outputs[0], outn.inputs[0])
for i, (objs, ang) in enumerate(shots):
    for o in meshes: o.hide_render = o not in objs
    omn, omx = bbox(objs); octr = (omn + omx) / 2
    # 相机：先绕 x 转 90° 让它朝 +y 看，再绕 z 转 ang；视线 d = (-sin, cos, 0)
    d = Vector((-math.sin(ang), math.cos(ang), 0))
    cam.rotation_euler = (math.pi / 2, 0, ang)
    cam.location = octr - d * (max(size) * 3); cam.location.z = omn.z + size.z * 1.04 / 2 - size.z * 0.02
    cam.data.clip_end = max(size) * 8
    sc.render.filepath = os.path.join(outd, f'{name}{"_bare" if bare else ""}_v{i}.exr')
    bpy.ops.render.render(write_still=True)
    info[f'rot{i}'] = [list(r) for r in cam.matrix_world.to_3x3()]
    info[f'h{i}'] = (omx.z - omn.z) / (size.z * 1.04)      # 这个视角的树占画面高度的比例
info['views'] = nviews
import json
with open(os.path.join(outd, f'{name}{"_bare" if bare else ""}.json'), 'w') as f: json.dump(info, f)
print('BAKED', name, info['w'], info['h'])
