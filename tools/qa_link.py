#!/usr/bin/env python3
"""给每个问答找可能对应的科判节点，写进 qa-links.json（suggested），并生成 qa-links-review.md。

    python3 tools/qa_link.py

- 只是文字比对的建议；status 改成 confirmed 才会写进 qa.json、显示在网站上。
- confirmed 的条目重跑时原样保留。确认“没有对应的科”：nodes 留空 []，status 写 confirmed。
- 改完 qa-links.json 后重跑一次，把确认结果同步进 qa.json。
"""
import argparse, os, re, sys
from difflib import SequenceMatcher

from docx2qa import CN, DATA, apply_links, norm, original, read, write

MIN = 0.25   # 低于此分不建议
STRONG = 0.6


def grams(s):
    return {s[i:i + 2] for i in range(len(s) - 1)}


def cover(a, b):
    """短的一方有多少双字词出现在长的一方。"""
    a, b = grams(a), grams(b)
    return len(a & b) / min(len(a), len(b)) if a and b else 0


def juan_range(sub):
    n = [CN[c] for c in re.findall(r'第([一二三四五六七八九十])卷', sub or '')]
    return (min(n), max(n)) if n else None


def flatten(n, path=(), rng=None):
    rng = juan_range(n.get('subtitle')) or rng
    path = path + (n,)
    yield n, path, rng
    for c in n.get('children', []):
        yield from flatten(c, path, rng)


def score(q, n):
    """→ (分数, 理由)。原句比对为主，标题其次，解释里提到科名最弱。"""
    raw = q['quote'] + ''.join(x['quote'] for x in q.get('moreQuotes', []))
    quote = norm(raw)
    title, best = norm(q['title']), (0, '')
    nt = norm(n['title'].split('\n')[0])
    for name, text in (('标题', n['title']), ('副标题', n.get('subtitle')), ('注释', n.get('note'))):
        t = norm(text)
        if len(t) < 2:
            continue
        if quote and len(t) >= 6:
            m = SequenceMatcher(None, quote, t, autojunk=False).find_longest_match()
            if m.size >= 5:
                s = min(1, 0.35 + m.size / 25 + 0.3 * cover(quote, t))
                if m.size < 8:
                    s = min(s, 0.45)  # 「非因緣非自然」这类套语到处都有，不算强
                best = max(best, (s, f'原句与该科{name}有 {m.size} 字相同：「{original(raw, m.a, min(m.size, 16))}{"…" if m.size > 16 else ""}」'))
    if len(nt) >= 2 and len(title) >= 2:
        r = SequenceMatcher(None, title, nt, autojunk=False).ratio()
        if title == nt:
            best = max(best, (1, '问题标题与科名相同'))
        elif len(nt) >= 3 and (nt in title or title in nt):
            best = max(best, (0.7, '问题标题与科名互相包含'))
        elif r >= 0.5:
            best = max(best, (r * 0.75, f'问题标题与科名相似（{r:.0%}）'))
    if len(nt) >= 2:
        for name, text in (('原句', quote), *((f'解释（{a["label"] or "未标来源"}）', norm(''.join(a['paras']))) for a in q['answers'])):
            if nt in text:
                s = 0.3 + min(len(nt), 6) * 0.03 + (0.1 if name == '原句' else 0)
                best = max(best, (s, f'{name}里提到科名「{n["title"].split(chr(10))[0]}」'))
    return best


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    ap = argparse.ArgumentParser()
    ap.add_argument('--work', default='shurangama')
    ap.add_argument('--outline', default='wuzhou')
    a = ap.parse_args()
    base = os.path.join(DATA, 'works', a.work)
    f = lambda n: os.path.join(base, 'qa', n)
    qa, old = read(f('qa.json')), read(f('qa-links.json'), {})
    tree = list(flatten(read(os.path.join(base, 'outlines', a.outline + '.json'))['root']))
    info = {n['id']: (n, p) for n, p, _ in tree}
    name = lambda n: f'{n.get("label", "")} {n["title"].split(chr(10))[0]}'.strip()
    where = lambda i: ' › '.join(name(x)[:24] for x in info[i][1][1:])

    links, detail = {}, {}
    for q in qa['questions']:
        if old.get(q['id'], {}).get('status') == 'confirmed':
            links[q['id']] = old[q['id']]; continue
        c = []
        for n, path, rng in tree[1:]:
            s, why = score(q, n)
            if not s:
                continue
            if rng and not rng[0] <= q['juan'] <= rng[1]:
                s -= 0.25; why += f'；但该科在第 {rng[0]}–{rng[1]} 卷，与本题第 {q["juan"]} 卷不合'
            if s >= MIN:
                c.append((s, len(path), n['id'], why))
        c = sorted(c, key=lambda x: (-x[0], -x[1]))[:3]
        detail[q['id']] = c
        if c:
            links[q['id']] = {'nodes': [x[2] for x in c], 'status': 'suggested', 'why': '；'.join(f'{name(info[x[2]][0])[:16]}：{x[3]}' for x in c)}
    links.update({i: l for i, l in old.items() if i not in links and l.get('status') == 'confirmed'})

    done = [q for q in qa['questions'] if links.get(q['id'], {}).get('status') == 'confirmed']
    none = [q for q in qa['questions'] if q['id'] in detail and not detail[q['id']]]
    L = ['# 问答 ↔ 科判：待确认', '',
         f'共 {len(qa["questions"])} 题：已确认 {len(done)}，有建议 {len(qa["questions"]) - len(done) - len(none)}，没有建议 {len(none)}。', '',
         '建议只来自文字比对，**不是对科判归属的判断**。「较强」= 原句或标题直接对得上；「弱」= 只沾到边，多半要改。', '',
         '每题请回复一种：选哪一个（可多选）／都不对，应为某科／没有对应的科。确认前网站上不显示。', '']
    for q in qa['questions']:
        L += [f'## {q["id"]}　卷{"一二三四五六七八九十"[q["juan"] - 1]}　{q["title"]}', '']
        if q['parent']:
            L += [f'（{q["parent"]} 的小题）', '']
        if q['quote']:
            L += [f'> {q["quote"][:60]}{"…" if len(q["quote"]) > 60 else ""}', '']
        if q['id'] not in detail:
            l = links[q['id']]
            L += ['**已确认**：' + ('；'.join(where(i) for i in l['nodes']) or '没有对应的科'), '']; continue
        if not detail[q['id']]:
            L += ['没有找到文字相近的科，请指定。', '']; continue
        L += [f'- [ ] **{k}**（{"较强" if s >= STRONG else "弱"}）{where(i)} `{i}`  \n  {why}' for k, (s, _, i, why) in zip('甲乙丙', detail[q['id']])] + ['']
    apply_links(qa, links)
    write(f('qa.json'), qa); write(f('qa-links.json'), links); write(f('qa-links-review.md'), '\n'.join(L))
    print(f'已确认 {len(done)}，有建议 {len(qa["questions"]) - len(done) - len(none)}，没有建议 {len(none)} → qa-links-review.md')


if __name__ == '__main__':
    main()
