# 鱼的照片皮肤（第十轮）：把真鱼的侧面照片/图鉴画抠出来，量出“不含鳍的鱼身”上下轮廓，打包成 assets/fishphoto.js
# 用法：python tools/fish_photo.py            （原图在 ..\fishing_game_assets_raw\fish_photos\，来源和许可见 SRC）
# 输出每种鱼：RGBA webp（RGB = 照片，轮廓外的颜色向外延伸，免得贴图采样到背景；A = 鳍的遮罩：鱼轮廓以内、鱼身以外的部分），
#            鱼身轮廓（沿体长 96 个采样：上缘 / 下缘，单位 = 图宽），鱼身起止（吻端 / 尾柄），眼睛位置。
# 坐标：图都转成“头朝左”，宽 = 全长（含尾鳍）。
import os, sys, json, base64, io
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.normpath(os.path.join(HERE, '..', '..', 'fishing_game_assets_raw', 'fish_photos'))
OUT = os.path.normpath(os.path.join(HERE, '..', 'assets', 'fishphoto.js'))
W_OUT = 1024

# id: 文件, 是否左右翻转（让头朝左）, 旋转角度（度，逆时针为正，把鱼身摆平）, 预裁剪框 (x0,y0,x1,y1 比例), 背景阈值, 眼睛（输出图里的 u,v 比例，None = 自动找）, 来源/许可
SRC = {
  'carp':    dict(f='carp.jpg',    flip=True,  rot=0,    crop=None, thr=30, dors=[(0.33, 0.76)], src='Common carp (white background).jpg — US Fish and Wildlife Service, public domain, Wikimedia Commons'),
  'crucian': dict(f='crucian.jpg', flip=False, rot=0,    crop=None, thr=40, src='Carassius gibelio 2008 G1.jpg — Karelj, CC BY-SA 3.0, Wikimedia Commons'),
  'grass':   dict(f='grass3.jpg',  flip=False, rot=-1.5, crop=(0.0, 0.33, 1.0, 0.86), thr=42, src='Ctenopharyngodon idella (FDA 291).jpg — US FDA, public domain, Wikimedia Commons'),
  'bleak':   dict(f='grass2.jpg',  flip=False, rot=0,    crop=None, thr=20, src='Grass-Carp1web.jpg (juvenile, silver) — USFWS, public domain, Wikimedia Commons'),
  'bass':    dict(f='bass.jpg',    flip=True,  rot=0,    crop=None, thr=30, src='Largemouth bass - DPLA - (white background).jpg — US Fish and Wildlife Service, public domain'),
  'trout':   dict(f='trout.jpg',   flip=False, rot=-13,  crop=None, thr=14, ped=0.84, openmouth=1,
                  cut=[[(880, 0), (1300, 0), (1300, 287), (1230, 285), (1200, 275), (1150, 262), (1105, 245), (1065, 202), (1025, 199), (980, 212), (930, 250), (880, 272)]], src='Rainbow trout white background.jpg — USFWS Mountain-Prairie, public domain'),
  'catfish': dict(f='catfish.jpg', flip=False, rot=0,    crop=None, thr=34, keephead=1, src='Channel Catfish (Ictalurus punctatus) white background.jpg — USFWS Mountain-Prairie, public domain'),
  # 第十一轮：其余鱼种（幻想鱼换成真实淡水鱼后）
  'mandarin':  dict(f='mandarin.jpg',  flip=True,  rot=0, crop=None, thr=30, src='Siniperca chuatsi (Commons, CC BY-SA 3.0)'),
  'snakehead': dict(f='snakehead2.jpg', flip=False, rot=0, crop=(0.16, 0.24, 0.84, 0.53), thr=30, nogreen=1, dors=[(0.3, 0.86)], anal=[(0.5, 0.8)], src='Channa argus illustration.jpg — CC BY-SA 4.0, Wikimedia Commons'),
  'culter':    dict(f='culter.jpg',    flip=False, rot=0, crop=None, thr=30, src='Chanodichthys erythropterus by OpenCage (cropped) 1.png — OpenCage, CC BY-SA 2.5, Wikimedia Commons'),
  'pike':      dict(f='pike.jpg',      flip=True,  rot=-21, crop=None, thr=30, snout=0.09, src='Northern Pike (Esox lucius) (52880431867).jpg — USFWS, public domain, Wikimedia Commons'),
  'blackcarp': dict(f='blackcarp.jpg', flip=False, rot=0, crop=(0.0, 0.0, 1.0, 0.66), thr=30, src='Juvenile black carp.jpg — USGS, public domain, Wikimedia Commons'),
  # 第十二轮：鲢、鳙（常见淡水鱼，替换形状古怪的鳗鲡）
  'silver':    dict(f='silver.jpg',    flip=False, rot=0, crop=None, thr=30, src='Silver Carp Adult (Hypophthalmichthys molitrix).jpg — USFWS, public domain, Wikimedia Commons'),
  'bighead':   dict(f='bighead.jpg',   flip=False, rot=0, crop=(0.0, 0.35, 1.0, 0.76), thr=48, desat=0.65, rawbot=1, src='Hypophthalmichthys nobilis (FDA 292).jpg — US FDA, public domain, Wikimedia Commons（标本照偏红，降了饱和度）'),
  'koi':       dict(f='koi_red.jpg',   flip=False, rot=0, crop=None, thr=30, src='Cyprinus rubrofuscus Bleeker.jpg — Bleeker (Atlas Ichthyologique), CC BY 3.0, Wikimedia Commons'),
  # 'koi'（金鲤）：金鱼照片的背鳍和身体一样厚实，量不出鱼身线，暂时仍用程序画的模型
  # 'koi':     dict(f='golden.jpg',  flip=True,  rot=0,    crop=None, thr=40, ped=0.62, sm=4, src='Carassius wild golden fish 2013 G1.jpg — Karelj, public domain'),
}

