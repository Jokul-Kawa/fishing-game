# 用 Blender 减面（能跨 UV 缝合并）：blender -b --python decimate.py -- 输入.gltf 输出.glb 比例
import bpy, sys
a = sys.argv[sys.argv.index('--') + 1:]
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.import_scene.gltf(filepath=a[0])
for o in bpy.context.scene.objects:
    if o.type == 'MESH':
        m = o.modifiers.new('d', 'DECIMATE'); m.ratio = float(a[2])
        bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='d')
        print('TRIS', o.name, sum(len(p.vertices) - 2 for p in o.data.polygons))
bpy.ops.export_scene.gltf(filepath=a[1], export_format='GLB')
