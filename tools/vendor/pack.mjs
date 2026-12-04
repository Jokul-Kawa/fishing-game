// 模型打包：glb/gltf → 优化（贴图缩到 maxTex 转 webp、可选减面、meshopt 压缩）→ assets/<name>.js（base64，file:// 下可用）
// node pack.mjs <输入.gltf|.glb> <名字> [maxTex=1024|keep] [simplifyRatio=1] [err=0.002] [meshopt=high|medium|noquant|none]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, textureCompress, meshopt, reorder } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs'; import path from 'node:path';
const [inp, name, maxTex = '1024', ratio = '1', err = '0.002', mo = 'high'] = process.argv.slice(2);
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inp);
const ops = [dedup(), weld()];
if (+ratio < 1) { await MeshoptSimplifier.ready; ops.push(simplify({ simplifier: MeshoptSimplifier, ratio: +ratio, error: +err })); }
if (maxTex !== 'keep' && +maxTex > 0) ops.push(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [+maxTex, +maxTex], quality: 88 }));
ops.push(prune({ keepLeaves: true }));
if (mo === 'noquant') {
  ops.push(reorder({ encoder: MeshoptEncoder, target: 'size' }));
} else if (mo !== 'none') {
  ops.push(meshopt({ encoder: MeshoptEncoder, level: mo === 'medium' ? 'medium' : 'high' }));
}
await doc.transform(...ops);
if (mo === 'noquant') {
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
}
const glb = await io.writeBinary(doc);
const out = path.resolve('../../assets', name + '.js'); fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `(window.FGA=window.FGA||{})[${JSON.stringify(name)}]="${Buffer.from(glb).toString('base64')}";\n`);
console.log(name, (glb.byteLength / 1e6).toFixed(2) + ' MB', '->', out);
