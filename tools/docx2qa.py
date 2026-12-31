#!/usr/bin/env python3
"""把法师的《楞嚴經問答》Word 转成 qa.json（只读 Word，不改原件、不改文字）。

    python3 tools/docx2qa.py            # 默认处理楞严经
    python3 tools/qa_link.py            # 之后生成科判对应建议

需要：pip install python-docx opencc-python-reimplemented

层级：标题 1 / 2 / 3 样式 = 卷 / 问题 / 来源；没有样式时认手打的 A. / B. B1. / C1. 前缀。
不确定的一律写进 report.md，不猜。
"""
import argparse, difflib, hashlib, json, os, re, sys
from datetime import timezone

import docx
from docx.enum.text import WD_COLOR_INDEX
from docx.oxml.ns import qn
from docx.table import Table
from docx.text.paragraph import Paragraph
from opencc import OpenCC

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
_t2s = OpenCC('t2s')
UNKNOWN = 'unattributed'
CN = {c: i for i, c in enumerate('一二三四五六七八九十', 1)}
SP = ' \t\r\n\xa0\u3000'
JUAN = re.compile(r'^卷([一二三四五六七八九十])[：:]?$')
QMARK = re.compile(r'^B\s*(\d*)\s*[.．、]\s*', re.I)
CMARK = re.compile(r'^C\s*[.．、]?\s*(\d*)\s*[.．、]?\s*(?=\S|$)', re.I)  # C1. / C1 / C.1
NAMED = re.compile(r'^[\u4e00-\u9fff]{2,6}(?:法師|大師|上人|禪師|居士|疏)$')
COLORS = {WD_COLOR_INDEX.YELLOW: 'yellow', WD_COLOR_INDEX.BRIGHT_GREEN: 'green', WD_COLOR_INDEX.TURQUOISE: 'cyan'}
PAIRS = {'【': '】', '「': '」'}


def norm(s):
    """繁简归一、去标点：只用于比对，不写进数据。"""
    return ''.join(c for c in _t2s.convert(s or '') if c.isalnum())


def original(raw, a, n):
    """norm(raw) 的第 a 字起 n 个字，还原成原文的字形（报告里引用时用）。"""
    s = ''.join(c for c in raw if c.isalnum())
    return (s if len(s) == len(norm(raw)) else norm(raw))[a:a + n]


