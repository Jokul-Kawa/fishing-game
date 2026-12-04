# 用 Blender Studio 的 CC0 写实手部基础网格做蒙皮手：按手指分段面组的交界环定关节 → 建骨架 → 自动权重 → 导出 glb
# blender -b --factory-startup --python rig_hand.py -- <bundle.blend> <out.glb>
import bpy, bmesh, sys
from mathutils import Vector
argv = sys.argv[sys.argv.index('--') + 1:]
blend, out = argv[0], argv[1]
with bpy.data.libraries.load(blend) as (src, dst): dst.objects = ['Hand  - Realistic']
o = dst.objects[0]; bpy.context.scene.collection.objects.link(o)
# 素材里这个物体放在 x≈1.4 m 处；关节按网格局部坐标算，所以先把物体变换清零
o.parent = None; o.location = (0, 0, 0); o.rotation_euler = (0, 0, 0); o.scale = (1, 1, 1)
me = o.data
fsd = me.attributes['.sculpt_face_set'].data
FS = [fsd[p.index].value for p in me.polygons]
# 交界环中心
def ring(a, b):
    va = {v for p in me.polygons if FS[p.index] == a for v in p.vertices}
    vb = {v for p in me.polygons if FS[p.index] == b for v in p.vertices}
    vv = va & vb
    return sum((me.vertices[v].co for v in vv), Vector()) / len(vv)
def ext(a, b, k): return b + (b - a) * k
PALM, NAIL = 24, 10
fingers = {  # 名字: [近节, 中节, 远节] 面组
    'index': [19, 16, 3], 'middle': [18, 15, 4], 'ring': [17, 14, 5], 'pinky': [13, 12, 11],
}
J = {}
for nm, (p1, p2, p3) in fingers.items():
    mcp, pip, dip, nail = ring(PALM, p1), ring(p1, p2), ring(p2, p3), ring(p3, NAIL)
    J[nm] = [mcp, pip, dip, ext(dip, nail, 0.75)]
t_cmc_ring, t_mcp, t_ip, t_nail = ring(PALM, 23), ring(23, 22), ring(22, 21), ring(21, NAIL)
# 网格局部坐标：手指朝 -z，拇指在 +x
wrist = Vector((0.004, 0.004, -0.02)); elbow = Vector((0.0, 0.0, 0.075))
t_cmc = wrist.lerp(t_cmc_ring, 0.45) + Vector((0.006, 0.004, 0))
J['thumb'] = [t_cmc, t_mcp, t_ip, ext(t_ip, t_nail, 0.8)]
print('JOINTS', {k: [tuple(round(x, 4) for x in v) for v in vs] for k, vs in J.items()})

# 先细分：多分辨率第 1 级应用 + 再细分 1 级（约 1.3 万顶点，指节轮廓圆润）
bpy.context.view_layer.objects.active = o; o.select_set(True)
for m in list(o.modifiers):
    if m.type == 'MULTIRES': m.levels = m.total_levels; bpy.ops.object.modifier_apply(modifier=m.name)
sub = o.modifiers.new('sub', 'SUBSURF'); sub.levels = 1; sub.render_levels = 1
bpy.ops.object.modifier_apply(modifier='sub')
me = o.data
# 指甲遮罩：面组 10 的面
fsd = me.attributes['.sculpt_face_set'].data
nail = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
cnt = [0] * len(me.vertices); nv = [0.0] * len(me.vertices)
for p in me.polygons:
    for v in p.vertices: cnt[v] += 1; nv[v] += 1.0 if fsd[p.index].value == NAIL else 0.0
# 凹度：顶点相对邻居平均位置沿法线的偏移（关节褶皱、指缝更暗）
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
cav = []
for v in bm.verts:
    if not v.link_edges: cav.append(0); continue
    avg = sum((e.other_vert(v).co for e in v.link_edges), Vector()) / len(v.link_edges)
    cav.append((avg - v.co).dot(v.normal))
bm.free()
mx = max(abs(c) for c in cav) or 1
for i, c in enumerate(cav):
    nail.data[i].color = (nv[i] / max(1, cnt[i]), max(0.0, min(1.0, 0.5 + c / mx * 2.5)), 0.0, 1.0)

# 骨架
arm = bpy.data.armatures.new('HandRig'); ao = bpy.data.objects.new('HandRig', arm)
bpy.context.scene.collection.objects.link(ao)
bpy.context.view_layer.objects.active = ao
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.edit_bones
def bone(name, h, t, parent=None, roll_up=Vector((0, 1, 0))):
    b = eb.new(name); b.head = h; b.tail = t
    b.align_roll(roll_up)
    if parent: b.parent = eb[parent]; b.use_connect = (eb[parent].tail - h).length < 1e-4
    return b
bone('forearm', elbow, wrist)
bone('hand', wrist, (J['middle'][0] + J['index'][0]) / 2 * 0.5 + wrist * 0.5, 'forearm')
for nm in ['index', 'middle', 'ring', 'pinky']:
    j = J[nm]
    bone(nm + '0', wrist.lerp(j[0], 0.25), j[0], 'hand')     # 掌骨（让手掌随指根微动）
    bone(nm + '1', j[0], j[1], nm + '0'); bone(nm + '2', j[1], j[2], nm + '1'); bone(nm + '3', j[2], j[3], nm + '2')
j = J['thumb']
bone('thumb0', j[0], j[1], 'hand'); bone('thumb1', j[1], j[2], 'thumb0'); bone('thumb2', j[2], j[3], 'thumb1')
bpy.ops.object.mode_set(mode='OBJECT')

bpy.ops.object.select_all(action='DESELECT')
o.select_set(True); ao.select_set(True); bpy.context.view_layer.objects.active = ao
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
print('VGROUPS', [g.name for g in o.vertex_groups], 'VERTS', len(o.data.vertices))
o.name = 'hand'
bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); ao.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, use_selection=True, export_format='GLB', export_skins=True, export_animations=False,
                          export_yup=True, export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_apply=False)
print('EXPORTED', out)
