"""Neon Coast City - imports the exported models into Unreal and builds the level.
     ue python <project.uproject> tools/unreal/import.py -AllowCommandletRendering
Reads <project>/Import (written by export.js). A run that worked ends with
"NEON DONE": check for it, Unreal can quit early with exit code 0. It replaces
/Game/Neon and /Game/Maps/Bali. Game (x, y up, z) in 10 cm -> Unreal (x, z, y) in cm."""
import unreal, json, os, math, glob

ROOT = unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir())
IMP = os.path.join(ROOT, 'Import')
EAL, MEL = unreal.EditorAssetLibrary, unreal.MaterialEditingLibrary
TOOLS = unreal.AssetToolsHelpers.get_asset_tools()
SCENE = json.load(open(os.path.join(IMP, 'scene.json')))
log = lambda *a: unreal.log('NEON ' + ' '.join(str(x) for x in a))


def compile_material(m):
    """Without a renderer (plain `ue python`) materials are only saved; Unreal
    compiles them when the project is opened or this runs with rendering."""
    global COMPILED
    if COMPILED:
        try:
            MEL.recompile_material(m)
        except RuntimeError as e:
            if 'no renderer' not in str(e):
                raise
            COMPILED = False
            unreal.log_warning('NEON no renderer: materials are saved uncompiled')


COMPILED = True


def load_files(files, dest):
    tasks = []
    for f in files:
        t = unreal.AssetImportTask()
        t.filename, t.destination_path = f, dest
        t.automated, t.replace_existing, t.save = True, True, False
        tasks.append(t)
    TOOLS.import_asset_tasks(tasks)


