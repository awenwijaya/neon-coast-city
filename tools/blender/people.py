"""NEON COAST CITY - builds the people in Blender.

  blender -b --factory-startup --disable-autoexec -P tools/blender/people.py -- <human_base_meshes_bundle.blend> <out dir>

Input: the "Human Base Meshes" bundle by Blender Studio (CC0), the realistic
bodies by Dan Ulrich. This script poses them onto the game's skeleton, cuts
them into skin pieces and grows clothes, hair, shoes and hats around them,
adds weights, baked ambient occlusion and three levels of detail.
Output: people.npz (read by pack.py) and people.blend (for looking / Unreal).

Space: game units (1 = 10 cm), x forward, y up, z to the body's right.
"""
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Vector, Matrix, noise
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

SRC, OUT = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(OUT, exist_ok=True)

SKIN, LIPS, HAIR, WHITE, IRIS, DARK, SHIRT, PANTS, SHOES, SOLE, HAT, TRIM = range(12)
# bones; L = -z, R = +z
BONES = ['hips', 'chest', 'neck', 'head'] + [b + s for s in 'LR' for b in ('arm', 'fore', 'hand', 'fing', 'tips', 'thigh', 'shin', 'foot')]
BI = {b: i for i, b in enumerate(BONES)}

# joints measured on the base meshes in metres: (side, forward, up)
JOINT = {
    'm': dict(s=10.45, hip=(.095, .015, .86), knee=(.140, .0, .47), ankle=(.165, -.05, .085), toe=(.215, .12, .02),
              arm=(.185, -.02, 1.33), elbow=(.306, .0, 1.065), wrist=(.377, .073, .86), knuck=(.408, .112, .795), mid=(.42, .135, .757),
              chest=(0, .03, .98), neck=(0, .0, 1.43), head=(0, .035, 1.52), eye=(.0329, .1222, 1.5737)),
    'f': dict(s=10.70, hip=(.095, .005, .84), knee=(.116, .0, .44), ankle=(.133, -.035, .08), toe=(.172, .11, .02),
              arm=(.165, .0, 1.315), elbow=(.265, -.022, 1.07), wrist=(.366, .04, .825), knuck=(.394, .078, .765), mid=(.402, .10, .735),
              chest=(0, .02, .98), neck=(0, .012, 1.41), head=(0, .03, 1.48), eye=(.0329, .1219, 1.5344)),
}
THIGH, SHIN, HIP_Y, ANKLE_Y, UARM, FARM = 4.25, 4.0, 9.05, 0.8, 2.95, 2.55
HIP_Z = 0.86


def sst(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class M:
    """A mesh as arrays: v (n,3), f list of index tuples, w (n, bones), slot (n,)"""
    def __init__(s, v, f, w=None, slot=SKIN):
        s.v = np.asarray(v, float); s.f = [tuple(q) for q in f]
        s.w = w if w is not None else np.zeros((len(s.v), len(BONES)))
        s.slot = np.full(len(s.v), slot) if np.isscalar(slot) else np.asarray(slot)
        s.shade = np.ones(len(s.v)); s.nrm = None

    def sub(s, keep):
        """keep: bool per vertex; faces with all vertices kept survive"""
        f = [q for q in s.f if all(keep[i] for i in q)]
        used = np.zeros(len(s.v), bool)
        for q in f: used[list(q)] = True
        m = np.cumsum(used) - 1
        r = M(s.v[used], [tuple(m[i] for i in q) for q in f], s.w[used].copy(), s.slot[used].copy())
        r.shade = s.shade[used].copy()
        return r

    def normals(s):
        n = np.zeros_like(s.v)
        for q in s.f:
            p = s.v[list(q)]
            c = np.zeros(3)
            for i in range(1, len(q) - 1): c += np.cross(p[i] - p[0], p[i + 1] - p[0])
            for i in q: n[i] += c
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)

    def edges(s):
        cnt = {}
        for q in s.f:
            for i in range(len(q)):
                e = (q[i], q[(i + 1) % len(q)]); k = (min(e), max(e)); cnt.setdefault(k, []).append(e)
        return cnt

    def smooth(s, it, lam=0.5, pin_border=True, mask=None):
        E = s.edges(); k = np.array(list(E.keys()))
        border = np.zeros(len(s.v), bool)
        for a, b in E.items():
            if len(b) == 1: border[list(a)] = True
        bk = np.array([a for a, b in E.items() if len(b) == 1]) if border.any() else np.zeros((0, 2), int)
        deg = np.bincount(k.ravel(), minlength=len(s.v)).astype(float)
        bdeg = np.bincount(bk.ravel(), minlength=len(s.v)).astype(float) if len(bk) else deg
        for _ in range(it):
            a = np.zeros_like(s.v)
            np.add.at(a, k[:, 0], s.v[k[:, 1]]); np.add.at(a, k[:, 1], s.v[k[:, 0]])
            a /= np.maximum(deg, 1)[:, None]
            if len(bk):   # border loops are smoothed along themselves
                q = np.zeros_like(s.v)
                np.add.at(q, bk[:, 0], s.v[bk[:, 1]]); np.add.at(q, bk[:, 1], s.v[bk[:, 0]])
                q /= np.maximum(bdeg, 1)[:, None]; a[border] = q[border]
            d = (a - s.v) * lam
            if mask is not None: d *= mask[:, None]
            s.v += d
        return s

    def subdivide(s, n=1):
        me = bpy.data.meshes.new('t'); me.from_pydata([tuple(p) for p in s.v], [], s.f)
        bm = bmesh.new(); bm.from_mesh(me)
        ob = None
        for _ in range(n):
            bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True, smooth=0.8)
        v = np.array([p.co for p in bm.verts]); f = [[p.index for p in q.verts] for q in bm.faces]
        bm.free(); bpy.data.meshes.remove(me)
        return M(v, f, s.lookup(v)[0], s.lookup(v)[1])

    def lookup(s, pts):
        kd = KDTree(len(s.v))
        for i, p in enumerate(s.v): kd.insert(p, i)
        kd.balance()
        w = np.zeros((len(pts), len(BONES))); sl = np.zeros(len(pts), int); sh = np.zeros(len(pts))
        for i, p in enumerate(pts):
            r = kd.find_n(p, 4); t = 0
            sl[i] = s.slot[r[0][1]]
            for co, j, d in r:
                k = 1 / (d + 1e-3); w[i] += s.w[j] * k; sh[i] += s.shade[j] * k; t += k
            w[i] /= t; sh[i] /= t
        return w, sl, sh

    def relax(s, it=10):
        """evens out the open borders (necklines, hems) without touching the rest"""
        bk = np.array([a for a, b in s.edges().items() if len(b) == 1])
        if not len(bk): return s
        d = np.maximum(np.bincount(bk.ravel(), minlength=len(s.v)), 1)[:, None]; on = np.bincount(bk.ravel(), minlength=len(s.v)) > 0
        for i in range(it * 2):
            q = np.zeros_like(s.v); np.add.at(q, bk[:, 0], s.v[bk[:, 1]]); np.add.at(q, bk[:, 1], s.v[bk[:, 0]])
            s.v[on] += (q / d - s.v)[on] * (.5 if i % 2 == 0 else -.47)
        return s

    def hem(s, depth=0.14, up=0.0, which=None):
        """folds every open border inwards, so cloth has a visible thickness"""
        n = s.normals(); E = [b[0] for a, b in s.edges().items() if len(b) == 1]
        if which is not None: E = [e for e in E if which(s.v[e[0]])]
        idx = {}
        v = list(s.v); w = list(s.w); sl = list(s.slot)
        for a, b in E:
            for i in (a, b):
                if i not in idx:
                    idx[i] = len(v); p = s.v[i] - n[i] * depth; p = p + np.array([0, up, 0]); v.append(p); w.append(s.w[i]); sl.append(s.slot[i])
        f = s.f + [(b, a, idx[a], idx[b]) for a, b in E]
        return M(v, f, np.array(w), np.array(sl))

    def to_mesh(s, name):
        me = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in s.v], [], s.f); me.validate(); me.update()
        return me


