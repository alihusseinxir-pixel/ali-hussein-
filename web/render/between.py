# يولّد الصور البينية: يصيّر خريطة مواقع ثلاثية الأبعاد سريعة لكل لقطة، ويسقط عليها ألوان أقرب صورتين كاملتين
# python between.py wide|tall <جزء> <عدد الأجزاء> [حدود اختيارية: من إلى]
import sys, os, json, math, time
mode, part, parts = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); only = [int(x) for x in sys.argv[4:6]]
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'scene.py')).read().split("if __name__ == '__main__'")[0]
__file__ = os.path.abspath(__file__); exec(src)
import numpy as np, dens
W, H = (1280, 800) if mode == 'wide' else (720, 1290)
NAME = mode.upper(); keys = WIDE if mode == 'wide' else TALL; asp = W / H
T = json.load(open(mode + '.json')); dp = dens.load(NAME); OUT = f'out/{mode}_' + os.environ.get('MID', 'between'); os.makedirs(OUT, exist_ok=True)
S.render.engine = 'CYCLES'; c = S.cycles; c.device = 'CPU'; c.samples = 1; c.use_adaptive_sampling = False; c.use_denoising = False
c.max_bounces = 0; c.pixel_filter_type = 'BOX'; c.filter_width = .01; S.render.use_persistent_data = True; S.render.threads_mode = 'FIXED'; S.render.threads = 1
S.render.resolution_x, S.render.resolution_y = W, H
S.render.image_settings.file_format = 'OPEN_EXR'; S.render.image_settings.color_mode = 'RGB'; S.render.image_settings.color_depth = '32'
pm = bpy.data.materials.new('pos'); pm.use_nodes = True; n_, l_ = pm.node_tree.nodes, pm.node_tree.links; n_.clear()
ge, ad, em, ou = n_.new('ShaderNodeNewGeometry'), n_.new('ShaderNodeVectorMath'), n_.new('ShaderNodeEmission'), n_.new('ShaderNodeOutputMaterial')
ad.inputs[1].default_value = (20, 20, 20); l_.new(ge.outputs['Position'], ad.inputs[0]); l_.new(ad.outputs[0], em.inputs['Color']); l_.new(em.outputs[0], ou.inputs[0])
S.view_layers[0].material_override = pm
for o in bpy.data.objects:
    if o.type == 'LIGHT': o.hide_render = True
TMP = f'/tmp/pos_{mode}_{os.getpid()}.exr'
def posmap(t):
    pose(t, keys); cam.dof.use_dof = False; S.render.filepath = TMP; bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(TMP); im.colorspace_settings.is_data = True; a = np.empty(W * H * im.channels, np.float32); im.pixels.foreach_get(a); a = a.reshape(H, W, -1)[..., :3] - 20; bpy.data.images.remove(im)
    dg = bpy.context.evaluated_depsgraph_get(); m = CO.calc_matrix_camera(dg, x=W, y=H) @ CO.matrix_world.inverted()
    return a, np.array(m, np.float32), np.array(CO.location, np.float32)
def load(i):
    im = bpy.data.images.load(f'{os.getcwd()}/out/{mode}/{i:03d}.png'); im.colorspace_settings.is_data = True; w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(h, w, 4)[..., :3]
def sample(img, u, v):
    h, w = img.shape[:2]; x = np.clip(u * w - .5, 0, w - 1.001); y = np.clip(v * h - .5, 0, h - 1.001); x0 = x.astype(np.int32); y0 = y.astype(np.int32); fx = (x - x0)[..., None]; fy = (y - y0)[..., None]
    f = img.reshape(-1, 3); i = y0 * w + x0
    return (f[i] * (1 - fx) + f[i + 1] * fx) * (1 - fy) + (f[i + w] * (1 - fx) + f[i + w + 1] * fx) * fy
def shift(a, n, ax): # إزاحة بدون التفاف على الحافة المقابلة
    i = np.clip(np.arange(a.shape[ax]) - n, 0, a.shape[ax] - 1); return np.take(a, i, ax)
def blur(a):
    for ax in (0, 1): a = (shift(a, 1, ax) + a * 2 + shift(a, -1, ax)) / 4
    return a
