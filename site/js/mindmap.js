// 科判导图渲染器（D3 + SVG）
// - 两种布局：横向（h，类似 XMind 逻辑图）与放射（radial）
// - 展开 / 收起带动画；概要括号（groups）；选中路径流光；讲解聚焦（其余变暗）
// - 颜色全部写在 SVG 属性上，方便导出 PNG / SVG
import { firstLine } from './model.js';

const d3 = window.d3;

export const THEMES = {
  dark: {
    bg: '#0d121c', text: '#ece6d8', muted: '#a29c8f', card: '#141b28',
    branch: ['#ec7c5b', '#e6b450', '#5cc493', '#6fa8ee', '#b892e6', '#e683b2'],
    root: ['#f7de9b', '#c9953a'], rootText: '#24190a', sel: '#ffd77a', linkOpacity: 0.8, glow: true,
  },
  light: {
    bg: '#f3ecdd', text: '#2b2925', muted: '#77705f', card: '#fffdf8',
    branch: ['#b4532f', '#9c6a12', '#3b7a50', '#2f659f', '#76509f', '#a3466e'],
    root: ['#43566e', '#25344a'], rootText: '#fff8e8', sel: '#c8871a', linkOpacity: 0.85, glow: false,
  },
};

const SERIF = '"Noto Serif SC","Source Han Serif SC","Noto Serif CJK SC","Songti SC","STSong","SimSun",serif';
const SANS = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",sans-serif';
const HGAP = 66;
const mix = (a, b, t) => d3.interpolateRgb(a, b)(t);

const mctx = document.createElement('canvas').getContext('2d');
function tw(s, size, weight = 400, fam = SERIF, ls = 0) {
  mctx.font = `${weight} ${size}px ${fam}`;
  return mctx.measureText(s).width * 1.03 + ls * [...s].length;
}
function clip(s, size, weight, maxW, fam, ls = 0) {
  if (tw(s, size, weight, fam, ls) <= maxW) return s;
  let lo = 0, hi = s.length;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (tw(s.slice(0, m) + '…', size, weight, fam, ls) <= maxW) lo = m; else hi = m - 1;
  }
  return s.slice(0, lo) + '…';
}
function wrap(s, size, maxW, maxLines) {
  const lines = []; let cur = '';
  for (const ch of s) {
    if (tw(cur + ch, size) > maxW) { lines.push(cur); cur = ch; if (lines.length === maxLines) break; }
    else cur += ch;
  }
  if (lines.length < maxLines && cur) lines.push(cur);
  else if (lines.length === maxLines) lines[maxLines - 1] = clip(lines[maxLines - 1] + '……', size, 400, maxW);
  return lines;
}

function style(depth, radial) {
  if (depth === 0) return { fs: 23, fw: 700, px: 24, py: 15, maxW: 380, sub: 14, rx: 16 };
  if (depth === 1) return { fs: 18, fw: 700, px: 16, py: 11, maxW: radial ? 190 : 330, sub: 13, rx: 12 };
  if (depth === 2) return { fs: 16, fw: 600, px: 14, py: 9, maxW: radial ? 160 : 310, sub: 12.5, rx: 10 };
  return { fs: 14.5, fw: 500, px: 12, py: 8, maxW: radial ? 136 : 290, sub: 12, rx: 9 };
}

export class MindMap {
  constructor(el, { onClick, onToggle, onHover } = {}) {
    this.el = el;
    this.cb = { onClick, onToggle, onHover };
    this.layout = 'h';
    this.theme = THEMES.dark;
    this.expanded = new Set();
    this.selected = null;
    this.focus = null;       // Set<id>：讲解聚焦时，其余节点变暗
    this.matches = new Set(); // 检索命中
    this.pos = new Map();     // 上一次渲染的位置，用于动画起点
    this.bottomPad = 0;

    this.svg = d3.select(el).append('svg').attr('role', 'img');
    const defs = this.svg.append('defs');
    const f = defs.append('filter').attr('id', 'glow').attr('x', '-40%').attr('y', '-60%').attr('width', '180%').attr('height', '220%');
    f.append('feGaussianBlur').attr('stdDeviation', 7).attr('result', 'b');
    const fm = f.append('feMerge'); fm.append('feMergeNode').attr('in', 'b'); fm.append('feMergeNode').attr('in', 'SourceGraphic');
    const g = defs.append('linearGradient').attr('id', 'rootGrad').attr('x1', 0).attr('y1', 0).attr('x2', 0).attr('y2', 1);
    this.rootStops = [g.append('stop').attr('offset', 0), g.append('stop').attr('offset', 1)];

    this.gz = this.svg.append('g');
    this.gGroups = this.gz.append('g');
    this.gLinks = this.gz.append('g');
    this.gNodes = this.gz.append('g');
    this.zoom = d3.zoom().scaleExtent([0.12, 3]).on('zoom', e => this.gz.attr('transform', e.transform));
    this.svg.call(this.zoom).on('dblclick.zoom', null);
  }