def join(ms):
    v, f, w, sl, sh, o = [], [], [], [], [], 0
    for m in ms:
        v.append(m.v); w.append(m.w); sl.append(m.slot); sh.append(m.shade); f += [tuple(i + o for i in q) for q in m.f]; o += len(m.v)
    r = M(np.vstack(v), f, np.vstack(w), np.concatenate(sl)); r.shade = np.concatenate(sh); return r


def mirror(m):
    v = m.v * [1, 1, -1]; w = m.w.copy(); a, b = BI['armL'], BI['armR']
    w[:, a:a + 8] = m.w[:, b:b + 8]; w[:, b:b + 8] = m.w[:, a:a + 8]
    r = M(v, [tuple(reversed(q)) for q in m.f], w, m.slot.copy()); r.shade = m.shade.copy(); return r


def nz(p, s, o=0.0): return noise.noise(Vector((p[0] * s + o, p[1] * s, p[2] * s)))


def bone_w(n, **k):
    w = np.zeros((n, len(BONES)))
    for b, x in k.items(): w[:, BI[b]] = x
    return w / np.maximum(w.sum(1, keepdims=True), 1e-9)


# ---------------------------------------------------------------- load + pose

def load(sex):
    n = 'GEO-body_%s_realistic' % ('male' if sex == 'm' else 'female')
    with bpy.data.libraries.load(SRC) as (a, b): b.objects = [n]
    o = bpy.data.objects[n]; bpy.context.scene.collection.objects.link(o)
    o.modifiers.clear(); o.animation_data_clear(); bpy.context.view_layer.update()
    mw = o.matrix_world.copy(); o.data.transform(Matrix.Translation(-mw.translation) @ mw)
    o.parent = None; o.matrix_world = Matrix(); o.data.update()
    return o


def pose(o, sex):
    J = JOINT[sex]
    arm = bpy.data.armatures.new('a'); ao = bpy.data.objects.new('a', arm); bpy.context.scene.collection.objects.link(ao)
    bpy.context.view_layer.objects.active = ao; bpy.ops.object.mode_set(mode='EDIT')
    def P(k, s=1): x, f, z = J[k]; return Vector((x * s, -f, z))
    def bone(name, h, t):
        b = arm.edit_bones.new(name); b.head = h; b.tail = t
    bone('hips', P('hip') * Vector((0, 1, 1)) if False else Vector((0, -.015, .84)), P('chest'))
    bone('chest', P('chest'), P('neck')); bone('neck', P('neck'), P('head')); bone('head', P('head'), P('head') + Vector((0, 0, .14)))
    for sd, s in (('L', 1), ('R', -1)):          # Blender +x is the character's left
        bone('arm' + sd, P('arm', s), P('elbow', s)); bone('fore' + sd, P('elbow', s), P('wrist', s)); bone('hand' + sd, P('wrist', s), P('mid', s) + (P('mid', s) - P('wrist', s)) * .5)
        bone('thigh' + sd, P('hip', s), P('knee', s)); bone('shin' + sd, P('knee', s), P('ankle', s)); bone('foot' + sd, P('ankle', s), P('toe', s))
    bpy.ops.object.mode_set(mode='OBJECT')
    for q in bpy.context.selected_objects: q.select_set(False)
    o.select_set(True); ao.select_set(True); bpy.context.view_layer.objects.active = ao
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    v = np.array([p.co for p in o.data.vertices]); W = np.zeros((len(v), len(BONES)))
    g = {q.index: q.name for q in o.vertex_groups}
    for p in o.data.vertices:
        for q in p.groups: W[p.index, BI[g[q.group]]] = q.weight
    bad = W.sum(1) < .01
    print('weights', sex, 'unweighted', bad.sum(), 'of', len(v))
    if bad.any():
        good = np.where(~bad)[0]
        for i in np.where(bad)[0]: W[i] = W[good[np.argmin(((v[good] - v[i]) ** 2).sum(1))]]
    # the pelvis carries the seat: heat weights give the thighs too much above the crotch
    # Blender (x, y, z) -> game (-y, z, -x), scaled, hips over the origin
    s = J['s']; f0 = J['hip'][1]
    V = np.stack([(-v[:, 1] - f0) * s, v[:, 2] * s, -v[:, 0] * s], 1)
    def G(k, sd): x, f, z = J[k]; return np.array([(f - f0) * s, z * s, x * s * sd])
    T = {}
    I = np.eye(3)
    sh = np.array([G('arm', 1)[0], 13.93, G('arm', 1)[2]])
    rest = {'hips': np.array([0, HIP_Y, 0.]), 'chest': np.array([0, HIP_Y + 1.2, 0.]), 'neck': G('neck', 0), 'head': G('head', 0)}
    dy = HIP_Y - J['hip'][2] * s
    for b in ('hips', 'chest', 'neck', 'head'): T[b] = (I, np.array([0, dy * (1 if b in ('hips', 'chest') else 1), 0]))
    rest['neck'][1] += dy; rest['head'][1] += dy
    def align(a, b, sc):
        a = a / np.linalg.norm(a); b = b / np.linalg.norm(b)
        q = np.array(Vector(a).rotation_difference(Vector(b)).to_matrix())
        return (np.eye(3) + np.outer(b, b) * (sc - 1)) @ q
    down = np.array([0, -1., 0])
    def chain(b, h, t, th, tt):
        A = align(t - h, tt - th, np.linalg.norm(tt - th) / np.linalg.norm(t - h)); T[b] = (A, th - A @ h)
    for sd, z in (('L', -1), ('R', 1)):
        h, k, a, to = [G(q, z) for q in ('hip', 'knee', 'ankle', 'toe')]
        H = np.array([0, HIP_Y, HIP_Z * z]); K = H + down * THIGH; A = K + down * SHIN
        chain('thigh' + sd, h, k, H, K); chain('shin' + sd, k, a, K, A)
        yaw = (to - a) * [1, 0, 1]; R = align(yaw, np.array([1, 0, .1 * z]), 1); T['foot' + sd] = (R, A - R @ a)
        S, E, Wr, Kn = [G(q, z) for q in ('arm', 'elbow', 'wrist', 'knuck')]
        S2 = np.array([S[0], 13.93, S[2]]); E2 = S2 + down * UARM; W2 = E2 + down * FARM
        chain('arm' + sd, S, E, S2, E2); chain('fore' + sd, E, Wr, E2, W2)
        R = align(Kn - Wr, np.array([.14, -1, -.06 * z]), 1); T['hand' + sd] = (R, W2 - R @ Wr)
        for n_, p in (('thigh', H), ('shin', K), ('foot', A), ('arm', S2), ('fore', E2), ('hand', W2)): rest[n_ + sd] = p
        rest['fing' + sd] = T['hand' + sd][0] @ Kn + T['hand' + sd][1]
        rest['tips' + sd] = T['hand' + sd][0] @ G('mid', z) + T['hand' + sd][1]
    # smooth the weights a little, then linear blend
    E = np.array([tuple(e.vertices) for e in o.data.edges])
    deg = np.bincount(E.ravel(), minlength=len(v))[:, None]
    for _ in range(3):
        a = np.zeros_like(W); np.add.at(a, E[:, 0], W[E[:, 1]]); np.add.at(a, E[:, 1], W[E[:, 0]]); W = W * .5 + a / deg * .5
    W /= W.sum(1, keepdims=True)
    out = np.zeros_like(V)
    for b, (A, t) in T.items(): out += W[:, BI[b]][:, None] * (V @ A.T + t)
    # fingers: everything past the knuckles except the thumb
    for sd, z in (('L', -1), ('R', 1)):
        ax = rest['fing' + sd] - rest['hand' + sd]; L = np.linalg.norm(ax); ax /= L
        d = (out - rest['hand' + sd]) @ ax; hw = W[:, BI['hand' + sd]].copy()
        f1 = sst(L * .98, L * 1.2, d); L2 = np.linalg.norm(rest['tips' + sd] - rest['hand' + sd])
        f2 = sst(L2 * .97, L2 * 1.15, d)
        W[:, BI['hand' + sd]] = hw * (1 - f1); W[:, BI['fing' + sd]] = hw * f1 * (1 - f2); W[:, BI['tips' + sd]] = hw * f1 * f2
    m = M(out, [tuple(p.vertices) for p in o.data.polygons], W)
    # relax the armpits and the groin after the arms came down
    k = sst(.12, .4, np.minimum(W[:, BI['chest']], W[:, BI['armL']] + W[:, BI['armR']])) + sst(.12, .4, np.minimum(W[:, BI['hips']], W[:, BI['thighL']] + W[:, BI['thighR']]))
    m.smooth(6, .5, mask=np.clip(k, 0, 1))
    bpy.data.objects.remove(o); bpy.data.objects.remove(ao)
    eye = np.array([(J['eye'][1] - f0) * s, J['eye'][2] * s + dy, J['eye'][0] * s])
    return m, rest, eye, s


