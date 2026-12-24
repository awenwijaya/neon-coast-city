"""NEON COAST CITY - builds the Balinese building kit in Blender.

  blender -b --factory-startup -P tools/blender/buildings.py -- <out dir>

Every part is modelled here from scratch: wall modules 32 units wide (one map
tile) for the ground floor (46 high) and upper floors (34 high), balconies,
shopfronts, roof ornaments, rooftop gear, temple gates and shrines.
Two levels of detail: 0 bevelled with all ornaments, 1 plain shapes.
Output: kit.npz (read by pack.py).

Space: game units (1 = 10 cm), x along the wall, y up, z out of the wall
(the wall face is z = 0). "T" colours are multiplied by the building's colour.
"""
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
OUT = sys.argv[sys.argv.index('--') + 1]; os.makedirs(OUT, exist_ok=True)

PLAIN, METAL, GLOW, PANE, PLASTER, BRICK, WOOD = 0, 2, 8, 17, 19, 20, 25
W, GF, FL = 32., 46., 34.
def hx(h, f=1.): return tuple(int(h[i:i + 2], 16) / 255 * f for i in (1, 3, 5))
WALL = ((1., 1., 1.), PLASTER, True)
BR = (hx('#b4603f'), BRICK, False); ST = (hx('#b3aea2'), PLASTER, False); STD = (hx('#8f8b80'), PLASTER, False)
WD = (hx('#6f4427'), WOOD, False); WDL = (hx('#a06c3d'), WOOD, False); WHT = (hx('#f1eee6'), PLASTER, False)
GOLD = (hx('#d9a73a'), PLAIN, False); RED = (hx('#a5342a'), PLAIN, False); GL = (hx('#5d7a86'), PANE, False)
AL = (hx('#3a3f45'), PLAIN, False); STEEL = (hx('#b9bfc4'), PLAIN, False); DK = (hx('#17181a'), PLAIN, False); GRN = (hx('#4f7d3a'), PLAIN, False)
TINT = ((1., 1., 1.), PLAIN, True); CON = (hx('#cfcac0'), PLASTER, False); LAMP = (hx('#ffe2a8'), GLOW, False); IJUK = (hx('#38322c'), WOOD, False); TERRA = (hx('#c0623c'), PLASTER, False)


