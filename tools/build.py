#!/usr/bin/env python3
"""组装可发布的静态站点。

    python3 tools/build.py                # 生成 _site/（site/ + data/），GitHub Pages 发布的就是它
    python3 tools/build.py --standalone   # 另外生成 _site/kepan-standalone.html：单文件，含全部数据，可离线打开/发给同学
    python3 tools/build.py --serve        # 生成后在 http://localhost:8000 预览

单文件版需要 node（npx esbuild）把 ES 模块打包为一个脚本。
"""
import re
import argparse, base64, json, os, shutil, subprocess, sys, http.server, functools

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.join(ROOT, '_site')
# 原件与内部核对用的文件，不发布
PRIVATE = ('sources', 'report.md', 'qa-ids.json', 'qa-links.json', 'qa-links-review.md', 'figure-notes.json')


def build():
    if os.path.exists(OUT):
        shutil.rmtree(OUT)
    shutil.copytree(os.path.join(ROOT, 'site'), OUT)
    shutil.copytree(os.path.join(ROOT, 'data'), os.path.join(OUT, 'data'),
                    ignore=shutil.ignore_patterns(*PRIVATE))
    open(os.path.join(OUT, '.nojekyll'), 'w').close()
    print('已生成 _site/')


def collect_data():
    data = {}
    base = os.path.join(ROOT, 'data')
    for dp, dn, fn in os.walk(base):
        dn[:] = [d for d in dn if d != 'sources']
        for f in fn:
            if f.endswith(('.png', '.jpg', '.jpeg', '.gif')) and os.path.basename(dp) == 'media':
                p = os.path.join(dp, f)
                with open(p, 'rb') as fh:
                    mime = 'image/' + ('jpeg' if f.endswith(('.jpg', '.jpeg')) else f.rsplit('.', 1)[1])
                    data[os.path.relpath(p, base).replace(os.sep, '/')] = f'data:{mime};base64,' + base64.b64encode(fh.read()).decode()
            elif f.endswith('.json') and f not in PRIVATE:
                p = os.path.join(dp, f)
                rel = os.path.relpath(p, base).replace(os.sep, '/')
                with open(p, encoding='utf-8') as fh:
                    data[rel] = json.load(fh)
    return data


def standalone():
    site = os.path.join(ROOT, 'site')
    bundle = subprocess.run([shutil.which('npx') or 'npx', '--yes', 'esbuild@0.24.0', os.path.join(site, 'js/main.js'),
                             '--bundle', '--format=iife', '--minify'],
                            capture_output=True, text=True, encoding='utf-8', check=True).stdout
    html = open(os.path.join(site, 'index.html'), encoding='utf-8').read()
    css = open(os.path.join(site, 'css/app.css'), encoding='utf-8').read()
    d3 = open(os.path.join(site, 'vendor/d3.v7.min.js'), encoding='utf-8').read()
    occ = open(os.path.join(site, 'vendor/opencc-full.js'), encoding='utf-8').read()
    data = json.dumps(collect_data(), ensure_ascii=False).replace('</', '<\\/')
    safe = lambda s: s.replace('</script', '<\\/script')
    # 图标：favicon.svg 内嵌为 data URI；单文件版用不到的 png / manifest 链接去掉
    from urllib.parse import quote
    fav = 'data:image/svg+xml,' + quote(open(os.path.join(site, 'assets/brand/favicon.svg'), encoding='utf-8').read(), safe=" =:/'")
    html = html.replace('assets/brand/favicon.svg', fav)
    seal = 'data:image/svg+xml,' + quote(open(os.path.join(site, 'assets/brand/logo-seal.svg'), encoding='utf-8').read(), safe=" =:/'")
    html = html.replace('assets/brand/logo-seal.svg', seal)
    html = re.sub(r'\n<link rel="(icon" href="assets[^"]*png|apple-touch-icon|manifest)[^>]*>', '', html)
    html = html.replace('<link rel="stylesheet" href="css/app.css">', f'<style>{css}</style>')
    html = html.replace('<script src="vendor/d3.v7.min.js"></script>', f'<script>{safe(d3)}</script>')
    html = html.replace('<script src="vendor/opencc-full.js"></script>', f'<script>{safe(occ)}</script>')
    html = html.replace('<script type="module" src="js/main.js"></script>',
                        f'<script>window.__KEPAN_DATA__={data};</script><script>{safe(bundle)}</script>')
    out = os.path.join(OUT, 'kepan-standalone.html')
    with open(out, 'w', encoding='utf-8') as f:
        f.write(html)
    print(f'已生成 {os.path.relpath(out, ROOT)}（{len(html) // 1024} KB）')


if __name__ == '__main__':
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')  # Windows 控制台默认编码无法输出中文
    ap = argparse.ArgumentParser()
    ap.add_argument('--standalone', action='store_true')
    ap.add_argument('--serve', action='store_true')
    a = ap.parse_args()
    build()
    if a.standalone:
        standalone()
    if a.serve:
        h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=OUT)
        import socket
        try:  # 找出局域网地址（不发包，只为选出本机对外的网卡）
            sk = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); sk.connect(('10.255.255.255', 1)); lan = sk.getsockname()[0]; sk.close()
        except OSError:
            lan = None
        print('预览：http://localhost:8000' + (f'  局域网：http://{lan}:8000' if lan else '') + '  （Ctrl+C 结束）')
        http.server.ThreadingHTTPServer(('', 8000), h).serve_forever()
