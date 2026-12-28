# Skywing 48" PP Angel F3A — Blender 모델링 스크립트 (절차적 형상 + 텍스처 도색)
#
# 실행 (헤드리스):  blender -b -P tools/build_angel_blender.py -- --out models/skywing-angel-48.glb [--preview 폴더]
# Blender 안에서:   Text Editor 에 열고 Run Script (출력 경로는 아래 OUT 기본값)
#
# 좌표계(Blender): 기수 -Y, 위 +Z, 오른쪽 날개 -X, 원점 = 무게중심(주익 30% 지점).
# glTF(Y-up) 내보내기 후 기수는 +Z 가 되므로 시뮬레이터 등록 항목의 rotation_deg [0,90,0] 로 기수 +X 에 맞춘다.
# 애니메이션용 이름: prop(스피너+블레이드 부모), ail_l, ail_r, elev, rud, wheel_l, wheel_r — 힌지선/축에 원점.
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector

# ---------- 인자 ----------
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath('models/skywing-angel-48.glb')
PREVIEW = None
for i, a in enumerate(argv):
    if a == '--out': OUT = os.path.abspath(argv[i + 1])
    if a == '--preview': PREVIEW = os.path.abspath(argv[i + 1])

# ---------- 치수 (m) ----------
SPAN = 1.219; HALF = SPAN / 2
CR, CT = 0.30, 0.18            # 주익 뿌리/끝 시위
ROOT_LE = -0.095               # 뿌리 앞전 y (CG = 30% 시위)
TIP_SWEEP = 0.05               # 끝 앞전 후퇴량
AIL_FRAC = 0.30                # 에일러론 시위 비율
STAB_HALF, STAB_CR, STAB_CT, STAB_LE = 0.27, 0.165, 0.105, 0.60
FIN_H, FIN_CR, FIN_CT, FIN_LE = 0.27, 0.30, 0.11, 0.50
NOSE_Y, TAIL_Y = -0.45, 0.80

ORANGE = np.array((0.86, 0.13, 0.03, 1.0))
WHITE = np.array((0.93, 0.93, 0.93, 1.0))
BLACK = np.array((0.03, 0.03, 0.03, 1.0))
CARBON = (0.07, 0.07, 0.08, 1.0)
SS = 2                         # 텍스처 슈퍼샘플링 배율

# ---------- 씬 초기화 ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'; scene.unit_settings.scale_length = 1.0
coll = bpy.context.collection

# ---------- 재질 ----------
def principled(m, rough, metal, clearcoat):
    nt = m.node_tree; bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    for k in ('Coat Weight', 'Clearcoat'):
        if k in bsdf.inputs: bsdf.inputs[k].default_value = clearcoat
    return nt, bsdf

