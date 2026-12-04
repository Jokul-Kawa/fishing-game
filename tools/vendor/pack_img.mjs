// 图片打包：任意图片 → 缩放 → webp data URL → assets/<名字>.js
// node pack_img.mjs <输入> <名字> [最大边=1024] [quality=86] [lossless=0]
import sharp from 'sharp'; import fs from 'node:fs'; import path from 'node:path';
const [inp, name, max = '1024', q = '86', ll = '0'] = process.argv.slice(2);
const buf = await sharp(inp).resize({ width: +max, height: +max, fit: 'inside', withoutEnlargement: true })
  .webp({ quality: +q, lossless: ll === '1', alphaQuality: 100, effort: 5 }).toBuffer();
const out = path.resolve('../../assets', name + '.js');
fs.writeFileSync(out, `(window.FGA=window.FGA||{})[${JSON.stringify(name)}]="data:image/webp;base64,${buf.toString('base64')}";\n`);
console.log(name, (buf.length / 1e6).toFixed(2) + ' MB');