  setModel(model) { this.model = model; this.clear(); }
  clear() { this.pos.clear(); [this.gGroups, this.gLinks, this.gNodes].forEach(g => g.selectAll('*').remove()); }
  setTheme(name) { this.theme = THEMES[name] || THEMES.dark; }

  /* ---------- 展开状态 ---------- */
  /** 展开到某一科判层级（rank）：凡有下级 rank ≤ r 的节点都展开 */
  expandTo(r) {
    this.expanded = new Set();
    const M = this.model;
    for (const inf of M.info.values())
      if (inf.node.children?.some(c => M.get(c.id).rank <= r)) this.expanded.add(inf.id);
  }
  reveal(id) { for (const a of this.model.ancestors(id)) this.expanded.add(a); }
  expandDown(id, levels) {
    const go = (nid, l) => {
      const ch = this.model.children(nid);
      if (!ch.length || l <= 0) return;
      this.expanded.add(nid);
      ch.forEach(c => go(c.id, l - 1));
    };
    go(id, levels);
  }
  isVisible(id) { return this.model.ancestors(id).every(a => this.expanded.has(a)); }
  visibleAncestor(id) {
    let cur = id;
    while (cur && !this.isVisible(cur)) cur = this.model.parentOf(cur);
    return cur;
  }

  /* ---------- 尺寸测量 ---------- */
  measure(n) {
    const radial = this.layout === 'radial';
    const s = style(n.depth, radial), d = n.data;
    const chipW = d.label ? tw(d.label, 12, 700, SANS) + 14 : 0;
    const gap = chipW ? 8 : 0;
    const ls = n.depth <= 1 ? 1.5 : 0.5;
    const t = clip(firstLine(d.title), s.fs, s.fw, s.maxW - chipW - gap, SERIF, ls);
    const sub = !radial && d.subtitle ? clip(d.subtitle, s.sub, 400, s.maxW) : null;
    const w = Math.max(chipW + gap + tw(t, s.fs, s.fw, SERIF, ls), sub ? tw(sub, s.sub) : 0) + s.px * 2;
    const h = s.fs * 1.3 + (sub ? s.sub * 1.4 + 3 : 0) + s.py * 2;
    n.box = { w, h, t, sub, chipW, gap, s };
  }

  layoutH(root) {
    d3.tree().nodeSize([1, 1])
      .separation((a, b) => (a.box.h + b.box.h) / 2 + (a.parent === b.parent ? 14 : 30))(root);
    root.each(n => {
      n.py = n.x;
      n.px = n.parent ? n.parent.px + n.parent.box.w + HGAP : 0;
      n.tx = n.px; n.ty = n.py - n.box.h / 2;
      n.ox = n.px + n.box.w; n.oy = n.py; n.ix = n.px; n.iy = n.py;
    });
  }

