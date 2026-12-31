// Level 1 精确检索：在当前科判（标题、副标题、备注、概要）与已挂接经文中查找字串。
// 将来 Level 2（结构化筛选）/ Level 3（语义检索）可以在这里扩展同一个结果格式：
//   { kind: 'node'|'text'|'qa', node, snippet, field }
import { esc } from './panel.js';
import { firstLine } from './model.js';
import { norm, orig } from './zh.js';

export const UNKNOWN = 'unattributed';
export const juanName = j => `卷${'一二三四五六七八九十'[j - 1]}`;

export function buildIndex(model) {
  const items = [];
  for (const inf of model.info.values()) {
    const n = inf.node;
    const fields = [['title', n.title], ['subtitle', n.subtitle], ['note', n.note],
      ...(n.groups || []).map((g, i) => ['group', g.title, i])];
    for (const [field, v, gi] of fields) if (v) items.push({ kind: 'node', node: inf.id, field, text: v, gi });
  }
  if (model.text) model.text.segments.forEach((s, i) => {
    const owner = model.segOwner.get(i);
    if (owner) items.push({ kind: 'text', node: owner, seg: i, text: s.text });
  });
  return items;
}

/** 问答索引：标题、经文原句、各家解释、附表。qa / sources 为原始数据（繁体），显示时用 orig() */
export function buildQAIndex(qa, sources) {
  const items = [], names = new Map(sources.map(s => [s.id, s.name]));
  for (const q of qa.questions) {
    const add = (field, text, more) => { if (text) items.push({ kind: 'qa', q: q.id, juan: q.juan, title: q.title, field, text: orig(text), ...more }); };
    add('title', q.title);
    if (q.quote !== q.title) add('quote', q.quote);
    (q.moreQuotes || []).forEach(x => add('quote', [x.title, x.quote].filter(Boolean).join('\n')));
    q.answers.forEach((a, i) => {
      const more = { answer: i, source: a.source, sourceName: names.get(a.source) || a.source };
      add('answer', a.paras.join('\n'), more);
      (a.figures || []).forEach((f, k) => f.table && add('table', f.table.map(r => r.join(' ')).join('\n'), { ...more, fig: k }));
    });
  }
  return items;
}

export function search(index, q, limit = 60) {
  q = q.trim();
  if (!q) return [];
  // 简繁归一：查询词与被检索文字都转成同一字形再比对（搜简体能找到繁体）
  const ql = norm(q).toLowerCase();
  const out = [];
  for (const it of index) {
    it.norm ??= norm(it.text).toLowerCase();
    const pos = it.norm.indexOf(ql);
    if (pos >= 0) { out.push({ ...it, pos, len: q.length }); if (out.length >= limit) break; }
  }
  return out;
}

export function snippet(r, radius = 18) {
  const t = r.text.replace(/\n/g, ' ');
  const a = Math.max(0, r.pos - radius), b = Math.min(t.length, r.pos + r.len + radius);
  return (a > 0 ? '…' : '') + esc(t.slice(a, r.pos)) + '<mark>' + esc(t.slice(r.pos, r.pos + r.len)) + '</mark>' +
    esc(t.slice(r.pos + r.len, b)) + (b < t.length ? '…' : '');
}

const FOLD = 5; // 有几组结果时，每组先列几条
/** 结果分「科判 / 经文 / 问答」三组。view：{ source: 'all'|来源id, open: Set<组名> } */
export function renderResults(el, results, model, view) {
  if (!results.length) { el.innerHTML = '<div class="empty">没有找到。（精确字串检索，简繁通用）</div>'; return; }
  const of = k => results.filter(r => r.kind === k), all = of('qa');
  const row = r => {
    const path = model.get(r.node).path.slice(1).map(p => model.get(p).node.label || firstLine(model.get(p).node.title)).join(' › ');
    return `<button data-node="${esc(r.node)}"><span class="path">${esc(path)}${r.field === 'note' ? ' · 备注' : r.field === 'group' ? ' · 概要' : ''}</span>${snippet(r)}</button>`;
  };
  const src = r => (r.source === UNKNOWN ? '出处待补' : `<span data-orig>${esc(orig(r.sourceName))}</span>`);
  const qaRow = r => `<button data-qa="${all.indexOf(r)}"><span class="path">${juanName(r.juan)}${r.field === 'title' ? ' · 标题' : ` · <span data-orig>${esc(orig(r.title))}</span> · ${r.field === 'quote' ? '经文原句' : r.field === 'table' ? '附表' : src(r)}`}</span><span data-orig>${snippet(r)}</span></button>`;
  // 来源筛选只作用于「问答」组；标题、原句、附表没有来源，选了来源就不列
  const sources = new Map();
  all.forEach(r => { if (r.source) sources.set(r.source, { r, n: (sources.get(r.source)?.n || 0) + 1 }); });
  if (!sources.has(view.source)) view.source = 'all';
  const chip = (id, name, n) => `<button data-src="${esc(id)}" class="${view.source === id ? 'on' : ''}" aria-pressed="${view.source === id}">${name} ${n}</button>`;
  const chips = sources.size ? `<div class="chips" role="group" aria-label="按来源筛选问答">${chip('all', '全部', all.length)}${[...sources].map(([id, s]) => chip(id, src(s.r), s.n)).join('')}</div>` : '';
  const groups = [['node', '科判', of('node'), row, ''], ['text', '经文', of('text'), row, ''],
    ['qa', '问答', view.source === 'all' ? all : all.filter(r => r.source === view.source), qaRow, chips]].filter(g => g[2].length);
  el.innerHTML = groups.map(([k, name, list, fn, extra]) => {
    const fold = groups.length > 1 && !view.open.has(k) && list.length > FOLD + 1;
    return `<section data-group="${k}"><h4>${name} · ${list.length}</h4>${extra}${(fold ? list.slice(0, FOLD) : list).map(fn).join('')}${fold ? `<button class="more" data-more="${k}">显示其余 ${list.length - FOLD} 条</button>` : ''}</section>`;
  }).join('');
}
