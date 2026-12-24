"""Renders a line-up of dressed people from people.npz: -- <people.npz> <out.png> [lod] [body|face|back]"""
import bpy, sys, math, numpy as np
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]; D = np.load(a[0]); lod = a[2] if len(a) > 2 else '0'; view = a[3] if len(a) > 3 else 'body'
hexc = lambda h: [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
SK = ['#c98e66', '#e7b994', '#8f5a3a', '#d39a72']
def pal(skin, hair, shirt, pants, shoes, hat='#c62f3a'):
    s = hexc(skin); return [s, [s[0] * .8, s[1] * .56, s[2] * .54], hexc(hair), hexc('#dcd7cf'), hexc('#3b2616'), [.02] * 3, hexc(shirt), hexc(pants), hexc(shoes), hexc('#f0eee8'), hexc(hat), hexc('#3a2a1c')]
PEOPLE = [
 ('m', 'head eyes brows foreArm upperArm tee pants shoes hairShort', pal('#c98e66', '#16110e', '#1fa3a8', '#c8b48a', '#f2f2f2')),
 ('f', 'head eyes brows foreArm upperArm tee skirt leg sandals foot hairLong', pal('#e7b994', '#2b1d15', '#f0c14a', '#5b2e3b', '#7a5a3a')),
 ('m', 'head eyes brows foreArm shirtLong sarong foot sandals udeng', pal('#b9784f', '#16110e', '#f2f2ee', '#5b4636', '#3a2a1c', '#f2f2ee')),
 ('f', 'head eyes brows foreArm upperArm tank chestSkin shorts leg shoes hairBun', pal('#d39a72', '#4a3122', '#d94f4f', '#4b5d73', '#f2f2f2')),
 ('m', 'head eyes brows foreArm upperArm tee shorts leg shoes cap shades hairBuzz', pal('#8f5a3a', '#16110e', '#ececec', '#3d4a3a', '#2f3e5a')),
 ('f', 'head eyes brows foreArm shirtLong pants shoes hairBob', pal('#f3d4bb', '#6b4a2b', '#7a8fb5', '#1e1e22', '#c8b48a')),
 ('m', 'head eyes brows foreArm upperArm tank chestSkin shorts leg foot sandals hairCurly', pal('#d39a72', '#2b1d15', '#46a06a', '#e8b04a', '#1c1c1c')),
]
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene
mat = bpy.data.materials.new('m'); nt = mat.node_tree; mat.use_nodes = True; nt = mat.node_tree
at = nt.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'C'; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); nt.links.new(at.outputs[0], b.inputs['Base Color']); b.inputs['Roughness'].default_value = .65
for k, (sex, parts, pl) in enumerate(PEOPLE):
    V = []; F = []; C = []; N = []; o = 0
    for q in parts.split():
        key = '%s/%s/%s/' % (sex, lod, q)
        if key + 'v' not in D: continue
        v = D[key + 'v']; V.append(v); F += [tuple(i + o for i in t) for t in D[key + 'f']]; N.append(D[key + 'n']); C.append(np.array(pl)[D[key + 's']] * D[key + 'a'][:, None]); o += len(v)
    V = np.vstack(V); C = np.vstack(C); N = np.vstack(N)
    turn = {'body': .45 * (-1) ** k, 'face': .5 * (-1) ** k, 'back': math.pi + .5}[view]
    P = np.stack([-V[:, 2], -V[:, 0], V[:, 1]], 1); NN = np.stack([-N[:, 2], -N[:, 0], N[:, 1]], 1)
    me = bpy.data.meshes.new('p'); me.from_pydata([tuple(p) for p in P], [], F); me.materials.append(mat)
    ca = me.color_attributes.new('C', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', np.hstack([np.clip(C, 0, 1) ** 2.2, np.ones((len(C), 1))]).ravel())
    me.normals_split_custom_set_from_vertices([tuple(p) for p in NN])
    ob = bpy.data.objects.new('p', me); S.collection.objects.link(ob); ob.rotation_euler = (0, 0, turn); ob.location = (k * (6.4 if view != 'face' else 3.1), 0, 0)
n = len(PEOPLE); cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); S.collection.objects.link(cam); S.camera = cam; cam.data.type = 'ORTHO'; cam.rotation_euler = (math.pi / 2, 0, 0)
if view == 'face': cam.location = ((n - 1) * 1.55, -60, 16.4); cam.data.ortho_scale = n * 3.1; S.render.resolution_x = 2000; S.render.resolution_y = 380 * 1
else: cam.location = ((n - 1) * 3.2, -60, 8.9); cam.data.ortho_scale = n * 6.5; S.render.resolution_x = 2000; S.render.resolution_y = 850
if view == 'face': S.render.resolution_y = 330 * 1 + 70
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.55, .65, .8, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .7
su = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); su.data.energy = 3.2; su.rotation_euler = (.9, 0, .7); S.collection.objects.link(su)
S.render.engine = 'BLENDER_EEVEE'; S.view_settings.view_transform = 'Standard'; S.render.filepath = a[1]; bpy.ops.render.render(write_still=True)