  layoutRadial(root) {
    const maxW = [];
    root.each(n => { maxW[n.depth] = Math.max(maxW[n.depth] || 0, n.box.w); });
    const r = [0];
    for (let d = 1; d < maxW.length; d++) r[d] = r[d - 1] + (maxW[d - 1] / 2 + maxW[d] / 2) * 0.8 + 70;
    const need = root.leaves().length * 64 / (2 * Math.PI);
    const last = r[r.length - 1] || 1;
    if (need > last) for (let d = 1; d < r.length; d++) r[d] *= need / last;
    d3.tree().size([2 * Math.PI, 1]).separation((a, b) => (a.parent === b.parent ? 1 : 2) / Math.max(1, a.depth))(root);
    root.each(n => {
      n.a = n.depth ? n.x : 0; n.r = r[n.depth];
      const cx = n.r * Math.sin(n.a), cy = -n.r * Math.cos(n.a);
      n.tx = cx - n.box.w / 2; n.ty = cy - n.box.h / 2;
      n.ox = n.ix = cx; n.oy = n.iy = cy;
    });
  }

  colorOf(id) {
    const inf = this.model.get(id);
    if (!inf || inf.depth === 0) return this.theme.root[0];
    return this.theme.branch[inf.branch % this.theme.branch.length];
  }

