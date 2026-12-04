# 下载 Poly Haven（CC0）模型的 glTF + 贴图：python ph_get.py 输出目录 分辨率 id1 id2 ...
import json, os, subprocess, sys
out, res, ids = sys.argv[1], sys.argv[2], sys.argv[3:]
def get(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 0: return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    subprocess.run(['curl', '--noproxy', '*', '-sSL', '--retry', '5', '--retry-all-errors', '-A', 'fg-asset-fetch', '-o', path + '.part', url], check=True)
    os.replace(path + '.part', path)
for i in ids:
    d = json.loads(subprocess.run(['curl', '--noproxy', '*', '-sSL', '--retry', '8', '--retry-all-errors', '-A', 'fg-asset-fetch', 'https://api.polyhaven.com/files/' + i], capture_output=True, check=True).stdout)
    g = d['gltf'][res]['gltf']; base = os.path.join(out, i)
    get(g['url'], os.path.join(base, os.path.basename(g['url'])))
    for rel, v in g.get('include', {}).items(): get(v['url'], os.path.join(base, rel))
    print('done', i, flush=True)
