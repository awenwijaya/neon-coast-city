"""Contact sheet of the building kit: -- <kit.npz> <out.png> [lod]"""
import bpy, sys, math, numpy as np
a = sys.argv[sys.argv.index('--') + 1:]; D = np.load(a[0]); lod = a[2] if len(a) > 2 else '0'
names = []; [names.append(k.split('/')[0]) for k in D if k.split('/')[0] not in names]
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene
mat = bpy.data.materials.new('m'); mat.use_nodes = True; nt = mat.node_tree; at = nt.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'C'
b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); nt.links.new(at.outputs[0], b.inputs['Base Color']); b.inputs['Roughness'].default_value = .7
cols = 10; tint = np.array([.93, .72, .45]); n = 0
for k, nm in enumerate(names):
    v = D['%s/%s/v' % (nm, lod)]; i = D['%s/%s/i' % (nm, lod)].reshape(-1, 3); p = v[:, :3]; c = v[:, 8:11] * np.where(v[:, 12:13] > .5, tint, 1)
    big = (p.max(0) - p.min(0)).max(); s = 40 / big; mid = (p.max(0) + p.min(0)) / 2; q = (p - mid) * s
    me = bpy.data.meshes.new(nm); me.from_pydata([(x, -z, y) for x, y, z in q], [], i.tolist()); me.materials.append(mat)
    ca = me.color_attributes.new('C', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', np.hstack([np.clip(c, 0, 1) ** 2.2, np.ones((len(c), 1))]).ravel())
    me.normals_split_custom_set_from_vertices([(x, -z, y) for x, y, z in v[:, 3:6]])
    o = bpy.data.objects.new(nm, me); S.collection.objects.link(o); o.location = ((k % cols) * 50, 0, -(k // cols) * 54); o.rotation_euler = (.25, 0, -.5)
rows = (len(names) + cols - 1) // cols
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); S.collection.objects.link(cam); S.camera = cam; cam.data.type = 'ORTHO'; cam.data.ortho_scale = cols * 50; cam.data.clip_end = 9999
cam.location = ((cols - 1) * 25, -400, -(rows - 1) * 27); cam.rotation_euler = (math.pi / 2, 0, 0); S.render.resolution_x = 2000; S.render.resolution_y = int(2000 * rows * 54 / (cols * 50))
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.55, .65, .8, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .7
su = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); su.data.energy = 3; su.rotation_euler = (.8, 0, .6); S.collection.objects.link(su)
S.render.engine = 'BLENDER_EEVEE'; S.view_settings.view_transform = 'Standard'; S.render.filepath = a[1]; bpy.ops.render.render(write_still=True)
