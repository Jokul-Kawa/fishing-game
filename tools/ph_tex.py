# 下载 Poly Haven（CC0）贴图：python ph_tex.py 输出目录 分辨率 id1 id2 ...（漫反射 + GL 法线 + 粗糙度）
import json, os, subprocess, sys
out, res, ids = sys.argv[1], sys.argv[2], sys.argv[3:]
def curl(args): return subprocess.run(['curl', '--noproxy', '*', '-sSL', '--retry', '8', '--retry-all-errors', '-A', 'fg-asset-fetch'] + args, check=True, capture_output=True).stdout
for i in ids:
    d = json.loads(curl(['https://api.polyhaven.com/files/' + i]))
    for key, short in (('Diffuse', 'diff'), ('nor_gl', 'nor'), ('Rough', 'rough')):
        if key not in d: continue
        f = d[key][res]; f = f.get('jpg') or f.get('png')
        p = os.path.join(out, i, short + '.jpg')
        if os.path.exists(p): continue
        os.makedirs(os.path.dirname(p), exist_ok=True); curl(['-o', p, f['url']])
    print('done', i, flush=True)
