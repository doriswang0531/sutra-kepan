#!/usr/bin/env python3
"""把 XMind (.xmind, XMind 2020+ 的 content.json 格式) 转成本平台的科判 JSON。

用法:
  python3 tools/xmind2json.py 来源.xmind 输出.json --id shurangama-wuzhou \
      --work shurangama --title "楞嚴經五周科判" --author "某法师" [--sheet 0]

转换规则:
  - 标题 "A1 · 圓理" / "E1. 七處徵心" / "1. 心在身內" / "a. 佛答…" → label + title
  - 标题中的 "｜" 之后的部分 → subtitle（如 "第一卷至第三卷｜信"）
  - XMind 备注 (notes) → note
  - XMind 概要 (summary, 括号) → 父节点的 groups: [{from, to, title, color}]
  - 节点 id 取 XMind topic id 的前 8 位，保证重新导入时 id 稳定（导览路线依赖 id）
"""
import argparse, json, re, sys, zipfile

LABEL_RE = re.compile(r'^\s*([A-Za-z]?\d+|[a-zA-Z])\s*[.．·・、]\s*(.*)$', re.S)


def split_title(raw):
    raw = (raw or '').strip()
    label = None
    m = LABEL_RE.match(raw)
    if m:
        label, raw = m.group(1), m.group(2).strip()
    first, _, rest = raw.partition('\n')
    parts = first.split('｜')
    title = parts[0].strip()
    subtitle = '｜'.join(p.strip() for p in parts[1:]) or None
    extra = rest.strip() or None  # 标题里换行后的附加文字，并入 note
    return label, title, subtitle, extra


def note_text(topic):
    n = topic.get('notes') or {}
    txt = (n.get('plain') or {}).get('content') or ''
    return txt.strip() or None


def parse_range(r):
    m = re.match(r'\((\d+),(\d+)\)', r or '')
    return (int(m.group(1)), int(m.group(2))) if m else None


def convert(topic, used):
    label, title, subtitle, extra = split_title(topic.get('title'))
    nid = (topic.get('id') or '')[:8]
    while not nid or nid in used:
        nid = (nid or 'n') + 'x'
    used.add(nid)
    node = {'id': nid}
    if label:
        node['label'] = label
    node['title'] = title
    if subtitle:
        node['subtitle'] = subtitle
    notes = [x for x in (extra, note_text(topic)) if x]
    if notes:
        node['note'] = '\n\n'.join(notes)
    ch = topic.get('children') or {}
    kids = [convert(c, used) for c in ch.get('attached', [])]
    sums = {s['id']: s for s in ch.get('summary', [])}
    groups = []
    for s in topic.get('summaries', []) or []:
        rg = parse_range(s.get('range'))
        st = sums.get(s.get('topicId'))
        if not rg or not st:
            continue
        g = {'from': rg[0], 'to': rg[1], 'title': (st.get('title') or '').strip()}
        color = ((s.get('style') or {}).get('properties') or {}).get('line-color')
        if color:
            g['color'] = color[:7]
        groups.append(g)
    if groups:
        node['groups'] = groups
    if kids:
        node['children'] = kids
    return node


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src'); ap.add_argument('out')
    ap.add_argument('--id', required=True); ap.add_argument('--work', required=True)
    ap.add_argument('--title'); ap.add_argument('--author', default='')
    ap.add_argument('--sheet', type=int, default=0)
    a = ap.parse_args()
    with zipfile.ZipFile(a.src) as z:
        if 'content.json' not in z.namelist():
            sys.exit('只支持 XMind 2020 及以后版本（含 content.json）。旧版请先用新版 XMind 另存。')
        sheets = json.loads(z.read('content.json'))
    root = convert(sheets[a.sheet]['rootTopic'], set())
    out = {
        'id': a.id,
        'work': a.work,
        'title': a.title or root['title'],
        'author': a.author,
        'source': {'type': 'xmind', 'file': a.src.split('/')[-1]},
        'root': root,
    }
    with open(a.out, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    n = sum(1 for _ in walk(root))
    print(f'已写入 {a.out}：{n} 个节点')


def walk(n):
    yield n
    for c in n.get('children', []):
        yield from walk(c)


if __name__ == '__main__':
    main()
