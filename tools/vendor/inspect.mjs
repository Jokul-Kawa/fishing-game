import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(process.argv[2]); const r = doc.getRoot();
for (const m of r.listMeshes()) for (const p of m.listPrimitives()) console.log('mesh', m.getName(), 'verts', p.getAttribute('POSITION').getCount(), 'idx', p.getIndices()?.getCount(), 'attrs', p.listSemantics().join(','), 'mat', p.getMaterial()?.getName());
for (const s of r.listSkins()) console.log('skin joints', s.listJoints().map(j => j.getName()).join(' '));
for (const t of r.listTextures()) console.log('tex', t.getName(), t.getURI(), t.getMimeType(), t.getSize());
for (const n of r.listNodes()) if (!n.getMesh() && n.listChildren().length===0) {}
const b = (n)=>{}; 
for (const sc of r.listScenes()) { const walk=(n,d)=>{ if(d<3) console.log(' '.repeat(d)+'node',n.getName(), n.getTranslation().map(v=>v.toFixed(3)).join(','), n.getScale().map(v=>v.toFixed(3)).join(',')); n.listChildren().forEach(c=>walk(c,d+1)); }; sc.listChildren().forEach(n=>walk(n,0)); }
