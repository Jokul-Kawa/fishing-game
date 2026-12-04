// 一键发布到 Cloudflare Pages（与人生沙盘一致：锁定 wrangler@4.40.0 经典 Pages，国内直连 *.pages.dev，无需本地常驻后台）
// 用法：node tools/deploy.mjs [项目名=jingshui-chuidiao]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync } from 'node:child_process';

const PROJECT = process.argv[2] || 'jingshui-chuidiao';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const STAGE = fs.mkdtempSync(path.join(os.tmpdir(), 'fg-pages-'));

const INCLUDE = ['index.html', 'manifest.json', 'CREDITS.md', 'css', 'js', 'js3d', 'assets'];
const HEADERS = `/assets/*
  Cache-Control: public, max-age=2592000

/js/vendor/*
  Cache-Control: public, max-age=2592000

/*
  Cache-Control: public, max-age=300
`;

function copyEntry(src, dst) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const name of fs.readdirSync(src)) copyEntry(path.join(src, name), path.join(dst, name));
  } else {
    fs.copyFileSync(src, dst);
  }
}

try {
  let fileCount = 0, totalBytes = 0;
  for (const item of INCLUDE) {
    const src = path.join(ROOT, item);
    if (!fs.existsSync(src)) continue;
    copyEntry(src, path.join(STAGE, item));
  }
  fs.writeFileSync(path.join(STAGE, '_headers'), HEADERS, 'utf8');
  const walk = (d) => {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f), s = fs.statSync(p);
      if (s.isDirectory()) walk(p); else { fileCount++; totalBytes += s.size; }
    }
  };
  walk(STAGE);
  console.log(`[deploy] 已打包 ${fileCount} 个纯静态运行文件（${(totalBytes / 1048576).toFixed(2)} MB）→ 准备发布到 ${PROJECT}.pages.dev`);

  try {
    execSync(`npx -y wrangler@4.40.0 pages project create ${PROJECT} --production-branch main`, { stdio: 'inherit', cwd: ROOT });
  } catch {
    // 项目已存在时忽略错误，直接部署
  }
  execSync(`npx -y wrangler@4.40.0 pages deploy "${STAGE}" --project-name ${PROJECT} --branch main --commit-dirty=true`, { stdio: 'inherit', cwd: ROOT });
  console.log(`\n[deploy] 发布完成！永久访问链接：https://${PROJECT}.pages.dev/`);
} finally {
  try { fs.rmSync(STAGE, { recursive: true, force: true }); } catch {}
}