# ---------------- materials ----------------
def material(name, tex=None, masked=False, rough=0.85, metal=0.0, spec=0.3, glow=0.0, tinted=False, skinned=False, mode=''):
    # mode 'sign': the texture is only a cut-out; 'canopy': its alpha fades to a dark leaf core
    m = TOOLS.create_asset(name, '/Game/Neon/Materials', unreal.Material, unreal.MaterialFactoryNew())
    m.set_editor_property('two_sided', True)
    if masked:
        m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_MASKED)
        m.set_editor_property('opacity_mask_clip_value', 0.3)
    if skinned:
        m.set_editor_property('used_with_skeletal_mesh', True)
    else:
        m.set_editor_property('used_with_instanced_static_meshes', True)
    E = lambda c, x, y: MEL.create_material_expression(m, c, x, y)
    vc = E(unreal.MaterialExpressionVertexColor, -900, 0)
    col, pin = vc, ''
    if tinted:       # vertex alpha 0 = takes the building's colour (per-instance data 0..2)
        cd = E(unreal.MaterialExpressionPerInstanceCustomData3Vector, -900, 250)
        cd.set_editor_property('const_default_value', unreal.LinearColor(1, 1, 1, 1))
        mul = E(unreal.MaterialExpressionMultiply, -650, 150)
        MEL.connect_material_expressions(vc, '', mul, 'A'); MEL.connect_material_expressions(cd, '', mul, 'B')
        lp = E(unreal.MaterialExpressionLinearInterpolate, -450, 50)
        MEL.connect_material_expressions(mul, '', lp, 'A'); MEL.connect_material_expressions(vc, '', lp, 'B')
        MEL.connect_material_expressions(vc, 'A', lp, 'Alpha')
        col = lp
    pw = E(unreal.MaterialExpressionPower, -250, 50)      # the game stores display colours
    pw.set_editor_property('const_exponent', 2.2)
    MEL.connect_material_expressions(col, pin, pw, 'Base')
    out = pw
    if tex:
        ts = E(unreal.MaterialExpressionTextureSample, -450, 350)
        ts.set_editor_property('texture', tex)
        mul = E(unreal.MaterialExpressionMultiply, -100, 150)
        MEL.connect_material_expressions(pw, '', mul, 'A'); MEL.connect_material_expressions(ts, 'RGB', mul, 'B')
        out = mul
        if mode == 'sign':
            out = pw
        elif mode == 'canopy':
            dark = E(unreal.MaterialExpressionConstant3Vector, -450, 600)
            dark.set_editor_property('constant', unreal.LinearColor(0.035, 0.09, 0.03, 1))
            out = E(unreal.MaterialExpressionLinearInterpolate, 50, 250)
            MEL.connect_material_expressions(dark, '', out, 'A'); MEL.connect_material_expressions(ts, 'RGB', out, 'B')
            MEL.connect_material_expressions(ts, 'A', out, 'Alpha')
        if masked:
            MEL.connect_material_property(ts, 'A', unreal.MaterialProperty.MP_OPACITY_MASK)
    MEL.connect_material_property(out, '', unreal.MaterialProperty.MP_BASE_COLOR)
    for v, prop in ((rough, unreal.MaterialProperty.MP_ROUGHNESS), (metal, unreal.MaterialProperty.MP_METALLIC), (spec, unreal.MaterialProperty.MP_SPECULAR)):
        c = E(unreal.MaterialExpressionConstant, -250, 500)
        c.set_editor_property('r', v)
        MEL.connect_material_property(c, '', prop)
    if glow:
        g = E(unreal.MaterialExpressionMultiply, 0, 300)
        g.set_editor_property('const_b', glow)
        MEL.connect_material_expressions(out, '', g, 'A')
        MEL.connect_material_property(g, '', unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    compile_material(m)
    return m


def water_material():
    m = TOOLS.create_asset('M_water', '/Game/Neon/Materials', unreal.Material, unreal.MaterialFactoryNew())
    c = MEL.create_material_expression(m, unreal.MaterialExpressionConstant3Vector, -300, 0)
    c.set_editor_property('constant', unreal.LinearColor(0.012, 0.10, 0.13, 1))
    MEL.connect_material_property(c, '', unreal.MaterialProperty.MP_BASE_COLOR)
    r = MEL.create_material_expression(m, unreal.MaterialExpressionConstant, -300, 200)
    r.set_editor_property('r', 0.12)
    MEL.connect_material_property(r, '', unreal.MaterialProperty.MP_ROUGHNESS)
    compile_material(m)
    return m


def build_materials():
    for f in sorted(glob.glob(IMP + '/textures/*.png')):
        load_files([f], '/Game/Neon/Textures')
    M = {
        'surface': material('M_surface', tinted=True), 'brick': material('M_brick', tinted=True, rough=0.95),
        'glass': material('M_glass', tinted=True, rough=0.08, metal=0.4, spec=0.8), 'glow': material('M_glow', tinted=True, glow=2.0),
        'pool': material('M_pool', rough=0.05), 'skin': material('M_skin', rough=0.5, skinned=True),
        'eye': material('M_eye', rough=0.08, spec=0.6, skinned=True), 'hair': material('M_hair', rough=0.45, skinned=True),
        'cloth': material('M_cloth', rough=0.95, spec=0.1, skinned=True), 'water': water_material(),
    }
    for f in glob.glob(IMP + '/textures/*.png'):
        n = os.path.basename(f)[:-4]
        t = unreal.load_asset('/Game/Neon/Textures/' + n)
        if t is None:
            raise RuntimeError('texture not imported: ' + n)
        M['T_' + n] = material('M_T_' + n, tex=t, masked=n in ('frond', 'leaves', 'signs'), glow=3.0 if n == 'signs' else 0.0, mode='sign' if n == 'signs' else '')
    M['T_canopy'] = material('M_canopy', tex=unreal.load_asset('/Game/Neon/Textures/leaves'), mode='canopy')
    return M


# ---------------- meshes ----------------
def find(folder, cls, name=None):
    for p in EAL.list_assets(folder, True):
        a = unreal.load_asset(p.split('.')[0])
        if isinstance(a, cls) and (name is None or a.get_name() == name):
            yield a


def assign(mesh, M):
    """Slots keep the material names of the glTF file."""
    skel = isinstance(mesh, unreal.SkeletalMesh)
    mats = list(mesh.materials if skel else mesh.static_materials)
    for i, s in enumerate(mats):
        n = str(s.material_slot_name)
        if n not in M:
            raise RuntimeError('%s: unknown material slot %s' % (mesh.get_name(), n))
        if skel:
            s.set_editor_property('material_interface', M[n])
        else:
            mesh.set_material(i, M[n])
    if skel:
        mesh.set_editor_property('materials', mats)
    else:            # Nanite thins out island-sized meshes until palms lose their leaves
        ns = mesh.get_editor_property('nanite_settings')
        ns.set_editor_property('enabled', False)
        mesh.set_editor_property('nanite_settings', ns)


# ---------------- level ----------------
V = lambda x, y, z: unreal.Vector(x * 10, z * 10, y * 10)      # game -> Unreal
ACT = None


def spawn(cls, loc, rot=None, label=None):
    a = ACT.spawn_actor_from_class(cls, loc, rot or unreal.Rotator(0, 0, 0))
    if label:
        a.set_actor_label(label)
    return a


def instances(name, mesh, data):
    a = spawn(unreal.Actor, unreal.Vector(0, 0, 0), label='Kit_' + name)
    sub = unreal.get_engine_subsystem(unreal.SubobjectDataSubsystem)
    root = sub.k2_gather_subobject_data_for_instance(a)[0]
    p = unreal.AddNewSubobjectParams(parent_handle=root, new_class=unreal.HierarchicalInstancedStaticMeshComponent)
    h, why = sub.add_new_subobject(p)
    c = unreal.SubobjectDataBlueprintFunctionLibrary.get_object(unreal.SubobjectDataBlueprintFunctionLibrary.get_data(h))
    if c is None:
        raise RuntimeError('no component for %s: %s' % (name, why))
    c.set_static_mesh(mesh)
    c.set_editor_property('num_custom_data_floats', 4)
    T = []
    for o in range(0, len(data), 12):
        x, y, z, s, co, si, pitch, ln = data[o:o + 8]
        T.append(unreal.Transform(V(x, y, z), unreal.Rotator(roll=0, pitch=math.degrees(pitch), yaw=math.degrees(math.atan2(si, co))), unreal.Vector(s * ln, s, s)))
    c.add_instances(T, False, True)
    for i in range(len(T)):
        for k in range(4):
            c.set_custom_data_value(i, k, data[i * 12 + 8 + k], False)
    return len(T)


def build_level(M):
    global ACT
    LES = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    ACT = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if EAL.does_asset_exist('/Game/Maps/Bali'):
        LES.load_level('/Game/Maps/Bali')
        for a in ACT.get_all_level_actors():
            ACT.destroy_actor(a)
    else:
        LES.new_level('/Game/Maps/Bali')
    kit = {m.get_name()[3:]: m for m in find('/Game/Neon/Kit', unreal.StaticMesh)}
    n = sum(instances(k, kit[k], d) for k, d in SCENE['kit'].items())
    maps = {m.get_name(): m for m in find('/Game/Neon/Map', unreal.StaticMesh)}
    for k in SCENE['map']:
        a = spawn(unreal.StaticMeshActor, unreal.Vector(0, 0, 0), label=k)
        a.static_mesh_component.set_static_mesh(maps[k])
    w, h = SCENE['size']
    a = spawn(unreal.StaticMeshActor, V(w / 2, SCENE['water'], h / 2), label='Sea')
    a.static_mesh_component.set_static_mesh(unreal.load_asset('/Engine/BasicShapes/Plane'))
    a.static_mesh_component.set_material(0, M['water'])
    a.set_actor_scale3d(unreal.Vector(4000, 4000, 1))

    # sun, sky, haze
    sun = spawn(unreal.DirectionalLight, unreal.Vector(0, 0, 9000), unreal.Rotator(roll=0, pitch=-42, yaw=-125), 'Sun')
    sc = sun.get_component_by_class(unreal.DirectionalLightComponent)
    sc.set_mobility(unreal.ComponentMobility.MOVABLE); sc.set_intensity(8.0)
    sc.set_editor_property('atmosphere_sun_light', True)
    spawn(unreal.SkyAtmosphere, unreal.Vector(0, 0, 0), label='Atmosphere')
    sky = spawn(unreal.SkyLight, unreal.Vector(0, 0, 9000), label='SkyLight').get_component_by_class(unreal.SkyLightComponent)
    sky.set_mobility(unreal.ComponentMobility.MOVABLE); sky.set_editor_property('real_time_capture', True)
    fog = spawn(unreal.ExponentialHeightFog, unreal.Vector(0, 0, 0), label='Haze').get_component_by_class(unreal.ExponentialHeightFogComponent)
    fog.set_editor_property('fog_density', 0.004)

    # people at the crossing where the game starts, each playing a loop
    sx, sy, sz = SCENE['spawn']
    line = [('Player', 'Idle', 0, 0), ('Ayu', 'Walk', 14, -14), ('Wayan', 'Idle', 6, 12), ('Sari', 'Idle', 10, 21), ('Ketut', 'Walk', 22, 30), ('Dewi', 'Walk', 12, -26), ('Komang', 'Run', 34, -6)]
    for nm, an, dx, dz in line:
        mesh = next(find('/Game/Neon/People/' + nm, unreal.SkeletalMesh))
        seq = [q for q in find('/Game/Neon/People/' + nm, unreal.AnimSequence) if q.get_name().endswith(an)]
        if not seq:
            raise RuntimeError('no %s animation for %s' % (an, nm))
        a = spawn(unreal.SkeletalMeshActor, V(sx + dx, sy, sz + dz), label=nm)
        c = a.skeletal_mesh_component
        c.set_skinned_asset_and_update(mesh)
        c.set_animation_mode(unreal.AnimationMode.ANIMATION_SINGLE_NODE)
        c.override_animation_data(seq[0], True, True, 0.0, 1.0)
    spawn(unreal.PlayerStart, V(sx + 60, sy + 12, sz), unreal.Rotator(roll=0, pitch=0, yaw=180), 'PlayerStart')
    # viewpoints, photographed by shot.py
    for nm, eye, at, fov in (('people', (75, 15, 0), (10, 9, 0), 50), ('street', (-60, 40, 20), (300, 40, 40), 70), ('aerial', (-300, 420, 500), (300, 20, -200), 60)):
        e, t = V(sx + eye[0], eye[1], sz + eye[2]), V(sx + at[0], at[1], sz + at[2])
        c = spawn(unreal.CameraActor, e, unreal.MathLibrary.find_look_at_rotation(e, t), 'Shot_' + nm)
        c.tags = [nm]
        c.camera_component.set_editor_property('field_of_view', fov)
        c.camera_component.set_editor_property('constrain_aspect_ratio', False)
    LES.save_current_level()
    return n


def main():
    if EAL.does_directory_exist('/Game/Neon'):
        EAL.delete_directory('/Game/Neon')
    M = build_materials()
    log('materials', len(M))
    load_files(sorted(glob.glob(IMP + '/kit/*.glb')), '/Game/Neon/Kit')
    load_files(sorted(glob.glob(IMP + '/map/*.glb')), '/Game/Neon/Map')
    for f in sorted(glob.glob(IMP + '/people/*.glb')):
        load_files([f], '/Game/Neon/People/' + os.path.basename(f)[:-4])
    ns = nk = 0
    for m in find('/Game/Neon', unreal.StaticMesh):
        assign(m, M); ns += 1
    for m in find('/Game/Neon/People', unreal.SkeletalMesh):
        assign(m, M); nk += 1
    log('static meshes', ns, 'characters', nk, 'animations', len(list(find('/Game/Neon/People', unreal.AnimSequence))))
    log('instances', build_level(M))
    EAL.save_directory('/Game/Neon', False, True)
    log('DONE', 'materials compiled' if COMPILED else 'materials NOT compiled')


main()
