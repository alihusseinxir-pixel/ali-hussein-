# إطارات الفيديو: 60 بالثانية، كل إطار بوقته الدقيق من المشهد. python film.py wide|tall <جزء> <عدد الأجزاء> [أرقام إطارات]
import sys, os, json
HERE_ = os.path.dirname(os.path.abspath(__file__)); mode, part, parts = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); pick = [int(x) for x in sys.argv[4:]]
FPS = 60
# (وقت المشهد، ثواني الوصول إله من النقطة السابقة)؛ * = وقفة نهاية مشهد
def curve(m):
    s1, s2, s3 = (1.8, 2.924, 3.86) if m == 'wide' else (1.846, 2.892, 3.892)
    return [(0, 0, 1), (.3, .12, 0), (1.1, 1.55, 0), (1.24, .15, 0), (1.4, .3, 0), (s1, .5, 1),
            (2, .15, 0), (2.35, 1.0, 0), (2.4, .35, 0), (2.56, .35, 0), (2.63, .45, 0), (2.78, .3, 0), (2.83, .4, 0), (s2, .3, 1),
            (3.02, .15, 0), (3.45, 1.5, 0), (3.57, .2, 0), (3.77, .45, 0), (s3, .4, 1),
            (4.0, .15, 0), (4.17, .75, 0), (4.55, 1.2, 0), (5, 1.1, 1)]
HOLD = .2 # ثبات قصير بنهاية كل مشهد حتى التوقف ما يبين
def pchip(X, Y):
    # منحنى ناعم يمر بالنقاط ويوقف بهدوء عند الطرفين
    n = len(X); h = [X[i+1] - X[i] for i in range(n-1)]; d = [(Y[i+1] - Y[i]) / h[i] for i in range(n-1)]; m = [0.0] * n
    for i in range(1, n-1):
        if d[i-1] * d[i] > 0: w1, w2 = 2*h[i] + h[i-1], h[i] + 2*h[i-1]; m[i] = (w1 + w2) / (w1 / d[i-1] + w2 / d[i])
    def f(x):
        i = 0
        while i < n-2 and x > X[i+1]: i += 1
        s = min(1, max(0, (x - X[i]) / h[i])); return (1+2*s)*(1-s)**2*Y[i] + s*(1-s)**2*h[i]*m[i] + s*s*(3-2*s)*Y[i+1] + s*s*(s-1)*h[i]*m[i+1]
    return f
def frames(m):
    c = curve(m); n = round(HOLD * FPS); ts = [0.0] * n; stops = [HOLD / 2]; X, Y = [0.0], [0.0]
    for t, d, stop in c[1:]:
        X.append(X[-1] + d); Y.append(t)
        if stop:
            f = pchip(X, Y); k = round(X[-1] * FPS); ts += [f(X[-1] * i / k) for i in range(1, k + 1)] + [t] * n
            stops.append(round((len(ts) - n / 2) / FPS, 3)); X, Y = [0.0], [t]
    return [round(x, 5) for x in ts], stops
