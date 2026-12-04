// 鱼类数据、出没条件与写实风格的程序化绘制
// 每个鱼种的外观由 ap 参数描述，绘制时按参数生成轮廓；身体（除尾鳍外）按尺寸缓存成离屏贴图，尾鳍每帧实时绘制以便摆动
(function () {
  const { clamp, lerp, weighted } = FG;
  const PI = Math.PI;

  const RAR = [
    { name: '普通', color: '#b8c4cc' },
    { name: '优良', color: '#6fdc8c' },
    { name: '稀有', color: '#5aa9ff' },
    { name: '史诗', color: '#c77dff' },
    { name: '传说', color: '#ffb347' },
  ];
  const JUNK = { name: '杂物', color: '#8a8f96' };

  // 体型档位：按同种内的重量百分位 k 划分
  const TIERS = [
    { name: '小个体', cls: 't0' },
    { name: '中等个体', cls: 't1' },
    { name: '大个体', cls: 't2' },
    { name: '巨物', cls: 't3' },
  ];
  const tierOf = (k) => (k >= 0.85 ? 3 : k >= 0.5 ? 2 : k >= 0.15 ? 1 : 0);

  /* ---------- 外观参数 ap 说明 ----------
   * 长度单位：L 为含尾鳍的全长，D 为最大体高。u：沿身体从吻端(0)到尾柄末端(1)；v：体侧从背缘(0)到腹缘(1)。
   * D        最大体高 / 全长            tl      尾鳍长 / 全长
   * back     中轴以上占体高的比例        pk      [背, 腹] 轮廓最高点所在的 u
   * nose     [背, 腹] 头部圆钝指数（<1 圆钝，>1 尖）      taper  [背, 腹] 身体后段收窄指数
   * ped      尾柄高 / 最大体高           head    鳃盖后缘所在的 u
   * jaw      下颌前突量（/全长）
   * mouth    { y 吻端上下偏移(/体高，负为上翘), gape 口裂长(/体长), tilt 口裂斜率, big 大口 }
   * eye      { u, v, r(/体长), p 瞳孔比例 }
   * dorsal   [{ s, e 起止 u, h 高(/体高), shape: tri|long|round|even|veil, spine 前段硬棘比例, sweep 后掠, spots }]
   * anal     同上（向下）        adipose 脂鳍位置 u        pect { h(/体长), ang, v }      pelvic { u, h(/体长) }
   * tail     { type: fork|emarg|trunc|round, span 半展(/体高), fork 凹入深度 0~1, spots }
   * scale    鳞片半径(/全长)，0 为无鳞；rows 鳞片行数；scEdge 鳞缘暗纹；scLight 鳞缘亮纹；scCol 亮纹颜色；headScales 头部也有鳞
   * lat      侧线 v（null 不画）；latDip 侧线中段下弯量     cs 背部深色延伸比例（1 为默认）     sheen 体侧金属光泽
   * col      { back, side, belly, fin, fin2 腹面鳍色, iris, barbel }
   * pat      花纹：spots 斑点 / blotch 斑块 / band 纵带 / bar 横带 / stripe 条纹 / mottle 云斑 / blush 腮红
   * barbel   [{ l 长(/体长), at: corner|lip|chin, d: [dx, dy] 方向, c: [cx, cy] 弯曲控制 }]
   * finA [鳍基, 鳍缘] 不透明度
   * lk       体长系数：体长(cm) = lk × 体重(kg) 的立方根
   */
  const SPECIES = [
    { id: 'crucian', name: '鲫鱼', rar: 0, w: [0.1, 0.8], str: 0.15, base: 10, lk: 34,
      hint: '老栈桥与十里荷湾随处可见，全天咬钩', desc: '湖里最常见的住客，性情温和。',
      ap: { D: 0.37, tl: 0.2, back: 0.56, pk: [0.4, 0.44], nose: [0.58, 0.62], taper: [1.2, 1.3], ped: 0.33, head: 0.25,
        mouth: { y: 0.04, gape: 0.035, tilt: 0.15 }, eye: { u: 0.085, v: 0.36, r: 0.033 },
        dorsal: [{ s: 0.4, e: 0.8, h: 0.4, shape: 'long', spine: 0.07, sweep: 0.3 }],
        anal: { s: 0.73, e: 0.83, h: 0.36, shape: 'tri', spine: 0.15, sweep: 0.35 },
        pect: { h: 0.15, ang: 0.5 }, pelvic: { u: 0.46, h: 0.13 },
        tail: { type: 'fork', span: 0.56, fork: 0.36 }, scale: 0.034, scEdge: 0.32, scLight: 0.16, lat: 0.47, latDip: 0.05,
        col: { back: '#3b4632', side: '#a59f72', belly: '#e0dbbd', fin: '#6a6a4c', fin2: '#76694c', iris: '#d7b25a' } } },
    { id: 'bleak', name: '白条', rar: 0, w: [0.05, 0.3], str: 0.1, base: 7, lk: 45,
      per: { dawn: 2, morning: 2, night: 0.4 }, hint: '清晨最为活跃，老栈桥与浅湾成群游弋', desc: '银光一闪，成群掠过水面。',
      ap: { D: 0.19, tl: 0.22, back: 0.46, pk: [0.46, 0.5], nose: [0.85, 0.75], taper: [1.0, 1.0], ped: 0.42, head: 0.22,
        mouth: { y: -0.22, gape: 0.05, tilt: 0.75 }, eye: { u: 0.085, v: 0.42, r: 0.036 },
        dorsal: [{ s: 0.48, e: 0.57, h: 0.7, shape: 'tri', spine: 0.15, sweep: 0.45 }],
        anal: { s: 0.62, e: 0.88, h: 0.42, shape: 'tri', sweep: 0.5 },
        pect: { h: 0.14, ang: 0.42 }, pelvic: { u: 0.45, h: 0.1 },
        tail: { type: 'fork', span: 0.98, fork: 0.62 }, scale: 0.02, scEdge: 0.1, scLight: 0.2, lat: 0.6, latDip: 0.16, cs: 0.65, sheen: 0.45,
        col: { back: '#55707c', side: '#d2dbe0', belly: '#f4f7f8', fin: '#b7c2c4', iris: '#c9cdc6' } } },
    { id: 'carp', name: '鲤鱼', rar: 0, w: [0.8, 6], str: 0.4, base: 8, lk: 38,
      per: { night: 0.4 }, hint: '白天常见，老栈桥与沉木幽谷个体更大', desc: '力气不小，上钩后喜欢往深处钻。',
      ap: { D: 0.28, tl: 0.2, back: 0.58, pk: [0.38, 0.44], nose: [0.72, 0.62], taper: [1.15, 1.2], ped: 0.38, head: 0.25,
        mouth: { y: 0.12, gape: 0.04, tilt: 0.35 }, eye: { u: 0.09, v: 0.33, r: 0.027 },
        dorsal: [{ s: 0.38, e: 0.84, h: 0.46, shape: 'long', spine: 0.07, sweep: 0.28 }],
        anal: { s: 0.74, e: 0.85, h: 0.42, shape: 'tri', spine: 0.15, sweep: 0.35 },
        pect: { h: 0.15, ang: 0.5 }, pelvic: { u: 0.46, h: 0.13 },
        tail: { type: 'fork', span: 0.64, fork: 0.4 }, scale: 0.042, scEdge: 0.5, scLight: 0.18, lat: 0.48, latDip: 0.04,
        barbel: [{ l: 0.085, at: 'corner', d: [0.25, 1], c: [-0.2, 0.55] }, { l: 0.04, at: 'lip', d: [-0.2, 1], c: [-0.25, 0.5] }],
        col: { back: '#4a4224', side: '#a8863d', belly: '#e6cf8c', fin: '#755c2e', fin2: '#b4532a', iris: '#d8a43a', barbel: '#8a6c3a' } } },
    { id: 'grass', name: '草鱼', rar: 1, w: [1.5, 9], str: 0.5, base: 5, lk: 42,
      per: { night: 0.3 }, sea: { summer: 2, winter: 0.3 }, hint: '温暖白天常游弋于「十里荷湾」水草间', desc: '修长有力，夏日里胃口最好。',
      ap: { D: 0.2, tl: 0.19, back: 0.53, pk: [0.36, 0.46], nose: [0.6, 0.6], taper: [1.1, 1.1], ped: 0.44, head: 0.22,
        mouth: { y: 0.05, gape: 0.045, tilt: 0.2 }, eye: { u: 0.07, v: 0.4, r: 0.024 },
        dorsal: [{ s: 0.42, e: 0.54, h: 0.58, shape: 'tri', sweep: 0.4 }],
        anal: { s: 0.7, e: 0.8, h: 0.44, shape: 'tri', sweep: 0.4 },
        pect: { h: 0.13, ang: 0.45 }, pelvic: { u: 0.47, h: 0.11 },
        tail: { type: 'fork', span: 0.78, fork: 0.42 }, scale: 0.036, scEdge: 0.55, scLight: 0.12, lat: 0.5, latDip: 0.04,
        col: { back: '#363a28', side: '#8a875e', belly: '#e6e1c2', fin: '#66654c', iris: '#c7b78a' } } },
    { id: 'bass', name: '加州鲈', rar: 1, w: [0.6, 4.5], str: 0.55, base: 5, lk: 42,
      per: { dawn: 2.5, dusk: 2.5, noon: 0.5 }, hint: '黎明与黄昏，「赤壁飞瀑」与「十里荷湾」多见', desc: '晨昏猎手，咬钩凶狠果断。',
      ap: { D: 0.22, tl: 0.18, back: 0.55, pk: [0.38, 0.42], nose: [0.9, 0.8], taper: [1.0, 1.05], ped: 0.38, head: 0.3, jaw: 0.012,
        mouth: { y: 0.02, gape: 0.1, tilt: 0.22, big: 1 }, eye: { u: 0.1, v: 0.3, r: 0.03 },
        dorsal: [{ s: 0.32, e: 0.5, h: 0.62, shape: 'round', spine: 1, sweep: 0.45, spots: { n: 7, r: 0.006 } },
          { s: 0.52, e: 0.72, h: 0.45, shape: 'tri', sweep: 0.35, spots: { n: 5, r: 0.005 } }],
        anal: { s: 0.68, e: 0.8, h: 0.42, shape: 'tri', spine: 0.25, sweep: 0.35 },
        pect: { h: 0.13, ang: 0.4 }, pelvic: { u: 0.36, h: 0.12 },
        tail: { type: 'emarg', span: 0.78, fork: 0.16 }, scale: 0.016, scEdge: 0.22, scLight: 0.1, lat: 0.32, latDip: -0.02, sheen: 0.3,
        col: { back: '#44544a', side: '#b8c1ba', belly: '#eef0ea', fin: '#6c776f', iris: '#d8cfa0' },
        pat: [{ t: 'spots', n: 34, r: [0.004, 0.0075], u: [0.12, 0.85], v: [0.06, 0.45], col: '#1a2220', a: 0.75 }] } },
    { id: 'catfish', name: '鲶鱼', rar: 1, w: [1, 12], str: 0.65, base: 4, lk: 44,
      per: { night: 3, dusk: 1.5, morning: 0.3, noon: 0.1, afternoon: 0.3 }, wea: { rain: 2.5, storm: 2 },
      hint: '夜晚或雨天，潜伏于「沉木幽谷」枯根深处', desc: '昼伏夜出，雨水会把它引到浅处。',
      ap: { D: 0.165, tl: 0.11, back: 0.44, pk: [0.4, 0.26], nose: [1.05, 0.55], taper: [0.85, 0.8], ped: 0.32, head: 0.2, jaw: 0.012,
        mouth: { y: 0.1, gape: 0.075, tilt: -0.05, big: 1 }, eye: { u: 0.08, v: 0.3, r: 0.013, p: 0.6 },
        dorsal: [{ s: 0.26, e: 0.31, h: 0.42, shape: 'tri', sweep: 0.5 }],
        anal: { s: 0.42, e: 0.99, h: 0.24, shape: 'even', sweep: 0.3 }, finA: [0.75, 0.3],
        pect: { h: 0.11, ang: 0.35 }, pelvic: { u: 0.36, h: 0.07 },
        tail: { type: 'trunc', span: 0.62, fork: 0.12 }, scale: 0, lat: 0.45, latDip: 0, cs: 1.35, sheen: 0.35,
        barbel: [{ l: 0.34, at: 'corner', d: [0.7, 0.75], c: [0.05, 0.6] }, { l: 0.1, at: 'chin', d: [0.15, 1], c: [-0.2, 0.5] }],
        col: { back: '#272a26', side: '#565a4d', belly: '#c6c0aa', fin: '#4d4f45', fin2: '#6a6a5c', iris: '#b8a46a', barbel: '#4a4a40' },
        pat: [{ t: 'mottle', n: 26, r: [0.018, 0.04], u: [0.05, 0.95], v: [0.05, 0.7], col: '#14160f', a: 0.35 }] } },
    { id: 'mandarin', name: '鳜鱼', rar: 2, w: [0.4, 3], str: 0.5, base: 3, lk: 36,
      per: { dusk: 2.5, night: 2, noon: 0.2 }, hint: '黄昏之后出没，偏爱「雾松孤屿」「沉木幽谷」岩隙', desc: '「桃花流水鳜鱼肥」，斑纹如豹。',
      ap: { D: 0.32, tl: 0.17, back: 0.62, pk: [0.36, 0.44], nose: [0.95, 0.72], taper: [1.0, 1.1], ped: 0.32, head: 0.34, jaw: 0.022,
        mouth: { y: 0.06, gape: 0.13, tilt: 0.38, big: 1 }, eye: { u: 0.13, v: 0.25, r: 0.028 },
        dorsal: [{ s: 0.33, e: 0.63, h: 0.4, shape: 'even', spine: 1, sweep: 0.42, spots: { n: 8, r: 0.006 } },
          { s: 0.63, e: 0.85, h: 0.52, shape: 'round', sweep: 0.35, spots: { n: 8, r: 0.006 } }],
        anal: { s: 0.67, e: 0.85, h: 0.5, shape: 'round', spine: 0.3, sweep: 0.35, spots: { n: 6, r: 0.006 } },
        pect: { h: 0.14, ang: 0.45 }, pelvic: { u: 0.37, h: 0.13 },
        tail: { type: 'round', span: 0.78, spots: { n: 12, r: 0.006 } }, scale: 0.011, scEdge: 0.14, scLight: 0.06, lat: 0.3, latDip: -0.03, cs: 0.85,
        col: { back: '#4b4224', side: '#b19b5c', belly: '#ecdfb4', fin: '#8a784a', iris: '#e2a22e' },
        pat: [{ t: 'blotch', n: 16, r: [0.022, 0.045], u: [0.3, 0.97], v: [0.08, 0.7], col: '#2a1f0e', a: 0.55, ring: 1 },
          { t: 'stripe', pts: [[0.0, 0.42], [0.13, 0.25], [0.3, 0.02]], w: 0.06, col: '#2a1f0e', a: 0.55 },
          { t: 'bar', u: 0.5, w: 0.06, v: [0.0, 0.55], col: '#2a1f0e', a: 0.4 }] } },
    { id: 'snakehead', name: '黑鱼', rar: 2, w: [0.8, 6], str: 0.75, base: 2.5, lk: 46,
      wea: { rain: 3, storm: 3, clear: 0.3 }, sea: { winter: 0.2 }, hint: '雨天凶猛觅食，「十里荷湾」与「沉木幽谷」霸主', desc: '水中恶霸，雨点越密越兴奋。',
      ap: { D: 0.17, tl: 0.14, back: 0.52, pk: [0.42, 0.45], nose: [0.85, 0.68], taper: [0.75, 0.75], ped: 0.58, head: 0.24, jaw: 0.01,
        mouth: { y: 0.08, gape: 0.09, tilt: 0.25, big: 1 }, eye: { u: 0.08, v: 0.3, r: 0.021 },
        dorsal: [{ s: 0.3, e: 0.985, h: 0.36, shape: 'even', sweep: 0.32, spots: { n: 14, r: 0.006 } }],
        anal: { s: 0.56, e: 0.985, h: 0.32, shape: 'even', sweep: 0.32, spots: { n: 8, r: 0.006 } }, finA: [0.8, 0.32],
        pect: { h: 0.12, ang: 0.4 }, pelvic: { u: 0.35, h: 0.07 },
        tail: { type: 'round', span: 0.72, spots: { n: 10, r: 0.007 } }, scale: 0.022, scEdge: 0.28, scLight: 0.08, headScales: 1, lat: 0.42, cs: 1.1,
        col: { back: '#29342a', side: '#6c775c', belly: '#c8ccb0', fin: '#3a4637', iris: '#c9a85a' },
        pat: [{ t: 'blotch', n: 9, r: [0.035, 0.05], u: [0.28, 0.92], v: [0.15, 0.4], col: '#151b14', a: 0.7, row: 1 },
          { t: 'blotch', n: 8, r: [0.025, 0.04], u: [0.32, 0.9], v: [0.55, 0.72], col: '#151b14', a: 0.55, row: 1 },
          { t: 'stripe', pts: [[0.1, 0.34], [0.2, 0.42], [0.27, 0.48]], w: 0.07, col: '#151b14', a: 0.6 },
          { t: 'stripe', pts: [[0.1, 0.55], [0.2, 0.66], [0.26, 0.72]], w: 0.06, col: '#151b14', a: 0.5 }] } },
    { id: 'trout', name: '虹鳟', rar: 2, w: [0.5, 4], str: 0.6, base: 2.5, lk: 42,
      per: { dawn: 2 }, wea: { fog: 3 }, sea: { autumn: 2, winter: 2.5, summer: 0.2 }, hint: '偏爱冷水与雾天，「赤壁飞瀑」活水潭常客', desc: '体侧一道虹彩，冷水中的精灵。',
      ap: { D: 0.22, tl: 0.18, back: 0.55, pk: [0.42, 0.45], nose: [0.78, 0.7], taper: [1.05, 1.1], ped: 0.42, head: 0.24,
        mouth: { y: 0.05, gape: 0.075, tilt: 0.25 }, eye: { u: 0.09, v: 0.33, r: 0.027 },
        dorsal: [{ s: 0.42, e: 0.56, h: 0.58, shape: 'tri', sweep: 0.4, spots: { n: 9, r: 0.005 } }], adipose: 0.83,
        anal: { s: 0.7, e: 0.8, h: 0.42, shape: 'tri', sweep: 0.4 },
        pect: { h: 0.13, ang: 0.45 }, pelvic: { u: 0.5, h: 0.11 },
        tail: { type: 'emarg', span: 0.8, fork: 0.18, spots: { n: 26, r: 0.005 } }, scale: 0.01, scEdge: 0.08, scLight: 0.1, lat: 0.47, latDip: 0, sheen: 0.35,
        col: { back: '#4a6149', side: '#c6cbbf', belly: '#f1ece6', fin: '#8b8a72', fin2: '#b89a8c', iris: '#d6c49a' },
        pat: [{ t: 'band', v: 0.48, w: 0.24, u: [0.12, 1], col: '#e06b80', a: 0.62 },
          { t: 'blush', u: 0.18, v: 0.55, r: 0.09, col: '#e86c84', a: 0.55 },
          { t: 'spots', n: 90, r: [0.0025, 0.005], u: [0.05, 1], v: [0.02, 0.62], col: '#1b1d18', a: 0.85 }] } },
    { id: 'koi', name: '金鲤', rar: 3, w: [2, 10], str: 0.7, base: 1.2, lk: 38,
      per: { noon: 3, morning: 1.5, afternoon: 1.5, dusk: 0.3, dawn: 0.5, night: 0 }, wea: { clear: 2, rain: 0.2, storm: 0, fog: 0.3, snow: 0.3 },
      hint: '晴朗正午，多现身于「雾松孤屿」朱漆牌坊水域', desc: '野化的红鲤，鳞片如熔金，据说能带来好运。',
      ap: { D: 0.29, tl: 0.22, back: 0.57, pk: [0.38, 0.44], nose: [0.68, 0.6], taper: [1.15, 1.2], ped: 0.38, head: 0.24,
        mouth: { y: 0.11, gape: 0.04, tilt: 0.35 }, eye: { u: 0.09, v: 0.34, r: 0.028 },
        dorsal: [{ s: 0.36, e: 0.84, h: 0.56, shape: 'long', spine: 0.07, sweep: 0.3 }],
        anal: { s: 0.73, e: 0.85, h: 0.48, shape: 'tri', sweep: 0.35 },
        pect: { h: 0.2, ang: 0.5 }, pelvic: { u: 0.45, h: 0.16 },
        tail: { type: 'fork', span: 0.75, fork: 0.3 }, scale: 0.044, scEdge: 0.14, scLight: 0.45, scCol: '#fff3b8', lat: null, sheen: 0.5, finA: [0.75, 0.4],
        barbel: [{ l: 0.08, at: 'corner', d: [0.25, 1], c: [-0.2, 0.55] }, { l: 0.035, at: 'lip', d: [-0.2, 1], c: [-0.25, 0.5] }],
        col: { back: '#c47a0c', side: '#f0b42a', belly: '#ffe8a4', fin: '#f6cb6a', iris: '#7a5012', barbel: '#e8a840' } } },
    // 第十一轮：原来的月光鱼 / 冰晶鱼 / 雷鳗 / 雾隐龙鱼是幻想鱼（雷鳗还像海鱼），换成湖里真有的淡水鱼，出没条件大体沿用
    { id: 'culter', name: '翘嘴', rar: 3, w: [0.5, 4], str: 0.6, base: 1.3, lk: 46,
      per: { dusk: 2.5, dawn: 2, night: 1.2, noon: 0.3 }, wea: { clear: 2, cloudy: 1, rain: 0.4, storm: 0, fog: 0.5, snow: 0.2 }, sea: { summer: 2, autumn: 1.5, winter: 0.2 },
      hint: '晨昏与月夜，「赤壁飞瀑」与「雾松孤屿」逐浪追猎', desc: '嘴角上翘的银色猎手，咬钩后常常跃出水面。',
      ap: { D: 0.2, tl: 0.2, back: 0.42, pk: [0.4, 0.5], nose: [0.9, 0.8], taper: [1.05, 1.0], ped: 0.36, head: 0.21,
        mouth: { y: -0.32, gape: 0.06, tilt: 0.95 }, eye: { u: 0.08, v: 0.42, r: 0.033 },
        dorsal: [{ s: 0.46, e: 0.54, h: 0.62, shape: 'tri', spine: 0.3, sweep: 0.45 }],
        anal: { s: 0.6, e: 0.84, h: 0.32, shape: 'tri', sweep: 0.5 },
        pect: { h: 0.13, ang: 0.42 }, pelvic: { u: 0.42, h: 0.1 },
        tail: { type: 'fork', span: 0.95, fork: 0.6 }, scale: 0.016, scEdge: 0.1, scLight: 0.25, lat: 0.62, latDip: 0.12, cs: 0.6, sheen: 0.5,
        col: { back: '#5d6a62', side: '#cfd5d2', belly: '#f2f4f2', fin: '#9aa29a', iris: '#d8d0b0' } } },
    { id: 'pike', name: '狗鱼', rar: 3, w: [0.8, 8], str: 0.7, base: 1.6, lk: 52,
      sea: { winter: 1, spring: 0.3, summer: 0, autumn: 0.4 }, wea: { snow: 3, fog: 1.2 }, hint: '寒冷季节活跃于「雪峰镜湖」冰冷深渊', desc: '「水中狼」，冰封的湖下也照样追猎。',
      ap: { D: 0.14, tl: 0.15, back: 0.5, pk: [0.55, 0.5], nose: [1.25, 1.0], taper: [0.8, 0.85], ped: 0.5, head: 0.27, jaw: 0.012,
        mouth: { y: 0.04, gape: 0.14, tilt: 0.12, big: 1 }, eye: { u: 0.15, v: 0.3, r: 0.022 },
        dorsal: [{ s: 0.66, e: 0.82, h: 0.6, shape: 'round', sweep: 0.35 }],
        anal: { s: 0.68, e: 0.83, h: 0.55, shape: 'round', sweep: 0.35 },
        pect: { h: 0.11, ang: 0.4 }, pelvic: { u: 0.5, h: 0.1 },
        tail: { type: 'fork', span: 0.8, fork: 0.3 }, scale: 0.008, scEdge: 0.06, scLight: 0.05, lat: 0.45, cs: 1,
        col: { back: '#4d5232', side: '#8c8f5e', belly: '#e9e6d4', fin: '#8a7d4c', iris: '#d6c05a' },
        pat: [{ t: 'spots', n: 70, r: [0.005, 0.009], u: [0.2, 0.95], v: [0.1, 0.7], col: '#e4e2b0', a: 0.7 }] } },
    // 第十二轮：鳗鲡（形状古怪、不好看）去掉，换成两种最常见的淡水鱼：鲢、鳙
    { id: 'silver', name: '鲢鱼', rar: 1, w: [1, 8], str: 0.55, base: 4, lk: 44,
      per: { noon: 1.5, afternoon: 1.5, night: 0.3 }, wea: { clear: 1.8, cloudy: 1.2, rain: 0.6, fog: 0.5 }, sea: { summer: 2, spring: 1.2, autumn: 1, winter: 0.2 },
      hint: '暖和晴天成群游弋于「雪峰镜湖」开阔表层', desc: '「四大家鱼」之一，银白一身，受惊会成群跃出水面。',
      ap: { D: 0.26, tl: 0.2, back: 0.48, pk: [0.4, 0.5], nose: [0.8, 0.7], taper: [1.1, 1.05], ped: 0.36, head: 0.26,
        mouth: { y: -0.1, gape: 0.05, tilt: 0.45 }, eye: { u: 0.075, v: 0.62, r: 0.022 },
        dorsal: [{ s: 0.5, e: 0.58, h: 0.5, shape: 'tri', sweep: 0.4 }],
        anal: { s: 0.66, e: 0.82, h: 0.32, shape: 'tri', sweep: 0.45 },
        pect: { h: 0.14, ang: 0.42 }, pelvic: { u: 0.47, h: 0.11 },
        tail: { type: 'fork', span: 0.8, fork: 0.5 }, scale: 0.012, scEdge: 0.1, scLight: 0.25, lat: 0.62, latDip: 0.1, cs: 0.7, sheen: 0.45,
        col: { back: '#6f7670', side: '#c9cdc8', belly: '#eef0ec', fin: '#a8aaa2', iris: '#c8c4b0' } } },
    { id: 'bighead', name: '鳙鱼', rar: 2, w: [2, 18], str: 0.7, base: 2.5, lk: 42,
      per: { afternoon: 1.4, dusk: 1.3, night: 0.4 }, wea: { cloudy: 2, rain: 1.4, clear: 0.8, fog: 0.8 }, sea: { summer: 2, autumn: 1.5, winter: 0.2 },
      hint: '夏秋阴天浮于「雪峰镜湖」深水区，体型硕大', desc: '俗称胖头鱼，头大如斗，大的能长到几十斤。',
      ap: { D: 0.27, tl: 0.19, back: 0.5, pk: [0.38, 0.5], nose: [0.75, 0.65], taper: [1.1, 1.05], ped: 0.36, head: 0.33,
        mouth: { y: -0.12, gape: 0.07, tilt: 0.5, big: 1 }, eye: { u: 0.08, v: 0.62, r: 0.02 },
        dorsal: [{ s: 0.5, e: 0.58, h: 0.5, shape: 'tri', sweep: 0.4 }],
        anal: { s: 0.66, e: 0.82, h: 0.32, shape: 'tri', sweep: 0.45 },
        pect: { h: 0.17, ang: 0.42 }, pelvic: { u: 0.47, h: 0.12 },
        tail: { type: 'fork', span: 0.8, fork: 0.5 }, scale: 0.012, scEdge: 0.12, scLight: 0.12, lat: 0.6, latDip: 0.1, cs: 1.1,
        col: { back: '#3c3f3a', side: '#8a8b82', belly: '#e2e0d6', fin: '#55574f', iris: '#b8b09a' },
        pat: [{ t: 'blotch', n: 14, r: [0.02, 0.04], u: [0.25, 0.95], v: [0.05, 0.55], col: '#22241f', a: 0.5 }] } },
    { id: 'blackcarp', name: '青鱼', rar: 4, w: [5, 30], str: 1, base: 1.1, lk: 40,
      wea: { fog: 3, cloudy: 0.6, rain: 0.6, clear: 0.15, storm: 0.3, snow: 0.2 }, per: { night: 0.6 },
      hint: '大雾天潜伏于「雪峰镜湖」深渊的百斤传说巨物', desc: '「四大家鱼」之首，专吃螺蚌，老青鱼力大无穷。',
      ap: { D: 0.2, tl: 0.19, back: 0.53, pk: [0.38, 0.46], nose: [0.65, 0.6], taper: [1.1, 1.1], ped: 0.44, head: 0.22,
        mouth: { y: 0.06, gape: 0.04, tilt: 0.2 }, eye: { u: 0.07, v: 0.4, r: 0.022 },
        dorsal: [{ s: 0.42, e: 0.54, h: 0.55, shape: 'tri', sweep: 0.4 }],
        anal: { s: 0.7, e: 0.8, h: 0.42, shape: 'tri', sweep: 0.4 },
        pect: { h: 0.13, ang: 0.45 }, pelvic: { u: 0.47, h: 0.11 },
        tail: { type: 'fork', span: 0.78, fork: 0.42 }, scale: 0.036, scEdge: 0.55, scLight: 0.1, lat: 0.5, latDip: 0.04,
        col: { back: '#14161a', side: '#33363a', belly: '#6e6a66', fin: '#1c1d20', iris: '#9a8a6a' } } },

    { id: 'boot', name: '旧靴子', rar: -1, junk: 'boot', w: [0.4, 0.9], str: 0.04, base: 1.1, hint: '谁丢的？', desc: '左脚的。右脚那只还在湖里。' },
    { id: 'can', name: '易拉罐', rar: -1, junk: 'can', w: [0.02, 0.05], str: 0.02, base: 0.9, hint: '请勿乱扔垃圾', desc: '顺手带走，也算为湖做了件好事。' },
    { id: 'weed', name: '一团水草', rar: -1, junk: 'weed', w: [0.1, 0.4], str: 0.03, base: 1.1, hint: '挂底了', desc: '湿漉漉的，还缠着一只小螺。' },
  ];

  // ---------- 小工具 ----------
  const sm = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
  const lighten = (c, k) => FG.mix(c, [255, 255, 255], k);
  const css = (c, a) => FG.rgb(c, a);
  const SIL = [52, 66, 86];
  const rng = FG.rng;
  const seedOf = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

  // 预先把颜色转成 [r, g, b]
  for (const sp of SPECIES) {
    if (!sp.ap) continue;
    const c = sp.ap.col, o = {};
    for (const k in c) o[k] = FG.hex(c[k]);
    o.fin2 = o.fin2 || o.fin; o.barbel = o.barbel || mixc(o.side, o.belly, 0.3);
    sp.colr = o;
    sp.stops = bodyStops(sp.ap, o);
  }
  function mixc(a, b, t) { return FG.mix(a, b, t); }

  // ---------- 几何 ----------
  // 半体高包络：前段 sin^a 圆起，后段 cos^b 收到尾柄
  function envl(u, pk, a, b, ped) {
    if (u <= pk) return Math.pow(Math.sin((u / pk) * PI / 2), a);
    const v = clamp((u - pk) / ((1 - pk) * 0.9), 0, 1);
    return ped + (1 - ped) * Math.pow(Math.cos(v * PI / 2), b);
  }
  // 鳍条高度随鳍基位置 v 的分布
  function prof(shape, v) {
    switch (shape) {
      case 'long': return (0.34 + 0.66 * Math.exp(-v * 6)) * (1 - 0.5 * sm((v - 0.82) / 0.18));
      case 'round': return 0.35 + 0.65 * Math.pow(Math.sin(PI * clamp(v * 0.92 + 0.06, 0, 1)), 0.8);
      case 'even': return (0.55 + 0.45 * sm(v / 0.12)) * (1 - 0.35 * sm((v - 0.85) / 0.15));
      case 'veil': return (0.4 + 0.8 * Math.pow(v, 1.3)) * (1 - 0.55 * sm((v - 0.86) / 0.14));
      default: return 1 - 0.8 * Math.pow(v, 0.75); // tri：前缘最高
    }
  }

  function geom(ap, L) {
    const D = ap.D * L, Lb = L * (1 - ap.tl), x0 = -L / 2;
    const my = (ap.mouth ? ap.mouth.y : 0) * D, hd = ap.head, s0 = ap.snout == null ? 0.1 : ap.snout;
    const mo = (u) => my * (1 - sm(u / (hd * 1.1)));
    // 吻端留一小段高度 s0，前端再用弧线封口，避免头部变成尖嘴
    const E = (u, i) => envl(u, ap.pk[i], ap.nose[i], ap.taper[i], ap.ped) + s0 * (1 - sm(u / ap.pk[i]));
    const T = (u) => -D * ap.back * E(u, 0) + mo(u);
    const B = (u) => D * (1 - ap.back) * E(u, 1) + mo(u);
    const X = (u) => x0 + u * Lb;
    const g = { L, D, Lb, x0, T, B, X, xp: x0 + Lb };
    g.P = (u, v) => { const t = T(u); return [X(u), t + v * (B(u) - t)]; };
    g.yc = (T(1) + B(1)) / 2; g.hp = (B(1) - T(1)) / 2;
    g.jaw = (ap.jaw || 0) * L;
    g.bulge = (B(0) - T(0)) * 0.55; // 吻端圆弧向前凸出的量
    return g;
  }

  // 身体轮廓：上缘 → 尾柄 → 下缘（下颌前突时腹侧前端前伸）→ 吻端圆弧
  function contour(g, closed) {
    const p = new Path2D(), N = 64, us = [];
    for (let i = 0; i <= N; i++) us.push(Math.pow(i / N, 1.6));
    const jx = (u) => g.X(u) - g.jaw * (1 - sm(u / 0.12));
    p.moveTo(g.X(0), g.T(0));
    for (let i = 1; i <= N; i++) p.lineTo(g.X(us[i]), g.T(us[i]));
    if (closed) p.lineTo(g.X(1), g.B(1)); else p.moveTo(g.X(1), g.B(1)); // 描边时跳过尾柄截面
    for (let i = N; i >= 0; i--) p.lineTo(jx(us[i]), g.B(us[i]));
    const t0 = g.T(0), b0 = g.B(0);
    p.quadraticCurveTo(g.x0 - g.jaw * 0.6 - g.bulge, (t0 + b0) / 2 + (b0 - t0) * 0.1, g.X(0), t0);
    if (closed) p.closePath();
    return p;
  }
  const bodyPath = (g) => contour(g, true);

  // 背鳍 / 臀鳍几何：side -1 向上，+1 向下
  function finGeo(g, f, side) {
    const n = Math.max(5, Math.round((f.e - f.s) * 44)), base = [], out = [];
    for (let i = 0; i <= n; i++) {
      const v = i / n, u = f.s + v * (f.e - f.s), yb = side < 0 ? g.T(u) : g.B(u), x = g.X(u);
      const wav = f.shape === 'veil' ? 1 + 0.07 * Math.sin(v * PI * 9) : 1; // 纱状鳍边缘起伏
      const h = f.h * g.D * prof(f.shape, v) * wav, ang = side * (PI / 2 - (f.sweep || 0.4) * (0.35 + 0.9 * v));
      base.push([x, yb - side * g.D * 0.06]);
      out.push([x + Math.cos(ang) * h, yb + Math.sin(ang) * h]);
    }
    return { base, out, n, spineN: Math.round((f.spine || 0) * n) };
  }
  // 扇形鳍（胸鳍、腹鳍）
  function fanGeo(ox, oy, a0, spread, len, n, pf, baseLen) {
    const base = [], out = [], px = -Math.sin(a0), py = Math.cos(a0);
    for (let i = 0; i <= n; i++) {
      const v = i / n, a = a0 - spread / 2 + spread * v, l = len * pf(v);
      const bx = ox + px * (v - 0.5) * baseLen, by = oy + py * (v - 0.5) * baseLen;
      base.push([bx, by]); out.push([bx + Math.cos(a) * l, by + Math.sin(a) * l]);
    }
    return { base, out, n, spineN: 0 };
  }
  function finPath(fg) {
    const p = new Path2D(), { base, out, n, spineN } = fg;
    p.moveTo(base[0][0], base[0][1]);
    p.lineTo(out[0][0], out[0][1]);
    for (let i = 1; i <= n; i++) {
      if (i <= spineN) { // 棘与棘之间的鳍膜向内凹
        const a = out[i - 1], b = out[i], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], c = [(base[i - 1][0] + base[i][0]) / 2, (base[i - 1][1] + base[i][1]) / 2];
        p.lineTo(lerp(m[0], c[0], 0.3), lerp(m[1], c[1], 0.3));
      }
      p.lineTo(out[i][0], out[i][1]);
    }
    for (let i = n; i >= 0; i--) p.lineTo(base[i][0], base[i][1]);
    p.closePath();
    return p;
  }

  // 尾鳍外形（局部坐标：原点在尾柄末端中点，x 向后）
  function tailOutline(g, ap) {
    const T = g.L * ap.tl, S = ap.tail.span * g.D, hp = g.hp * 1.05, f = ap.tail.fork || 0, pts = [];
    const q = (p0, c, p1, n) => { for (let i = 1; i <= n; i++) { const t = i / n, m = 1 - t; pts.push([m * m * p0[0] + 2 * m * t * c[0] + t * t * p1[0], m * m * p0[1] + 2 * m * t * c[1] + t * t * p1[1]]); } };
    const cb = (p0, c1, c2, p1, n) => { for (let i = 1; i <= n; i++) { const t = i / n, m = 1 - t; pts.push([m * m * m * p0[0] + 3 * m * m * t * c1[0] + 3 * m * t * t * c2[0] + t * t * t * p1[0], m * m * m * p0[1] + 3 * m * m * t * c1[1] + 3 * m * t * t * c2[1] + t * t * t * p1[1]]); } };
    const A = [-0.14 * T, -hp], Bq = [-0.14 * T, hp];
    pts.push(A);
    if (ap.tail.type === 'round') {
      cb(A, [T * 0.3, -S * 0.98], [T * 0.92, -S * 0.9], [T, 0], 14);
      cb([T, 0], [T * 0.92, S * 0.9], [T * 0.3, S * 0.98], Bq, 14);
    } else {
      const U = [T, -S], K = [T * (1 - f), 0], W = [T * 0.98, S * 0.97];
      q(A, [T * 0.4, -lerp(hp, S, 0.55)], U, 10);
      q(U, [T * (1 - f * 0.42), -S * 0.4], K, 8);
      q(K, [T * (1 - f * 0.42), S * 0.4], W, 8);
      q(W, [T * 0.4, lerp(hp, S, 0.55)], Bq, 10);
    }
    return { pts, T, S, hp };
  }

  // ---------- 绘制部件 ----------
  function paintFin(ctx, fg, col, L, opt) {
    const p = finPath(fg), a = opt.finA || [0.82, 0.3];
    let bx = 0, by = 0, ox = 0, oy = 0;
    for (let i = 0; i <= fg.n; i++) { bx += fg.base[i][0]; by += fg.base[i][1]; ox += fg.out[i][0]; oy += fg.out[i][1]; }
    const k = 1 / (fg.n + 1);
    const gr = ctx.createLinearGradient(bx * k, by * k, ox * k, oy * k);
    gr.addColorStop(0, css(opt.c0 || col.fin, a[0])); gr.addColorStop(1, css(opt.c1 || col.fin, a[1]));
    ctx.fillStyle = gr; ctx.fill(p);
    if (opt.spots) { // 鳍上的斑点
      ctx.save(); ctx.clip(p); ctx.fillStyle = css([24, 22, 16], 0.7);
      const r = opt.rnd, sp = new Path2D();
      for (let i = 0; i < opt.spots.n; i++) {
        const j = (r() * fg.n) | 0, t = 0.2 + r() * 0.65, b = fg.base[j], o = fg.out[j];
        const x = lerp(b[0], o[0], t), y = lerp(b[1], o[1], t), rr = opt.spots.r * L * (0.7 + r() * 0.6);
        sp.moveTo(x + rr, y); sp.arc(x, y, rr, 0, 7);
      }
      ctx.fill(sp); ctx.restore();
    }
    if (!opt.noRays) { // 鳍条
      const rays = new Path2D(), spines = new Path2D();
      for (let i = 0; i <= fg.n; i++) {
        const b = fg.base[i], o = fg.out[i], pth = i < fg.spineN ? spines : rays;
        pth.moveTo(b[0], b[1]); pth.lineTo(lerp(b[0], o[0], 0.97), lerp(b[1], o[1], 0.97));
      }
      ctx.strokeStyle = css(shade(col.fin, 0.5), 0.32); ctx.lineWidth = Math.max(0.6, L * 0.0022); ctx.stroke(rays);
      if (fg.spineN) {
        ctx.strokeStyle = css(shade(col.fin, 0.45), 0.75); ctx.lineWidth = Math.max(0.8, L * 0.0045); ctx.stroke(spines);
        ctx.strokeStyle = css(lighten(col.fin, 0.4), 0.35); ctx.lineWidth = Math.max(0.4, L * 0.0015); ctx.stroke(spines);
      }
    }
    // 鳍缘
    const edge = new Path2D();
    edge.moveTo(fg.out[0][0], fg.out[0][1]);
    for (let i = 1; i <= fg.n; i++) edge.lineTo(fg.out[i][0], fg.out[i][1]);
    ctx.strokeStyle = css(shade(opt.c1 || col.fin, 0.55), 0.35); ctx.lineWidth = Math.max(0.6, L * 0.0028); ctx.stroke(edge);
  }

  // 沿身体逐列铺渐变：背深腹浅 + 上下边缘的体积暗部 + 体侧光泽带
  // 体色的纵向分布（背 → 体侧 → 腹），返回 [[位置, rgb], ...]
  function bodyStops(ap, col) {
    const cs = clamp(ap.cs || 1, 0.5, 1.4), sh = ap.sheen || 0.22;
    const back = col.back, side = col.side, belly = col.belly;
    return [
      [0, shade(back, 0.5)],
      [0.06 * cs, shade(back, 0.78)],
      [0.2 * cs, back],
      [0.36 * cs, mixc(back, side, 0.65)],
      [Math.min(0.55, 0.46 * cs), lighten(side, sh)],
      [Math.max(0.6, 0.58 * cs), side],
      [0.8, mixc(side, belly, 0.7)],
      [0.92, belly],
      [1, shade(belly, 0.62)],
    ];
  }
  function colAt(st, v) {
    for (let i = 1; i < st.length; i++) {
      if (v <= st[i][0]) { const a = st[i - 1], b = st[i]; return mixc(a[1], b[1], (v - a[0]) / Math.max(1e-6, b[0] - a[0])); }
    }
    return st[st.length - 1][1];
  }

  function shadeBody(ctx, g, st, step) {
    const cst = st.map((s) => [s[0], css(s[1])]);
    for (let x = g.x0 - g.jaw - g.bulge; x < g.xp + step; x += step) {
      const u = clamp((x - g.x0) / g.Lb, 0, 1), yt = g.T(u), yb = g.B(u);
      if (yb - yt < 0.4) continue;
      const gr = ctx.createLinearGradient(0, yt, 0, yb);
      for (const s of cst) gr.addColorStop(s[0], s[1]);
      ctx.fillStyle = gr; ctx.fillRect(x, yt - 1, step + 0.7, yb - yt + 2);
    }
  }

  // 鳃盖后缘曲线的三个控制点
  function opercle(g, ap) {
    const hd = ap.head, a = g.P(hd - 0.035, 0.08), b = g.P(hd - 0.02, 0.92);
    return { a, b, c: [g.X(hd) + g.D * 0.16, (a[1] + b[1]) / 2 + g.D * 0.05] };
  }

  // 鳞片：大鳞（plate）逐片填色，从尾向头画，前一片压住后一片；细鳞（fine）只描鳞缘
  function drawScales(ctx, g, ap, col, st) {
    const r0 = ap.scale * g.L;
    if (!r0) return;
    const plate = ap.plate != null ? ap.plate : ap.scale >= 0.026;
    const rows = ap.rows || Math.max(5, Math.round(g.D / (r0 * 1.3)));
    const du = (r0 * 1.12) / g.Lb, u0 = ap.headScales ? 0.05 : ap.head - 0.03;
    const e = ap.scEdge || 0.25, li = ap.scLight || 0.12, lc = ap.scCol ? FG.hex(ap.scCol) : lighten(col.side, 0.7);
    ctx.save();
    if (!ap.headScales) { // 鳞片只长在鳃盖之后
      const o = opercle(g, ap), clip = new Path2D(), big = g.L;
      clip.moveTo(o.a[0], o.a[1] - big); clip.lineTo(o.a[0], o.a[1]); clip.quadraticCurveTo(o.c[0], o.c[1], o.b[0], o.b[1]);
      clip.lineTo(o.b[0], o.b[1] + big); clip.lineTo(g.xp + big, o.b[1] + big); clip.lineTo(g.xp + big, o.a[1] - big); clip.closePath();
      ctx.clip(clip);
    }
    const cols = [];
    for (let u = u0, c = 0; u <= 1.02; u += du, c++) cols.push([u, c]);
    const at = (u, c, j) => {
      const uu = Math.min(u, 1), t = g.T(uu), dep = g.B(uu) - t, v = (j + (c % 2 ? 0.5 : 0)) / rows;
      return { x: g.X(u), y: t + v * dep, v, r: r0 * clamp(Math.sqrt(dep / g.D) * 1.04, 0.42, 1.05) };
    };
    if (plate) {
      for (let k = cols.length - 1; k >= 0; k--) {
        const [u, c] = cols[k];
        for (let j = 0; j <= rows; j++) {
          const s = at(u, c, j);
          if (s.v > 1.04) continue;
          const vv = clamp(s.v, 0, 1), base = colAt(st, lerp(0.1, 0.9, vv)), w = 1 - 0.7 * Math.pow(vv, 1.4); // 越靠腹部鳞纹越淡
          const cx = s.x - s.r * 0.45, gr = ctx.createRadialGradient(cx, s.y, 0, cx, s.y, s.r * 1.45);
          gr.addColorStop(0, css(shade(base, 1 - 0.3 * e * w)));
          gr.addColorStop(0.45, css(shade(base, 1 - 0.08 * e * w)));
          gr.addColorStop(0.74, css(base));
          gr.addColorStop(0.88, css(mixc(base, lc, li * w)));
          gr.addColorStop(0.95, css(mixc(base, lc, li * w * 0.4)));
          gr.addColorStop(1, css(shade(base, 1 - 0.45 * e * w)));
          ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 7); ctx.fill();
        }
      }
    } else {
      const bands = [0, 1, 2].map(() => ({ d: new Path2D(), l: new Path2D() })), wk = [1, 0.7, 0.35];
      for (const [u, c] of cols) {
        for (let j = 0; j <= rows; j++) {
          const s = at(u, c, j);
          if (s.v > 1.02) continue;
          const bd = bands[s.v < 0.38 ? 0 : s.v < 0.72 ? 1 : 2], r = s.r;
          bd.d.moveTo(s.x + r * Math.cos(-1.2), s.y + r * Math.sin(-1.2)); bd.d.arc(s.x, s.y, r, -1.2, 1.2);
          const xl = s.x - r * 0.25;
          bd.l.moveTo(xl + r * 0.8 * Math.cos(-0.9), s.y + r * 0.8 * Math.sin(-0.9)); bd.l.arc(xl, s.y, r * 0.8, -0.9, 0.9);
        }
      }
      bands.forEach((bd, i) => {
        ctx.lineWidth = r0 * 0.3; ctx.strokeStyle = css(shade(col.back, 0.5), e * 0.3 * wk[i]); ctx.stroke(bd.d);
        ctx.lineWidth = r0 * 0.1; ctx.strokeStyle = css(shade(col.back, 0.4), e * 0.6 * wk[i]); ctx.stroke(bd.d);
        ctx.lineWidth = r0 * 0.12; ctx.strokeStyle = css(lc, li * wk[i]); ctx.stroke(bd.l);
      });
    }
    ctx.restore();
  }

  function drawLateral(ctx, g, ap) {
    if (ap.lat == null) return;
    // 侧线：一条很淡的连续线 + 一串细小的侧线孔
    const dip = ap.latDip || 0, du = Math.max(0.008, (ap.scale || 0.012) * 0.9), u0 = ap.head + 0.01, p = new Path2D(), line = new Path2D();
    for (let u = u0; u < 0.99; u += du) {
      const w = (u - u0) / (1 - u0), v = ap.lat + dip * Math.sin(PI * Math.min(1, w * 1.6)) * (1 - w * 0.4);
      const a = g.P(u, v), b = g.P(u + du * 0.3, v);
      p.moveTo(a[0], a[1]); p.lineTo(b[0], b[1]);
      u === u0 ? line.moveTo(a[0], a[1]) : line.lineTo(a[0], a[1]);
    }
    ctx.lineWidth = Math.max(0.5, g.L * 0.004); ctx.strokeStyle = 'rgba(0,0,0,0.07)'; ctx.stroke(line);
    ctx.lineWidth = Math.max(0.5, g.L * 0.003);
    ctx.strokeStyle = 'rgba(0,0,0,0.14)'; ctx.save(); ctx.translate(0, g.L * 0.002); ctx.stroke(p); ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.stroke(p);
  }

  function blob(path, x, y, r, rnd) { // 不规则斑块：几个随机椭圆叠在一起
    const n = 4 + ((rnd() * 3) | 0);
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.28, d = r * 0.45 * rnd(), rx = r * (0.45 + rnd() * 0.45), ry = rx * (0.6 + rnd() * 0.4), rot = rnd() * 3;
      const cx = x + Math.cos(a) * d, cy = y + Math.sin(a) * d * 0.8;
      path.moveTo(cx + rx * Math.cos(rot), cy + rx * Math.sin(rot)); path.ellipse(cx, cy, rx, ry, rot, 0, 7);
    }
  }

  function drawPattern(ctx, g, ap, p, rnd) {
    const col = FG.hex(p.col || '#000000'), L = g.L;
    const rand = (a) => lerp(a[0], a[1], rnd());
    switch (p.t) {
      case 'spots': {
        const path = new Path2D();
        for (let i = 0; i < p.n; i++) {
          const u = rand(p.u), v = rand(p.v), [x, y] = g.P(u, v), k = Math.pow((g.B(u) - g.T(u)) / g.D, 0.35), r = rand(p.r) * L * k;
          path.moveTo(x + r, y); path.arc(x, y, r, 0, 7);
        }
        ctx.fillStyle = css(col, p.a); ctx.fill(path);
        break;
      }
      case 'blotch': case 'mottle': {
        const big = new Path2D(), core = new Path2D();
        for (let i = 0; i < p.n; i++) {
          const u = p.row ? lerp(p.u[0], p.u[1], (i + 0.5 + (rnd() - 0.5) * 0.4) / p.n) : rand(p.u), v = rand(p.v);
          const [x, y] = g.P(u, v), k = Math.pow((g.B(u) - g.T(u)) / g.D, 0.5), r = rand(p.r) * L * k;
          blob(big, x, y, r * 1.15, rnd); blob(core, x, y, r * 0.8, rnd);
        }
        // 边缘柔化：斑块在真实鱼身上是渐隐的，不是硬边圆
        ctx.save(); ctx.filter = `blur(${Math.max(0.5, (p.r[0] + p.r[1]) * 0.5 * L * 0.22).toFixed(1)}px)`;
        ctx.fillStyle = css(col, p.a * 0.5); ctx.fill(big);
        ctx.restore();
        ctx.save(); ctx.filter = `blur(${Math.max(0.4, (p.r[0] + p.r[1]) * 0.5 * L * 0.08).toFixed(1)}px)`;
        ctx.fillStyle = css(col, p.a * 0.55); ctx.fill(core);
        if (p.ring) { // 豹纹：斑块外圈更深
          ctx.lineWidth = L * 0.005; ctx.strokeStyle = css(col, p.a * 0.45); ctx.stroke(core);
        }
        ctx.restore();
        break;
      }
      case 'band': {
        const path = new Path2D();
        for (let u = p.u[0]; u <= p.u[1] + 0.001; u += 0.02) {
          const [x, y] = g.P(Math.min(u, 1), p.v);
          u === p.u[0] ? path.moveTo(x, y) : path.lineTo(x, y);
        }
        const w = p.w * g.D;
        [[1.5, 0.3], [1, 0.45], [0.55, 0.5]].forEach(([k, al]) => { ctx.lineWidth = w * k; ctx.strokeStyle = css(col, p.a * al); ctx.stroke(path); });
        break;
      }
      case 'bar': {
        const a = g.P(p.u, p.v[0]), b = g.P(p.u, p.v[1]), w = p.w * g.Lb;
        [[1.5, 0.35], [1, 0.5]].forEach(([k, al]) => { ctx.lineWidth = w * k; ctx.strokeStyle = css(col, p.a * al); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); });
        break;
      }
      case 'stripe': {
        const path = new Path2D();
        p.pts.forEach((q, i) => { const [x, y] = g.P(q[0], q[1]); i ? path.lineTo(x, y) : path.moveTo(x, y); });
        const w = p.w * g.D;
        [[1.6, 0.3], [1, 0.55]].forEach(([k, al]) => { ctx.lineWidth = w * k; ctx.strokeStyle = css(col, p.a * al); ctx.stroke(path); });
        break;
      }
      case 'blush': {
        const [x, y] = g.P(p.u, p.v), r = p.r * L, gr = ctx.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, css(col, p.a)); gr.addColorStop(1, css(col, 0));
        ctx.fillStyle = gr; ctx.fillRect(x - r, y - r, r * 2, r * 2);
        break;
      }
    }
  }

  function mouthPts(g, ap) {
    const m = ap.mouth, t0 = g.T(0), b0 = g.B(0), N = [g.x0 - g.jaw * 0.6 - g.bulge * 0.55, lerp(t0, b0, 0.52)], gl = m.gape * g.Lb;
    const C = [N[0] + gl, N[1] + m.tilt * gl + g.D * 0.015];
    return { N, C };
  }

  function barbelGeo(g, ap) {
    if (!ap.barbel) return [];
    const { N, C } = mouthPts(g, ap);
    return ap.barbel.map((b) => {
      const l = b.l * g.Lb;
      const p0 = b.at === 'corner' ? C : b.at === 'lip' ? [N[0] + g.Lb * 0.015, N[1] + g.D * 0.035] : [g.x0 + g.Lb * 0.03 - g.jaw, g.B(0.03) - g.D * 0.02];
      return { p0, c: [p0[0] + b.c[0] * l, p0[1] + b.c[1] * l], p1: [p0[0] + b.d[0] * l, p0[1] + b.d[1] * l], w: Math.max(0.8, g.L * 0.007) };
    });
  }
  function drawBarbels(ctx, list, color) {
    for (const b of list) { // 由粗到细分段描线
      const n = 12;
      let px = b.p0[0], py = b.p0[1];
      for (let i = 1; i <= n; i++) {
        const t = i / n, m = 1 - t;
        const x = m * m * b.p0[0] + 2 * m * t * b.c[0] + t * t * b.p1[0], y = m * m * b.p0[1] + 2 * m * t * b.c[1] + t * t * b.p1[1];
        ctx.lineWidth = Math.max(0.4, b.w * (1 - t * 0.8)); ctx.strokeStyle = color;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke();
        px = x; py = y;
      }
    }
  }

  function drawHead(ctx, g, ap, col) {
    const L = g.L, hd = ap.head;
    // 鳃盖后缘（向后凸的弧，后侧投下软阴影，前侧一道亮边）与前鳃盖骨
    const { a, b, c } = opercle(g, ap);
    const op = new Path2D(); op.moveTo(a[0], a[1]); op.quadraticCurveTo(c[0], c[1], b[0], b[1]);
    ctx.save(); ctx.filter = `blur(${(L * 0.006).toFixed(1)}px)`; ctx.translate(L * 0.008, 0); ctx.lineWidth = L * 0.016; ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.stroke(op); ctx.restore();
    ctx.lineWidth = L * 0.0035; ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.stroke(op);
    ctx.save(); ctx.translate(-L * 0.004, 0); ctx.lineWidth = L * 0.004; ctx.strokeStyle = css(lighten(col.side, 0.5), 0.28); ctx.stroke(op); ctx.restore();
    const a2 = g.P(hd - 0.09, 0.22), b2 = g.P(hd - 0.06, 0.88), c2 = [g.X(hd - 0.09) + g.D * 0.14, (a2[1] + b2[1]) / 2 + g.D * 0.06];
    const pre = new Path2D(); pre.moveTo(a2[0], a2[1]); pre.quadraticCurveTo(c2[0], c2[1], b2[0], b2[1]);
    ctx.lineWidth = L * 0.0028; ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.stroke(pre);
    // 面颊的柔和高光
    const ch = g.P(hd * 0.55, 0.5), r = g.D * 0.4, gr = ctx.createRadialGradient(ch[0], ch[1] - r * 0.3, 0, ch[0], ch[1], r);
    gr.addColorStop(0, 'rgba(255,255,255,0.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gr; ctx.fillRect(ch[0] - r, ch[1] - r, r * 2, r * 2);
  }

  // 嘴：在身体裁剪区内画，避免线条伸出头外
  function drawMouth(ctx, g, ap, col) {
    const { N, C } = mouthPts(g, ap), L = g.L, big = ap.mouth.big;
    const mid = [(N[0] + C[0]) / 2, (N[1] + C[1]) / 2 - g.D * 0.012];
    ctx.lineCap = 'round';
    if (big) { // 上颌骨：口裂上方一块略亮的骨片，下缘有阴影
      const mx = new Path2D();
      mx.moveTo(N[0] + g.Lb * 0.01, N[1] - g.D * 0.035);
      mx.quadraticCurveTo(lerp(N[0], C[0], 0.6), lerp(N[1], C[1], 0.6) - g.D * 0.1, C[0] + g.Lb * 0.012, C[1] - g.D * 0.035);
      mx.quadraticCurveTo(C[0] + g.Lb * 0.006, C[1] + g.D * 0.004, C[0], C[1]);
      ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = L * 0.003; ctx.stroke(mx);
    }
    ctx.strokeStyle = css(lighten(mixc(col.side, col.belly, 0.5), 0.2), 0.45); ctx.lineWidth = L * (big ? 0.01 : 0.007);
    ctx.beginPath(); ctx.moveTo(N[0], N[1] - g.D * 0.022); ctx.quadraticCurveTo(mid[0], mid[1] - g.D * 0.022, C[0], C[1] - g.D * 0.012); ctx.stroke();
    ctx.strokeStyle = 'rgba(28,18,14,0.7)'; ctx.lineWidth = Math.max(0.6, L * 0.003);
    ctx.beginPath(); ctx.moveTo(N[0], N[1]); ctx.quadraticCurveTo(mid[0], mid[1], C[0], C[1]); ctx.stroke();
    ctx.fillStyle = 'rgba(28,18,14,0.55)'; ctx.beginPath(); ctx.arc(C[0], C[1], Math.max(0.6, L * 0.0028), 0, 7); ctx.fill();
  }

  function drawEye(ctx, g, ap, col) {
    const e = ap.eye, [x, y] = g.P(e.u, e.v), r = Math.max(1.2, e.r * g.Lb), iris = col.iris;
    const so = ctx.createRadialGradient(x, y, r * 0.9, x, y, r * 1.7);
    so.addColorStop(0, 'rgba(0,0,0,0.3)'); so.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = so; ctx.fillRect(x - r * 1.8, y - r * 1.8, r * 3.6, r * 3.6);
    const ir = ctx.createRadialGradient(x - r * 0.15, y - r * 0.35, r * 0.1, x, y, r);
    ir.addColorStop(0, css(lighten(iris, 0.3))); ir.addColorStop(0.6, css(iris)); ir.addColorStop(1, css(shade(iris, 0.45)));
    ctx.fillStyle = ir; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = r * 0.14; ctx.stroke();
    ctx.fillStyle = '#05070a'; ctx.beginPath(); ctx.arc(x - r * 0.05, y + r * 0.04, r * (e.p || 0.6), 0, 7); ctx.fill();
    // 角膜反光：上方一块柔光 + 一个亮点
    const cg = ctx.createLinearGradient(0, y - r, 0, y);
    cg.addColorStop(0, 'rgba(255,255,255,0.35)'); cg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = cg; ctx.beginPath(); ctx.ellipse(x, y - r * 0.45, r * 0.75, r * 0.45, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.beginPath(); ctx.ellipse(x - r * 0.3, y - r * 0.32, r * 0.2, r * 0.14, -0.5, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.beginPath(); ctx.arc(x + r * 0.28, y + r * 0.3, r * 0.07, 0, 7); ctx.fill();
    // 鼻孔
    const [nx, ny] = g.P(e.u * 0.5, e.v + 0.02);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(nx, ny, r * 0.22, r * 0.16, 0, 0, 7); ctx.fill();
  }

  // ---------- 鱼身贴图（不含尾鳍） ----------
  // 各部件几何与外接框（相对鱼的中心，不含光晕）
  function parts(sp, L) {
    const ap = sp.ap, g = geom(ap, L);
    const dors = (ap.dorsal || []).map((f) => ({ f, geo: finGeo(g, f, -1) }));
    const anal = ap.anal ? { f: ap.anal, geo: finGeo(g, ap.anal, 1) } : null;
    const adip = ap.adipose ? finGeo(g, { s: ap.adipose - 0.035, e: ap.adipose + 0.04, h: 0.2, shape: 'round', sweep: 0.6 }, -1) : null;
    const pc = ap.pect || { h: 0.13, ang: 0.45 }, po = g.P(ap.head + 0.015, pc.v || 0.68);
    const pect = fanGeo(po[0], po[1], pc.ang, 0.55, pc.h * g.Lb, 10, (v) => 1 - 0.5 * Math.pow(v, 1.4), pc.h * g.Lb * 0.16);
    const pv = ap.pelvic || { u: 0.45, h: 0.12 };
    const pelv = fanGeo(g.X(pv.u), g.B(pv.u) - g.D * 0.07, 0.8, 0.45, pv.h * g.Lb, 7, (v) => 1 - 0.4 * v, pv.h * g.Lb * 0.2);
    const barb = barbelGeo(g, ap);
    let x0 = g.x0 - g.jaw - g.bulge - L * 0.02, x1 = g.xp + L * 0.03, y0 = Infinity, y1 = -Infinity;
    const grow = (p) => { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; };
    for (let i = 0; i <= 40; i++) { const u = i / 40; grow([g.X(u), g.T(u)]); grow([g.X(u), g.B(u)]); }
    [...dors.map((d) => d.geo), anal && anal.geo, adip, pect, pelv].forEach((fg) => { if (fg) { fg.out.forEach(grow); fg.base.forEach(grow); } });
    barb.forEach((b) => { grow(b.p1); grow(b.c); });
    return { g, dors, anal, adip, pect, pelv, barb, box: [x0, y0, x1, y1] };
  }

  // 整条鱼（含尾鳍、杂物）的外接框，供卡片和图鉴排版用；返回 [左, 上, 右, 下]，相对绘制中心
  function bounds(sp, L) {
    if (sp.junk) return junkBox(sp.junk, L);
    const p = parts(sp, L), g = p.g, S = sp.ap.tail.span * g.D, b = p.box.slice();
    b[2] = Math.max(b[2], L / 2); b[1] = Math.min(b[1], g.yc - S); b[3] = Math.max(b[3], g.yc + S);
    return b;
  }

  function buildFish(sp, L, sil) {
    const ap = sp.ap, col = sp.colr, rnd = rng(seedOf(sp.id));
    const { g, dors, anal, adip, pect, pelv, barb, box } = parts(sp, L);
    const [x0, y0, x1, y1] = box;
    const pad = 3;
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(x1 - x0 + pad * 2); cv.height = Math.ceil(y1 - y0 + pad * 2);
    const ctx = cv.getContext('2d'), ox = pad - x0, oy = pad - y0;
    ctx.translate(ox, oy); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const body = bodyPath(g), rim = contour(g, false), fins = [...dors.map((d) => d.geo), anal && anal.geo, adip].filter(Boolean);
    const fadeLen = Math.min(L * 0.028, ap.tl * L * 0.12);
    const fadeEnd = () => { // 尾柄末端渐隐，和实时绘制的尾鳍根部自然衔接
      ctx.save(); ctx.globalCompositeOperation = 'destination-out';
      const fx = g.xp - fadeLen, fgr = ctx.createLinearGradient(fx, 0, g.xp, 0);
      fgr.addColorStop(0, 'rgba(0,0,0,0)'); fgr.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.fillStyle = fgr; ctx.fillRect(fx, g.yc - g.hp * 1.12, fadeLen, g.hp * 2.24);
      ctx.fillStyle = '#000'; ctx.fillRect(g.xp, g.yc - g.hp * 1.12, L * 0.04, g.hp * 2.24);
      ctx.restore();
    };

    if (sil) { // 未解锁：纯色剪影
      ctx.fillStyle = css(SIL);
      fins.forEach((fg) => ctx.fill(finPath(fg)));
      ctx.fill(body); ctx.fill(finPath(pelv)); ctx.fill(finPath(pect));
      drawBarbels(ctx, barb, css(SIL));
      fadeEnd();
      return { cv, ox, oy };
    }

    // 远侧（身体后面）的背鳍、臀鳍、脂鳍
    const fopt = { finA: ap.finA, rnd };
    dors.forEach((d) => paintFin(ctx, d.geo, col, L, { ...fopt, spots: d.f.spots }));
    if (anal) paintFin(ctx, anal.geo, col, L, { ...fopt, c0: col.fin2, c1: col.fin2, spots: anal.f.spots });
    if (adip) paintFin(ctx, adip, col, L, { finA: [0.95, 0.8], noRays: 1, c0: col.back, c1: col.fin, spots: { n: 3, r: 0.004 }, rnd });

    // 身体
    const st = sp.stops;
    ctx.save();
    ctx.clip(body);
    shadeBody(ctx, g, st, Math.max(1, L / 320));
    drawScales(ctx, g, ap, col, st);
    // 吻部略暗
    const nx = g.x0 - g.bulge * 0.5, ny = (g.T(0) + g.B(0)) / 2, nr = g.D * 0.6, ng = ctx.createRadialGradient(nx, ny, 0, nx, ny, nr);
    ng.addColorStop(0, 'rgba(0,0,0,0.2)'); ng.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = ng; ctx.fillRect(nx - nr, ny - nr, nr * 2, nr * 2);
    (ap.pat || []).forEach((p) => drawPattern(ctx, g, ap, p, rnd));
    drawLateral(ctx, g, ap);
    drawHead(ctx, g, ap, col);
    // 体侧上部一道柔和反光
    const hl = new Path2D(), hu0 = ap.head * 0.6;
    for (let u = hu0; u <= 0.97; u += 0.03) { const [x, y] = g.P(u, 0.3); u === hu0 ? hl.moveTo(x, y) : hl.lineTo(x, y); }
    ctx.save(); ctx.filter = `blur(${(g.D * 0.05).toFixed(1)}px)`;
    ctx.strokeStyle = `rgba(255,255,255,${0.06 + 0.12 * (ap.sheen || 0.2)})`; ctx.lineWidth = g.D * 0.14; ctx.stroke(hl);
    ctx.restore();
    // 边缘暗部，强化体积
    ctx.save(); ctx.filter = `blur(${(L * 0.008).toFixed(1)}px)`;
    ctx.strokeStyle = 'rgba(0,0,0,0.26)'; ctx.lineWidth = L * 0.03; ctx.stroke(rim);
    ctx.restore();
    drawMouth(ctx, g, ap, col);
    ctx.restore();
    ctx.strokeStyle = css(shade(col.back, 0.35), 0.5); ctx.lineWidth = Math.max(0.6, L * 0.0022); ctx.stroke(rim);
    fadeEnd();

    // 近侧的腹鳍与胸鳍（半透明，盖在身体上）
    const nf = { finA: ap.finA ? [ap.finA[0] * 0.85, ap.finA[1]] : [0.7, 0.28], rnd };
    paintFin(ctx, pelv, col, L, { ...nf, c0: col.fin2, c1: col.fin2 });
    paintFin(ctx, pect, col, L, nf);
    drawEye(ctx, g, ap, col);
    drawBarbels(ctx, barb, css(col.barbel, 0.95));
    return { cv, ox, oy };
  }

  // 尾鳍：实时绘制，wag 为摆动角
  function drawTail(ctx, sp, g, wag, sil) {
    const ap = sp.ap, col = sp.colr, L = g.L, tl = tailOutline(g, ap);
    ctx.save();
    ctx.translate(g.xp, g.yc); ctx.rotate(wag);
    const p = new Path2D();
    tl.pts.forEach((q, i) => (i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1])));
    p.closePath();
    if (sil) { ctx.fillStyle = css(SIL); ctx.fill(p); ctx.restore(); return; }
    const a = ap.finA || [0.85, 0.35];
    const gr = ctx.createLinearGradient(0, 0, tl.T, 0);
    gr.addColorStop(0, css(col.fin, a[0])); gr.addColorStop(1, css(col.fin, a[1]));
    ctx.fillStyle = gr; ctx.fill(p);
    ctx.save(); ctx.clip(p);
    if (col.fin2 !== col.fin) { // 下叶偏红（鲤鱼等）
      const g2 = ctx.createLinearGradient(0, 0, 0, tl.S);
      g2.addColorStop(0, css(col.fin2, 0)); g2.addColorStop(1, css(col.fin2, 0.75));
      ctx.fillStyle = g2; ctx.fillRect(-tl.T * 0.2, 0, tl.T * 1.3, tl.S * 1.1);
    }
    // 尾鳍根部延续身体颜色，逐渐过渡到鳍膜
    const rg = ctx.createLinearGradient(0, -tl.hp, 0, tl.hp);
    for (let i = 0; i <= 6; i++) rg.addColorStop(i / 6, css(colAt(sp.stops, lerp(0.12, 0.88, i / 6))));
    ctx.fillStyle = rg;
    const xa = -tl.T * 0.15, xb = tl.T * 0.2, n = 10;
    for (let i = 0; i < n; i++) { ctx.globalAlpha = Math.pow(1 - i / n, 1.3); ctx.fillRect(xa + ((xb - xa) * i) / n, -tl.S * 1.2, (xb - xa) / n + 0.6, tl.S * 2.4); }
    ctx.globalAlpha = 1;
    if (ap.tail.spots) {
      const r = rng(seedOf(sp.id + 't')), s = ap.tail.spots, path = new Path2D();
      for (let i = 0; i < s.n; i++) {
        const q = tl.pts[(r() * tl.pts.length) | 0], t = 0.15 + r() * 0.75, x = q[0] * t, y = q[1] * t, rr = s.r * L * (0.7 + r() * 0.6);
        path.moveTo(x + rr, y); path.arc(x, y, rr, 0, 7);
      }
      ctx.fillStyle = 'rgba(24,22,16,0.7)'; ctx.fill(path);
    }
    // 鳍条：从尾柄呈扇形散开
    const rays = new Path2D(), nr = 18, P = tl.pts.length - 1;
    for (let i = 1; i < nr; i++) {
      const q = tl.pts[Math.round(1 + (i / nr) * (P - 2))];
      rays.moveTo(tl.T * 0.02, lerp(-tl.hp, tl.hp, i / nr) * 0.7); rays.lineTo(q[0] * 0.98, q[1] * 0.98);
    }
    ctx.strokeStyle = css(shade(col.fin, 0.5), 0.3); ctx.lineWidth = Math.max(0.6, L * 0.0022); ctx.stroke(rays);
    ctx.restore();
    // 只描尾鳍外缘，根部不描
    const edge = new Path2D(), m = tl.pts.length;
    for (let i = 2; i < m - 1; i++) (i === 2 ? edge.moveTo(tl.pts[i][0], tl.pts[i][1]) : edge.lineTo(tl.pts[i][0], tl.pts[i][1]));
    ctx.strokeStyle = css(shade(col.fin, 0.55), 0.4); ctx.lineWidth = Math.max(0.6, L * 0.003); ctx.stroke(edge);
    ctx.restore();
  }

  // ---------- 杂物 ----------
  function junkBox(kind, L) { // 杂物的外接框（相对中心）
    if (kind === 'boot') return [-0.5 * L, -0.48 * L, 0.42 * L, 0.38 * L];
    if (kind === 'can') return [-0.5 * L, -0.3 * L, 0.5 * L, 0.3 * L];
    return [-0.58 * L, -0.32 * L, 0.58 * L, 0.62 * L];
  }

  function drawBoot(ctx, L, sil) {
    const k = L, P = (x, y) => [x * k, y * k];
    const out = new Path2D();
    out.moveTo(...P(0.02, -0.4));
    out.quadraticCurveTo(...P(0.16, -0.44), ...P(0.3, -0.42));
    out.quadraticCurveTo(...P(0.31, -0.2), ...P(0.33, -0.1));
    out.quadraticCurveTo(...P(0.37, 0.1), ...P(0.36, 0.22));
    out.lineTo(...P(0.35, 0.3));
    out.lineTo(...P(-0.3, 0.31));
    out.quadraticCurveTo(...P(-0.47, 0.31), ...P(-0.47, 0.21));
    out.quadraticCurveTo(...P(-0.47, 0.12), ...P(-0.36, 0.09));
    out.quadraticCurveTo(...P(-0.18, 0.05), ...P(-0.07, -0.03));
    out.quadraticCurveTo(...P(0.0, -0.1), ...P(0.02, -0.4));
    out.closePath();
    if (sil) { ctx.fillStyle = css(SIL, 0.9); ctx.fill(out); return; }
    // 皮革
    const lg = ctx.createLinearGradient(-0.45 * k, -0.4 * k, 0.4 * k, 0.3 * k);
    lg.addColorStop(0, '#6b4a2e'); lg.addColorStop(0.45, '#4d3420'); lg.addColorStop(1, '#2e1f14');
    ctx.fillStyle = lg; ctx.fill(out);
    ctx.save(); ctx.clip(out);
    // 体积：左上受光、右下暗
    const vg = ctx.createLinearGradient(0.0, 0, 0.36 * k, 0);
    vg.addColorStop(0, 'rgba(255,220,170,0.12)'); vg.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = vg; ctx.fillRect(-0.5 * k, -0.5 * k, k, k);
    // 鞋底与鞋跟
    ctx.fillStyle = '#1d1712'; ctx.fillRect(-0.5 * k, 0.24 * k, k, 0.1 * k);
    ctx.fillStyle = '#2a221a'; ctx.fillRect(0.12 * k, 0.2 * k, 0.26 * k, 0.12 * k);
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = k * 0.008;
    for (let i = 0; i < 12; i++) { const x = (-0.42 + i * 0.065) * k; ctx.beginPath(); ctx.moveTo(x, 0.28 * k); ctx.lineTo(x, 0.32 * k); ctx.stroke(); }
    // 沿条缝线
    ctx.setLineDash([k * 0.012, k * 0.01]); ctx.strokeStyle = 'rgba(210,180,130,0.55)'; ctx.lineWidth = k * 0.005;
    ctx.beginPath(); ctx.moveTo(-0.44 * k, 0.215 * k); ctx.lineTo(0.34 * k, 0.215 * k); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-0.36 * k, 0.2 * k); ctx.quadraticCurveTo(-0.3 * k, 0.08 * k, -0.18 * k, 0.07 * k); ctx.stroke();
    ctx.setLineDash([]);
    // 包头接缝
    ctx.strokeStyle = 'rgba(20,12,6,0.6)'; ctx.lineWidth = k * 0.006;
    ctx.beginPath(); ctx.moveTo(-0.32 * k, 0.24 * k); ctx.quadraticCurveTo(-0.3 * k, 0.1 * k, -0.17 * k, 0.065 * k); ctx.stroke();
    // 脚踝处的折痕
    ctx.strokeStyle = 'rgba(15,9,5,0.55)'; ctx.lineWidth = k * 0.007;
    [[0.05, -0.02, 0.25, 0.0], [0.07, 0.04, 0.28, 0.05], [0.12, -0.1, 0.3, -0.09]].forEach((c) => {
      ctx.beginPath(); ctx.moveTo(c[0] * k, c[1] * k); ctx.quadraticCurveTo((c[0] + c[2]) * 0.5 * k, (c[1] - 0.03) * k, c[2] * k, c[3] * k); ctx.stroke();
    });
    // 鞋帮开口
    ctx.fillStyle = '#120b06'; ctx.beginPath(); ctx.ellipse(0.16 * k, -0.405 * k, 0.15 * k, 0.025 * k, -0.06, 0, 7); ctx.fill();
    // 泥污与磨损
    const r = rng(42);
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = i % 3 ? 'rgba(92,74,50,0.35)' : 'rgba(170,140,100,0.18)';
      ctx.beginPath(); ctx.ellipse((-0.4 + r() * 0.75) * k, (0.05 + r() * 0.2) * k, (0.02 + r() * 0.04) * k, (0.01 + r() * 0.02) * k, r() * 3, 0, 7); ctx.fill();
    }
    // 湿润反光
    ctx.strokeStyle = 'rgba(255,245,225,0.28)'; ctx.lineWidth = k * 0.012;
    ctx.beginPath(); ctx.moveTo(0.05 * k, -0.36 * k); ctx.quadraticCurveTo(0.03 * k, -0.2 * k, -0.05 * k, -0.06 * k); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-0.42 * k, 0.17 * k); ctx.quadraticCurveTo(-0.38 * k, 0.11 * k, -0.28 * k, 0.1 * k); ctx.stroke();
    ctx.restore();
    // 鞋带与鞋眼
    ctx.strokeStyle = '#c9b48a'; ctx.lineWidth = k * 0.009;
    const ey = [[-0.02, -0.32], [-0.03, -0.24], [-0.05, -0.16], [-0.09, -0.08], [-0.15, -0.02]];
    for (let i = 0; i < ey.length - 1; i++) {
      const a = ey[i], b = ey[i + 1];
      ctx.beginPath(); ctx.moveTo((a[0] + 0.04) * k, a[1] * k); ctx.lineTo((b[0] + 0.0) * k, (b[1] + 0.02) * k); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(a[0] * k, (a[1] + 0.02) * k); ctx.lineTo((b[0] + 0.04) * k, b[1] * k); ctx.stroke();
    }
    ctx.fillStyle = '#b8b0a0';
    ey.forEach((e) => { ctx.beginPath(); ctx.arc((e[0] + 0.02) * k, (e[1] + 0.01) * k, k * 0.008, 0, 7); ctx.fill(); });
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = k * 0.004; ctx.stroke(out);
    // 挂着的一缕水草
    ctx.strokeStyle = 'rgba(70,104,48,0.9)'; ctx.lineWidth = k * 0.008;
    ctx.beginPath(); ctx.moveTo(0.27 * k, -0.42 * k); ctx.bezierCurveTo(0.34 * k, -0.3 * k, 0.4 * k, -0.25 * k, 0.37 * k, -0.08 * k); ctx.stroke();
    ctx.lineWidth = k * 0.005;
    ctx.beginPath(); ctx.moveTo(0.25 * k, -0.42 * k); ctx.bezierCurveTo(0.3 * k, -0.34 * k, 0.33 * k, -0.3 * k, 0.32 * k, -0.2 * k); ctx.stroke();
  }

  function drawCan(ctx, L, sil) {
    const k = L;
    ctx.save(); ctx.rotate(-0.28);
    const len = 0.78 * k, rad = 0.17 * k, x0 = -len / 2, x1 = len / 2;
    const out = new Path2D(); // 上侧被踩出一个凹坑，下侧略微鼓出
    out.moveTo(x0, -rad);
    out.lineTo(x0 + len * 0.34, -rad * 0.99);
    out.quadraticCurveTo(x0 + len * 0.42, -rad * 0.97, x0 + len * 0.46, -rad * 0.6);
    out.lineTo(x0 + len * 0.5, -rad * 0.5);
    out.quadraticCurveTo(x0 + len * 0.56, -rad * 0.62, x0 + len * 0.62, -rad * 0.96);
    out.lineTo(x1, -rad);
    out.lineTo(x1, rad);
    out.quadraticCurveTo(x0 + len * 0.5, rad * 1.12, x0 + len * 0.3, rad * 1.02);
    out.lineTo(x0, rad);
    out.closePath();
    if (sil) { ctx.fillStyle = css(SIL, 0.9); ctx.fill(out); ctx.beginPath(); ctx.ellipse(x0, 0, rad * 0.35, rad, 0, 0, 7); ctx.fill(); ctx.restore(); return; }
    // 金属圆柱
    const mg = ctx.createLinearGradient(0, -rad, 0, rad);
    [[0, '#5a5f66'], [0.18, '#d8dde2'], [0.3, '#f6f8fa'], [0.5, '#9aa1a9'], [0.78, '#c3c8ce'], [1, '#41454b']].forEach((s) => mg.addColorStop(s[0], s[1]));
    ctx.fillStyle = mg; ctx.fill(out);
    ctx.save(); ctx.clip(out);
    // 褪色的印刷：红色宽带 + 白色波浪
    ctx.fillStyle = 'rgba(176,36,40,0.62)'; ctx.fillRect(x0 + len * 0.08, -rad, len * 0.8, rad * 2);
    ctx.strokeStyle = 'rgba(245,240,230,0.55)'; ctx.lineWidth = rad * 0.22;
    ctx.beginPath(); for (let i = 0; i <= 20; i++) { const x = x0 + len * (0.08 + 0.8 * i / 20), y = Math.sin(i * 0.9) * rad * 0.25 + rad * 0.15; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke();
    // 重新压上圆柱明暗
    const sg = ctx.createLinearGradient(0, -rad, 0, rad);
    sg.addColorStop(0, 'rgba(0,0,0,0.35)'); sg.addColorStop(0.25, 'rgba(255,255,255,0.35)'); sg.addColorStop(0.35, 'rgba(255,255,255,0.05)'); sg.addColorStop(0.7, 'rgba(0,0,0,0.05)'); sg.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = sg; ctx.fillRect(x0, -rad, len, rad * 2);
    // 凹坑：中心暗、边缘亮，向四周放射几道折痕
    const dx = x0 + len * 0.5, dy = -rad * 0.35;
    const dg = ctx.createRadialGradient(dx, dy, 0, dx, dy, rad * 0.9);
    dg.addColorStop(0, 'rgba(20,20,26,0.55)'); dg.addColorStop(0.55, 'rgba(20,20,26,0.18)'); dg.addColorStop(0.8, 'rgba(255,255,255,0.22)'); dg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = dg; ctx.beginPath(); ctx.ellipse(dx, dy, rad * 0.75, rad * 0.9, 0, 0, 7); ctx.fill();
    [[-0.9, 0.75], [-0.35, 0.95], [0.5, 0.9], [1.1, 0.7], [2.3, 0.6]].forEach(([a, l], i) => {
      const ex = dx + Math.cos(a) * rad * l, ey = dy + Math.sin(a) * rad * l * 1.1 + rad * 0.5;
      ctx.strokeStyle = 'rgba(25,25,30,0.45)'; ctx.lineWidth = k * 0.004;
      ctx.beginPath(); ctx.moveTo(dx, dy); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = k * 0.003;
      ctx.beginPath(); ctx.moveTo(dx + k * 0.004, dy); ctx.lineTo(ex + k * 0.004 * (i % 2 ? 1 : -1), ey); ctx.stroke();
    });
    // 锈斑与藻痕
    const r = rng(9);
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(120,80,40,0.4)' : 'rgba(70,96,50,0.35)';
      ctx.beginPath(); ctx.ellipse(x0 + len * r(), (r() - 0.5) * rad * 1.8, k * (0.006 + r() * 0.012), k * (0.004 + r() * 0.008), r() * 3, 0, 7); ctx.fill();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = k * 0.004; ctx.stroke(out);
    // 罐底（右端）与罐顶（左端，带拉环）
    ctx.fillStyle = '#8b9096'; ctx.beginPath(); ctx.ellipse(x1, 0, rad * 0.3, rad, 0, -PI / 2, PI / 2); ctx.fill();
    const tg = ctx.createLinearGradient(x0 - rad * 0.35, 0, x0 + rad * 0.35, 0);
    tg.addColorStop(0, '#e8ebee'); tg.addColorStop(1, '#8c9197');
    ctx.fillStyle = tg; ctx.beginPath(); ctx.ellipse(x0, 0, rad * 0.35, rad, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(60,62,66,0.8)'; ctx.lineWidth = k * 0.006; ctx.stroke();
    ctx.fillStyle = 'rgba(40,42,46,0.85)'; ctx.beginPath(); ctx.ellipse(x0 - rad * 0.05, -rad * 0.35, rad * 0.1, rad * 0.25, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#c5c9ce'; ctx.lineWidth = k * 0.008; ctx.beginPath(); ctx.ellipse(x0 - rad * 0.04, rad * 0.25, rad * 0.11, rad * 0.3, 0, 0, 7); ctx.stroke();
    ctx.restore();
  }

  function drawWeed(ctx, L, sil) {
    const k = L, r = rng(1234);
    const strands = [];
    // 湿水草被提出水面：几股成束下垂，每股由十来根细茎组成
    for (let b = 0; b < 7; b++) {
      const ba = PI / 2 + (b - 3) * 0.42 + (r() - 0.5) * 0.25, bl = (0.3 + r() * 0.22) * k, bx = (r() - 0.5) * 0.16 * k;
      for (let i = 0; i < 11; i++) {
        const a = ba + (r() - 0.5) * 0.35, len = bl * (0.65 + r() * 0.45), w = (0.003 + r() * 0.006) * k;
        const p0 = [bx + (r() - 0.5) * 0.08 * k, (r() - 0.5) * 0.08 * k];
        const p3 = [p0[0] + Math.cos(a) * len * 0.8, p0[1] + Math.sin(a) * len * 0.55 + len * 0.42];
        const c1 = [p0[0] + Math.cos(a) * len * 0.5 + (r() - 0.5) * 0.06 * k, p0[1] - 0.02 * k + (r() - 0.5) * 0.05 * k];
        const c2 = [lerp(p0[0], p3[0], 0.8) + (r() - 0.5) * 0.08 * k, lerp(p0[1], p3[1], 0.55)];
        strands.push({ p0, c1, c2, p3, w, c: FG.mix([34, 60, 26], [112, 124, 48], r()), lf: r() < 0.4 });
      }
    }
    // 中心缠绕的短茎
    const knot = [];
    for (let i = 0; i < 40; i++) {
      const a = r() * 6.28, rr = (0.03 + r() * 0.1) * k, x = Math.cos(a) * rr * 1.3, y = Math.sin(a) * rr * 0.8;
      knot.push([x, y, x + (r() - 0.5) * 0.12 * k, y + (r() - 0.5) * 0.1 * k, x + (r() - 0.5) * 0.14 * k, y + (r() - 0.5) * 0.08 * k, (0.004 + r() * 0.005) * k, FG.mix([30, 50, 22], [90, 104, 40], r())]);
    }
    if (sil) {
      ctx.strokeStyle = css(SIL);
      strands.forEach((s) => { ctx.lineWidth = s.w * 1.5; ctx.beginPath(); ctx.moveTo(...s.p0); ctx.bezierCurveTo(...s.c1, ...s.c2, ...s.p3); ctx.stroke(); });
      ctx.fillStyle = css(SIL); ctx.beginPath(); ctx.ellipse(0, 0, 0.17 * k, 0.1 * k, 0, 0, 7); ctx.fill();
      return;
    }
    ctx.lineCap = 'round';
    strands.forEach((s, i) => {
      ctx.strokeStyle = css(shade(s.c, 0.7 + 0.5 * (i % 3) / 3)); ctx.lineWidth = s.w;
      ctx.beginPath(); ctx.moveTo(...s.p0); ctx.bezierCurveTo(...s.c1, ...s.c2, ...s.p3); ctx.stroke();
      if (s.lf) { // 细小的叶片
        ctx.fillStyle = css(lighten(s.c, 0.1), 0.85);
        for (let j = 1; j < 5; j++) {
          const t = j / 5, m = 1 - t;
          const x = m * m * m * s.p0[0] + 3 * m * m * t * s.c1[0] + 3 * m * t * t * s.c2[0] + t * t * t * s.p3[0];
          const y = m * m * m * s.p0[1] + 3 * m * m * t * s.c1[1] + 3 * m * t * t * s.c2[1] + t * t * t * s.p3[1];
          ctx.beginPath(); ctx.ellipse(x, y, k * 0.016, k * 0.005, PI / 2 + (r() - 0.5) * 1.2, 0, 7); ctx.fill();
        }
      }
    });
    // 中心缠成一团：深色底 + 短茎
    const kn = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.17 * k);
    kn.addColorStop(0, 'rgba(28,42,20,0.95)'); kn.addColorStop(0.7, 'rgba(36,54,24,0.7)'); kn.addColorStop(1, 'rgba(50,70,30,0)');
    ctx.fillStyle = kn; ctx.beginPath(); ctx.ellipse(0, 0, 0.19 * k, 0.11 * k, 0, 0, 7); ctx.fill();
    knot.forEach((q) => { ctx.strokeStyle = css(q[7]); ctx.lineWidth = q[6]; ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.quadraticCurveTo(q[2], q[3], q[4], q[5]); ctx.stroke(); });
    // 茎梢挂着的水滴
    strands.forEach((s, i) => {
      if (i % 6) return;
      const x = s.p3[0], y = s.p3[1] + k * 0.008, rr = k * (0.005 + (i % 4) * 0.0015);
      ctx.fillStyle = 'rgba(200,225,235,0.45)'; ctx.beginPath(); ctx.ellipse(x, y, rr, rr * 1.25, 0, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.arc(x - rr * 0.35, y - rr * 0.4, rr * 0.3, 0, 7); ctx.fill();
    });
    // 小螺
    const sx = 0.13 * k, sy = 0.05 * k, sr = 0.05 * k;
    const sg = ctx.createRadialGradient(sx - sr * 0.3, sy - sr * 0.3, 0, sx, sy, sr);
    sg.addColorStop(0, '#d9c6a0'); sg.addColorStop(0.6, '#8a6a44'); sg.addColorStop(1, '#4a3420');
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx, sy, sr, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(50,34,20,0.8)'; ctx.lineWidth = k * 0.004; ctx.beginPath();
    for (let a = 0; a < 4.2 * PI; a += 0.2) { const rr = sr * (1 - a / (4.6 * PI)); const x = sx + Math.cos(a) * rr, y = sy + Math.sin(a) * rr; a ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.arc(sx - sr * 0.4, sy - sr * 0.4, sr * 0.15, 0, 7); ctx.fill();
  }

  function buildJunk(sp, L, sil) {
    const [x0, y0, x1, y1] = junkBox(sp.junk, L), pad = 4;
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(x1 - x0 + pad * 2); cv.height = Math.ceil(y1 - y0 + pad * 2);
    const ctx = cv.getContext('2d'), ox = pad - x0, oy = pad - y0;
    ctx.translate(ox, oy); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (sp.junk === 'boot') drawBoot(ctx, L, sil); else if (sp.junk === 'can') drawCan(ctx, L, sil); else drawWeed(ctx, L, sil);
    return { cv, ox, oy };
  }

  // ---------- 贴图缓存 ----------
  // 按 (鱼种, 剪影, 尺寸档) 缓存；尺寸档约 6% 一级。
  // 尺寸连续变化时（比如鱼被拉近），一帧内最多新建一张，其余帧先借用相近档位的贴图缩放顶上
  const cache = new Map();
  let lastBuild = -1;
  function sprite(sp, Lpx, sil) {
    const Lq = Math.pow(2, Math.round(Math.log2(Math.max(8, Lpx)) * 12) / 12);
    const pre = sp.id + (sil ? '#' : '@'), key = pre + Lq.toFixed(2);
    let s = cache.get(key);
    if (s) { cache.delete(key); cache.set(key, s); return s; }
    const now = performance.now();
    if (now - lastBuild < 14) {
      let best = null;
      for (const [k, v] of cache) if (k.startsWith(pre) && v.Lq > Lpx * 0.7 && v.Lq < Lpx * 1.6 && (!best || Math.abs(Math.log(v.Lq / Lpx)) < Math.abs(Math.log(best.Lq / Lpx)))) best = v;
      if (best) return best;
    }
    lastBuild = now;
    s = sp.junk ? buildJunk(sp, Lq, sil) : buildFish(sp, Lq, sil);
    s.Lq = Lq;
    cache.set(key, s);
    if (cache.size > 64) cache.delete(cache.keys().next().value);
    return s;
  }
  function scaleOf(ctx) {
    const m = ctx.getTransform ? ctx.getTransform() : null;
    return m ? Math.max(0.25, Math.hypot(m.a, m.b)) : 1;
  }

  // 绘制一条头朝左的鱼，中心 (cx, cy)，全长 L（含尾鳍）；t 驱动尾巴摆动；sil 为剪影
  function draw(ctx, sp, cx, cy, L, t, sil) {
    t = t || 0;
    const sc = scaleOf(ctx), s = sprite(sp, L * sc, sil), k = L / s.Lq;
    ctx.save();
    ctx.translate(cx, cy);
    if (!sp.junk) {
      const g = geom(sp.ap, L), wag = t ? Math.sin(t * 6) * 0.16 + Math.sin(t * 2.3) * 0.05 : 0;
      drawTail(ctx, sp, g, wag, sil);
    }
    ctx.drawImage(s.cv, -s.ox * k, -s.oy * k, s.cv.width * k, s.cv.height * k);
    ctx.restore();
  }

  // 根据当前环境、水域钓点、装备鱼饵与抛竿距离选鱼
  function pick(dist) {
    const e = FG.env, per = e.periodId(), wea = e.weather, sea = e.season.id, bt = FG.boat;
    const bait = FG.shop && FG.shop.activeBait ? FG.shop.activeBait() : null;
    return weighted(SPECIES, (s) => {
      let w = s.base;
      if (s.per && s.per[per] !== undefined) w *= s.per[per];
      if (s.wea && s.wea[wea] !== undefined) w *= s.wea[wea];
      if (s.sea && s.sea[sea] !== undefined) w *= s.sea[sea];
      if (bt && bt.spotBonus) w *= bt.spotBonus(s.id);
      if (s.rar >= 2) w *= 0.45 + dist / 18; // 稀有鱼更喜欢远离岸边
      if (s.rar < 0) w *= (bt && bt.onBoard ? 0.35 : 1) * (1.6 - dist / 22); // 湖心深水杂物明显更少
      if (bait) {
        if (bait.speciesBonus && bait.speciesBonus[s.id]) w *= bait.speciesBonus[s.id];
        if (s.rar >= 2 && bait.rarMult) w *= bait.rarMult;
        if (s.rar >= 3 && bait.epicMult) w *= bait.epicMult;
        if (s.rar < 0 && bait.junkMult != null) w *= bait.junkMult;
      }
      return w;
    }) || SPECIES[0];
  }

  // 生成一条具体的鱼
  function roll(sp) {
    const sb = (FG.boat && FG.boat.sizeBonus) ? FG.boat.sizeBonus() : 0;
    const bait = FG.shop && FG.shop.activeBait ? FG.shop.activeBait() : null;
    const bb = bait && bait.sizeBonus ? bait.sizeBonus : 0;
    const k = Math.pow(Math.random(), Math.max(0.85, 1.8 - (sb + bb) * 2.0)); // 远水深域与精选鱼饵大个体比例更高
    const weight = lerp(sp.w[0], sp.w[1], k);
    const len = sp.junk ? 0 : (sp.lk || 38) * Math.cbrt(weight);
    const value = sp.junk ? 1 : Math.round(weight * (6 + sp.rar * sp.rar * 14) + sp.rar * 25 + 3);
    return { sp, weight, len, value, k, str: clamp(sp.str * (0.75 + 0.5 * k), 0.02, 1) };
  }

  FG.fish = {
    SPECIES, RAR, JUNK, TIERS, tierOf, pick, roll, draw, bounds, geom, parts, tailOutline, // geom/parts/tailOutline 给 3D 鱼（js3d/fish3.js）建体形和鳍用
    rarOf: (sp) => (sp.rar < 0 ? JUNK : RAR[sp.rar]),
    byId: (id) => SPECIES.find((s) => s.id === id),
  };
})();