  linkPath(s, t) {
    if (this.layout === 'radial') {
      return d3.linkRadial().angle(d => d.a).radius(d => d.r)({ source: s, target: t });
    }
    const x0 = s.ox + (s.hasKids ? 10 : 0), y0 = s.oy, x1 = t.ix, y1 = t.iy, mx = (x0 + x1) / 2;
    return `M${x0},${y0}C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
  }

  /* ---------- 渲染 ---------- */
  render({ animate = true } = {}) {
    const T = this.theme, self = this, M = this.model;
    this.rootStops[0].attr('stop-color', T.root[0]);
    this.rootStops[1].attr('stop-color', T.root[1]);
    const root = d3.hierarchy(M.root, d => (this.expanded.has(d.id) ? d.children : null));
    root.each(n => { this.measure(n); n.hasKids = !!n.data.children?.length; n.color = this.colorOf(n.data.id); });
    if (this.layout === 'radial') this.layoutRadial(root); else this.layoutH(root);
    this.root = root;
    this.nodes = root.descendants();
    this.byId = new Map(this.nodes.map(n => [n.data.id, n]));
    const selPath = new Set(this.selected && this.byId.has(this.selected) ? M.get(this.selected).path : []);
    const dur = animate ? 600 : 0;
    const tr = this.svg.transition().duration(dur).ease(d3.easeCubicOut);
    const prevOf = id => this.pos.get(this.visibleAncestorIn(id, this.pos)) || null;
    const nowOf = id => this.byId.get(this.visibleAncestor(id));
    const op = id => (this.focus && !this.focus.has(id) ? 0.2 : 1);

    // —— 连线 ——
    const links = this.gLinks.selectAll('path.link').data(root.links(), d => d.target.data.id);
    links.enter().append('path').attr('class', 'link').attr('fill', 'none').attr('stroke-linecap', 'round')
      .attr('d', d => { const p = prevOf(d.source.data.id) || d.source; return this.linkPath(p, p); })
      .attr('stroke-opacity', 0)
      .merge(links)
      .classed('flow', d => selPath.has(d.target.data.id))
      .attr('stroke', d => d.target.color)
      .attr('stroke-width', d => Math.max(1.5, 5.2 - d.target.depth * 0.9) + (selPath.has(d.target.data.id) ? 1.2 : 0))
      .transition(tr)
      .attr('d', d => this.linkPath(d.source, d.target))
      .attr('stroke-opacity', d => T.linkOpacity * op(d.target.data.id));
    links.exit().transition(tr)
      .attr('d', d => { const p = nowOf(d.source.data.id) || d.source; return this.linkPath(p, p); })
      .attr('stroke-opacity', 0).remove();

    // —— 节点 ——
    const nodes = this.gNodes.selectAll('g.node').data(this.nodes, d => d.data.id);
    const enter = nodes.enter().append('g').attr('class', 'node').attr('opacity', 0)
      .attr('transform', d => {
        const p = d.parent ? prevOf(d.parent.data.id) : null;
        return p ? `translate(${p.ox},${p.oy - d.box.h / 2}) scale(.6)` : `translate(${d.tx},${d.ty})`;
      });
    enter.append('rect').attr('class', 'bg');
    enter.append('rect').attr('class', 'chip');
    enter.append('text').attr('class', 'chipt');
    enter.append('text').attr('class', 'title');
    enter.append('text').attr('class', 'sub');
    enter.append('circle').attr('class', 'dot');
    const bd = enter.append('g').attr('class', 'badge');
    bd.append('circle'); bd.append('text');
    enter.append('title');

    const all = enter.merge(nodes);
    all.each(function (d) { self.paint(d3.select(this), d); })
      .classed('sel', d => d.data.id === this.selected)
      .on('click', (e, d) => { e.stopPropagation(); this.cb.onClick?.(d.data.id); })
      .on('pointerenter', (e, d) => this.cb.onHover?.(d.data.id))
      .on('pointerleave', () => this.cb.onHover?.(null));
    all.select('.badge').on('click', (e, d) => { e.stopPropagation(); this.cb.onToggle?.(d.data.id); });
    all.transition(tr).attr('transform', d => `translate(${d.tx},${d.ty})`).attr('opacity', d => op(d.data.id));
    nodes.exit().transition(tr)
      .attr('transform', function (d) {
        const p = nowOf(d.data.id);
        return p ? `translate(${p.ox - 20},${p.oy - 10}) scale(.4)` : d3.select(this).attr('transform');
      })
      .attr('opacity', 0).remove();

    this.renderGroups(dur);
    this.pos = new Map(this.nodes.map(n => [n.data.id, { ox: n.ox, oy: n.oy, ix: n.ix, iy: n.iy, tx: n.tx, ty: n.ty, a: n.a, r: n.r, hasKids: n.hasKids }]));
  }

  visibleAncestorIn(id, map) {
    let cur = id;
    while (cur && !map.has(cur)) cur = this.model.parentOf(cur);
    return cur;
  }

  paint(g, d) {
    const T = this.theme, b = d.box, s = b.s, c = d.color, depth = d.depth;
    const id = d.data.id, sel = id === this.selected, hit = this.matches.has(id);
    let fill, stroke, text, chipFill, chipText, sw = 1.2;
    if (depth === 0) { fill = 'url(#rootGrad)'; stroke = T.root[1]; text = T.rootText; chipFill = 'rgba(255,255,255,.25)'; chipText = T.rootText; }
    else if (depth === 1) { fill = c; stroke = mix(c, '#000', 0.15); text = '#fff'; chipFill = 'rgba(255,255,255,.24)'; chipText = '#fff'; }
    else if (depth === 2) { fill = mix(T.card, c, T.glow ? 0.3 : 0.2); stroke = c; text = T.text; chipFill = c; chipText = '#fff'; sw = 1.5; }
    else { fill = mix(T.card, c, T.glow ? 0.1 : 0.05); stroke = mix(T.card, c, 0.55); text = T.text; chipFill = mix(T.card, c, 0.3); chipText = T.glow ? mix(c, '#fff', 0.35) : mix(c, '#000', 0.2); }
    if (sel) { stroke = T.sel; sw = 2.6; }
    else if (hit) { stroke = T.sel; sw = 2; }

    g.select('.bg').attr('width', b.w).attr('height', b.h).attr('rx', s.rx)
      .attr('fill', fill).attr('stroke', stroke).attr('stroke-width', sw)
      .attr('stroke-dasharray', hit && !sel ? '5 3' : null)
      .attr('filter', (T.glow && depth <= 1) || sel ? 'url(#glow)' : null);
    const cy = s.py + s.fs * 0.65;
    g.select('.chip').attr('display', d.data.label ? null : 'none')
      .attr('x', s.px).attr('y', cy - 10).attr('width', b.chipW).attr('height', 20).attr('rx', 10).attr('fill', chipFill);
    g.select('.chipt').attr('display', d.data.label ? null : 'none')
      .attr('x', s.px + b.chipW / 2).attr('y', cy).attr('text-anchor', 'middle').attr('dominant-baseline', 'central')
      .attr('font-family', SANS).attr('font-size', 12).attr('font-weight', 700).attr('fill', chipText).text(d.data.label || '');
    g.select('.title').attr('x', s.px + b.chipW + b.gap).attr('y', cy).attr('dominant-baseline', 'central')
      .attr('font-family', SERIF).attr('font-size', s.fs).attr('font-weight', s.fw).attr('fill', text)
      .attr('letter-spacing', depth <= 1 ? 1.5 : 0.5).text(b.t);
    g.select('.sub').attr('display', b.sub ? null : 'none')
      .attr('x', s.px).attr('y', s.py + s.fs * 1.3 + 3 + s.sub * 0.7).attr('dominant-baseline', 'central')
      .attr('font-family', SERIF).attr('font-size', s.sub).attr('fill', depth === 1 ? 'rgba(255,255,255,.85)' : T.muted).text(b.sub || '');
    const hasNote = !!d.data.note, hasText = this.model.get(id)?.own.size > 0;
    g.select('.dot').attr('display', hasNote || hasText ? null : 'none')
      .attr('cx', b.w - 7).attr('cy', 7).attr('r', 3)
      .attr('fill', hasNote ? T.sel : (depth === 1 ? '#fff' : c)).attr('opacity', 0.9);
    const bd = g.select('.badge').attr('display', d.hasKids ? null : 'none')
      .attr('transform', this.layout === 'radial' ? `translate(${b.w / 2},${b.h})` : `translate(${b.w},${b.h / 2})`);
    const open = this.expanded.has(id);
    const n = d.data.children?.length || 0;
    bd.select('circle').attr('r', 10).attr('fill', open ? T.card : c).attr('stroke', c).attr('stroke-width', 1.5);
    bd.select('text').attr('text-anchor', 'middle').attr('dominant-baseline', 'central')
      .attr('font-family', SANS).attr('font-size', open ? 14 : 11).attr('font-weight', 700)
      .attr('fill', open ? c : '#fff').text(open ? '−' : n);
    const full = (d.data.label ? d.data.label + ' ' : '') + d.data.title + (d.data.subtitle ? '｜' + d.data.subtitle : '');
    g.select('title').text(full);
  }

  renderGroups(dur) {
    this.gGroups.selectAll('*').remove();
    if (this.layout !== 'h') return;
    const T = this.theme;
    for (const n of this.nodes) {
      const groups = n.data.groups;
      if (!groups || !n.children) continue;
      for (const g of groups) {
        const kids = n.children.slice(g.from, g.to + 1);
        if (!kids.length) continue;
        const top = d3.min(kids, k => k.ty) - 2;
        const bot = d3.max(kids, k => k.ty + k.box.h) + 2;
        const right = d3.max(kids.flatMap(k => k.descendants()), k => k.tx + k.box.w + (k.hasKids ? 12 : 0)) + 14;
        const c = g.color || n.color;
        const w = Math.min(11, (bot - top) / 4), m = (top + bot) / 2;
        const op = this.focus && !this.focus.has(n.data.id) ? 0.2 : 1;
        const gg = this.gGroups.append('g').attr('opacity', 0);
        gg.append('path').attr('fill', 'none').attr('stroke', c).attr('stroke-width', 2).attr('stroke-linecap', 'round')
          .attr('d', `M${right},${top}Q${right + w},${top} ${right + w},${top + w}L${right + w},${m - w}Q${right + w},${m} ${right + 2 * w},${m}Q${right + w},${m} ${right + w},${m + w}L${right + w},${bot - w}Q${right + w},${bot} ${right},${bot}`);
        const lines = wrap(g.title, 13, 250, 4);
        const lw = d3.max(lines, l => tw(l, 13)) + 20, lh = lines.length * 19 + 12;
        const lx = right + 2 * w + 8, ly = m - lh / 2;
        gg.append('rect').attr('x', lx).attr('y', ly).attr('width', lw).attr('height', lh).attr('rx', 9)
          .attr('fill', mix(T.card, c, 0.22)).attr('stroke', c).attr('stroke-width', 1.2);
        lines.forEach((l, i) => gg.append('text').attr('x', lx + 10).attr('y', ly + 6 + 19 * i + 10)
          .attr('dominant-baseline', 'central').attr('font-family', SERIF).attr('font-size', 13).attr('fill', T.text).text(l));
        gg.append('title').text(g.title);
        gg.transition().delay(dur * 0.6).duration(400).attr('opacity', op);
      }
    }
  }

  /* ---------- 镜头 ---------- */
  bbox(ids) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const id of ids) {
      const n = this.byId.get(id); if (!n) continue;
      x0 = Math.min(x0, n.tx); y0 = Math.min(y0, n.ty);
      x1 = Math.max(x1, n.tx + n.box.w + 14); y1 = Math.max(y1, n.ty + n.box.h);
      if (this.layout === 'h' && n.parent?.data.groups) x1 = Math.max(x1, n.tx + n.box.w + 300); // 概要括号与说明
    }
    if (x0 === Infinity) return null;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  fitBox(b, { pad = 60, maxScale = 1.25, dur = 850 } = {}) {
    if (!b) return;
    const W = this.el.clientWidth, H = this.el.clientHeight - this.bottomPad;
    let k = Math.min(maxScale, (W - pad * 2) / Math.max(b.w, 1), (H - pad * 2) / Math.max(b.h, 1));
    k = Math.max(0.12, k);
    const t = d3.zoomIdentity.translate(W / 2 - k * (b.x + b.w / 2), H / 2 - k * (b.y + b.h / 2)).scale(k);
    this.svg.transition().duration(dur).ease(d3.easeCubicInOut).call(this.zoom.transform, t);
  }
  fitAll(opts) {
    const b = this.bbox(this.nodes.map(n => n.data.id));
    if (b && this.layout === 'h') {
      try { const gb = this.gGroups.node().getBBox(); if (gb.width) b.w = Math.max(b.w, gb.x + gb.width - b.x); } catch (e) { /* 未渲染时忽略 */ }
    }
    this.fitBox(b, opts);
  }
  fitIds(ids, opts) { this.fitBox(this.bbox(ids), opts); }
  /** 若目标不在视野内，平移（必要时缩小）让它进入视野 */
  ensureVisible(ids) {
    const b = this.bbox(ids); if (!b) return;
    const t = d3.zoomTransform(this.svg.node());
    const W = this.el.clientWidth, H = this.el.clientHeight - this.bottomPad, m = 40;
    const sx0 = t.applyX(b.x), sy0 = t.applyY(b.y), sx1 = t.applyX(b.x + b.w), sy1 = t.applyY(b.y + b.h);
    if (sx0 >= m && sy0 >= m && sx1 <= W - m && sy1 <= H - m) return;
    if (b.w * t.k > W - 2 * m || b.h * t.k > H - 2 * m) return this.fitBox(b, { maxScale: t.k, dur: 700 });
    let dx = 0, dy = 0;
    if (sx0 < m) dx = m - sx0; else if (sx1 > W - m) dx = W - m - sx1;
    if (sy0 < m) dy = m - sy0; else if (sy1 > H - m) dy = H - m - sy1;
    this.svg.transition().duration(600).ease(d3.easeCubicOut).call(this.zoom.translateBy, dx / t.k, dy / t.k);
  }
  zoomBy(f) { this.svg.transition().duration(300).call(this.zoom.scaleBy, f); }
  subtreeIds(id) {
    const n = this.byId.get(id); return n ? n.descendants().map(x => x.data.id) : [id];
  }

  /* ---------- 导出 ---------- */
  exportSVG() {
    const b = this.bbox(this.nodes.map(n => n.data.id));
    try { const gb = this.gGroups.node().getBBox(); if (gb.width) b.w = Math.max(b.w, gb.x + gb.width - b.x); } catch (e) { /* ignore */ }
    const pad = 40;
    const clone = this.svg.node().cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('viewBox', `${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}`);
    clone.setAttribute('width', b.w + pad * 2); clone.setAttribute('height', b.h + pad * 2);
    clone.querySelector('g').removeAttribute('transform');
    clone.querySelectorAll('.link').forEach(p => { p.removeAttribute('class'); });
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    Object.entries({ x: b.x - pad, y: b.y - pad, width: b.w + pad * 2, height: b.h + pad * 2, fill: this.theme.bg })
      .forEach(([k, v]) => bg.setAttribute(k, v));
    clone.insertBefore(bg, clone.querySelector('g'));
    return { svg: new XMLSerializer().serializeToString(clone), w: b.w + pad * 2, h: b.h + pad * 2 };
  }
}
