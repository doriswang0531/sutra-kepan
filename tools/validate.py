#!/usr/bin/env python3
"""校验 data/ 下所有数据的一致性。CI 每次提交都会运行；本地修改数据后也请先跑一遍：

    python3 tools/validate.py

检查项：
  - catalog → work.json → outlines / texts / tours 文件都存在
  - 每套科判内节点 id 唯一、title 非空
  - anchors 指向的经文与段落存在，且 from 不在 to 之后
  - groups 的范围在子节点数量之内
  - 讲解路线引用的科判与节点都存在
"""
import json, os, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
errors, warnings = [], []


def load(rel):
    p = os.path.join(ROOT, rel)
    if not os.path.exists(p):
        errors.append(f'缺少文件：data/{rel}')
        return None
    try:
        with open(p, encoding='utf-8') as f:
            return json.load(f)
    except json.JSONDecodeError as e:
        errors.append(f'JSON 格式错误：data/{rel}：{e}')
        return None


def walk(n):
    yield n
    for c in n.get('children', []):
        yield from walk(c)


def main():
    cat = load('catalog.json')
    if not cat:
        return
    total_nodes = 0
    for w in cat['works']:
        work = load(f'works/{w}/work.json')
        if not work:
            continue
        if work.get('id') != w:
            errors.append(f'{w}/work.json 的 id 应为 "{w}"')
        texts = {}
        for t in work.get('texts', []):
            tx = load(f'works/{w}/texts/{t}.json')
            if tx:
                ids = [s['id'] for s in tx['segments']]
                if len(ids) != len(set(ids)):
                    errors.append(f'{w}/texts/{t}: 段落 id 重复')
                texts[t] = {i: k for k, i in enumerate(ids)}
        outlines = {}
        for o in work.get('outlines', []):
            ol = load(f'works/{w}/outlines/{o}.json')
            if not ol:
                continue
            where = f'{w}/outlines/{o}'
            if ol.get('id') != o:
                errors.append(f'{where}: id 应为 "{o}"')
            tb = ol.get('textBinding')
            if tb and tb not in texts:
                errors.append(f'{where}: textBinding "{tb}" 不在 work.json 的 texts 中')
            seen = set()
            for n in walk(ol['root']):
                total_nodes += 1
                nid = n.get('id')
                if not nid:
                    errors.append(f'{where}: 有节点缺少 id（标题：{n.get("title")}）')
                elif nid in seen:
                    errors.append(f'{where}: 节点 id 重复 "{nid}"')
                seen.add(nid)
                if not (n.get('title') or '').strip():
                    errors.append(f'{where}/{nid}: 标题为空')
                for a in n.get('anchors', []):
                    seg = texts.get(a.get('text'))
                    if seg is None:
                        errors.append(f'{where}/{nid}: anchors 引用了不存在的经文 "{a.get("text")}"')
                        continue
                    f, t = a.get('from'), a.get('to', a.get('from'))
                    if f not in seg or t not in seg:
                        errors.append(f'{where}/{nid}: anchors 段落不存在 {f}–{t}')
                    elif seg[f] > seg[t]:
                        errors.append(f'{where}/{nid}: anchors 起点在终点之后 {f}–{t}')
                kids = len(n.get('children', []))
                for g in n.get('groups', []):
                    if not (0 <= g['from'] <= g['to'] < kids):
                        errors.append(f'{where}/{nid}: groups 范围 {g["from"]}–{g["to"]} 超出子节点数 {kids}')
            outlines[o] = seen
        for t in work.get('tours', []):
            tour = load(f'works/{w}/tours/{t}.json')
            if not tour:
                continue
            ids = outlines.get(tour.get('outline'))
            if ids is None:
                errors.append(f'{w}/tours/{t}: 科判 "{tour.get("outline")}" 不存在')
                continue
            ol = load(f'works/{w}/outlines/{tour.get("outline")}.json') or {}
            nodes = {n.get('id'): n for n in walk(ol['root'])} if 'root' in ol else {}
            for i, s in enumerate(tour.get('steps', [])):
                if s.get('node') not in ids:
                    errors.append(f'{w}/tours/{t}: 第 {i + 1} 步的节点 "{s.get("node")}" 不在科判中')
                # 可选：showNotes / showGroups —— 播到这一步时展开该节点的注释 / 概要
                for k in ('showNotes', 'showGroups'):
                    if k in s and not isinstance(s[k], bool):
                        errors.append(f'{w}/tours/{t}: 第 {i + 1} 步的 {k} 应为 true / false')
                n = nodes.get(s.get('node'), {})
                if s.get('showNotes') and not (n.get('note') or '').strip():
                    warnings.append(f'{w}/tours/{t}: 第 {i + 1} 步 showNotes，但节点 "{s.get("node")}" 没有注释')
                if s.get('showGroups') and not n.get('groups'):
                    warnings.append(f'{w}/tours/{t}: 第 {i + 1} 步 showGroups，但节点 "{s.get("node")}" 没有概要')
                if not s.get('caption'):
                    warnings.append(f'{w}/tours/{t}: 第 {i + 1} 步没有字幕')
    for m in warnings:
        print('⚠', m)
    for m in errors:
        print('✗', m)
    print(f'共 {len(cat["works"])} 部经、{total_nodes} 个科判节点；{len(errors)} 个错误，{len(warnings)} 个提醒。')
    sys.exit(1 if errors else 0)


if __name__ == '__main__':
    main()