class Part:
    def __init__(s, name): s.name = name; s.items = []; s.occ = []

    def add(s, v, f, m, bev=0., lod=1, uv=None, smooth=False):
        """lod 1: in both levels, 0: near level only, -1: far level only"""
        s.items.append((np.array(v, float), [tuple(q) for q in f], m, bev, lod, uv, smooth)); return s

    def box(s, x0, y0, z0, x1, y1, z1, m, bev=0., lod=1, skip=''):
        v = [(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
        F = {'l': (0, 1, 3, 2), 'r': (4, 6, 7, 5), 'd': (0, 4, 5, 1), 'u': (2, 3, 7, 6), 'b': (0, 2, 6, 4), 'f': (1, 5, 7, 3)}
        return s.add(v, [q for k, q in F.items() if k not in skip], m, 0 if skip else bev, lod)

    def pane(s, x0, y0, x1, y1, z, m=GL):
        return s.add([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], [(0, 1, 2, 3)], m, 0, 1, [(0, 0), (1, 0), (1, 1), (0, 1)])

    def ext(s, prof, x0, x1, m, lod=1, axis='x', caps=True, smooth=False, bev=0.):
        """extrudes a closed (a, b) profile: along x with (z, y) or along z with (x, y)"""
        n = len(prof); area = sum(prof[i][0] * prof[(i + 1) % n][1] - prof[(i + 1) % n][0] * prof[i][1] for i in range(n))
        if area < 0: prof = prof[::-1]
        P = (lambda a, b, t: (t, b, a)) if axis == 'x' else (lambda a, b, t: (a, b, t))
        v = [P(a, b, x0) for a, b in prof] + [P(a, b, x1) for a, b in prof]
        f = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
        if caps: f += [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
        if axis == 'x': f = [tuple(reversed(q)) for q in f]
        return s.add(v, f, m, bev, lod, None, smooth)

    def lathe(s, prof, cx, cz, m, seg=10, lod=1, sq=False, smooth=True, bot=False):
        """(radius, y) rings round a vertical axis; sq = square plan"""
        seg = 4 if sq else seg; k = math.sqrt(2) if sq else 1; o = math.pi / 4 if sq else 0
        v = [(cx + r * k * math.cos(a), y, cz + r * k * math.sin(a)) for r, y in prof for a in [o + i / seg * 2 * math.pi for i in range(seg)]]
        f = [(r * seg + i, (r + 1) * seg + i, (r + 1) * seg + (i + 1) % seg, r * seg + (i + 1) % seg) for r in range(len(prof) - 1) for i in range(seg)]
        n = len(prof) - 1; f.append(tuple(n * seg + i for i in range(seg - 1, -1, -1)))
        if bot: f.append(tuple(range(seg)))
        return s.add(v, f, m, 0, lod, None, smooth and not sq)

    def wall(s, h, holes, m=WALL, z=0., x0=0., x1=W, y0=0., depth=2.2, jamb=None):
        """wall sheet with rectangular holes and their reveals"""
        xs = sorted({x0, x1, *[a for q in holes for a in (q[0], q[2])]}); ys = sorted({y0, h, *[a for q in holes for a in (q[1], q[3])]})
        for i in range(len(xs) - 1):
            for j in range(len(ys) - 1):
                cx, cy = (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2
                if any(a < cx < c and b < cy < d for a, b, c, d in holes): continue
                s.add([(xs[i], ys[j], z), (xs[i + 1], ys[j], z), (xs[i + 1], ys[j + 1], z), (xs[i], ys[j + 1], z)], [(0, 1, 2, 3)], m)
        for a, b, c, d in holes:
            q = z - depth; j = jamb or m
            s.add([(a, b, z), (a, b, q), (a, d, q), (a, d, z)], [(0, 1, 2, 3)], j); s.add([(c, b, q), (c, b, z), (c, d, z), (c, d, q)], [(0, 1, 2, 3)], j)
            s.add([(a, d, q), (c, d, q), (c, d, z), (a, d, z)], [(0, 1, 2, 3)], j); s.add([(a, b, z), (c, b, z), (c, b, q), (a, b, q)], [(0, 1, 2, 3)], j)
        return s

    def window(s, x0, y0, x1, y1, fr=WD, mull=1, trans=0, z=-1.6, t=1.0, sash=.5):
        """glazing with a frame, mullions and transoms, set back in the wall"""
        n = mull + 1; w = (x1 - x0) / n
        s.box(x0, y0, z - .3, x1, y0 + t, z + 1, fr, .15); s.box(x0, y1 - t, z - .3, x1, y1, z + 1, fr, .15)
        s.box(x0, y0, z - .3, x0 + t, y1, z + 1, fr, .15); s.box(x1 - t, y0, z - .3, x1, y1, z + 1, fr, .15)
        for i in range(1, n): s.box(x0 + i * w - t * .45, y0, z - .3, x0 + i * w + t * .45, y1, z + .8, fr)
        for i in range(1, trans + 1):
            yy = y0 + (y1 - y0) * i / (trans + 1); s.box(x0, yy - sash * .5, z - .3, x1, yy + sash * .5, z + .5, fr, 0, 0)
        for i in range(n): s.pane(x0 + i * w, y0, x0 + (i + 1) * w, y1, z)
        return s

    def cornice(s, y, m=ST, d=1.6, h=2.6, x0=0., x1=W, lod=1):
        return s.ext([(0, y), (d * .45, y), (d * .5, y + h * .3), (d * .8, y + h * .45), (d, y + h * .6), (d, y + h), (0, y + h)], x0, x1, m, lod)

    def petal(s, x, y, z, w, h, d, m, lod=0):
        """a carved leaf standing on (x, y), leaning out"""
        v = [(x - w, y, z), (x + w, y, z), (x + w * .75, y + h * .45, z + d * .5), (x, y + h, z + d), (x - w * .75, y + h * .45, z + d * .5), (x, y + h * .4, z + d * 1.1), (x, y, z + d * .4)]
        return s.add(v, [(6, 1, 2, 5), (0, 6, 5, 4), (4, 5, 3), (5, 2, 3), (1, 0, 4, 2), (2, 4, 3)], m, 0, lod)

    def crown(s, cx, y, z, w, h, d, m, steps=3, orn=True):
        """stepped Balinese pediment with leaves"""
        for i in range(steps):
            k = 1 - i / steps * .72; hh = h / (steps + .6)
            s.box(cx - w * k, y + i * hh, z, cx + w * k, y + (i + .62) * hh, z + d * k, m, .15); s.box(cx - w * k - .5, y + (i + .62) * hh, z, cx + w * k + .5, y + (i + 1) * hh, z + d * k + .5, m, .12, 1 if i == 0 else 0)
            if orn:
                for q in (-1, 1): s.petal(cx + q * w * k, y + (i + 1) * hh, z + d * k * .4, .8, hh * .95, .5, m)
        s.petal(cx, y + steps * h / (steps + .6), z + .3, 1.2, h * .34, .8, m, 1); return s


PARTS = {}
def part(name): p = PARTS[name] = Part(name); return p


def plinth(p, gaps=()):
    xs = [0.] + [q for g in gaps for q in g] + [W]
    for a, b in zip(xs[::2], xs[1::2]):
        p.box(a, 0, 0, b, 7, 1.2, BR, 0, 1, 'bdlr' if not gaps else 'bd'); p.ext([(0, 7), (1.9, 7), (1.9, 8), (1.3, 8.8), (0, 8.8)], a, b, ST); p.box(a, 0, 0, b, 1.6, 1.8, STD, 0, 1, 'bdlr' if not gaps else 'bd')

# ------------------------------------------------ house, ground floor
def surround(p, x0, y0, x1, y1, m=ST, crown=True, sill=True):
    p.box(x0 - 1.8, y0, 0, x0, y1, .9, m, .2); p.box(x1, y0, 0, x1 + 1.8, y1, .9, m, .2); p.box(x0 - 2.4, y1, 0, x1 + 2.4, y1 + 1.8, 1.3, m, .2)
    if sill: p.box(x0 - 2.6, y0 - 1.6, 0, x1 + 2.6, y0, 2., m, .25)
    if crown: p.crown((x0 + x1) / 2, y1 + 1.8, 0, (x1 - x0) * .36, 5.2, 1.1, m, 2)

def leaf_shutter(p, x0, x1, y0, y1, m):
    p.box(x0, y0, .1, x1, y1, .8, m, .12)
    n = int((y1 - y0 - 2) / 1.5)
    for i in range(n):
        y = y0 + 1.2 + i * 1.5; p.add([(x0 + .7, y, 1.25), (x1 - .7, y, 1.25), (x1 - .7, y + 1.3, .8), (x0 + .7, y + 1.3, .8)], [(0, 1, 2, 3)], m, 0, 0)

p = part('hgWin'); plinth(p); p.wall(GF, [(9, 14, 23, 34)], y0=0); p.window(9, 14, 23, 34, WD, 1, 2); surround(p, 9, 14, 23, 34)
for i in range(4): p.box(10.7 + i * 3.5, 14.2, -.3, 11.1 + i * 3.5, 33.8, .1, WD, 0, 0)
p.box(9.5, 8.9, .4, 22.5, 11.2, 3.6, TERRA, .2)                      # planter under the sill
for i in range(9): p.petal(10.3 + i * 1.4, 11, 2 + (i % 2) * .7, .9, 2.4 + (i * 7 % 3) * .5, .9 * (1 if i % 2 else -1), GRN)

p = part('hgDoor'); plinth(p, ((6.5, 25.5),)); p.wall(GF, [(10, 1.8, 22, 31)], depth=2.6)
p.box(6, 0, 0, 26, 1, 6.5, STD, .25); p.box(7.6, 1, 0, 24.4, 2, 3.6, ST, .25)
for q in (0, 1):
    x = 10 + q * 6; p.box(x, 1.8, -2.4, x + 6, 31, -1.5, RED, 0); p.box(x + .5, 3, -1.5, x + 5.5, 30, -1.1, WD, .1)
    for y0, y1 in ((4.2, 12), (13.5, 21), (22.5, 29)): p.box(x + 1.2, y0, -1.1, x + 4.8, y1, -.7, GOLD, .15); p.box(x + 1.9, y0 + .8, -.75, x + 4.1, y1 - .8, -.45, RED, .1, 0)
    p.lathe([(.0, 15.6), (.45, 15.8), (.45, 16.6), (0, 16.8)], 15.4 + q * 1.2, -.5, GOLD, 6, 0)
for a in (6.4, 22):
    p.box(a, 1, 0, a + 3.6, 31, 2.2, BR, .2); p.box(a - .4, 1, 0, a + 4, 3.4, 2.8, ST, .2); p.box(a - .3, 15, 0, a + 3.9, 17, 2.6, ST, .2, 0); p.box(a - .6, 29.4, 0, a + 4.2, 32, 3, ST, .2)
p.box(5.4, 32, 0, 26.6, 34, 3.2, ST, .2); p.crown(16, 34, 0, 8.4, 9.6, 2.6, ST, 3)
for x in (4, 28): p.box(x - .3, 24, 0, x + .3, 25, 2.2, AL, 0, 0); p.lathe([(.5, 21.6), (1.1, 22), (1.2, 24), (.3, 25)], x, 2.3, LAMP, 6)

p = part('hgPlain'); plinth(p); p.wall(GF, [(5, 13, 27, 37)], depth=.8)
p.add([(5, 13, -.8), (27, 13, -.8), (27, 37, -.8), (5, 37, -.8)], [(0, 1, 2, 3)], BR)
p.box(4, 12, 0, 28, 13, .8, ST, .15); p.box(4, 37, 0, 28, 38, .8, ST, .15); p.box(4, 13, 0, 5, 37, .8, ST, .15); p.box(27, 13, 0, 28, 37, .8, ST, .15)
p.add([(16, 18, .1), (22.5, 25, .1), (16, 32, .1), (9.5, 25, .1), (16, 25, 1.)], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], ST)
for a in range(8): p.petal(16 + 3.0 * math.cos(a * math.pi / 4), 24.2 + 3 * math.sin(a * math.pi / 4), .3, .9, 1.7, .9, STD)
for i in range(3):
    for q in range(2): p.box(9 + i * 5.5, 40 + q * 2, 0, 12.5 + i * 5.5, 41.2 + q * 2, .25, DK, 0, 0)

# ------------------------------------------------ house, upper floors
p = part('huWin'); p.wall(FL, [(10, 7, 22, 26)]); p.window(10, 7, 22, 26, WHT, 1, 1); surround(p, 10, 7, 22, 26, ST, False); p.cornice(0, ST, 1.4, 2)
leaf_shutter(p, 3.4, 7.8, 7, 26, (hx('#4b6b57'), WOOD, False)); leaf_shutter(p, 24.2, 28.6, 7, 26, (hx('#4b6b57'), WOOD, False))
p = part('huBal'); p.wall(FL, [(7, 1.5, 25, 27)]); p.window(7, 1.5, 25, 27, WD, 3, 2); surround(p, 7, 1.5, 25, 27, ST, False, False)
p.box(1.5, -1.6, 0, 30.5, 1.2, 9, CON, .25); p.ext([(0, -1.6), (7, -1.6), (4, -4), (0, -6)], 4, 6, ST, 0); p.ext([(0, -1.6), (7, -1.6), (4, -4), (0, -6)], 26, 28, ST, 0)
for x in (1.6, 27.6): p.box(x, 1.2, 6.2, x + 2.8, 12, 9, BR, .2); p.box(x - .4, 12, 5.8, x + 3.2, 13.2, 9.4, ST, .2)
p.box(4.4, 10.4, 7, 27.6, 11.6, 8.2, WD, .2); p.box(4.4, 2.4, 7.2, 27.6, 3.2, 8, WD, 0)
for i in range(11): p.lathe([(.32, 3.2), (.62, 5), (.3, 6.6), (.62, 8.4), (.32, 10.4)], 5.6 + i * 2.08, 7.6, WDL, 6, 0)
for x in (2.2, 28.6):
    p.box(x, 1.2, .2, x + 1.2, 11, 6.2, WD, 0, -1)
    p.box(x + .1, 10.2, 0, x + 1.1, 11.2, 6.4, WD, .1, 0)
    for k in range(4): p.box(x + .4, 1.2, 1 + k * 1.5, x + .8, 10.2, 1.5 + k * 1.5, WDL, 0, 0)
p.box(5, 10.4, 7.2, 27, 3.2, 7.9, WD, 0, -1) if False else None
p.ext([(0, 31.5), (7.5, 28.6), (7.5, 27.8), (0, 30.4)], 4, 28, TERRA)      # little tiled canopy
for i in range(12): p.ext([(0.05, 31.6), (7.7, 28.7), (7.7, 29.5), (0.05, 32.4)], 4.4 + i * 2, 5.3 + i * 2, TERRA, 0)

def ac(p, x, y, z=0.):
    p.box(x, y, z + 1, x + 8.4, y + 5.6, z + 4, (hx('#e9e9e4'), PLAIN, False), .25); p.lathe([(0, 0), (1, 0)], 0, 0, DK, 4, 5) if False else None
    n = 14; c = (x + 3.1, y + 2.8); r = 2.2
    p.add([(c[0] + r * math.cos(i / n * 6.2832), c[1] + r * math.sin(i / n * 6.2832), z + 4.06) for i in range(n)], [tuple(range(n))], DK)
    for i in range(4): a = i * math.pi / 4; p.box(c[0] - .1, c[1] - r, z + 4.08, c[0] + .1, c[1] + r, z + 4.2, STEEL, 0, 0) if i == 0 else p.add([(c[0] + q * r * math.cos(a) + w_ * math.sin(a) * .1, c[1] + q * r * math.sin(a) - w_ * math.cos(a) * .1, z + 4.18) for q, w_ in ((-1, -1), (-1, 1), (1, 1), (1, -1))], [(0, 1, 2, 3), (3, 2, 1, 0)], STEEL, 0, 0)
    for q in (.8, 7): p.box(x + q, y - .7, z, x + q + .6, y, z + 3.8, AL, 0, 0)
    p.box(x + 8.4, y + 1, z, x + 8.9, y + 1.6, z + 2, AL, 0, 0)
p = part('huAC'); p.wall(FL, [(5, 12, 13, 26)]); p.window(5, 12, 13, 26, WHT, 0, 2); surround(p, 5, 12, 13, 26, ST, False); p.cornice(0, ST, 1.4, 2); ac(p, 18, 9)
p.lathe([(.45, 0), (.45, 34)], 28.6, .8, (hx('#d8d5cc'), PLAIN, False), 6, 0)

for nm, h in (('hcG', GF), ('hcU', FL)):          # corner pilaster, centred on the corner
    p = part(nm); a, b = -2.4, 2.4
    p.box(a, 0, a, b, h, b, BR, .25)
    p.box(a - .8, 0, a - .8, b + .8, 3.4 if h > 40 else 2, b + .8, ST, .25); p.box(a - .5, h * .5 - 1, a - .5, b + .5, h * .5 + 1, b + .5, ST, .2, 0); p.box(a - .6, h - 4, a - .6, b + .6, h - 2.4, b + .6, ST, .2); p.box(a - 1.2, h - 2.4, a - 1.2, b + 1.2, h, b + 1.2, ST, .25)
p = part('band'); p.cornice(-3.4, ST, 1.8, 3.4)

# ------------------------------------------------ shops
def sign(p, y0, y1, x0=1.2, x1=30.8, z=1.6): p.box(x0, y0, 0, x1, y1, z, TINT, .25); p.box(x0 + 1, y0 + .9, z, x1 - 1, y1 - .9, z + .15, WHT, 0, 0) if False else None
GOODS = [hx(c) for c in ('#d64545', '#e8b23a', '#3f8f5a', '#3b78b5', '#efe9dc', '#c86b9a', '#e07a34', '#77b8c4')]
p = part('sgGlass'); p.wall(GF, [(2, 2.4, 30, 33)], CON, depth=2.6); p.box(0, 0, 0, W, 2.4, 1, STD, 0, 1, 'bdlr'); p.window(2, 2.4, 30, 33, AL, 3, 0, -2, .9)
p.box(2, 26, -2.2, 30, 27, -1.2, AL); p.box(15.4, 13, -1.4, 16, 20, -.6, STEEL, .1, 0)
p.box(0, 34.6, 0, W, 43.6, 1.5, TINT, 0, 1, 'blr'); p.ext([(0, 43.6), (2.4, 43.6), (2.4, 44.6), (1.6, 46), (0, 46)], 0, W, WHT); p.box(0, 33.6, 0, W, 34.6, 2, WHT, 0, 1, 'blr')
for x in (6, 16, 26): p.ext([(1.5, 42.6), (4.4, 43.6), (4.6, 43.2), (1.5, 42)], x - .25, x + .25, AL, 0); p.lathe([(.9, 41.9), (.8, 42.5), (.2, 43.2)], x, 4.5, LAMP, 6, 0)

p = part('sgWarung'); D = -11.; p.wall(GF, [(1.6, 0, 30.4, 32)], CON, depth=0.1)
IN = (hx('#d9cfb8'), PLASTER, False)
p.add([(1.6, 0, D), (30.4, 0, D), (30.4, 32, D), (1.6, 32, D)], [(0, 1, 2, 3)], IN); p.add([(1.6, 0, 0), (1.6, 0, D), (1.6, 32, D), (1.6, 32, 0)], [(0, 1, 2, 3)], IN); p.add([(30.4, 0, D), (30.4, 0, 0), (30.4, 32, 0), (30.4, 32, D)], [(0, 1, 2, 3)], IN)
p.add([(1.6, .4, 0), (30.4, .4, 0), (30.4, .4, D), (1.6, .4, D)], [(0, 1, 2, 3)], (hx('#8c8479'), PLASTER, False)); p.add([(1.6, 32, D), (30.4, 32, D), (30.4, 32, 0), (1.6, 32, 0)], [(0, 1, 2, 3)], IN)
p.box(12, 30.6, -7, 20, 31.4, -5.6, LAMP)
for r, y in enumerate((9, 15.5, 22)):
    p.box(3, y - .5, D, 29, y, D + 3.6, WDL)
    k = 0; x = 3.6
    while x < 27.6:
        w = 1.4 + (k * 7 + r * 5) % 4 * .5; h = 2.2 + (k * 5 + r * 3) % 5 * .5; p.box(x, y, D + .6, x + w, y + h, D + 2.8, (GOODS[(k * 3 + r) % 8], PLAIN, False), 0, 0 if k % 2 else 1, 'bd'); x += w + .5; k += 1
p.box(3, 0, -4.6, 20, 9.6, -1.4, WDL, .25); p.box(2.4, 9.6, -5, 20.6, 10.4, -1, WD, .2); p.lathe([(1.1, 10.4), (1.2, 13.4), (.9, 13.6)], 6, -3, (hx('#b8d8de'), METAL, False), 8, 0); p.lathe([(1.1, 10.4), (1.2, 13), (.9, 13.2)], 9.4, -3, (hx('#e8c46a'), METAL, False), 8, 0); p.box(12.4, 10.4, -4.2, 17.6, 14, -1.8, (GOODS[0], PLAIN, False), .3, 0)
p.box(22.6, 0, -7, 28.6, 19, -2, (hx('#c8342c'), PLAIN, False), .3); p.pane(23.2, 5, 28, 17.6, -1.95, (hx('#bfe0e6'), PANE, False))
p.box(0, 33, 0, W, 43.4, 1.5, TINT, 0, 1, 'blr'); p.ext([(0, 43.4), (2.4, 43.4), (2.4, 44.6), (1.6, 46), (0, 46)], 0, W, WHT); p.box(1.6, 30.4, -.8, 30.4, 32, 1.2, STEEL, .2)

for i, q in enumerate(p.items):                    # the inside glows at night
    if q[0][:, 2].max() < -.05 and q[2][1] in (PLAIN, PLASTER, WOOD): p.items[i] = (q[0], q[1], (q[2][0], 26, q[2][2])) + q[3:]

p = part('sgRoll'); p.wall(GF, [(3, 0, 29, 32)], CON, depth=2); n = 20
p.ext([(-1.9, 0)] + [q for i in range(n) for q in ((-1.9 + .5, i * 1.6 + .5), (-1.9 + .5, i * 1.6 + 1.1), (-1.9, i * 1.6 + 1.55))] + [(-1.9, 32), (-2.4, 32), (-2.4, 0)], 3, 29, (hx('#aeb6b8'), PLAIN, False), 0, caps=False)
p.add([(3, 0, -1.5), (29, 0, -1.5), (29, 32, -1.5), (3, 32, -1.5)], [(0, 1, 2, 3)], (hx('#a3abad'), PLAIN, False), 0, -1); p.box(3, 0, -1.6, 29, 1.6, -.8, AL, .1); p.box(14.6, 1.8, -1.4, 17.4, 3, -.6, AL, .1, 0)
p.box(2, 0, 0, 3, 32, .7, STEEL, .1); p.box(29, 0, 0, 30, 32, .7, STEEL, .1); p.box(1.4, 32, 0, 30.6, 36.6, 2.6, STEEL, .4); p.ext([(0, 43.6), (2.4, 43.6), (2.4, 44.6), (1.6, 46), (0, 46)], 0, W, WHT)

p = part('sgLobby'); p.wall(GF, [(0, 1, 32, 39)], CON, depth=2.6); p.window(0, 1, 32, 39, AL, 2, 1, -2, .9); p.box(0, 0, 0, W, 1, .8, STD, 0, 1, 'bdlr'); p.box(0, 39, 0, W, 42, 5.6, TINT, 0, 1, 'blr'); p.box(0, 42, 0, W, 43, 6.2, AL, 0, 1, 'blr')
for x in (8, 24): p.lathe([(1, 38.95), (1, 39)], x, 3, LAMP, 8, 1, bot=True)

p = part('awning'); n = 7; pr = []                     # curved canvas, its colour from the instance
for i in range(n + 1): t = i / n; pr.append((9.6 * math.sin(t * 1.35) / math.sin(1.35), 41 - 8.2 * (1 - math.cos(t * 1.35)) / (1 - math.cos(1.35))))
for k in range(10):
    a, b = 1 + k * 3, 4 + k * 3; m = TINT if k % 2 == 0 else WHT
    p.add([(x, y, z) for z, y in pr for x in (a, b)], [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(n)], m, 0, 1, None, True)
    y1, z1 = pr[-1][1], pr[-1][0]; p.add([(a, y1, z1), (a, y1 - 2.2, z1 + .1), (a + .7, y1 - 2.9, z1 + .1), (b - .7, y1 - 2.9, z1 + .1), (b, y1 - 2.2, z1 + .1), (b, y1, z1)], [(0, 1, 2, 3, 4, 5)], m)
    p.add([(x, y - .25, z - .1) for z, y in pr for x in (a, b)], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(n)], (hx('#8d8a84'), PLAIN, False), 0, 0, None, True)
for x in (1.4, 30.6): p.ext([(0, 32.4), (9.4, 32.6), (9.4, 33), (0, 32.8)], x - .15, x + .15, AL, 0)

# ------------------------------------------------ shop / hotel, upper floors
p = part('suWin'); p.wall(FL, [(4, 8, 28, 27)]); p.window(4, 8, 28, 27, WHT, 2, 0, -1.6, 1.1); p.box(3, 6.8, 0, 29, 8, 1.8, WHT, .2); p.box(2.6, 27, 0, 29.4, 28.4, 5, WHT, .25); p.box(0, 0, 0, W, 1.6, 1, WHT, 0, 1, 'blr')
p = part('suBal'); p.wall(FL, [(3, 1.4, 29, 28)]); p.window(3, 1.4, 29, 28, AL, 3, 0, -1.8, .8); p.box(.6, -1.8, 0, 31.4, 1.2, 9, WHT, .25)
p.pane(1.2, 2.4, 30.8, 11, 8.4, (hx('#a9c6cc'), METAL, False)); p.box(.8, 11, 7.9, 31.2, 11.9, 8.9, STEEL, .2)
for x in (.9, 11, 21, 30.5): p.box(x, 1.2, 8, x + .6, 11, 8.6, STEEL, 0)
for x in (1., 30.6): p.box(x, 2.4, .2, x + .2, 11, 8.2, (hx('#a9c6cc'), METAL, False)); p.box(x - .2, 11, 0, x + .4, 11.9, 8.4, STEEL)
p.lathe([(1.5, 1.2), (1.9, 4), (1.7, 4.2)], 5, 4.6, TERRA, 8)
for i in range(9): a = i * 2.4; p.petal(5 + math.cos(a) * .7, 4, 4.6 + math.sin(a) * .7, 1., 5 + i % 3, 1.8 * math.sin(a), GRN)
p = part('suFin'); p.wall(FL, [(4, 5, 28, 29)], CON); p.window(4, 5, 28, 29, AL, 1, 1); p.box(2.8, 29, 0, 29.2, 30, 3.4, WDL, .2); p.box(2.8, 4, 0, 29.2, 5, 3.4, WDL, .2)
for i in range(9): p.box(3 + i * 3.18, 5, 1.6, 3.5 + i * 3.18, 29, 3.2, WDL, .12, 1 if i % 2 == 0 else 0)
p = part('suAC'); p.wall(FL, [(3.5, 9, 14.5, 26)]); p.window(3.5, 9, 14.5, 26, WHT, 1, 0); p.box(2.6, 7.8, 0, 15.4, 9, 1.8, WHT, .2); p.box(2.2, 26, 0, 15.8, 27.2, 4, WHT, .25); ac(p, 19, 7); ac(p, 19, 17.5) ; p.box(0, 0, 0, W, 1.6, 1, WHT, 0, 1, 'blr')
p = part('coping'); p.ext([(-2.4, 0), (1.4, 0), (1.4, 1), (2, 1.8), (2, 3), (-2.8, 3), (-2.8, 1.8)], 0, W, WHT)
p = part('scU'); p.box(-1.8, 0, -1.8, 1.8, FL, 1.8, WHT, .25); p = part('scG'); p.box(-2.2, 0, -2.2, 2.2, GF, 2.2, WHT, .25); p.box(-2.8, 0, -2.8, 2.8, 4, 2.8, STD, .25)

# ------------------------------------------------ roofs
p = part('ridge')                                  # ridge caps, 8 units long along x
for i in range(2): p.ext([(1.7 * math.cos(a) * (1 + .12 * (i == 1) * 0), 1.35 * math.sin(a)) for a in [math.pi * q / 6 for q in range(7)]], i * 4, i * 4 + 4.3, TERRA, 1, smooth=True); p.ext([(2. * math.cos(a), 1.65 * math.sin(a)) for a in [math.pi * q / 6 for q in range(7)]], i * 4 + 3.5, i * 4 + 4.4, TERRA, 0, smooth=True)
p = part('eave')                                   # tile ends along the eaves, z out
for i in range(13): x = i * 2.46; p.ext([(x + 1.23 + 1.05 * math.cos(a), .75 * math.sin(a)) for a in [math.pi * q / 5 for q in range(6)]], -3, .4, TERRA, 0, 'z', smooth=True)
p.box(0, 0, -.6, W, .7, .2, TERRA, 0, -1)
p = part('murda')                                  # carved crown on the roof top
p.lathe([(2.6, -1), (2.8, 1), (2, 1.6), (2.2, 3), (3, 3.8), (2.4, 4.8), (1.3, 5.4), (1.5, 6.6), (2, 7.2), (1.2, 8.6), (.5, 11), (0.05, 13)], 0, 0, TERRA, 10)
for i in range(4):
    a = i * math.pi / 2; c, s_ = math.cos(a), math.sin(a)
    v = [(2, 1.5), (4.6, 2.4), (5.6, 5), (4.4, 7.6), (4.7, 5.4), (3.6, 3.8), (2, 4)]; q = len(v)
    p.add([(x * c - w * s_, y, x * s_ + w * c) for w in (-.5, .5) for x, y in v], [tuple(range(q)), tuple(range(2 * q - 1, q - 1, -1))] + [(j, q + j, q + (j + 1) % q, (j + 1) % q) for j in range(q)], TERRA, 0, 1 if i % 2 == 0 else 0)
p = part('celedu')                                 # upswept hip end, pointing along +x
v = [(0, -.6), (4, -.4), (7, .8), (9, 3.4), (9.2, 6.6), (7.8, 4.6), (5.6, 3), (3, 2.3), (0, 2.2)]; q = len(v)
p.add([(x, y, w * (1 - .06 * x)) for w in (-1.2, 1.2) for x, y in v], [tuple(range(q)), tuple(range(2 * q - 1, q - 1, -1))] + [(j, q + j, q + (j + 1) % q, (j + 1) % q) for j in range(q)], TERRA, .25)
for x in (2.5, 5): p.petal(x, 2.2, 0, .8, 2.6, -1, TERRA)

# rooftop gear
p = part('tank')
for a in (0, 1):
    for b in (0, 1): p.box(-5 + a * 9.2, 0, -5 + b * 9.2, -4.2 + a * 9.2, 12, -4.2 + b * 9.2, AL)
for q in (-5, 4.2): p.box(-5, 6, q, 5, 6.7, q + .7, AL, 0, 0); p.box(q, 6, -5, q + .7, 6.7, 5, AL, 0, 0)
p.box(-6, 12, -6, 6, 13, 6, STEEL); ring = [(5.2, 13)]
for i in range(6): y = 13.4 + i * 2.2; ring += [(5.2, y), (5.6, y + .5), (5.6, y + 1.1), (5.2, y + 1.6)]
p.lathe(ring + [(5, 27.6), (3, 29.4), (1.6, 29.8), (1.6, 30.8), (0.1, 31)], 0, 0, TINT, 14)
p.lathe([(.35, 0), (.35, 14)], 6.2, 0, (hx('#d8d5cc'), PLAIN, False), 6, 0)
p = part('acBig'); p.box(-6, 0, -4.5, 6, 1, 4.5, AL); p.box(-6, 1, -4.5, 6, 9, 4.5, (hx('#d6d8d6'), PLAIN, False), .3); p.lathe([(3.4, 9), (3.4, 9.8), (3, 9.8), (3, 9.2)], 0, 0, AL, 14)
for i in range(6): p.box(-5.4, 2 + i * 1.05, 4.5, 5.4, 2.4 + i * 1.05, 4.75, AL, 0, 0)
for i in range(3): p.box(-3, 9.5, -1.6 + i * 1.5, 3, 9.8, -1.3 + i * 1.5, STEEL, 0, 0)
p = part('solar'); p.ext([(-6, 1), (6, 6), (6, 6.6), (-6, 1.6)][::-1], -10, 10, AL); p.add([(-9.6, 6.72, 5.8), (-9.6, 1.78, -5.8), (9.6, 1.78, -5.8), (9.6, 6.72, 5.8)], [(3, 2, 1, 0)], (hx('#16233f'), METAL, False))
p.lathe([(.1, -10.4), (1.9, -10), (2, 0), (2, 10), (.1, 10.4)], 0, 0, STEEL, 12); q = p.items.pop(); vv = q[0]; p.items.append((np.stack([vv[:, 1], vv[:, 0] + 8.4, vv[:, 2] + 6.6], 1), [tuple(reversed(f)) for f in q[1]], *q[2:]))
for x in (-9, 8.4): p.box(x, 0, 5, x + .6, 6.4, 5.6, AL); p.box(x, 0, -5.6, x + .6, 1.4, -5, AL)
p = part('dish'); p.lathe([(.4, 0), (.4, 7)], 0, 0, STEEL, 6); r = [(3.6 * math.sin(t), 8 - 3.6 * math.cos(t) * .5) for t in [i / 5 * 1.4 for i in range(6)]]; p.lathe([(max(a, .02), b + 1.4) for a, b in r], 0, 0, (hx('#e6e6e2'), PLAIN, False), 14); p.lathe([(.12, 7), (.12, 11.4), (.5, 11.5), (.5, 12.2)], 0, 0, AL, 5, 0)

# ------------------------------------------------ temples
p = part('bentar')                                 # half a split gate; the sheer face is x = 0, wings towards +x
n = 8
for k in range(n):
    t = k / n; w = 23 * (1 - t) ** .82 + 2.6; d = 7.6 * (1 - t * .62); y = k * 8.2; h = 8.2
    p.box(0, y, -d, w, y + h * .66, d, BR, .25); p.box(0, y + h * .66, -d - .8, w + 1.0, y + h * .82, d + .8, ST, .2); p.box(0, y + h * .82, -d - 1.5, w + 1.9, y + h, d + 1.5, ST, .25)
    if k < n - 1:
        p.box(w * .22, y + 1, d, w * .78, y + h * .56, d + .5, ST, .15, 0); p.box(w * .22, y + 1, -d - .5, w * .78, y + h * .56, -d, ST, .15, 0)
    wing = [(w + 1.4, y + h), (w + 3.6, y + h + .6), (w + 4.4, y + h + 3.2), (w + 3.4, y + h + 5.4), (w + 3.3, y + h + 3.6), (w + 1.9, y + h + 2.4), (w - .4, y + h + 2.2), (w - .8, y + h)]
    p.ext(wing, -1.4, 1.4, ST, 1, 'z', bev=.2)
    for q in (-1, 1): p.petal(w * .5, y + h, q * (d + .6), 1.7, 3.4, q * .9, ST)
p.ext([(0, 65.6), (3.6, 65.6), (4, 68), (2.2, 71), (.5, 77), (0, 78)], -1.8, 1.8, ST, 1, 'z', bev=.3)
p.box(-.02, 0, -8.6, 25.6, 2.4, 8.6, STD, .3)

p = part('padma')                                  # padmasana shrine with a poleng cloth
p.box(-8, 0, -8, 8, 3, 8, STD, .3); p.box(-6.6, 3, -6.6, 6.6, 5.4, 6.6, ST, .3); p.box(-5.4, 5.4, -5.4, 5.4, 12, 5.4, BR, .25); p.box(-6.6, 12, -6.6, 6.6, 14, 6.6, ST, .3); p.box(-4.4, 14, -4.4, 4.4, 21, 4.4, BR, .25); p.box(-5.6, 21, -5.6, 5.6, 23.2, 5.6, ST, .3)
for a in range(4):
    for q in range(-1, 2):
        for y, e, h in ((14, 6, 2.6), (23.2, 5, 2.8), (5.4, 6, 2.4)):
            c, s_ = math.cos(a * math.pi / 2), math.sin(a * math.pi / 2); i0 = len(p.items); p.petal(q * e * .72, y, e, 1.1, h, .9, ST); v = p.items[-1]; vv = v[0]; p.items[-1] = (np.stack([vv[:, 0] * c + vv[:, 2] * s_, vv[:, 1], -vv[:, 0] * s_ + vv[:, 2] * c], 1),) + v[1:]
p.box(-5, 23.2, -5, 5, 25.4, -3, ST, .3); p.box(-4.6, 25.4, -4.8, 4.6, 33, -3.2, BR, .25); p.crown(0, 33, -5, 4.8, 8, 2, ST, 2); p.box(-5, 23.2, -4, -3.4, 29, 4.4, ST, .3); p.box(3.4, 23.2, -4, 5, 29, 4.4, ST, .3); p.box(-3.4, 23.2, -3, 3.4, 24.2, 4, GOLD, .2)
for i in range(8):
    for j in range(3):
        m = ((.93, .93, .9) if (i + j) % 2 else (.06, .06, .07), PLAIN, False); x = -5.6 + i * 1.4; y = 6 + j * 1.7
        for q in range(4): c, s_ = math.cos(q * math.pi / 2), math.sin(q * math.pi / 2); p.add([(a * c + 5.62 * s_, b, -a * s_ + 5.62 * c) for a, b in ((x, y), (x + 1.4, y), (x + 1.4, y + 1.7), (x, y + 1.7))], [(0, 1, 2, 3)], m, 0, 0)

p = part('meruRoof')                               # one thatched tier: half width 10 at the eaves, 8 high
seg = 9; rings = []
for i in range(seg + 1): t = i / seg; rings.append((10 * (1 - t) ** 1.28 * .82 + 1.8, 7.6 * t ** .92))
def sqring(r, y, k=5):
    o = []
    for a in range(4):
        for j in range(k):
            u = -1 + 2 * j / k; bow = 1 + .03 * abs(u) ** 3; x, z = r * u, r; yy = y + .5 * abs(u) ** 4 * (r / 10)
            for _ in range(a): x, z = z, -x
            o.append((x * bow, yy, z * bow))
    return o
R_ = [sqring(9.0, -1.2), sqring(10.0, -1.6), sqring(10.4, -.4)] + [sqring(r, y) for r, y in rings]; m_ = len(R_[0]); v = [q for r in R_ for q in r]
f = [(r * m_ + i, r * m_ + (i + 1) % m_, (r + 1) * m_ + (i + 1) % m_, (r + 1) * m_ + i) for r in range(len(R_) - 1) for i in range(m_)] + [tuple(range(m_ - 1, -1, -1)), tuple((len(R_) - 1) * m_ + i for i in range(m_))]
p.add(v, f, IJUK, 0, 1, None, False)
for a in range(4):
    c, s_ = math.cos(a * math.pi / 2), math.sin(a * math.pi / 2)
    p.add([((x * c + z * s_), y, (-x * s_ + z * c)) for x, y, z in ((9.4, -1.2, 9.4), (11.4, .4, 11.4), (11.9, 2.6, 11.9), (10.8, 1.4, 10.8), (9.4, .6, 9.4), (9.8, 0, 9.0), (9.0, 0, 9.8))], [(0, 5, 1), (0, 1, 6), (5, 4, 3), (5, 3, 2, 1), (6, 1, 2, 3), (6, 3, 4)], GOLD, 0, 0)
p = part('meruBase')                               # the shrine body under the first roof
p.box(-15, 0, -15, 15, 4, 15, STD, .35); p.box(-13, 4, -13, 13, 6.2, 13, ST, .3); p.box(-11.4, 6.2, -11.4, 11.4, 11, 11.4, BR, .3); p.box(-12.4, 11, -12.4, 12.4, 12.6, 12.4, ST, .3)
p.box(-6.6, 12.6, -6.6, 6.6, 26, 6.6, WD, .2)
for a in (-1, 1):
    for b in (-1, 1): p.lathe([(1.2, 12.6), (1.2, 14), (.6, 14.4), (.6, 24), (1.1, 25), (1.1, 26)], a * 8.4, b * 8.4, RED, 8)
p.box(-9.6, 25, -9.6, 9.6, 26.2, 9.6, WDL, .2)
for q in (-1, 1): p.box(-2.9 if q < 0 else .1, 13, 6.6, -.1 if q < 0 else 2.9, 23.4, 7, GOLD, .15); p.box(-2.3 if q < 0 else .7, 14, 7, -.7 if q < 0 else 2.3, 22.4, 7.25, RED, .1, 0)
for i in range(4): p.box(-5 - i * 0, 0, 15 + (3 - i) * 1.6 - 1.6, 5, 3.1 * (i + 1), 15 + (3 - i) * 1.6, ST, .15)
p.crown(0, 23.6, 6.6, 3.6, 4, .8, GOLD, 2)
p = part('meruBody'); p.box(-6, 0, -6, 6, 6, 6, WD, .2); p.box(-6.8, 4.8, -6.8, 6.8, 6, 6.8, GOLD, .2)
for a in range(4):
    c, s_ = math.cos(a * math.pi / 2), math.sin(a * math.pi / 2)
    for q in (-3, 0, 3): p.add([(x * c + 6.06 * s_, y, -x * s_ + 6.06 * c) for x, y in ((q - 1, .8), (q + 1, .8), (q + 1, 4.2), (q - 1, 4.2))], [(0, 1, 2, 3)], GOLD, 0, 0)
p = part('meruTop'); p.lathe([(2, 0), (2.4, 1), (1.2, 2), (1.6, 3.4), (.7, 4.6), (.9, 5.4), (.15, 9.6)], 0, 0, GOLD, 10)

p = part('tWall')                                  # temple wall, 16 long, both sides finished
p.box(0, 0, -2.6, 16, 3, 2.6, STD, 0, 1, 'dlr'); p.box(0, 3, -1.9, 16, 14.6, 1.9, BR, 0, 1, 'dlr'); p.ext([(-2.8, 14.6), (2.8, 14.6), (2.8, 16), (3.4, 16.6), (3.4, 17.6), (1.2, 19.6), (-1.2, 19.6), (-3.4, 17.6), (-3.4, 16.6), (-2.8, 16)], 0, 16, ST, caps=False)
for z in (1.9, -2.3): p.box(3, 5, z, 13, 12.6, z + .4, ST, .15); p.box(4, 6, z - .15 if z < 0 else z + .15, 12, 11.6, z + .25 if z < 0 else z + .55, BR, .1, 0)
p = part('tPost'); p.box(-3.4, 0, -3.4, 3.4, 20, 3.4, BR, .25); p.box(-4.2, 0, -4.2, 4.2, 3.6, 4.2, STD, .3); p.box(-4.2, 18, -4.2, 4.2, 20, 4.2, ST, .25); p.box(-4.9, 20, -4.9, 4.9, 21.6, 4.9, ST, .25); p.box(-3, 21.6, -3, 3, 24, 3, BR, .2); p.box(-3.7, 24, -3.7, 3.7, 25.2, 3.7, ST, .2); p.lathe([(1.8, 25.2), (2.2, 26.4), (1.1, 27.4), (1.3, 28.4), (.2, 31.4)], 0, 0, ST, 8)
for a in (-1, 1):
    for b in (-1, 1): p.petal(a * 3.8, 21.6, b * 3.8, 1, 3, b * .7, ST)


# ================================================================ bake + save
def bake(p, lod):
    V, F, UV, C, MM, T, SM = [], [], [], [], [], [], []; o = 0
    for v, f, m, bev, l, uv, sm in p.items:
        if (lod == 0 and l == -1) or (lod == 1 and l == 0): continue
        me = bpy.data.meshes.new('t'); me.from_pydata([tuple(q) for q in v], [], f); bm = bmesh.new(); bm.from_mesh(me); bpy.data.meshes.remove(me)
        if bm.edges and all(len(e.link_faces) == 2 for e in bm.edges): bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        if lod == 0:
            if bev: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bev, segments=1, affect='EDGES', profile=.5, clamp_overlap=True)
            if uv is None and not sm:       # cut big faces so the baked shade has somewhere to live
                for _ in range(3):
                    E = [e for e in bm.edges if e.calc_length() > 11]
                    if not E: break
                    bmesh.ops.subdivide_edges(bm, edges=E, cuts=1, use_grid_fill=True)
        bm.verts.index_update()
        vv = [tuple(q.co) for q in bm.verts]
        for q in bm.faces: F.append(tuple(i.index + o for i in q.verts)); C.append(m[0]); MM.append(m[1]); T.append(m[2]); SM.append(sm); UV.append([uv[i.index] for i in q.verts] if uv else None)
        V += vv; o += len(vv); bm.free()
    V = np.array(V)
    fn = []
    for q in F:
        c = np.zeros(3)
        for i in range(1, len(q) - 1): c += np.cross(V[q[i]] - V[q[0]], V[q[i + 1]] - V[q[0]])
        fn.append(c)
    fn = np.array(fn); ar = np.linalg.norm(fn, axis=1); un = fn / np.maximum(ar, 1e-9)[:, None]
    inc = [[] for _ in V]
    for k, q in enumerate(F):
        for i in q: inc[i].append(k)
    lo, hi = V.min(0) - 60, V.max(0) + 60
    wallish = p.name[:2] in ('hg', 'hu', 'sg', 'su') or p.name in ('awning', 'band', 'coping', 'eave')
    G = [(lo[0], 0, lo[2]), (hi[0], 0, lo[2]), (hi[0], 0, hi[2]), (lo[0], 0, hi[2])]
    occv = [tuple(q) for q in V]; occf = list(F)
    if p.name[:2] in ('hg', 'sg', 'hc') or p.name in ('padma', 'bentar', 'meruBase', 'tWall', 'tPost', 'tank', 'acBig', 'solar'): n0 = len(occv); occv += [(a, -.05, c) for a, b, c in G]; occf.append((n0, n0 + 3, n0 + 2, n0 + 1))
    if p.name in ('awning', 'band', 'coping'): n0 = len(occv); occv += [(lo[0], lo[1], -.05), (hi[0], lo[1], -.05), (hi[0], hi[1], -.05), (lo[0], hi[1], -.05)]; occf.append((n0, n0 + 1, n0 + 2, n0 + 3))
    bv = BVHTree.FromPolygons(occv, occf)
    rng = np.random.default_rng(3); dirs = rng.normal(size=(40, 3)); dirs /= np.linalg.norm(dirs, axis=1, keepdims=True); R = 14.
    verts, idx, key = [], [], {}
    for k, q in enumerate(F):
        if ar[k] < 1e-7: continue
        cs = []
        for j, i in enumerate(q):
            n = np.zeros(3); lim = .5 if SM[k] else .75
            for a in inc[i]:
                if un[a] @ un[k] > lim: n += fn[a]
            n /= max(np.linalg.norm(n), 1e-9); uv = UV[k][j] if UV[k] else (0, 0)
            kk = (i, tuple(np.round(n, 2)), C[k], MM[k], T[k], uv)
            if kk not in key:
                h = t = 0.; ce = V[list(q)].mean(0); org = Vector(V[i] + (ce - V[i]) * .04 + un[k] * .03)
                for d in dirs:
                    c = float(d @ n)
                    if c < .05 or d @ un[k] < .02: continue
                    t += c; r = bv.ray_cast(org, Vector(d), R)
                    if r[0] is not None: h += c * (1 - r[3] / R)
                ao = 1 - h / max(t, 1e-6); ao = .32 + .68 * ao ** 1.1
                if MM[k] in (GLOW, PANE): ao = 1
                key[kk] = len(verts); verts.append((*V[i], *n, *uv, *[c * ao for c in C[k]], MM[k], T[k]))
            cs.append(key[kk])
        for i in range(1, len(cs) - 1): idx += [cs[0], cs[i], cs[i + 1]]
    return np.array(verts, float), np.array(idx, int)


D = {}
for name, p in PARTS.items():
    r = []
    for lod in (0, 1):
        v, i = bake(p, lod); D['%s/%d/v' % (name, lod)] = v; D['%s/%d/i' % (name, lod)] = i; r.append('%d v %d t' % (len(v), len(i) // 3))
    print('PART', name, r)
np.savez_compressed(os.path.join(OUT, 'kit.npz'), **D); print('SAVED kit')
