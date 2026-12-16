// Level 1 精确检索：在当前科判（标题、副标题、备注、概要）与已挂接经文中查找字串。
// 将来 Level 2（结构化筛选）/ Level 3（语义检索）可以在这里扩展同一个结果格式：
//   { kind: 'node'|'text', node, snippet, field }
import { esc } from './panel.js';
import { firstLine } from './model.js';
import { norm } from './zh.js';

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

export function renderResults(el, results, model) {
  if (!results.length) { el.innerHTML = '<div class="empty">没有找到。（精确字串检索，简繁通用）</div>'; return; }
  const nodes = results.filter(r => r.kind === 'node'), texts = results.filter(r => r.kind === 'text');
  const row = r => {
    const path = model.get(r.node).path.slice(1).map(p => model.get(p).node.label || firstLine(model.get(p).node.title)).join(' › ');
    return `<button data-node="${esc(r.node)}"><span class="path">${esc(path)}${r.field === 'note' ? ' · 备注' : r.field === 'group' ? ' · 概要' : ''}</span>${snippet(r)}</button>`;
  };
  el.innerHTML = (nodes.length ? `<h4>科判 · ${nodes.length}</h4>${nodes.map(row).join('')}` : '') +
    (texts.length ? `<h4>经文 · ${texts.length}</h4>${texts.map(row).join('')}` : '');
}