def load(c):
  im = Image.open(os.path.join(RAW, c['f'])).convert('RGB')
  if c['crop']:
    w, h = im.size; x0, y0, x1, y1 = c['crop']; im = im.crop((int(x0 * w), int(y0 * h), int(x1 * w), int(y1 * h)))
  if c.get('cut'):   # 第十四轮：原图里不属于鱼的东西（虹鳟照片背鳍上方有一片水面倒影）按多边形（原图像素坐标）涂成背景色
    from PIL import ImageDraw
    a = np.asarray(im); bc = tuple(int(v) for v in np.median(np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]]), axis=0))
    im = im.copy(); d = ImageDraw.Draw(im)
    for poly in c['cut']: d.polygon(poly, fill=bc)
  if c['flip']: im = im.transpose(Image.FLIP_LEFT_RIGHT)
  if c.get('desat'):   # 标本照变色（发红）：降饱和度
    a_ = np.asarray(im).astype(np.float32); l_ = a_.mean(axis=2, keepdims=True)
    im = Image.fromarray(np.clip(l_ + (a_ - l_) * (1 - c['desat']), 0, 255).astype(np.uint8))
  if c['rot']:
    # 旋转后的空白用边框颜色填
    a = np.asarray(im); bc = np.median(np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]]), axis=0)
    im = im.rotate(c['rot'], resample=Image.BICUBIC, expand=True, fillcolor=tuple(int(v) for v in bc))
  return im

def mask_of(im, thr, nogreen=0):
  a = np.asarray(im).astype(np.float32)
  border = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
  bg = np.median(border, axis=0)
  # 背景可能有渐变/阴影：用亮度归一化后的色差 + 亮度差，阴影（同色变暗）权重低一些
  d = a - bg; lum = d.mean(axis=2, keepdims=True); chroma = d - lum
  dist = np.sqrt((chroma ** 2).sum(axis=2)) * 1.4 + np.abs(lum[..., 0]) * 0.8
  m = dist > thr
  if nogreen: m &= ~((a[..., 1] > a[..., 0] + 6) & (a[..., 1] > a[..., 2] + 25))   # 去掉画里的水草（黄绿色）
  m = ndi.binary_opening(m, iterations=2); m = ndi.binary_closing(m, iterations=4)
  lab, n = ndi.label(m)
  if n == 0: raise SystemExit('no fish found')
  sizes = ndi.sum(m, lab, range(1, n + 1)); m = lab == (1 + int(np.argmax(sizes)))
  m = ndi.binary_fill_holes(m)
  return m, bg

def disk(r):
  y, x = np.ogrid[-r:r + 1, -r:r + 1]; return x * x + y * y <= r * r