def make_material(name, rough=0.32, metal=0.0, alpha=1.0, base=None, clearcoat=0.6, image=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt, bsdf = principled(m, rough, metal, clearcoat)
    if image is not None:
        tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = image; tex.interpolation = 'Linear'
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    elif base is None:
        attr = nt.nodes.new('ShaderNodeVertexColor'); attr.layer_name = 'Col'
        nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    else:
        bsdf.inputs['Base Color'].default_value = base
    if alpha < 1.0:
        bsdf.inputs['Alpha'].default_value = alpha
        for attr_name, val in (('blend_method', 'BLEND'), ('surface_render_method', 'BLENDED')):
            try: setattr(m, attr_name, val)
            except Exception: pass
    return m

MAT_SOLID = make_material('Angel_Solid')          # 버텍스 컬러(단색 부품)
MAT_CANOPY = make_material('Angel_Canopy', rough=0.05, alpha=0.45, base=(0.05, 0.08, 0.12, 1.0), clearcoat=1.0)
MAT_RUBBER = make_material('Angel_Rubber', rough=0.8, base=(0.02, 0.02, 0.02, 1.0), clearcoat=0.0)

# ---------- 메쉬 헬퍼 ----------
def new_object(name, verts, faces, mat, smooth=True, parent=None, origin=None, uvs=None):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    for p in me.polygons: p.use_smooth = smooth
    if uvs is not None:
        uv = me.uv_layers.new(name='UVMap')
        for li, (u, v) in enumerate(uvs): uv.data[li].uv = (u, v)
    ob = bpy.data.objects.new(name, me); coll.objects.link(ob)
    me.materials.append(mat)
    if origin is not None:
        o = Vector(origin)
        for v in me.vertices: v.co -= o
        ob.location = o
    if parent is not None: ob.parent = parent
    return ob

def loft(rings, close_start=True, close_end=True):
    """같은 점 개수의 폐곡선 목록 → (verts, faces, uvs). u = 역(station) 방향, v = 링 둘레 방향."""
    verts, faces, uvs = [], [], []
    n = len(rings[0]); S = len(rings) - 1
    for r in rings: verts.extend(r)
    for i in range(S):
        for j in range(n):
            a = i * n + j; b = i * n + (j + 1) % n; c = (i + 1) * n + (j + 1) % n; d = (i + 1) * n + j
            faces.append((a, b, c, d))
            uvs.extend([(i / S, j / n), (i / S, (j + 1) / n), ((i + 1) / S, (j + 1) / n), ((i + 1) / S, j / n)])
    if close_start:
        faces.append(tuple(range(n - 1, -1, -1))); uvs.extend([(0.0, j / n) for j in range(n - 1, -1, -1)])
    if close_end:
        faces.append(tuple(range(S * n, (S + 1) * n))); uvs.extend([(1.0, j / n) for j in range(n)])
    return verts, faces, uvs

def superellipse(cx, cy, cz, w, h, n=2.6, segs=32):
    pts = []
    for i in range(segs):
        t = 2 * math.pi * i / segs
        c, s = math.cos(t), math.sin(t)
        x = (abs(c) ** (2 / n)) * (1 if c >= 0 else -1) * w / 2
        z = (abs(s) ** (2 / n)) * (1 if s >= 0 else -1) * h / 2
        pts.append(Vector((cx + x, cy, cz + z)))
    return pts

def naca(t_rel, n=56):
    """대칭 에어포일 폐곡선 (앞전 0,0 → 뒷전 1,0). 윗면 뒷전→앞전, 아랫면 앞전→뒷전."""
    def yt(x):
        return 5 * t_rel * (0.2969 * math.sqrt(x) - 0.1260 * x - 0.3516 * x ** 2 + 0.2843 * x ** 3 - 0.1036 * x ** 4)
    pts = []
    for i in range(n):
        x = 1 - 0.5 * (1 - math.cos(math.pi * i / n)); pts.append((x, yt(x)))
    for i in range(n):
        x = 0.5 * (1 - math.cos(math.pi * i / n)); pts.append((x, -yt(x)))
    return pts

def airfoil_ring(prof, le, chord, span_pos, axis='x', x0=0.0, x1=1.0, zc=0.0):
    pts = []
    for (u, v) in prof:
        if u < x0 - 1e-9 or u > x1 + 1e-9: continue
        y = le + u * chord; t = v * chord
        if axis == 'x': pts.append(Vector((span_pos, y, zc + t)))
        else: pts.append(Vector((t, y, span_pos)))
    return pts

# ---------- 텍스처 도색 ----------
def rings_to_array(rings):
    return np.array([[tuple(p) for p in r] for r in rings], dtype=np.float64)  # (S+1, n, 3)

def paint_texture(name, rings, rule, W, H):
    """로프트 링을 (u,v) 로 보간해 텍셀의 3D 위치/법선을 구하고 rule(X,Y,Z,NX,NY,NZ) 로 색을 칠한 이미지."""
    R = rings_to_array(rings); S = R.shape[0] - 1; n = R.shape[1]
    Wss, Hss = W * SS, H * SS
    u = (np.arange(Wss) + 0.5) / Wss; v = (np.arange(Hss) + 0.5) / Hss
    U, V = np.meshgrid(u, v)                       # (Hss, Wss)
    s = U * S; i0 = np.clip(np.floor(s).astype(int), 0, S - 1); fs = s - i0
    j = V * n; j0 = np.floor(j).astype(int) % n; j1 = (j0 + 1) % n; fj = j - np.floor(j)
    def P(ii, jj):
        return R[ii, jj]
    p00 = P(i0, j0); p01 = P(i0, j1); p10 = P(i0 + 1, j0); p11 = P(i0 + 1, j1)
    pos = (p00 * (1 - fs)[..., None] + p10 * fs[..., None]) * (1 - fj)[..., None] + (p01 * (1 - fs)[..., None] + p11 * fs[..., None]) * fj[..., None]
    du = (p10 - p00) * (1 - fj)[..., None] + (p11 - p01) * fj[..., None]
    dv = (p01 - p00) * (1 - fs)[..., None] + (p11 - p10) * fs[..., None]
    nrm = np.cross(du, dv); ln = np.linalg.norm(nrm, axis=-1, keepdims=True); nrm = nrm / np.maximum(ln, 1e-12)
    col = rule(pos[..., 0], pos[..., 1], pos[..., 2], nrm[..., 0], nrm[..., 1], nrm[..., 2])  # (Hss, Wss, 4)
    col = col.reshape(H, SS, W, SS, 4).mean(axis=(1, 3))
    img = bpy.data.images.new(name, W, H, alpha=False); img.colorspace_settings.name = 'sRGB'
    # 선형값 → sRGB 저장
    lin = col[..., :3]; srgb = np.where(lin <= 0.0031308, 12.92 * lin, 1.055 * np.power(np.maximum(lin, 0), 1 / 2.4) - 0.055)
    out = np.concatenate([srgb, np.ones((H, W, 1))], axis=-1)
    img.pixels.foreach_set(out.astype(np.float32).ravel())
    img.pack()
    return img

def sel(conds, cols, default):
    out = np.broadcast_to(default, conds[0].shape + (4,)).copy()
    for c, col in reversed(list(zip(conds, cols))):
        out = np.where(c[..., None], col, out)
    return out

def rule_fuselage(X, Y, Z, NX, NY, NZ):
    belly = -0.012 - 0.11 * np.maximum(0.0, Y + 0.1)
    sw = 0.055 - 0.16 * (Y - 0.25)
    conds = [Y < -0.31, Y < -0.285,
             (Z < belly) & (Y < 0.55), (Z < belly + 0.016) & (Y < 0.55),
             (Y > 0.25) & (Y < 0.62) & (np.abs(X) > 0.01) & (Z > sw - 0.012) & (Z < sw)]
    return sel(conds, [ORANGE, BLACK, ORANGE, BLACK, BLACK], WHITE)

def wing_rule(half, cr, ct, le_root, sweep, zc=0.0):
    def rule(X, Y, Z, NX, NY, NZ):
        f = np.minimum(1.0, np.abs(X) / half)
        chord = cr + (ct - cr) * f; le = le_root + sweep * f
        u = (Y - le) / chord
        top = Z > zc                                   # 윗면/아랫면은 시위선 기준 (법선 부호는 좌우 대칭에서 뒤집힘)
        edge_t = 0.42 * (1 - f) ** 1.3 + 0.06
        edge_b = 0.5 * (1 - f) ** 1.2 + 0.08
        conds = [top & (u < edge_t), top & (u < edge_t + 0.07), top & (f > 0.72) & (u > 0.55 + (1 - f) * 1.2),
                 (~top) & (u < edge_b), (~top) & (u < edge_b + 0.06), ~top]
        return sel(conds, [ORANGE, BLACK, ORANGE, ORANGE, WHITE, BLACK], WHITE)
    return rule

def rule_stab(X, Y, Z, NX, NY, NZ):
    f = np.abs(X) / STAB_HALF
    conds = [f > 0.78, f > 0.70, Z <= 0.03]
    return sel(conds, [ORANGE, BLACK, BLACK], WHITE)

def rule_fin(X, Y, Z, NX, NY, NZ):
    f = (Z - 0.06) / FIN_H
    conds = [f > 0.74, f > 0.66]
    return sel(conds, [ORANGE, BLACK], WHITE)

def textured(name, rings, rule, W, H, parent, origin=None, close_start=True, close_end=True, smooth=True):
    v, f, uvs = loft(rings, close_start, close_end)
    img = paint_texture(name + '_tex', rings, rule, W, H)
    mat = make_material('Angel_' + name, image=img)
    return new_object(name, v, f, mat, smooth=smooth, parent=parent, origin=origin, uvs=uvs)

def paint_solid(ob, col):
    me = ob.data
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for v in me.vertices: ca.data[v.index].color = col

# ---------- 루트 ----------
root = bpy.data.objects.new('angel', None); coll.objects.link(root)

# ---------- 동체 ----------
stations = [
    (NOSE_Y, 0.046, 0.046, 0.0, 2.0), (-0.42, 0.075, 0.078, 0.0, 2.2), (-0.36, 0.098, 0.105, 0.0, 2.5),
    (-0.28, 0.112, 0.122, 0.002, 2.8), (-0.18, 0.118, 0.134, 0.004, 3.0), (-0.06, 0.118, 0.140, 0.006, 3.0),
    (0.08, 0.114, 0.136, 0.008, 3.0), (0.22, 0.100, 0.122, 0.012, 2.9), (0.36, 0.080, 0.104, 0.016, 2.8),
    (0.50, 0.060, 0.088, 0.020, 2.6), (0.64, 0.042, 0.076, 0.024, 2.4), (0.74, 0.030, 0.066, 0.026, 2.2),
    (TAIL_Y, 0.018, 0.052, 0.028, 2.0),
]
def lerp_station(y):
    for i in range(len(stations) - 1):
        a, b = stations[i], stations[i + 1]
        if a[0] <= y <= b[0]:
            t = (y - a[0]) / (b[0] - a[0]); t = t * t * (3 - 2 * t)
            return [a[k] + (b[k] - a[k]) * t for k in range(1, 5)]
    return list(stations[-1][1:])
rings = []
N_F = 72
for i in range(N_F + 1):
    y = NOSE_Y + (TAIL_Y - NOSE_Y) * i / N_F
    w, h, zc, n = lerp_station(y)
    rings.append(superellipse(0, y, zc, w, h, n, 48))
fus = textured('fuselage', rings, rule_fuselage, 1024, 512, root)

# 캐노피
can_rings = []
for i in range(25):
    t = i / 24; y = -0.26 + 0.50 * t
    w, h, zc, n = lerp_station(y)
    bump = math.sin(math.pi * min(1.0, t * 1.15)) ** 0.8
    cw = 0.082 * bump + 0.004; ch = 0.062 * bump + 0.002
    top = zc + h / 2 - 0.004
    can_rings.append([Vector((math.cos(math.pi * j / 27) * cw / 2, y, top + math.sin(math.pi * j / 27) * ch)) for j in range(28)])
v, f, uvs = loft(can_rings)
canopy = new_object('canopy', v, f, MAT_CANOPY, parent=root)

# ---------- 주익 ----------
def wing_rings(half, cr, ct, le_root, sweep, x0, x1, t_rel, side, stations, root_x=0.0, zc=0.0):
    prof = naca(t_rel); out = []
    for i in range(stations + 1):
        f = i / stations
        x = side * (root_x + (half - root_x) * f)
        chord = cr + (ct - cr) * f; le = le_root + sweep * f
        out.append(airfoil_ring(prof, le, chord, x, 'x', x0, x1, zc))
    return out

rule_w = wing_rule(HALF, CR, CT, ROOT_LE, TIP_SWEEP)
for side, tag in ((1, 'l'), (-1, 'r')):
    textured(f'wing_{tag}', wing_rings(HALF, CR, CT, ROOT_LE, TIP_SWEEP, 0.0, 1 - AIL_FRAC + 0.01, 0.12, side, 44), rule_w, 1024, 512, root)
    a0, a1 = 0.11, HALF - 0.015
    f0 = a0 / HALF; f1 = a1 / HALF
    hinge_root_y = ROOT_LE + TIP_SWEEP * f0 + (CR + (CT - CR) * f0) * (1 - AIL_FRAC)
    hinge_tip_y = ROOT_LE + TIP_SWEEP * f1 + (CR + (CT - CR) * f1) * (1 - AIL_FRAC)
    cr_a = CR + (CT - CR) * f0; ct_a = CT + (CT - CR) * (f1 - 1)
    textured(f'ail_{tag}', wing_rings(a1, cr_a, ct_a, ROOT_LE + TIP_SWEEP * f0, TIP_SWEEP * (f1 - f0), 1 - AIL_FRAC, 1.0, 0.12, side, 30, root_x=a0),
             rule_w, 512, 256, root, origin=(side * (a0 + a1) / 2, (hinge_root_y + hinge_tip_y) / 2, 0.0))

# 사이드 포스 제너레이터 + 중간 펜스
def plate(name, x, y0, y1, zlo, zhi, thick, col, parent):
    verts = [Vector((x - thick / 2, y0, zlo)), Vector((x + thick / 2, y0, zlo)), Vector((x + thick / 2, y1, zlo)), Vector((x - thick / 2, y1, zlo)),
             Vector((x - thick / 2, y0 + 0.02, zhi)), Vector((x + thick / 2, y0 + 0.02, zhi)), Vector((x + thick / 2, y1 - 0.01, zhi)), Vector((x - thick / 2, y1 - 0.01, zhi))]
    faces = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    ob = new_object(name, verts, faces, MAT_SOLID, smooth=False, parent=parent); paint_solid(ob, col); return ob

for side, tag in ((1, 'l'), (-1, 'r')):
    le_t = ROOT_LE + TIP_SWEEP
    plate(f'sfg_{tag}', side * (HALF + 0.002), le_t + 0.03, le_t + CT * 0.72, -0.028, 0.038, 0.003, ORANGE, root)
    f = 0.5; le_m = ROOT_LE + TIP_SWEEP * f; c_m = CR + (CT - CR) * f
    plate(f'fence_{tag}', side * HALF * f, le_m + 0.015, le_m + c_m * 0.5, 0.006, 0.036, 0.003, ORANGE, root)

# ---------- 수평미익 / 엘리베이터 ----------
for side, tag in ((1, 'l'), (-1, 'r')):
    textured(f'stab_{tag}', wing_rings(STAB_HALF, STAB_CR, STAB_CT, STAB_LE, 0.035, 0.0, 0.62, 0.09, side, 24, zc=0.03), rule_stab, 512, 256, root)
prof = naca(0.09); el_rings = []
for i in range(41):
    f = -1 + 2 * i / 40
    x = f * (STAB_HALF - 0.01); fa = abs(f)
    chord = STAB_CR + (STAB_CT - STAB_CR) * fa; le = STAB_LE + 0.035 * fa
    el_rings.append(airfoil_ring(prof, le, chord, x, 'x', 0.62, 1.0, 0.03))
hinge_y = STAB_LE + STAB_CR * 0.61
textured('elev', el_rings, rule_stab, 512, 256, root, origin=(0.0, hinge_y, 0.03))

# ---------- 수직미익 / 러더 ----------
prof = naca(0.08); fin_rings = []
for i in range(25):
    f = i / 24; z = 0.04 + FIN_H * f
    chord = FIN_CR + (FIN_CT - FIN_CR) * f; le = FIN_LE + 0.16 * f
    fin_rings.append(airfoil_ring(prof, le, chord, z, 'z', 0.0, 0.56))
textured('fin', fin_rings, rule_fin, 512, 256, root)
rud_rings = []
for i in range(25):
    f = i / 24; z = -0.01 + (FIN_H + 0.05) * f
    chord = FIN_CR + (FIN_CT - FIN_CR) * f; le = FIN_LE + 0.16 * f
    rud_rings.append(airfoil_ring(prof, le, chord, z, 'z', 0.56, 1.0))
textured('rud', rud_rings, rule_fin, 256, 256, root, origin=(0.0, FIN_LE + FIN_CR * 0.56 + 0.05, 0.12))

# ---------- 랜딩기어 ----------
def strip_along(name, pts, width, thick, col, parent):
    rings = []
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        side = Vector((0, 1, 0)); up = d.cross(side).normalized(); side = up.cross(d).normalized()
        rings.append([p + side * width / 2 + up * thick / 2, p - side * width / 2 + up * thick / 2,
                      p - side * width / 2 - up * thick / 2, p + side * width / 2 - up * thick / 2])
    v, f, _ = loft(rings)
    ob = new_object(name, v, f, MAT_SOLID, smooth=True, parent=parent); paint_solid(ob, col); return ob

def cylinder_x(name, cx, cy, cz, r, hw, segs, mat, parent, origin=None):
    ra = [Vector((cx - hw, cy + r * math.cos(2 * math.pi * j / segs), cz + r * math.sin(2 * math.pi * j / segs))) for j in range(segs)]
    rb = [Vector((cx + hw, cy + r * math.cos(2 * math.pi * j / segs), cz + r * math.sin(2 * math.pi * j / segs))) for j in range(segs)]
    v, f, _ = loft([ra, rb])
    return new_object(name, v, f, mat, parent=parent, origin=origin)

for side, tag in ((1, 'l'), (-1, 'r')):
    p0 = Vector((side * 0.035, -0.15, -0.062)); p2 = Vector((side * 0.165, -0.165, -0.205)); p1 = Vector((side * 0.11, -0.158, -0.11))
    pts = [(1 - t) ** 2 * p0 + 2 * (1 - t) * t * p1 + t ** 2 * p2 for t in (i / 12 for i in range(13))]
    strip_along(f'gear_{tag}', pts, 0.028, 0.006, CARBON, root)
    pr = []
    for i in range(17):
        t = i / 16; y = -0.235 + 0.15 * t
        s = math.sin(math.pi * t ** 0.75) if t < 1 else 0.0
        w = 0.004 + 0.036 * s; h = 0.004 + 0.066 * s
        pr.append(superellipse(side * 0.168, y, -0.215 + 0.01 * (1 - t), w, h, 2.3, 20))
    v, f, _ = loft(pr)
    pant = new_object(f'pant_{tag}', v, f, MAT_SOLID, parent=root); paint_solid(pant, ORANGE)
    cylinder_x(f'wheel_{tag}', side * 0.168, -0.165, -0.228, 0.027, 0.0075, 24, MAT_RUBBER, root, origin=(side * 0.168, -0.165, -0.228))

cylinder_x('tailwheel', 0.0, 0.735, -0.058, 0.012, 0.004, 16, MAT_RUBBER, root)
strip_along('tailwire', [Vector((0, 0.70, -0.03)), Vector((0, 0.72, -0.045)), Vector((0, 0.735, -0.052))], 0.004, 0.004, CARBON, root)

# ---------- 스피너 + 프로펠러 ----------
prop = bpy.data.objects.new('prop', None); coll.objects.link(prop); prop.parent = root; prop.location = (0, NOSE_Y, 0)
sp_rings = []
for i in range(13):
    t = i / 12; y = -0.002 - 0.052 * t
    r = 0.0225 * math.sqrt(max(0.0, 1 - t ** 2.2)) + 0.001 * (1 - t)
    sp_rings.append([Vector((r * math.cos(2 * math.pi * j / 24), y, r * math.sin(2 * math.pi * j / 24))) for j in range(24)])
v, f, _ = loft(sp_rings)
spinner = new_object('spinner', v, f, MAT_SOLID, parent=prop); paint_solid(spinner, ORANGE)
for k in (0, 1):
    bl_rings = []
    for i in range(11):
        t = i / 10; r = 0.02 + 0.132 * t
        chord = 0.012 + 0.020 * math.sin(math.pi * min(1.0, t * 1.1 + 0.1)) * (1 - 0.5 * t ** 3)
        pitch = math.atan2(0.165, 2 * math.pi * r)
        pts = []
        for j in range(12):
            a = 2 * math.pi * j / 12
            c = chord * 0.5 * math.cos(a); tth = chord * 0.08 * math.sin(a)
            yy = -(c * math.sin(pitch) + tth * math.cos(pitch)) - 0.012
            tan = c * math.cos(pitch) - tth * math.sin(pitch)
            ang = k * math.pi
            pts.append(Vector((r * math.cos(ang) - tan * math.sin(ang), yy, r * math.sin(ang) + tan * math.cos(ang))))
        bl_rings.append(pts)
    v, f, _ = loft(bl_rings)
    b = new_object(f'blade_{k}', v, f, MAT_SOLID, parent=prop); paint_solid(b, BLACK)

# ---------- 정리: 법선/스무딩 ----------
for ob in bpy.data.objects:
    if ob.type != 'MESH': continue
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(ob.data); bm.free()
    ob.data.update()
    try: ob.data.shade_smooth_by_angle = True
    except Exception: pass

# ---------- 미리보기 렌더 ----------
if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); coll.objects.link(sun)
    sun.data.energy = 4.0; sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(-30))
    scene.world = bpy.data.worlds.new('w'); scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.75, 0.8, 0.9, 1); bg.inputs[1].default_value = 1.0
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); coll.objects.link(cam); scene.camera = cam
    cam.data.lens = 50
    scene.render.resolution_x = 900; scene.render.resolution_y = 560; scene.render.film_transparent = False
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'BLENDER_WORKBENCH'):
        try: scene.render.engine = eng; break
        except Exception: continue
    views = {'threequarter': ((1.3, -1.5, 0.75), (0, 0.1, 0)), 'side': ((2.1, 0.0, 0.15), (0, 0.15, 0)),
             'top': ((0.0, 0.15, 2.3), (0, 0.15, 0)), 'front': ((0.0, -2.2, 0.3), (0, 0, 0)), 'below': ((1.2, -1.4, -0.9), (0, 0.1, 0))}
    for name, (pos, look) in views.items():
        cam.location = pos
        d = (Vector(look) - Vector(pos)).normalized()
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREVIEW, name + '.png')
        bpy.ops.render.render(write_still=True)
    for ob in (sun, cam): bpy.data.objects.remove(ob)

# ---------- glTF 내보내기 ----------
os.makedirs(os.path.dirname(OUT), exist_ok=True)
kw = dict(filepath=OUT, export_format='GLB', export_yup=True, export_apply=True, export_materials='EXPORT', export_image_format='AUTO')
try:
    bpy.ops.export_scene.gltf(**kw, export_vertex_color='MATERIAL')
except TypeError:
    bpy.ops.export_scene.gltf(**kw)
print('GLB written:', OUT, os.path.getsize(OUT), 'bytes')