def warp(P, real):
    col, Q, M, C_, NM = real
    c4 = P @ M[:, :3].T + M[:, 3]; w = np.maximum(c4[..., 3], 1e-4); u = c4[..., 0] / w * .5 + .5; v = c4[..., 1] / w * .5 + .5
    inside = (u > 0) & (u < 1) & (v > 0) & (v < 1) & (c4[..., 3] > 1e-3)
    ix = np.clip((v * H).astype(np.int32), 0, H - 1), np.clip((u * W).astype(np.int32), 0, W - 1); q = Q[ix]
    d = np.linalg.norm(P - C_, axis=-1); near = np.linalg.norm(q - C_, axis=-1); ok = inside & (near > d * .985 - .004)
    strict = ok & (NM[ix] > d * .985 - .004) # بعيد عن حافة جسم أقرب، حتى ما يطلع خيال حول الحواف
    # خارج حافة الصورة بشوية: لون الحافة أحسن من لون ملوث بجسم قريب
    soft = (u > -.08) & (u < 1.08) & (v > -.08) & (v < 1.08) & (c4[..., 3] > 1e-3) & (NM[ix] > d * .97 - .01)
    return sample(col, u, v), strict * 1.0 + soft * .004 + ok * .0004, inside
def write(i, k, img):
    im = bpy.data.images.new('o', W, H, float_buffer=False); a = np.ones((H, W, 4), np.float32); a[..., :3] = img; im.pixels.foreach_set(a.ravel()); im.filepath_raw = f'{os.getcwd()}/{OUT}/{i:03d}_{k:02d}.png'; im.file_format = 'PNG'; im.save(); bpy.data.images.remove(im)
def spread(img, w):
    c = img * w[..., None]; levels = [(c, w)]
    while min(w.shape) > 8:
        h_, w_ = w.shape; c = np.pad(c, ((0, h_ % 2), (0, w_ % 2), (0, 0))); w = np.pad(w, ((0, h_ % 2), (0, w_ % 2)))
        c = (c[::2, ::2] + c[1::2, ::2] + c[::2, 1::2] + c[1::2, 1::2]) / 4; w = (w[::2, ::2] + w[1::2, ::2] + w[::2, 1::2] + w[1::2, 1::2]) / 4; levels.append((c, w))
    c, w = levels.pop(); up = c / np.maximum(w, 1e-6)[..., None]
    while levels:
        c, w = levels.pop(); b = blur(up.repeat(2, 0).repeat(2, 1)[:w.shape[0], :w.shape[1]]); a = np.minimum(1, w * 4)[..., None]; up = c / np.maximum(w, 1e-6)[..., None] * a + b * (1 - a)
    return up
def fill(img, hole, P):
    # نقاط ما تبين بأي صورة كاملة (خلف جسم قريب): الحايط ينملي من الحايط، والميز من الميز
    for surf in (P[..., 1] > .638, (P[..., 1] > .6) & (P[..., 2] < 1.1), np.abs(P[..., 2] - TOP) < .004):
        h = hole & surf; w = (surf & ~hole).astype(np.float32)
        if h.any() and w.sum() > 500: img = np.where(h[..., None], spread(img, w), img)
    return img
STEP = .010; cache = {}
def nearmin(Q, C_):
    d = np.linalg.norm(Q - C_, axis=-1)
    for ax in (0, 1):
        for s_ in (1, 2, 1): d = np.minimum(d, np.minimum(shift(d, s_, ax), shift(d, -s_, ax)))
    return d
def real(i):
    if i not in cache:
        for k in [k for k in cache if k < i - 1]: del cache[k]
        q = posmap(T[i]); cache[i] = (load(i), *q, nearmin(q[0], q[2]))
    return cache[i]
if __name__ == '__main__':
    N = len(T) - 1; lo, hi = only or (N * part // parts, N * (part + 1) // parts); plan = {}
    cnt = [max(1, math.ceil(dens.disp(dp, T[i], T[i + 1], asp) / STEP)) for i in range(N)]
    # توزيع متوازن: كل جزء ياخذ نفس عدد الصور تقريباً
    if not only:
        cum = np.cumsum([0] + cnt); lo = int(np.searchsorted(cum, cum[-1] * part / parts)); hi = int(np.searchsorted(cum, cum[-1] * (part + 1) / parts))
    for i in range(lo, hi):
        for k in range(1, cnt[i]):
            if os.path.exists(f'{OUT}/{i:03d}_{k:02d}.png'): continue
            a0 = time.time(); f = k / cnt[i]; A, B = real(i), real(i + 1); P, _, Ct = posmap(T[i] + (T[i + 1] - T[i]) * f)
            ca, va, ia = warp(P, A); cb, vb, ib = warp(P, B)
            wa = blur(va) * (1 - f) + 1e-5 * ia + 1e-7; wb = blur(vb) * f + 1e-5 * ib + 1e-7
            out = (ca * wa[..., None] + cb * wb[..., None]) / (wa + wb)[..., None]; hole = np.maximum(va, vb) < .5
            write(i, k, np.clip(fill(out, hole, P), 0, 1)); print('MID', i, k, cnt[i], f'{time.time()-a0:.1f}s', flush=True)
    print('END', sum(cnt), flush=True)