# ---------------------------------------------------------------- pieces

def build(sex):
    body, rest, eye, S = pose(load(sex), sex)
    fem = sex == 'f'
    V, W = body.v, body.w
    w = lambda *b: W[:, [BI[x] for x in b]].sum(1)
    armw = w('armL', 'armR', 'foreL', 'foreR', 'handL', 'handR', 'fingL', 'fingR', 'tipsL', 'tipsR')
    legw = w('thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR')
    x, y, z = V[:, 0], V[:, 1], V[:, 2]
    P = {}
    neckY = rest['neck'][1]; top = y.max(); ey = eye[1]
    print(sex, 'neck', neckY, 'top', top, 'eye', eye, 'arm z', rest['armR'])

    # ---- head: finer mesh, painted lips
    headm = body.sub((armw < .45) & (y > neckY - 1.15) & (np.abs(z) < 1.45))
    hv = headm.v
    # lips: an ellipse with a cupid's bow round the mouth line
    my = ey - .755; q = np.abs(hv[:, 2]) / (.25 if fem else .24); up_, lo_ = (.105, .13) if fem else (.075, .105)
    dy = hv[:, 1] - my; bow = 1 - .25 * np.exp(-(hv[:, 2] / .05) ** 2)
    lim = np.where(dy > 0, up_ * bow, lo_) * np.sqrt(np.clip(1 - q ** 2, 0, 1)) + .008
    headm.slot[(q < 1) & (np.abs(dy) < lim) & (hv[:, 0] > eye[0] - .1)] = LIPS
    P['head'] = headm

    # ---- eyes: front caps with iris and pupil rings
    er = .012 * S * .985
    rings = [(0, DARK), (.17, DARK), (.19, IRIS), (.42, IRIS), (.46, WHITE), (.75, WHITE), (1.15, WHITE), (1.5, WHITE)]
    def eyeball(sd):
        v, f, sl = [], [], []
        n = 14
        for r, (a, c) in enumerate(rings):
            for i in range(n):
                t = i / n * 2 * math.pi
                bulge = 1 + (.035 if a < .45 else 0)
                v.append([eye[0] + er * bulge * math.cos(a), eye[1] + er * math.sin(a) * math.sin(t), eye[2] * sd + er * math.sin(a) * math.cos(t)]); sl.append(c)
        for r in range(len(rings) - 1):
            for i in range(n):
                j = (i + 1) % n; q = (r * n + i, r * n + j, (r + 1) * n + j, (r + 1) * n + i)
                f.append(tuple(reversed(q)))
        m = M(v, f, bone_w(len(v), head=1), np.array(sl))
        c = np.array([eye[0], eye[1], eye[2] * sd])
        nn = m.normals()
        if ((m.v - c) * nn).sum() < 0: m.f = [tuple(reversed(q)) for q in m.f]
        return m
    P['eyes'] = join([eyeball(1), eyeball(-1)])

    # ---- arms, legs, feet
    P['upperArm'] = body.sub((armw > .22) & (y > rest['foreR'][1] - .5))
    P['foreArm'] = body.sub((armw > .5) & (y < rest['foreR'][1] + .6))
    P['leg'] = body.sub((legw > .35) & (y < 6.3) & (y > .75))
    P['foot'] = body.sub((legw > .5) & (y < 1.5))
    P['chestSkin'] = body.sub((armw < .92) & (y > 11.5) & (y < neckY + .3))      # seen with a tank top

    # ---- scalp-grown hair
    hd = body.sub((y > neckY + .1) & (armw < .2)).subdivide(2)
    hc = np.array([eye[0] - .80, 0])              # ear line
    def line(xx, zz):       # hairline height against forward position
        f = xx - eye[0]
        fr = ey + (.80 if not fem else .76) - .10 * np.cos(np.clip(zz / .75, -1.6, 1.6)) * 0 + .06 * np.abs(zz)
        return np.where(f > -.30, fr, np.where(f > -.62, ey + .02 + (fr - ey - .02) * sst(-.62, -.34, f), np.where(f > -1.0, ey - .12 + .14 * sst(-1., -.62, f), ey - .12 - .62 * sst(-1.0, -1.45, f))))
    earz = np.quantile(np.abs(hd.v[(hd.v[:, 1] > ey - .1) & (hd.v[:, 1] < ey + .1)][:, 2]), .985)
    def hair(thick, fnoise, nape=0.0, vol=None, cover_ear=False):
        d = hd.v[:, 1] - line(hd.v[:, 0], hd.v[:, 2]) + nape * (hd.v[:, 0] < hc[0])
        rel = hd.v[:, 0] - eye[0]
        ear = (np.abs(hd.v[:, 2]) > .72) & (hd.v[:, 1] < ey + .28) & (rel > -1.12) & (rel < -.50)
        keep = d > -.04
        if not cover_ear: keep &= ~ear
        h = hd.sub(keep)
        h.smooth(10 if not cover_ear else 22, .5)
        h2d = h.v[:, 1] - line(h.v[:, 0], h.v[:, 2]) + nape * (h.v[:, 0] < hc[0])
        n = h.normals(); t = sst(-.05, .5, h2d) if vol is None else sst(-.05, .35, h2d)
        add = .035 + (thick - .035) * t
        if vol is not None: add = add * vol(h.v)
        c = np.array([hc[0], ey + .2, 0])
        for i, p in enumerate(h.v):
            q = p - c; a = math.atan2(q[2], q[0] + .35)
            st = nz((a * 9, p[1] * .9, q[0] * .7), 1.0) + .5 * nz((a * 23, p[1] * 1.2, 3), 1.0)
            add[i] *= 1 + fnoise * st; h.shade[i] = np.clip(.92 + .28 * st, .6, 1.15)
        h.v = h.v + n * add[:, None]
        h.slot[:] = HAIR
        r = h.hem(.10); r.shade = np.concatenate([h.shade, np.full(len(r.v) - len(h.shade), .6)])
        r.w = bone_w(len(r.v), head=1); return r
    def sweep(v):           # a side-parted quiff: more volume at the front top
        f = v[:, 0] - eye[0]
        return 1 + .75 * sst(-1.1, -.15, f) * sst(ey + .5, ey + 1.0, v[:, 1]) * (1 - .35 * np.sign(v[:, 2]) * sst(0, .5, np.abs(v[:, 2])))
    P['hairShort'] = hair(.17, .45, vol=sweep)
    P['hairBuzz'] = hair(.05, .1)
    # curls: bigger volume and lumpy surface
    cu = hair(.36, .2, cover_ear=False)
    n = cu.normals()
    for i, p in enumerate(cu.v):
        l = nz(p, 3.6) + .5 * nz(p, 7.5); cu.v[i] += n[i] * .10 * l; cu.shade[i] = np.clip(.88 + .35 * l, .5, 1.15)
    P['hairCurly'] = cu
    cap_ = hair(.13, .22, nape=.05, cover_ear=True)
    # long hair: scalp shell plus a sheet that falls behind the shoulders
    def drape(y1, spread, back):
        v, f, sh, ww = [], [], [], []
        nr, na = 16, 40
        for r in range(nr):
            t = r / (nr - 1); yy = ey + .55 - t * (ey + .55 - y1)
            for lay in (0, 1):
                for i in range(na):
                    a = math.radians(-118 + 236 * i / (na - 1))      # 0 = straight back
                    g_ = float(sst(0, .3, t)); rx = .78 + .26 * g_ + back * math.sin(min(1, t * 1.5) * math.pi) * .4; rz = (.74 + .20 * g_ + spread * float(sst(0, .6, t)) - .16 * float(sst(.7, 1, t)))
                    st = nz((a * 5, t * 1.3, 1), 1.0) + .5 * nz((a * 14, t, 5), 1.0)
                    o = (1 + .05 * st) * (1 if lay == 0 else .86)
                    cx = eye[0] - .86 - .25 * sst(.25, .8, t)
                    v.append([cx - rx * math.cos(a) * o, yy - (.18 * st * (t > .95)), rz * math.sin(a) * o]); sh.append(np.clip(.95 + .3 * st - (.4 if lay else 0), .5, 1.15))
                    c = sst(.45, 1., t) * .75; ww.append((1 - c, c))
        idx = lambda r, l, i: (r * 2 + l) * na + i
        for r in range(nr - 1):
            for i in range(na - 1):
                f.append((idx(r, 0, i), idx(r, 0, i + 1), idx(r + 1, 0, i + 1), idx(r + 1, 0, i))); f.append((idx(r, 1, i + 1), idx(r, 1, i), idx(r + 1, 1, i), idx(r + 1, 1, i + 1)))
        for i in range(na - 1): f.append((idx(nr - 1, 0, i), idx(nr - 1, 0, i + 1), idx(nr - 1, 1, i + 1), idx(nr - 1, 1, i)))
        for r in range(nr - 1):
            for i in (0, na - 1): f.append((idx(r, 0, i), idx(r + 1, 0, i), idx(r + 1, 1, i), idx(r, 1, i)) if i else (idx(r + 1, 0, i), idx(r, 0, i), idx(r, 1, i), idx(r + 1, 1, i)))
        W2 = np.zeros((len(v), len(BONES))); W2[:, BI['head']] = [q[0] for q in ww]; W2[:, BI['chest']] = [q[1] for q in ww]
        m = M(v, f, W2, HAIR); m.shade = np.array(sh)
        c = np.array([eye[0] - .86, 0, 0]); n = m.normals()
        if (((m.v - c) * [1, 0, 1])[:na] * n[:na]).sum() < 0: m.f = [tuple(reversed(q)) for q in m.f]
        return m
    P['hairLong'] = join([cap_, drape(ey - 3.0, .30, .25)])
    P['hairBob'] = join([cap_, drape(ey - 1.35, .22, .1)])
    def ball(c, r, sq, slot, seg=14):
        me = bpy.data.meshes.new('b'); bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2 + 2, radius=1)
        v = np.array([p.co for p in bm.verts]); f = [[p.index for p in q.verts] for q in bm.faces]; bm.free()
        v = np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1) * np.array(sq) * r + c
        return M(v, f, bone_w(len(v), head=1), slot)
    bn = ball(np.array([eye[0] - 1.92, ey + .62, 0]), .46, (.85, 1, 1), HAIR, 18)
    for i, p in enumerate(bn.v):
        l = nz((p[0] * 2, p[1] * 6 + p[2] * 3, p[2]), 1.0); bn.shade[i] = np.clip(.9 + .4 * l, .55, 1.15); bn.v[i] += (p - np.array([eye[0] - 1.92, ey + .62, 0])) * .12 * l
    P['hairBun'] = join([cap_, bn])

    # brows: narrow strips laid on the skin
    hb = BVHTree.FromPolygons([tuple(p) for p in headm.v], headm.f)
    def brow(sd):
        v, f, sh = [], [], []; n = 14
        for i in range(n):
            t = i / (n - 1); zz = .13 + .45 * t; c = ey + (.275 if fem else .25) + .085 * math.sin(t * math.pi * .78) - .02 * t
            h = (.030 if fem else .045) * (1 - .75 * t ** 1.6) * (.55 + .45 * min(1, t * 5))
            for k, u in enumerate((-1, 0, 1)):
                hit = hb.ray_cast(Vector((eye[0] + 2, c + u * h, zz * sd)), Vector((-1, 0, 0)))
                v.append((hit[0].x + (.022 if k == 1 else .004), c + u * h, zz * sd)); sh.append(.95 + .2 * nz((i * 1.7, k, 0), 1.0))
        for i in range(n - 1):
            for k in (0, 1): a = i * 3 + k; f.append((a, a + 1, a + 4, a + 3))
        m = M(v, f, bone_w(len(v), head=1), HAIR); m.shade = np.array(sh)
        if m.normals()[:, 0].sum() < 0: m.f = [tuple(reversed(q)) for q in m.f]
        return m
    P['brows'] = join([brow(1), brow(-1)])

    # ---- clothes
    Y0 = HIP_Y
    def garment(keep, slot, offs, smooth, folds, hemd=.13, sub=0, shape=None, fold_scale=1.0):
        g = body.sub(keep)
        if sub: g = g.subdivide(sub)
        g.relax(12); g.smooth(smooth, .5)
        if shape is not None: shape(g)
        n = g.normals(); o = offs(g.v, g)
        for i, p in enumerate(g.v):
            q = folds(p, g.w[i]) if folds else 0
            o[i] += q; g.shade[i] = np.clip(1 + q * 1.5, .72, 1.12)
        g.v = g.v + n * o[:, None]
        g.relax(14); g.smooth(1, .4)
        g.slot[:] = slot
        r = g.hem(hemd); r.shade = np.concatenate([g.shade, np.full(len(r.v) - len(g.shade), .55)]); return r
    ea = rest['foreR'][1]
    def torso_shape(loose):
        def fn(g):          # cloth hangs from the chest instead of following the waist
            aw = g.w[:, [BI['armL'], BI['armR']]].sum(1)
            t = aw < .35; ang = np.arctan2(g.v[:, 2], g.v[:, 0]); cx = .05
            rad = np.hypot(g.v[:, 0] - cx, g.v[:, 2])
            bins = ((ang + math.pi) / (2 * math.pi) * 24).astype(int) % 24
            chest = np.zeros(24)
            for b in range(24):
                s_ = t & (bins == b) & (g.v[:, 1] > 11.6) & (g.v[:, 1] < 13.0)
                chest[b] = np.quantile(rad[s_], .8) if s_.any() else 0
            for _ in range(2): chest = (np.roll(chest, 1) + chest * 2 + np.roll(chest, -1)) / 4
            fb = (ang + math.pi) / (2 * math.pi) * 24 - .5; i0 = np.floor(fb).astype(int); fr = fb - i0
            want = chest[i0 % 24] * (1 - fr) + chest[(i0 + 1) % 24] * fr
            k = sst(12.6, 11.4, g.v[:, 1]) * t * loose
            nr = rad + np.maximum(0, want * .97 - rad) * k
            sc = nr / np.maximum(rad, 1e-6); g.v[:, 0] = cx + (g.v[:, 0] - cx) * sc; g.v[:, 2] *= sc
            g.smooth(5, .5)
        return fn
    def shirt_fold(p, ww):
        aw = ww[BI['armL']] + ww[BI['armR']]; lo = float(sst(12.2, 9.5, p[1]))
        return (.055 * lo + .02) * nz((p[0] * .8 + p[2] * .8, p[1] * .55, p[2] * .9 - p[0]), 1.5, 7) + .05 * float(sst(.1, .5, aw)) * nz((p[0], p[1] * 2.2, p[2]), 1.3, 2)
    neckc = np.array([rest['neck'][0] + .12, 0]); 
    def neckline(depth, rad):       # crew neck: keep everything outside a tilted ring round the neck
        r = np.hypot((x - neckc[0]) * .95, z)
        lim = neckY + .02 - depth * sst(-.4, 1.1, x - neckc[0])
        return (y < lim) | (r > rad)
    torso = (y > 8.55) & (y < neckY + .55)
    up = w('neck', 'head') < .72
    sl = (y > ea + 1.05) | (armw < .5)
    legout = legw < .97
    P['tee'] = garment(torso & up & sl & neckline(.55, .80) & (legout | (y > 8.4)), SHIRT, lambda v, g: .11 + .20 * sst(10.8, 9.2, v[:, 1]) + .12 * sst(.4, .9, g.w[:, [BI['armL'], BI['armR']]].sum(1)) * sst(ea + 2.4, ea + 1.0, v[:, 1]), 5, shirt_fold, shape=torso_shape(.85 if not fem else .45), sub=1)
    lng = (y > rest['handR'][1] + .12) | (armw < .5)
    P['shirtLong'] = garment(torso & up & lng & neckline(.7, .74), SHIRT, lambda v, g: .12 + .20 * sst(10.8, 9.2, v[:, 1]) + .05 * sst(.4, .9, g.w[:, [BI['armL'], BI['armR'], BI['foreL'], BI['foreR']]].sum(1)), 5, shirt_fold, shape=torso_shape(.85 if not fem else .5), sub=1)
    tk = ((armw < .34) & (y < np.where(x > 0, 12.9, 13.5))) | ((armw < .75) & (y > 12.5) & (np.abs(z) > .72) & (np.abs(z) < 1.36))
    P['tank'] = garment(torso & tk, SHIRT, lambda v, g: .09 + .20 * sst(10.8, 9.2, v[:, 1]), 2, shirt_fold, shape=torso_shape(.6 if not fem else .3), sub=1)
    leg = (armw < .3) & (y < 10.55)
    def pant_fold(p, ww):
        kn = math.exp(-((p[1] - 4.8) / .9) ** 2); an = math.exp(-((p[1] - 1.3) / .8) ** 2); hp = math.exp(-((p[1] - 8.4) / .7) ** 2)
        return (.018 + .06 * kn + .09 * an + .045 * hp) * nz((p[0] * .7, p[1] * 2.1 + p[2] * .8, p[2] * .7), 1.25, 11)
    P['pants'] = garment(leg & (y > .72), PANTS, lambda v, g: .09 + .12 * sst(7.5, 1.0, v[:, 1]) + .06 * sst(2.2, .8, v[:, 1]), 5, pant_fold, sub=0)
    P['shorts'] = garment(leg & (y > 5.35), PANTS, lambda v, g: .10 + .22 * sst(8.2, 5.4, v[:, 1]), 6, pant_fold, sub=1)
    # belt line
    for k_ in ('pants', 'shorts'):
        g = P[k_]; g.slot[(g.v[:, 1] > 10.05) & (g.v[:, 1] < 10.45)] = TRIM

    def cone(y0, y1, flare, slot, wrap=False, pleats=0):
        """skirt / sarong lofted round the hips"""
        ys = np.linspace(y0, y1, 22); n = 56; v, f, sh, ww = [], [], [], []
        def ring(yy):
            q = V[(np.abs(y - max(yy, 8.0)) < .25) & (armw < .3)]
            return q[:, 0].min(), q[:, 0].max(), np.abs(q[:, 2]).max()
        big = [ring(yy) for yy in ys]; mx = [0, 0, 0]
        for r, yy in enumerate(ys):
            t = r / (len(ys) - 1); a0, a1, hz = big[r]
            mx = [min(mx[0], a0), max(mx[1], a1), max(mx[2], hz)]
            cx = (mx[0] + mx[1]) / 2; rx = (mx[1] - mx[0]) / 2 + .10 + flare * t; rz = mx[2] + .10 + flare * t * .9
            for i in range(n):
                a = i / n * 2 * math.pi; c, s_ = math.cos(a), math.sin(a); e = .85
                pl = pleats * math.sin(a * 14 + 1.5 * nz((a, 0, 0), 2.0)) * t + .05 * t * nz((c * 2, yy * .5, s_ * 2), 1.0)
                ov = .10 * float(sst(.5, .62, a) * sst(1.2, 1.15, a)) if wrap else 0
                px = cx + (rx + pl + ov) * abs(c) ** e * np.sign(c); pz = (rz + pl + ov) * abs(s_) ** e * np.sign(s_)
                v.append([px, yy, pz]); sh.append(np.clip(1 + pl * 1.8 - .15 * (.5 < a < .58 and wrap), .7, 1.12))
                h = float(sst(8.9, 6.0, yy)) * .8; sR = float(sst(-1.1, 1.1, pz)); low = float(sst(5.6, 3.2, yy))
                o = np.zeros(len(BONES)); o[BI['hips']] = 1 - h
                for sd, q in (('R', sR), ('L', 1 - sR)): o[BI['thigh' + sd]] += h * q * (1 - low); o[BI['shin' + sd]] += h * q * low
                ww.append(o)
        for r in range(len(ys) - 1):
            for i in range(n):
                j = (i + 1) % n; f.append((r * n + i, r * n + j, (r + 1) * n + j, (r + 1) * n + i))
        m = M(v, f, np.array(ww), slot); m.shade = np.array(sh)
        nn = m.normals()
        if ((m.v * [1, 0, 1]) * nn).sum() < 0: m.f = [tuple(reversed(q)) for q in m.f]
        r = m.hem(.12); r.shade = np.concatenate([m.shade, np.full(len(r.v) - len(m.v), .5)]); return r
    P['skirt'] = cone(9.0, 5.7, .62, PANTS, pleats=.09)
    P['sarong'] = cone(9.0, 1.35, .10, PANTS, wrap=True)

    # ---- shoes: the foot, fattened and remeshed so the toes merge
    for q in (P['foot'], body): q.v[:, 1] = np.where(q.v[:, 1] < .5, np.maximum(q.v[:, 1] + .12 * sst(.5, .1, q.v[:, 1]), .15), q.v[:, 1])
    ft = body.sub((w('footR', 'shinR') > .5) & (y < 1.55))
    def remesh(m, vox, it):
        me = m.to_mesh('s'); o = bpy.data.objects.new('s', me); bpy.context.scene.collection.objects.link(o)
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.holes_fill(bm, edges=bm.edges[:], sides=0); bm.to_mesh(me); bm.free()
        md = o.modifiers.new('r', 'REMESH'); md.mode = 'VOXEL'; md.voxel_size = vox
        dg = bpy.context.evaluated_depsgraph_get(); e = o.evaluated_get(dg).to_mesh()
        r = M([p.co for p in e.vertices], [tuple(q.vertices) for q in e.polygons]); bpy.data.objects.remove(o)
        r.smooth(it, .5); return r
    fat = M(ft.v + ft.normals() * .10, ft.f, ft.w)
    sh = remesh(fat, .085, 14)
    A = rest['footR']; bx = [sh.v[:, 0].min(), sh.v[:, 0].max()]
    lowm = sst(.55, .3, sh.v[:, 1]); nn = sh.normals()
    sh.v = sh.v + nn * (.09 - .13 * sst(.75, 1.25, sh.v[:, 1]))[:, None]
    out_ = nn * [1, 0, 1]; sh.v += out_ * (.07 * lowm)[:, None]
    sh.v[:, 1] = np.maximum(sh.v[:, 1], .02); 
    toe = sst(bx[1] - .75, bx[1], sh.v[:, 0]); sh.v[:, 1] += toe * .08
    sh.slot = np.where(sh.v[:, 1] < .36 + .10 * toe, SOLE, SHOES)
    sh.slot[(sh.v[:, 0] > bx[1] - .34) & (sh.v[:, 1] < .62)] = SOLE
    sh = sh.sub(sh.v[:, 1] < 1.25).relax(8).hem(.12)
    sh.w = bone_w(len(sh.v), footR=1); P['shoes'] = join([sh, mirror(sh)])
    # flip-flops: a sole cut to the footprint and two straps
    fv = ft.v[ft.v[:, 1] < .35]
    pts = [Vector((a, b)) for a, _, b in fv]
    import mathutils.geometry as mg
    hull = [pts[i] for i in mg.convex_hull_2d(pts)]; c = sum(hull, Vector((0, 0))) / len(hull)
    ring = []
    for i in range(28):
        a = i / 28 * 2 * math.pi; d = Vector((math.cos(a), math.sin(a))); best = 0
        for q in range(len(hull)):
            r_ = mg.intersect_line_line_2d(c, c + d * 9, hull[q], hull[(q + 1) % len(hull)])
            if r_: best = max(best, (r_ - c).length)
        ring.append(c + d * (best + .07))
    v = [(p.x, .02, p.y) for p in ring] + [(p.x, .17, p.y) for p in ring] + [(c.x, .17, c.y), (c.x, .02, c.y)]
    n_ = 28; f = [(i, (i + 1) % n_, n_ + (i + 1) % n_, n_ + i) for i in range(n_)] + [(n_ + i, n_ + (i + 1) % n_, 2 * n_) for i in range(n_)] + [((i + 1) % n_, i, 2 * n_ + 1) for i in range(n_)]
    fl = M(v, f, slot=SHOES)
    if (fl.normals()[n_:2 * n_, 1]).sum() < 0: fl.f = [tuple(reversed(q)) for q in fl.f]
    bv = BVHTree.FromPolygons([tuple(p) for p in ft.v], ft.f)
    def strap(p0, p1):
        v, f = [], []
        for i in range(9):
            t = i / 8; q = Vector(p0).lerp(Vector(p1), t); hit = bv.ray_cast(Vector((q.x, 3, q.z)), Vector((0, -1, 0)))
            yy = hit[0].y + .03 if hit[0] else .2
            for k_ in (-1, 1): v += [(q.x + k_ * .07, yy, q.z), (q.x + k_ * .07, yy + .05, q.z)]
        for i in range(8):
            a = i * 4; b = a + 4; f += [(a + 1, a + 3, b + 3, b + 1), (a, a + 1, b + 1, b), (a + 3, a + 2, b + 2, b + 3)]
        m = M(v, f, slot=SHOES)
        if m.normals()[1::2, 1].sum() < 0: m.f = [tuple(reversed(q)) for q in m.f]
        return m
    toeb = (bx[1] - .72, 0, A[2] - .12); sn = join([fl, strap(toeb, (A[0] + .55, 0, A[2] - .46)), strap(toeb, (A[0] + .45, 0, A[2] + .50))])
    sn.v[:, 1] -= .0; sn.w = bone_w(len(sn.v), footR=1); P['sandals'] = join([sn, mirror(sn)])

    # ---- hats and glasses
    def hat_dome(h_off, line_y, tilt):
        d = hd.v[:, 1] - (line_y + tilt * (hd.v[:, 0] - eye[0]))
        h = hd.sub((d > 0)); h.smooth(30, .5); h.v = h.v + h.normals() * h_off; h.slot[:] = HAT; return h
    capd = hat_dome(.24, ey + .62, .16); capd.w = bone_w(len(capd.v), head=1)
    v, f = [], []; nb = 18; 
    fx = capd.v[capd.v[:, 1] < ey + 1.0]; rr = np.abs(fx[:, 2]).max(); fxm = fx[:, 0].max()
    for i in range(nb):
        a = math.radians(-78 + 156 * i / (nb - 1)); e0 = (fxm - .95 + .97 * math.cos(a), rr * math.sin(a) * .98)
        L = 1.25 * math.cos(a * .95) ** .7 if abs(a) < 1.6 else 0
        for t, dy_ in ((0, 0), (.5, .02), (1, -.10)):
            v += [(e0[0] + L * t, ey + .70 + dy_ - .12 * (e0[1] / rr) ** 2 * t + .10, e0[1] * (1 - .06 * t)), (e0[0] + L * t, ey + .63 + dy_ - .12 * (e0[1] / rr) ** 2 * t + .10, e0[1] * (1 - .06 * t))]
    for i in range(nb - 1):
        a, b = i * 6, i * 6 + 6
        for t in (0, 2): f += [(a + t, a + t + 2, b + t + 2, b + t), (a + t + 1, b + t + 1, b + t + 3, a + t + 3)]
        f.append((a + 4, a + 5, b + 5, b + 4))
    brim = M(v, f, bone_w(len(v), head=1), HAT)
    if brim.normals()[0::6, 1].sum() < 0: brim.f = [tuple(reversed(q)) for q in brim.f]
    P['cap'] = join([capd.hem(.08), brim, ball(np.array([capd.v[:, 0].mean() + .05, capd.v[:, 1].max(), 0]), .09, (1, .6, 1), HAT, 8)])
    # udeng: the Balinese head cloth, a band with a raised peak and a knot in front
    ud = hat_dome(.16, ey + .50, .12)
    ud = ud.sub(ud.v[:, 1] < ey + 1.32)
    k_ = sst(ey + .8, ey + 1.35, ud.v[:, 1]); fr = sst(-.9, 0, ud.v[:, 0] - eye[0]); ud.v[:, 1] += k_ * (.12 + .42 * fr * np.exp(-(ud.v[:, 2] / .55) ** 2)); ud.v += ud.normals() * (.09 * k_)[:, None]
    ud.w = bone_w(len(ud.v), head=1); u2 = ud.hem(.14)
    kn = ball(np.array([ud.v[:, 0].max() + .02, ey + .80, 0]), .13, (.7, 1, 1), HAT, 10); wing = ball(np.array([ud.v[:, 0].max() - .06, ey + 1.12, 0]), .13, (.4, 2.0, 1.1), HAT, 10)
    P['udeng'] = join([u2, kn, wing])
    # sunglasses
    fb = BVHTree.FromPolygons([tuple(p) for p in headm.v], headm.f)
    gl = []
    for sd in (1, -1):
        v, f = [], []; n_ = 16
        for ly in range(2):
            for i in range(n_ + 1):
                a = i / n_ * 2 * math.pi if i < n_ else 0; r_ = 0 if i == n_ else 1
                zz = eye[2] * sd + .30 * math.copysign(abs(math.cos(a)) ** .75, math.cos(a)) * r_; yy = ey + .0 + .215 * math.copysign(abs(math.sin(a)) ** .8, math.sin(a)) * r_
                v.append((eye[0] + .30 - .34 * (abs(zz) / .7) ** 2 - .05 * ly, yy, zz))
        for i in range(n_):
            j = (i + 1) % n_; f += [(i, j, n_), (j + n_ + 1, i + n_ + 1, 2 * n_ + 1), (i + n_ + 1, j + n_ + 1, j, i)]
        m = M(v, f, slot=DARK)
        if m.normals()[:n_, 0].sum() < 0: m.f = [tuple(reversed(q)) for q in m.f]
        gl.append(m)
        v, f = [], []       # temple arm
        for i in range(6):
            t = i / 5; zz = (.62 + (earz - .62) * min(1, t * 1.6) + .03) * sd; xx = eye[0] + .02 - 1.0 * t
            v += [(xx, ey + .10, zz), (xx, ey + .03, zz), (xx, ey + .03, zz - .04 * sd), (xx, ey + .10, zz - .04 * sd)]
        for i in range(5):
            for q in range(4): f.append((i * 4 + q, i * 4 + (q + 1) % 4, i * 4 + 4 + (q + 1) % 4, i * 4 + 4 + q))
        gl.append(M(v, f if sd < 0 else [tuple(reversed(q)) for q in f], slot=DARK))
    br_ = M([(eye[0] + .30, ey + .10, .1), (eye[0] + .30, ey + .05, .1), (eye[0] + .30, ey + .05, -.1), (eye[0] + .30, ey + .10, -.1)], [(0, 1, 2, 3)], slot=DARK)
    if br_.normals()[0, 0] < 0: br_.f = [(3, 2, 1, 0)]
    g = join(gl + [br_]); g.w = bone_w(len(g.v), head=1); P['shades'] = g
    P['BARE'] = body.sub(body.v[:, 1] > -9)
    return P, rest, eye, headm


