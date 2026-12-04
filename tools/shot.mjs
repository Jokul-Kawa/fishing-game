// 无头 Chrome 截图 / 逐帧工具（无依赖，Node 18+ 自带 WebSocket）
// 用法：node tools/shot.mjs plan.json   输出目录由 plan.out 指定
// plan = { w, h, dpr, out, url: "index.html?...", stepped: true, seed: 整数（固定 Math.random，结果可复现）,
//          steps: [ {eval:"js"}, {step:帧数}, {wait:毫秒}, {shot:"名字"}, {seq:{n,every,name}} ] }
// stepped=true 时接管 requestAnimationFrame / performance.now，每 step 精确推进 1/60 秒，结果可复现。
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const plan = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const out = path.resolve(plan.out || 'shots'); fs.mkdirSync(out, { recursive: true });
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'fgshot-'));
const port = 9300 + Math.floor(Math.random() * 500);
const ch = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`,
  '--no-first-run', '--autoplay-policy=no-user-gesture-required', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11',
  `--window-size=${plan.w || 1280},${plan.h || 720}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ver; for (let i = 0; i < 50; i++) { try { ver = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (ver.length) break; } catch { } await sleep(200); }
const ws = new WebSocket(ver.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pend = new Map(); const logs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.type + ': ' + m.params.args.map(a => a.value ?? a.description).join(' '));
  if (m.method === 'Runtime.exceptionThrown') logs.push('EXC: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(expr.slice(0, 80) + ' => ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: plan.w || 1280, height: plan.h || 720, deviceScaleFactor: plan.dpr || 1, mobile: false });
if (plan.stepped !== false) await send('Page.addScriptToEvaluateOnNewDocument', { source: `(function(){
  let T = 1000, q = []; const rn = performance.now.bind(performance);
  performance.now = () => T; window.requestAnimationFrame = cb => { q.push(cb); return q.length; };
  window.__step = (n, dt) => { dt = dt || 1000/60; for (let i = 0; i < n; i++) { if (window.__frozen) { n = Math.min(n, 1); dt = 1e-6; } T += dt; const c = q; q = []; for (const f of c) f(T); } return T; };
  try { localStorage.clear(); } catch(e) {}
  ${plan.seed ? `{ let s = ${plan.seed} >>> 0; Math.random = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }` : ''}
})();` });
const url = 'file:///' + path.join(root, plan.url || 'index.html').split(path.sep).join('/').replace(/\?.*$/, '') + (plan.url?.includes('?') ? plan.url.slice(plan.url.indexOf('?')) : '');
await send('Page.navigate', { url }); await sleep(plan.load || 2500);
const shot = async name => { const r = await send('Page.captureScreenshot', { format: name.endsWith('.png') ? 'png' : 'jpeg', quality: 88 });
  const f = path.join(out, /\.(png|jpg)$/.test(name) ? name : name + '.jpg'); fs.writeFileSync(f, Buffer.from(r.result.data, 'base64')); console.log('shot', f); };
for (const s of plan.steps || []) {
  if (s.eval) { const v = await ev(s.eval); if (v !== undefined) console.log('eval>', typeof v === 'string' ? v : JSON.stringify(v)); }
  if (s.step) await ev(`__step(${s.step}, ${s.dt || 'undefined'})`);
  if (s.wait) await sleep(s.wait);
  if (s.shot) await shot(s.shot);
  if (s.seq) for (let i = 0; i < s.seq.n; i++) { if (s.seq.pre) await ev(s.seq.pre); await ev(`__step(${s.seq.every || 1})`); await shot(`${s.seq.name}_${String(i).padStart(2, '0')}`); }
}
if (logs.length) console.log('--- console ---\n' + logs.slice(0, 30).join('\n'));
ws.close(); ch.kill(); await sleep(300); try { fs.rmSync(prof, { recursive: true, force: true }); } catch { }
process.exit(0);
