# 树烘焙后处理：EXR → 两张图集（每个视角并排）
#   <名字>_col.png：固有色(sRGB, 已乘一点 AO) + 透明度
#   <名字>_nrm.png：相机空间法线 xy（0.5 偏移）、AO、叶子遮罩
# python tree_post.py <bake目录> <名字>
import sys, json, os
import numpy as np, OpenEXR
from PIL import Image
d, name = sys.argv[1], sys.argv[2]
info = json.load(open(os.path.join(d, name + '.json')))
base = name.replace('_bare', '')
cols, nrms = [], []
for i in range(info['views']):
    f = OpenEXR.File(os.path.join(d, f'{base}{"_bare" if name.endswith("_bare") else ""}_v{i}.exr'))
    P = {}
    for part in f.parts:
        for k, c in part.channels.items(): P[k] = np.asarray(c.pixels, dtype=np.float32)
    def get(k): return P['ViewLayer.' + k]
    comb = get('Combined'); A = comb[..., 3]
    dc = get('Diffuse Color')
    N = np.stack([get('Normal.X'), get('Normal.Y'), get('Normal.Z')], -1)
    ao = get('Ambient Occlusion'); ao = ao[..., 0] if ao.ndim == 3 else ao
    idx = get('Material Index.X')
    R = np.array(info[f'rot{i}'])           # 相机→世界；世界法线 → 相机空间：R^T n
    Nc = N @ R                               # (h,w,3)·R = R^T n
    cov = np.clip(A, 0, 1)
    # 半透明边缘：颜色按覆盖率反预乘
    rgb = dc[..., :3] if dc.ndim == 3 else np.stack([dc] * 3, -1)
    rgb = rgb * (0.55 + 0.45 * ao[..., None])
    srgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.power(np.clip(rgb, 0, None), 1 / 2.4) - 0.055)
    # 透明处颜色向外扩散，避免 mipmap 时边缘发黑
    from scipy import ndimage
    m = cov > 0.02
    if m.any():
        _, (iy, ix) = ndimage.distance_transform_edt(~m, return_indices=True)
        srgb = srgb[iy, ix]; Nc = np.where(m[..., None], Nc, Nc[iy, ix]); ao = np.where(m, ao, ao[iy, ix]); idx = np.where(m, idx, idx[iy, ix])
    col = np.dstack([np.clip(srgb, 0, 1), cov])
    leaf = (np.abs(idx - 1) < 0.5).astype(np.float32)
    # 蓝通道同时编码 AO 和叶子遮罩：叶子 0.55–1，枝干 0–0.45（webp 会丢掉全透明像素的颜色，所以不用 alpha）
    aoc = np.clip(ao, 0, 1); nrm = np.dstack([Nc[..., 0] * 0.5 + 0.5, Nc[..., 1] * 0.5 + 0.5, np.where(leaf > 0.5, 0.55 + 0.45 * aoc, 0.45 * aoc)])
    # 树干位置：最底下 4% 行的不透明像素横向重心（u，0–1），公告板以它为锚点
    hh = cov.shape[0]; bot = cov[int(hh * 0.94):, :]
    xs = np.arange(cov.shape[1])[None, :]
    wsum = bot.sum()
    info[f'anchor{i}'] = float((bot * xs).sum() / wsum / cov.shape[1]) if wsum > 0 else 0.5
    cols.append(col); nrms.append(nrm)
C = np.concatenate(cols, 1); Nn = np.concatenate(nrms, 1)
Image.fromarray((C * 255 + 0.5).astype(np.uint8), 'RGBA').save(os.path.join(d, name + '_col.png'))
Image.fromarray((np.clip(Nn, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGB').save(os.path.join(d, name + '_nrm.png'))
info['anchors'] = [info[f'anchor{i}'] for i in range(info['views'])]
info['hs'] = [info.get(f'h{i}', 1.0) for i in range(info['views'])]
json.dump(info, open(os.path.join(d, name + '.json'), 'w'))
print('POST', name, C.shape, [round(a, 3) for a in info['anchors']])