# ---------------------------------------------------------------- AO, LOD, export

def bake_ao(P, sets):
    skin = ['head', 'upperArm', 'foreArm', 'leg', 'foot', 'chestSkin']
    sets = dict(sets, **{k: ['BARE'] for k in skin}); eyes = P['eyes']
    rng = np.random.default_rng(5); dirs = rng.normal(size=(56, 3)); dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
    for name, m in P.items():
        if name == 'BARE': continue
        occ = [P[k] for k in sets.get(name, []) if k in P] + ([] if name in skin else [m])
        occm = join(occ); bv = BVHTree.FromPolygons([tuple(p) for p in occm.v], occm.f)
        n = m.normals(); ao = np.ones(len(m.v))
        for i, p in enumerate(m.v):
            o = Vector(p + n[i] * .02); h = t = 0
            for d in dirs:
                c = float(d @ n[i])
                if c < .08: continue
                t += c; r = bv.ray_cast(o, Vector(d), 1.6)
                if r[0] is not None: h += c * (1 - r[3] / 1.6) ** .5
            ao[i] = 1 - h / max(t, 1e-6)
        E = np.array(list(m.edges().keys())); deg = np.maximum(np.bincount(E.ravel(), minlength=len(ao)), 1)
        for _ in range(2):
            a = np.zeros_like(ao); np.add.at(a, E[:, 0], ao[E[:, 1]]); np.add.at(a, E[:, 1], ao[E[:, 0]]); ao = ao * .5 + a / deg * .5
        m.shade = m.shade * (.35 + .65 * ao)