def read(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def write(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(obj if isinstance(obj, str) else json.dumps(obj, ensure_ascii=False, indent=1) + '\n')


def apply_links(qa, links):
    """只有 confirmed 的科判对应写进 qa.json。"""
    for q in qa['questions']:
        l = links.get(q['id'], {})
        q['nodes'] = list(l.get('nodes', [])) if l.get('status') == 'confirmed' else []


class Line:
    """一行文字 + 每个字的高亮颜色；切片、去空白时高亮跟着走。"""
    def __init__(self, text, hl):
        self.text, self.hl = text, hl

    def cut(self, a, b=None):
        return Line(self.text[a:b], self.hl[a:b])

    def strip(self):
        a = len(self.text) - len(self.text.lstrip(SP))
        return self.cut(a, max(a, len(self.text.rstrip(SP))))

    def spans(self, color):
        out, start = [], None
        for i, c in enumerate(self.hl + [None]):
            if c == color and start is None:
                start = i
            elif c != color and start is not None:
                out.append([start, i]); start = None
        return out


class Converter:
    def __init__(self, sources, media=None, notes=None):
        self.media, self.notes, self.imgs = media, notes or {}, []  # media：图片输出目录；notes：图片下方的说明
        self.alias = {}
        for s in sources:
            for a in [s['name'], *s.get('aliases', [])]:
                self.alias[a] = s['id']
        self.qs, self.rep = [], {k: [] for k in ('source', 'orphan', 'follow', 'format', 'attach', 'color', 'dup')}
        self.juan = self.q = self.ans = None
        self.top = None  # 上一个大题

    def note(self, kind, i, text, msg):
        self.rep[kind].append((i, text.strip(SP)[:20], msg))

    # ---- 来源 ----
    def split_source(self, line):
        """「圓瑛法師：…」→ (label, 正文)；不是来源开头则 (None, 原行)。"""
        m = re.match(r'^([^：:。，,？！【「]{1,12})[：:]', line.text)
        if m:
            label = m.group(1).strip(SP)
            if label in self.alias or NAMED.match(label):
                return label, line.cut(m.end()).strip()
        return None, line

    def answer(self, i, line, marked):
        label, body = self.split_source(line)
        src = self.alias.get(label) if label else UNKNOWN
        if src is None:
            src = UNKNOWN
            self.note('source', i, line.text, f'来源「{label}」不在 sources.json')
        elif not label:
            self.note('source', i, line.text, '有 C 编号但没写来源名' if marked else '问题下直接是解释，没有编号也没有来源名')
        self.ans = {'source': src, 'label': label or '', 'paras': [], 'highlights': []}
        self.q['answers'].append(self.ans)
        self.para(i, body)

    def para(self, i, line):
        line = line.strip()
        if not line.text:
            return
        k = len(self.ans['paras'])
        self.ans['paras'].append(line.text)
        spans = sorted((a, b, COLORS.get(c, c.name.lower())) for c in set(line.hl) - {None} for a, b in line.spans(c))
        self.ans['highlights'] += [[k, a, b, c] for a, b, c in spans]
        for a, b, c in spans:
            if c != 'yellow':
                name = {'green': '绿', 'cyan': '青'}.get(c, c)
                self.rep['color'].append((i, line.text[a:b][:20], f'{name}色高亮 {b - a} 字'))

    # ---- 标题与原句 ----
    def split_title(self, i, line):
        """标题 --【原句】余文 → (标题, 原句, 余文)。"""
        t = line.text
        m = re.search(r'\s*[-－—–]{2,}\s*(?=[【「])|(?=【)', t)
        if not m:
            return t.strip(SP), '', line.cut(len(t))
        title, k = t[:m.start()].strip(SP), m.end()
        o, c, depth = t[k], PAIRS[t[k]], 0
        for j in range(k, len(t)):
            depth += (t[j] == o) - (t[j] == c)
            if depth == 0:
                return title, t[k + 1:j].strip(SP), line.cut(j + 1).strip()
        self.note('format', i, t, f'原句的「{o}」没有对应的「{c}」')
        return title, t[k + 1:].strip(SP), line.cut(len(t))

    def question(self, i, line, sub):
        title, quote, rest = self.split_title(i, line)
        if not quote:
            self.note('format', i, line.text, '问题没有经文原句')
        if not title:
            self.note('format', i, line.text, '问题没有标题，暂以原句为标题')
            title = quote
        self.q = {'id': None, 'juan': self.juan, 'order': 0, 'title': title, 'quote': quote,
                  'parent': self.top if sub else None, 'nodes': [], 'answers': [], '_p': i}
        self.ans = None
        if self.juan is None:
            self.note('format', i, line.text, '问题出现在任何一卷之前')
        if sub and self.top is None:
            self.note('format', i, line.text, '小题前面没有大题')
        if not sub:
            self.top = self.q
        self.qs.append(self.q)
        if rest.text:
            r, wrapped = rest, re.match(r'^[（(](.*)[）)]$', rest.text, re.S)
            if wrapped:
                r = rest.cut(1, -1).strip()
            m = CMARK.match(r.text)
            marked = bool(m and r.text[:1] in 'Cc')
            self.note('format', i, rest.text, '混在问题标题行里的注疏，已拆成一条解释')
            self.answer(i, r.cut(m.end()) if marked else r, marked)

    # ---- 主循环 ----
    def line(self, i, line, style, auto):
        line = line.strip()
        t = line.text
        if not t:
            return
        head = {'heading 1': 1, 'heading 2': 2, 'heading 3': 3}.get(style.lower(), 0)
        bare = re.sub(r'^A\s*[.．、]\s*', '', t, flags=re.I)
        m = JUAN.match(bare)
        if m:
            self.juan, self.q, self.ans, self.top = CN[m.group(1)], None, None, None
            if auto or bare == t:
                self.note('format', i, t, '「卷」没有手打的 A. 前缀（' + ('Word 自动编号' if auto else '单独一行') + '），已认作卷')
            return
        if head == 1 or (bare != t and re.match(r'^A', t)):
            self.note('format', i, t, '像是卷标题，但认不出卷数'); return
        m = QMARK.match(t)
        if m or head == 2:
            return self.question(i, line.cut(m.end()) if m else line, bool(m and m.group(1)))
        if auto and re.search(r'[-－—–]{2,}\s*【', t):
            self.note('format', i, t, '没有手打的 B. 前缀（Word 自动编号），格式是「标题---【原句】」，已认作问题')
            return self.question(i, line, False)
        if self.q is None:
            self.note('orphan', i, t, '不在任何问题之下，未写入数据'); return
        m = CMARK.match(t) if t[0] in 'Cc' and re.match(r'^C\s*\d*\s*[.．、\d]', t, re.I) else None
        if m or head == 3:
            body = line.cut(m.end()) if m else line
            if m and m.group(1):
                want = 1 + sum(1 for a in self.q['answers'] if a.get('_n'))
                if int(m.group(1)) != want:
                    self.note('format', i, t, f'编号是 C{m.group(1)}，按顺序应为 C{want}')
            if not body.text.strip(SP) and self.imgs:  # 「C3.」后面只有一张图：图就是这条解释
                self.answer(i, body, True)
                self.ans['_n'] = 1
                return
            if not body.text.strip(SP):
                self.note('format', i, t, '有编号但没有文字，未写入数据'); return
            self.answer(i, body, True)
            self.ans['_n'] = 1
            return
        # 解释之前单独出现的【经文】：另存为补充引文
        m = re.match(r'^([^【】。，]{0,12}?)\s*【([^【】]*)】$', t)
        if m and not any(a.get('_n') for a in self.q['answers']):
            self.q.setdefault('moreQuotes', []).append({'title': m.group(1).strip(SP), 'quote': m.group(2).strip(SP)})
            self.note('format', i, t, '解释之前另有一段【经文】，存入 moreQuotes'); return
        if self.split_source(line)[0]:
            self.note('follow', i, t, '没有 C 编号，但段首是来源名：另开一条')
            return self.answer(i, line, False)
        if self.ans is None:
            return self.answer(i, line, False)
        prev = self.ans['paras'][-1] if self.ans['paras'] else ''
        who = self.ans['label'] or '未标来源'
        broken = prev and prev[-1] not in '。！？」』】）)”…；：!?;:.'
        self.note('follow', i, t, f'接在「{who}」后面' + ('；上一段没有句末标点，疑似一句被断成两段' if broken else ''))
        self.para(i, line)

    def run(self, doc):
        i = -1
        for el in doc.element.body:
            if el.tag == qn('w:tbl'):
                rows = [[c.text.strip(SP) for c in r.cells] for r in Table(el, doc).rows]
                where = f'第 {i} 段之后的表格（{len(rows)} 行 × {len(rows[0])} 列）'
                if self.figure(i, rows[0][0][:20], {'table': rows}):
                    self.rep['attach'].append((i, rows[0][0][:20], f'{where}，转成网页表格，放在「{self.q["title"]}」{self.ans["label"] or "未标来源"}第 {len(self.ans["paras"])} 段之后'))
                continue
            if el.tag != qn('w:p'):
                continue
            i += 1
            p = Paragraph(el, doc)
            boxes = {''.join(t.text or '' for t in b.iter(qn('w:t'))) for b in el.iter(qn('w:txbxContent'))}
            at = f'「{self.q["title"]}」下' if self.q else ''
            for b in sorted(boxes):
                self.rep['attach'].append((i, b[:20], f'文本框（{at}），未写入数据。全文：{b}'))
            self.imgs = [self.image(doc, b) for b in el.iter(qn('a:blip'))]
            self.imgs = [x for x in self.imgs if x]
            text, hl = '', []
            for r in p.runs:
                text += r.text; hl += [r.font.highlight_color] * len(r.text)
            if text != p.text:
                self.note('format', i, p.text, '段内有超链接等特殊内容，高亮位置可能不全')
                text, hl = p.text, [None] * len(p.text)
            auto = el.find('.//' + qn('w:numPr')) is not None
            whole, a = Line(text, hl), 0
            for part in text.split('\n'):
                self.line(i, whole.cut(a, a + len(part)), p.style.name, auto)
                a += len(part) + 1
            for x in self.imgs:
                if self.figure(i, p.text.strip(SP)[:20], x):
                    self.rep['attach'].append((i, p.text.strip(SP)[:20], f'图片（{at}）存为 {x["image"]}，放在{self.ans["label"] or "未标来源"}第 {len(self.ans["paras"])} 段之后' + (f'；说明：{x["note"]}' if x.get('note') else '')))
            self.imgs = []
        self.finish()

    def figure(self, i, text, fig):
        """表格、图片放进当前这条解释，at = 它前面有几段。"""
        if self.ans is None:
            self.rep['orphan'].append((i, text, ('表格' if 'table' in fig else '图片') + '不在任何解释之下，未写入'))
            return False
        self.ans.setdefault('figures', []).append({'at': len(self.ans['paras']), **fig})
        return True

    def image(self, doc, blip):
        """取出图片存进 qa/media/，文件名用内容的哈希，内容不变文件名就不变。"""
        part = doc.part.related_parts.get(blip.get(qn('r:embed')))
        if part is None or self.media is None:
            return None
        blob = part.blob
        name = hashlib.sha256(blob).hexdigest()[:12] + os.path.splitext(part.partname)[1].lower()
        os.makedirs(self.media, exist_ok=True)
        with open(os.path.join(self.media, name), 'wb') as f:
            f.write(blob)
        fig = {'image': f'media/{name}'}
        if name in self.notes:
            fig['note'] = self.notes[name]
        return fig

    def finish(self):
        n = {}
        for q in self.qs:
            n[q['juan']] = q['order'] = n.get(q['juan'], 0) + 1
            if not q['answers'] and not any(x['parent'] is q for x in self.qs):
                self.note('format', q['_p'], q['title'], '问题下没有任何解释')
            for a in q['answers']:
                a.pop('_n', None)
                for t in a['paras']:
                    for o, c in ('【】', '「」', '（）', '“”'):
                        if t.count(o) != t.count(c):
                            self.note('format', q['_p'], t, f'「{q["title"]}」{a["label"]}：{o}{c} 不成对')
        # 不同来源之间大段相同的文字
        flat = [(q, a, norm(''.join(a['paras']))) for q in self.qs for a in q['answers']]
        for x in range(len(flat)):
            for y in range(x + 1, len(flat)):
                m = difflib.SequenceMatcher(None, flat[x][2], flat[y][2], autojunk=False).find_longest_match()
                if m.size >= 25:
                    (q1, a1, _), (q2, a2, _) = flat[x], flat[y]
                    self.rep['dup'].append((q1['_p'], original(''.join(a1['paras']), m.a, 20), f'{m.size} 字相同：「{q1["title"][:12]}」{a1["label"] or "未标来源"} ＝ 「{q2["title"][:12]}」{a2["label"] or "未标来源"}'))


def assign_ids(qs, ids):
    """按原句（为主）、标题（为辅）匹配已有 id；已发布的 id 不变、不回收。"""
    changes, pairs = [], []
    for k, q in enumerate(qs):
        for i, old in ids.items():
            a, b = norm(q['quote']), norm(old['quote'])
            r = difflib.SequenceMatcher(None, a, b, autojunk=False).ratio() if a and b else 0
            same = norm(q['title']) == norm(old['title'])
            pairs.append((r + (0.05 if same else 0) + (0.01 if q['juan'] == old['juan'] else 0), r, same, k, i))
    pairs.sort(key=lambda x: (-x[0], x[3]))
    used, near = {}, {}
    for score, r, same, k, i in pairs:
        near.setdefault(k, (r, i))
        ok = r >= 0.85 or (same and (r >= 0.5 or not (qs[k]['quote'] and ids[i]['quote'])))
        if ok and k not in used and i not in used.values():
            used[k] = i
    nxt = max([int(i[1:]) for i in ids], default=0) + 1
    first = not ids
    ids = {i: dict(v) for i, v in ids.items()}
    for k, q in enumerate(qs):
        i = used.get(k)
        if i is None:
            i = f'q{nxt:03d}'; nxt += 1
            r, o = near.get(k, (0, None))
            if not first:
                changes.append(f'{i}「{q["title"]}」：' + (f'疑似改名（与 {o}「{ids[o]["title"]}」原句相似 {r:.0%}），已给新 id，请确认' if r >= 0.5 else '疑似新增'))
        elif ids[i]['title'] != q['title']:
            changes.append(f'{i}：标题由「{ids[i]["title"]}」改为「{q["title"]}」，id 不变')
        q['id'] = i
        ids[i] = {'juan': q['juan'], 'title': q['title'], 'quote': q['quote']}
    here = {q['id'] for q in qs}
    changes += [f'{i}「{v["title"]}」：这次的 Word 里找不到了（id 保留，不回收）' for i, v in ids.items() if i not in here]
    return ids, changes, first


def report(conv, qs, changes, first, src, sources):
    names = {s['id']: s['name'] for s in sources}
    L = ['# 楞嚴經問答 · 转换报告', '', f'- 源文件：{src["file"]}', f'- SHA256：`{src["sha256"]}`', f'- 文件内记录的修改时间：{src["modified"]}', '',
         '由 `tools/docx2qa.py` 生成，请勿手改。段落序号从 0 起，空段也计入。', '', '## 各卷题数', '', '| 卷 | 大题 | 小题 | 解释 |', '|---|---|---|---|']
    for j in range(1, 11):
        x = [q for q in qs if q['juan'] == j]
        L.append(f'| {"一二三四五六七八九十"[j - 1]} | {sum(not q["parent"] for q in x)} | {sum(bool(q["parent"]) for q in x)} | {sum(len(q["answers"]) for q in x)} |')
    L.append(f'| 合计 | {sum(not q["parent"] for q in qs)} | {sum(bool(q["parent"]) for q in qs)} | {sum(len(q["answers"]) for q in qs)} |')
    L += ['', '## 问题一览', '', '| id | 卷 | 标题 | 解释来源 |', '|---|---|---|---|']
    for q in qs:
        L.append(f'| {q["id"]} | {q["juan"]} | {"└ " if q["parent"] else ""}{q["title"]} | {"、".join(a["label"] or "（未标）" for a in q["answers"]) or "—"} |')
    L += ['', '## 疑似新增或改名的问题', ''] + ([f'- {c}' for c in changes] or ['首次转换，全部为新 id。' if first else '无。'])
    cnt = {}
    for q in qs:
        for a in q['answers']:
            cnt.setdefault(a['source'], {}).setdefault(a['label'] or '（空）', []).append(q['id'])
    L += ['', '## 来源归并（请核对）', '', '| 归到 | 文档里的写法 |', '|---|---|']
    L += [f'| {names[s]} | {"；".join(f"{l} ×{len(v)}" for l, v in d.items())} |' for s, d in cnt.items()]
    for key, title, hint in [
        ('source', '认不出的来源', '数据里归为「未標來源」，等确认。'),
        ('orphan', '无法归属的段落', ''),
        ('attach', '表格、图片、文本框', ''),
        ('follow', '没有 C 编号的段落', '按规则接在上一条后面，或按段首来源名另开一条。请核对是否真是那一家的话。'),
        ('format', '格式异常', ''),
        ('dup', '不同条目之间大段相同的文字', '可能是引用，也可能来源标错。'),
        ('color', '黄色以外的高亮', '已连同颜色记入 highlights；界面目前只显示黄色。绿 / 青色是否也算重点，请确认。')]:
        L += ['', f'## {title}', ''] + ([hint, ''] if hint and conv.rep[key] else [])
        L += ['| 段 | 前 20 字 | 说明 |', '|---|---|---|'] if conv.rep[key] else ['无。']
        L += ['| {} | {} | {} |'.format(i, *(str(x).replace('|', '｜').replace('\n', ' ') for x in (t, m))) for i, t, m in conv.rep[key]]
    return '\n'.join(L) + '\n'


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    ap = argparse.ArgumentParser()
    ap.add_argument('--work', default='shurangama')
    ap.add_argument('--docx', default='楞嚴經問答.docx', help='sources/qa/ 下的文件名')
    a = ap.parse_args()
    base = os.path.join(DATA, 'works', a.work)
    path, out = os.path.join(base, 'sources', 'qa', a.docx), os.path.join(base, 'qa')
    sources = read(os.path.join(DATA, 'sources.json'))['sources']
    doc = docx.Document(path)
    conv = Converter(sources, os.path.join(out, 'media'), read(os.path.join(out, 'figure-notes.json'), {}))
    conv.run(doc)
    ids, changes, first = assign_ids(conv.qs, read(os.path.join(out, 'qa-ids.json'), {}))
    for q in conv.qs:
        q.pop('_p')
        q['parent'] = q['parent']['id'] if q['parent'] else None
    m = doc.core_properties.modified
    with open(path, 'rb') as f:
        src = {'file': a.docx, 'sha256': hashlib.sha256(f.read()).hexdigest(),
               'modified': m.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ') if m and m.tzinfo else m and m.strftime('%Y-%m-%dT%H:%M:%SZ')}
    qa = {'id': f'{a.work}-qa', 'work': a.work, 'title': '楞嚴經問答', 'compiler': '法師（育）', 'status': 'draft', 'source': src, 'questions': conv.qs}
    here = {q['id'] for q in conv.qs}
    qa['removed'] = {i: v['juan'] for i, v in ids.items() if i not in here}  # 旧链接用：题已不在，回到该卷
    apply_links(qa, read(os.path.join(out, 'qa-links.json'), {}))
    write(os.path.join(out, 'qa.json'), qa)
    write(os.path.join(out, 'qa-ids.json'), ids)
    write(os.path.join(out, 'report.md'), report(conv, conv.qs, changes, first, src, sources))
    print(f'{len(conv.qs)} 题、{sum(len(q["answers"]) for q in conv.qs)} 条解释 → {os.path.relpath(out)}；待核对 {sum(map(len, conv.rep.values()))} 处，见 report.md')


if __name__ == '__main__':
    main()