def process(id_, c):
  im = load(c); m, bgc = mask_of(im, c['thr'], c.get('nogreen', 0))
  ys, xs = np.nonzero(m); x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
  pad = int((x1 - x0) * 0.02)
  box = (max(0, x0 - pad), max(0, y0 - pad), min(im.size[0], x1 + pad + 1), min(im.size[1], y1 + pad + 1))
  im = im.crop(box); m = m[box[1]:box[3], box[0]:box[2]]
  s = W_OUT / im.size[0]; H = max(8, int(round(im.size[1] * s)))
  im = im.resize((W_OUT, H), Image.LANCZOS)
  m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).resize((W_OUT, H), Image.BILINEAR)) > 127
  ys, xs = np.nonzero(m); fx0, fx1 = xs.min(), xs.max(); L = fx1 - fx0 + 1   # 全长（像素）
  # 鱼身：用半径约 3.2% 全长的圆盘做开运算，去掉薄的鳍
  r = max(3, int(L * 0.032)); body = ndi.binary_opening(m, structure=disk(r))
  lab, n = ndi.label(body); sizes = ndi.sum(body, lab, range(1, n + 1)); body = lab == (1 + int(np.argmax(sizes)))
  if c.get('snout'):   # 细长的吻（狗鱼）开运算会去掉：吻端这一段直接用整体轮廓
    xe = int(fx0 + L * c['snout']); body[:, fx0:xe] = m[:, fx0:xe]
  cols = np.where(body.any(axis=0))[0]; bx0 = cols.min()
  hgt = np.array([body[:, x].sum() if body[:, x].any() else 0 for x in range(W_OUT)], np.float32)
  # 尾柄：鱼身后 35% 段里高度最小的地方；鱼身到这里为止（之后的尾鳍做成鳍面）
  lo, hi = int(fx0 + L * 0.62), int(fx0 + L * 0.93)
  seg = hgt[lo:hi].copy(); seg[seg <= 0] = 1e9; ped = lo + int(np.argmin(seg))
  if c.get('ped'): ped = int(fx0 + L * c['ped'])          # 自动找不准时手动给尾柄位置（全长比例）
  bx1 = min(ped + int(L * 0.015), cols.max())
  body[:, bx1 + 1:] = False
  # 鱼身上下缘：开运算后的轮廓里仍有鳍基（大背鳍、臀鳍）鼓出来。用“不对称平滑”：反复拟合平滑曲线，
  # 凡是比曲线更往外凸的点（背上往上、肚子往下）降低权重——鳍被当作离群点，留下光滑的鱼身线
  from scipy.interpolate import UnivariateSpline
  xs_ = np.arange(bx0, bx1 + 1); tt = np.array([np.where(body[:, x])[0].min() if body[:, x].any() else np.nan for x in xs_], np.float64)
  bb_ = np.array([np.where(body[:, x])[0].max() + 1 if body[:, x].any() else np.nan for x in xs_], np.float64)
  ok = ~np.isnan(tt); xs_, tt, bb_ = xs_[ok], tt[ok], bb_[ok]
  # 手动标的背鳍范围（全长比例）：这段的背线用两端的位置和斜率做三次插值（长背鳍和背部连成一片时自动方法分不开）
  for a0, a1 in c.get('dors', []):
    xa, xb = fx0 + L * a0, fx0 + L * a1; ia, ib = np.searchsorted(xs_, xa), np.searchsorted(xs_, xb)
    ib = min(ib, len(xs_) - 1); k = max(3, int(L * 0.02))
    ya, yb = tt[ia], tt[ib]; sa = (tt[ia] - tt[max(0, ia - k)]) / max(1, xs_[ia] - xs_[max(0, ia - k)]); sb = (tt[min(len(tt) - 1, ib + k)] - tt[ib]) / max(1, xs_[min(len(tt) - 1, ib + k)] - xs_[ib])
    h = xs_[ib] - xs_[ia]
    for j in range(ia, ib + 1):
      t_ = (xs_[j] - xs_[ia]) / h; h00, h10, h01, h11 = 2*t_**3 - 3*t_**2 + 1, t_**3 - 2*t_**2 + t_, -2*t_**3 + 3*t_**2, t_**3 - t_**2
      tt[j] = max(tt[j], h00 * ya + h10 * h * sa + h01 * yb + h11 * h * sb)
  for a0, a1 in c.get('anal', []):    # 同上，腹线（长臀鳍）
    xa, xb = fx0 + L * a0, fx0 + L * a1; ia, ib = np.searchsorted(xs_, xa), min(np.searchsorted(xs_, xb), len(xs_) - 1); k = max(3, int(L * 0.02))
    ya, yb = bb_[ia], bb_[ib]; sa = (bb_[ia] - bb_[max(0, ia - k)]) / max(1, xs_[ia] - xs_[max(0, ia - k)]); sb = (bb_[min(len(bb_) - 1, ib + k)] - bb_[ib]) / max(1, xs_[min(len(bb_) - 1, ib + k)] - xs_[ib])
    h = xs_[ib] - xs_[ia]
    for j in range(ia, ib + 1):
      t_ = (xs_[j] - xs_[ia]) / h; h00, h10, h01, h11 = 2*t_**3 - 3*t_**2 + 1, t_**3 - 2*t_**2 + t_, -2*t_**3 + 3*t_**2, t_**3 - t_**2
      bb_[j] = min(bb_[j], h00 * ya + h10 * h * sa + h01 * yb + h11 * h * sb)
  def asym(y, sign):   # sign=-1：往小（上）凸的是离群；+1：往大（下）凸的是离群
    w = np.ones_like(y); sm = len(y) * (L * 0.004 * c.get('sm', 1)) ** 2
    for _ in range(12):
      f = UnivariateSpline(xs_, y, w=w, s=sm, k=3)(xs_); r = (y - f) * sign
      w = np.where(r > L * 0.004, 0.02, 1.0)
    return f
  ft0, fb0 = asym(tt, -1), asym(bb_, 1)
  # 吻端前 4%：直接用实际轮廓（嘴的形状）；照片里张着嘴的（虹鳟 openmouth），吻端也用平滑线，否则下颌在 3D 鱼嘴下面挂成一根白刺；平滑线只许往里收
  sn = 0.0 if c.get('openmouth') else 0.04
  ft = np.where(xs_ < bx0 + L * sn, tt, ft0)
  fb = np.where(xs_ < bx0 + L * sn, bb_, fb0)
  if c.get('rawbot'):   # 腹鳍、臀鳍贴着身体、看不出凸起时：腹线直接用实际轮廓（轻微平滑）
    fb = ndi.gaussian_filter1d(ndi.grey_closing(bb_, size=max(3, int(L * 0.1))), max(1, L * 0.006))   # 闭运算填掉照片里浅色斑造成的凹口
  ft = np.maximum(ft, tt); fb = np.minimum(fb, bb_)
  # 重画鱼身遮罩（平滑线以内）
  body = np.zeros_like(m); yy = np.arange(m.shape[0])[:, None]
  for x, a_, b_ in zip(xs_, ft, fb): body[int(a_):int(np.ceil(b_)), x] = m[int(a_):int(np.ceil(b_)), x]
  N = 96; top, bot = [], []
  for i in range(N):
    x = bx0 + (bx1 - bx0) * i / (N - 1)
    top.append(round(float(np.interp(x, xs_, ft)) / W_OUT, 5)); bot.append(round(float(np.interp(x, xs_, fb)) / W_OUT, 5))
  # 鳍遮罩 = 整体轮廓 − 鱼身（鱼身向里缩 2 px 交界处稍微重叠，免得有缝），边缘 1 px 软化
  fin = m & ~ndi.binary_erosion(body, iterations=2)
  # 第十四轮：鳍的轮廓和颜色。真鱼的鳍是半透明的膜，白底照片里鳍边缘和背景差不多白，阈值抠出来是锯齿、破洞、发白的碎片。
  # 1) 轮廓：每片鳍先闭运算补洞、开运算去毛刺，再高斯平滑后取 0.5 等值线 —— 边缘变成光滑的弧线（鳍条末端仍保留大致的波形）
  rr = max(2, int(L * 0.007)); fs = ndi.binary_closing(fin, structure=disk(rr), iterations=1)
  fs = ndi.binary_fill_holes(fs) & ~ndi.binary_erosion(body, iterations=2)
  fs = ndi.binary_opening(fs, structure=disk(max(1, int(L * 0.003))))
  lab, n = ndi.label(fs)
  if n:
    sz = ndi.sum(fs, lab, range(1, n + 1)); keep = np.zeros(n + 1, bool); keep[1:] = sz > (L * 0.012) ** 2   # 小碎片丢掉
    if not c.get('keephead'):     # 吻端前 12% 没有鳍：那是张开的嘴、下颌（不是鳍，做成鳍面会像嘴边挂着白纸片）；鲶鱼的须要留着
      cx = ndi.center_of_mass(fs, lab, range(1, n + 1))
      for i, (cy_, cx_) in enumerate(cx):
        if cx_ < fx0 + L * 0.12: keep[i + 1] = False
    fs = keep[lab]
  sg = max(1.0, L * 0.0035)
  fsm = ndi.gaussian_filter(fs.astype(np.float32), sg)
  fin2 = (fsm > 0.5) & ~ndi.binary_erosion(body, iterations=2)
  # 2) 颜色：离背景色越近的像素越“不可信”（那是透过鳍看到的白底）。不可信处的颜色换成同一片鳍里最近的可信像素的颜色，
  #    透明度随可信度变化（鳍膜边缘半透明，鳍条根部不透明）
  af = np.asarray(im).astype(np.float32); dd = af - np.asarray(bgc, np.float32); lum = dd.mean(axis=2, keepdims=True)
  dist = np.sqrt(((dd - lum) ** 2).sum(axis=2)) * 1.4 + np.abs(lum[..., 0]) * 0.8
  conf = np.clip((dist - c['thr'] * 0.8) / (c['thr'] * 3.0 + 20), 0, 1)
  good = fin2 & (conf > 0.55)
  if good.sum() < 50: good = fin2 & (conf > 0.25)
  fillc = af.copy()
  if good.any():
    _, (gy, gx) = ndi.distance_transform_edt(~good, return_indices=True)
    near = af[gy, gx]
    near = np.dstack([ndi.gaussian_filter(near[..., k], sg * 1.5) for k in range(3)])
    w_ = conf[..., None] ** 0.7
    fillc = np.where(fin2[..., None], near * (1 - w_) + af * w_, af)
  edge = ndi.gaussian_filter(fin2.astype(np.float32), 0.8)               # 1 px 左右的软边
  fa = np.clip(edge * 1.25 - 0.12, 0, 1) * (0.62 + 0.38 * ndi.gaussian_filter(conf, 1.5))
  fa = fa * fin2.astype(np.float32) + np.clip(edge * 1.25 - 0.12, 0, 1) * 0.6 * (~fin2)   # 等值线外侧那一圈也给一点（抗锯齿）
  m = m | fin2
  # 轮廓外的颜色：取最近的鱼身/鳍像素颜色（向外延伸）
  a = np.clip(fillc, 0, 255).astype(np.uint8); inside = ndi.binary_erosion(body, iterations=2) | ndi.binary_erosion(fin2, iterations=1)
  _, (iy, ix) = ndi.distance_transform_edt(~inside, return_indices=True)
  a = a[iy, ix]
  # 背/腹的平均颜色（鱼身上缘、下缘内侧 6% 体高的一条），给 3D 鱼的背和肚子用
  bt, bb = [], []
  for x in range(bx0 + int((bx1 - bx0) * 0.15), bx0 + int((bx1 - bx0) * 0.85)):
    col = np.where(body[:, x])[0]
    if len(col) < 8: continue
    k = max(2, int(len(col) * 0.06)); bt.append(a[col[0] + k:col[0] + 2 * k, x].mean(axis=0)); bb.append(a[col[-1] - 2 * k:col[-1] - k, x].mean(axis=0))
  back = np.median(np.array(bt), axis=0).astype(int).tolist(); belly = np.median(np.array(bb), axis=0).astype(int).tolist()
  rgba = np.dstack([a, (fa * 255).astype(np.uint8)])
  buf = io.BytesIO(); Image.fromarray(rgba, 'RGBA').save(buf, 'WEBP', quality=88, exact=True, method=6)
  data = 'data:image/webp;base64,' + base64.b64encode(buf.getvalue()).decode()
  # 预览图（给人看：鱼身轮廓红线、尾柄蓝线、鳍半透明绿）
  pv = np.asarray(im).copy().astype(np.float32)
  pv[fin2] = pv[fin2] * 0.5 + np.array([0, 255, 0]) * 0.5
  edge = body ^ ndi.binary_erosion(body, iterations=2); pv[edge] = [255, 0, 0]
  pv[:, bx1] = [0, 0, 255]
  Image.fromarray(pv.astype(np.uint8)).save(os.path.join(RAW, '_preview_' + id_ + '.jpg'), quality=85)
  rec = dict(img=data, W=W_OUT, H=H, L=[round(fx0 / W_OUT, 5), round((fx1 + 1) / W_OUT, 5)], body=[round(bx0 / W_OUT, 5), round(bx1 / W_OUT, 5)], top=top, bot=bot, back=back, belly=belly, src=c['src'])
  print(id_, 'size', W_OUT, H, 'webp KB', len(buf.getvalue()) // 1024, 'body', rec['body'], 'L', rec['L'], 'back', back, 'belly', belly)
  return rec

if __name__ == '__main__':
  ids = sys.argv[1:] or list(SRC)
  old = {}
  if os.path.exists(OUT):
    t = open(OUT, encoding='utf-8').read(); j = t[t.index('=', t.index('fishphoto')) + 1:].strip().rstrip(';')
    old = json.loads(j)
  for i in ids: old[i] = process(i, SRC[i])
  for k in list(old):
    if k not in SRC: del old[k]          # 去掉已从 SRC 删除的鱼种
  open(OUT, 'w', encoding='utf-8').write('// 鱼的照片皮肤（tools/fish_photo.py 生成，勿手改）。来源与许可见各条 src。\nwindow.FGA = window.FGA || {}; window.FGA.fishphoto = ' + json.dumps(old, ensure_ascii=False) + ';\n')
  print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')