def decimate(m, target):
    sl = np.unique(m.slot)
    if len(sl) > 1 and not {LIPS, WHITE} & set(sl):       # one mesh per colour, so colour borders stay sharp
        out = []
        for c in sl:
            fc = [q for q in m.f if (max(m.slot[i] for i in q)) == c]
            if not fc: continue
            t = M(m.v, fc, m.w, m.slot); t.shade = m.shade; keep = np.zeros(len(m.v), bool); keep[[i for q in fc for i in q]] = True
            ix = np.cumsum(keep) - 1; t = M(m.v[keep], [tuple(ix[i] for i in q) for q in fc], m.w[keep], c); t.shade = m.shade[keep]
            out.append(decimate(t, int(target * len(t.v) / len(m.v))))
        r = join(out); r.nrm = np.vstack([q.nrm for q in out]); return r
    me = m.to_mesh('d'); o = bpy.data.objects.new('d', me); bpy.context.scene.collection.objects.link(o)
    t = o.modifiers.new('t', 'TRIANGULATE')
    if target < len(m.v):
        d = o.modifiers.new('d', 'DECIMATE'); d.ratio = max(.004, target / len(m.v)); d.use_symmetry = False
    dg = bpy.context.evaluated_depsgraph_get(); e = o.evaluated_get(dg).to_mesh()
    v = np.array([p.co for p in e.vertices]); f = [tuple(q.vertices) for q in e.polygons]; bpy.data.objects.remove(o)
    w, sl, sh = m.lookup(v); r = M(v, f, w, sl); r.shade = sh
    hn = m.normals(); kd = KDTree(len(m.v))
    for i, p in enumerate(m.v): kd.insert(p, i)
    kd.balance(); own = r.normals(); nn = np.zeros_like(v)
    for i, p in enumerate(v):
        for co, j, dd in kd.find_n(p, 3):
            if hn[j] @ own[i] > .2: nn[i] += hn[j] / (dd + .01)
        if not nn[i].any(): nn[i] = own[i]
    l = np.linalg.norm(nn, axis=1, keepdims=True); r.nrm = np.where(l > 1e-6, nn / np.maximum(l, 1e-6), [0, 1., 0]); return r