if __name__ == '__main__':
    F, stops = frames(mode)
    sys.argv = ['x', mode, str(part), str(parts)]; src_ = open(f'{HERE_}/between.py').read().rsplit("\nif __name__ ==", 1)[0]
    if mode == 'wide': src_ = src_.replace('(1280, 800)', '(1600, 1000)')
    exec(src_)
    R = 22 if mode == 'wide' else 18 # نص قطر هالة عدم التركيز حول الأجسام، بالبكسل
    GU, GV = np.meshgrid((np.arange(W) + .5) / W, (np.arange(H) + .5) / H); GU, GV = GU.astype(np.float32), GV.astype(np.float32); IDX = np.arange(W * H).reshape(H, W)
    def front(d):
        # لكل بكسل: أقرب جسم للكاميرا ضمن مسافة R
        g, m = IDX, d
        for k in (1, 2, 4, 8, R - 15):
            for ax in (0, 1):
                for n in (k, -k): m2 = shift(m, n, ax); c_ = m2 < m; g = np.where(c_, shift(g, n, ax), g); m = np.where(c_, m2, m)
        return g, m
    def soft_box(a, r):
        for ax in (0, 1):
            c_ = np.cumsum(np.pad(a, [(r + 1, r) if k == ax else (0, 0) for k in (0, 1)], mode='edge'), ax, dtype=np.float64); n = a.shape[ax]
            a = ((np.take(c_, np.arange(2 * r + 1, 2 * r + 1 + n), ax) - np.take(c_, np.arange(n), ax)) / (2 * r + 1)).astype(np.float32)
        return a
    def halo(P, real, g, m):
        # الهالة الضبابية تتحرك ويا جسمها، مو ويا الخلفية
        _, Q, M, C_, _ = real; c4 = P @ M[:, :3].T + M[:, 3]; w = np.maximum(c4[..., 3], 1e-4)
        du = (c4[..., 0] / w * .5 + .5 - GU).ravel()[g]; dv = (c4[..., 1] / w * .5 + .5 - GV).ravel()[g]; u, v = GU + du, GV + dv
        iy, ix = np.clip((v * H).astype(np.int32), 0, H - 1), np.clip((u * W).astype(np.int32), 0, W - 1)
        d = np.linalg.norm(P - C_, axis=-1).ravel()[g]; ok = np.linalg.norm(Q[iy, ix] - C_, axis=-1) > d * .985 - .004
        return sample(real[0], u, v), ((u > 0) & (u < 1) & (v > 0) & (v < 1)) * (ok + 1e-3) + 1e-6
    def between(t, i):
        f = (t - T[i]) / (T[i + 1] - T[i]); A, B = real(i), real(i + 1); P, _, Ct = posmap(t)
        ca, va, ia = warp(P, A); cb, vb, ib = warp(P, B)
        wa = blur(va) * (1 - f) + 1e-5 * ia + 1e-7; wb = blur(vb) * f + 1e-5 * ib + 1e-7
        out = fill((ca * wa[..., None] + cb * wb[..., None]) / (wa + wb)[..., None], np.maximum(va, vb) < .5, P)
        d = np.linalg.norm(P - Ct, axis=-1); g, m = front(d); behind = m < d * .985 - .004; edge = behind | (-front(-d)[1] * .985 - .004 > d)
        ha, qa = halo(P, A, g, m); hb, qb = halo(P, B, g, m); qa = blur(qa) * (1 - f); qb = blur(qb) * f
        h = (ha * qa[..., None] + hb * qb[..., None]) / (qa + qb)[..., None]
        al = np.clip(soft_box(soft_box(edge.astype(np.float32), 6), 6) * 1.6 - .6, 0, 1)[..., None] * np.minimum(1, (qa + qb) * 4)[..., None]
        return out * (1 - al) + h * al
    OUT = f'out/{mode}_' + os.environ.get('MID', 'film'); os.makedirs(OUT, exist_ok=True); import shutil
    todo = pick or range(len(F) * part // parts, len(F) * (part + 1) // parts)
    print('TOTAL', len(F), stops, flush=True)
    for j in todo:
        o = f'{OUT}/{j:04d}.png'
        if os.path.exists(o): continue
        a0 = time.time(); t = F[j]; i = max(k for k in range(len(T)) if T[k] <= t + 1e-6)
        if abs(T[i] - t) < 1e-5: shutil.copy(f'out/{mode}/{i:03d}.png', o + '.tmp')
        elif j and F[j-1] == t and os.path.exists(f'{OUT}/{j-1:04d}.png'): shutil.copy(f'{OUT}/{j-1:04d}.png', o + '.tmp')
        else:
            img = np.clip(between(t, i), 0, 1)
            im = bpy.data.images.new('o', W, H, float_buffer=False); a = np.ones((H, W, 4), np.float32); a[..., :3] = img; im.pixels.foreach_set(a.ravel()); im.filepath_raw = f'{os.getcwd()}/{o}.tmp'; im.file_format = 'PNG'; im.save(); bpy.data.images.remove(im)
        os.rename(o + '.tmp', o); print('F', j, round(t, 4), f'{time.time()-a0:.1f}s', flush=True)
    print('END', flush=True)