# vertices per level: near, middle, far
LODS = {'head': (2600, 420, 90), 'eyes': (224, 0, 0), 'brows': (84, 20, 0), 'upperArm': (420, 90, 28), 'foreArm': (1500, 200, 40),
        'leg': (700, 130, 40), 'foot': (700, 90, 36), 'chestSkin': (420, 90, 30), 'hairShort': (1100, 170, 40), 'hairBuzz': (600, 110, 30), 'hairCurly': (1300, 190, 40),
        'hairLong': (1700, 260, 60), 'hairBob': (1500, 230, 50), 'hairBun': (1200, 200, 50), 'tee': (1500, 260, 60), 'shirtLong': (1900, 330, 80), 'tank': (1100, 190, 45),
        'pants': (1300, 260, 70), 'shorts': (900, 170, 50), 'skirt': (900, 160, 40), 'sarong': (900, 170, 45), 'shoes': (1000, 150, 36), 'sandals': (260, 60, 24),
        'cap': (700, 130, 36), 'udeng': (700, 130, 30), 'shades': (200, 60, 0)}
DRESS = {'head': ['tee', 'hairShort'], 'eyes': ['head'], 'brows': ['head'], 'upperArm': ['tee'], 'foreArm': [], 'leg': ['shorts', 'shoes'], 'foot': ['sandals'], 'chestSkin': ['tank'],
         'hairShort': ['head'], 'hairBuzz': ['head'], 'hairCurly': ['head'], 'hairLong': ['head', 'tee'], 'hairBob': ['head', 'tee'], 'hairBun': ['head'],
         'tee': ['head', 'pants'], 'shirtLong': ['head', 'pants'], 'tank': ['head', 'pants'], 'pants': ['tee', 'shoes'], 'shorts': ['tee', 'leg'], 'skirt': ['tee', 'leg'], 'sarong': ['tee', 'foot'],
         'shoes': ['pants'], 'sandals': ['foot'], 'cap': ['head'], 'udeng': ['head'], 'shades': ['head']}

bpy.ops.wm.read_factory_settings(use_empty=True)
data = {}; show = {}
for sex in 'mf':
    P, rest, eye, headm = build(sex)
    bake_ao(P, DRESS); del P['BARE']
    for b, p in rest.items(): data['rest/%s/%s' % (sex, b)] = p
    data['eye/' + sex] = eye
    for name, m in P.items():
        assert len(m.f), name
        m.w[m.w < .04] = 0; s_ = m.w.sum(1, keepdims=True); m.w = np.where(s_ > 0, m.w / np.maximum(s_, 1e-9), 0)
        for l, tgt in enumerate(LODS[name]):
            if not tgt: continue
            d = decimate(m, tgt)
            k = '%s/%d/%s/' % (sex, l, name)
            data[k + 'v'] = d.v; data[k + 'n'] = d.nrm; data[k + 'f'] = np.array(d.f, int); data[k + 'w'] = d.w; data[k + 's'] = d.slot; data[k + 'a'] = d.shade
        print(sex, name, len(m.v), '->', [len(data['%s/%d/%s/v' % (sex, l, name)]) if t else 0 for l, t in enumerate(LODS[name])])
data['bones'] = np.array(BONES)
np.savez_compressed(os.path.join(OUT, 'people.npz'), **data)
print('SAVED')
