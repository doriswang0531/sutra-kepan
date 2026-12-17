// 科判导图渲染器（D3 + SVG）
// - 两种布局：横向（h，类似 XMind 逻辑图）与放射（radial）
// - 展开 / 收起带动画；括号式圆角连线；概要括号（groups）；讲解聚焦（其余变暗）
// - 颜色全部写在 SVG 属性上，方便导出 PNG / SVG
import { firstLine } from './model.js';

const d3 = window.d3;

export const THEMES = {
  // 亮色：XMind「Energy」原样（见 docs/reference/xmind-theme.json）
  light: {
    bg: '#FFFFFF', text: '#0D0D0D', muted: '#6B6B6B', card: '#FFFFFF', longFill: '#F2F2F2',
    branch: ['#F22816', '#F2B807', '#233ED9', '#FF6F00', '#A34075', '#1A9E5C'],
    root: ['#1A227E', '#1A227E'], rootText: '#FFFFFF', summary: '#233ED9', hit: '#F2B807', accent: '#233ED9',
    sel: '#233ED9', linkOpacity: 1, glow: false,
  },
  // 暗色：同色相调亮
  dark: {
    bg: '#1C1D21', text: '#ECECEC', muted: '#9A9A9A', card: '#1C1D21', longFill: '#2A2B30',
    branch: ['#FF4A3A', '#F2B807', '#5B74FF', '#FF8A33', '#C45E97', '#2FBF75'],
    root: ['#3949AB', '#3949AB'], rootText: '#FFFFFF', summary: '#5B74FF', hit: '#F2B807', accent: '#5B74FF',
    sel: '#5B74FF', linkOpacity: 1, glow: false,
  },
};

// 导图配色方案：第 1、2、3…个 A 级分支依次取色，不够就循环（只影响分支色）
export const PALETTES = [
  { id: 'classic', name: '经典', colors: null }, // null = 主题自带（亮 / 暗各一套）
  { id: 'rainbow', name: '缤纷', colors: ['#F9423A', '#F6A04D', '#F3D321', '#00BC7B', '#486AFF', '#4D49BE'] },
  { id: 'bloom', name: '繁花', colors: ['#FA8155', '#FFAD36', '#B7C82B', '#0098B9', '#7574BC', '#A165A8'] },
  { id: 'sunset', name: '暖阳', colors: ['#A61D39', '#C53F4D', '#FA8155', '#FFA787', '#FFBE71', '#F2D96E'] },
  { id: 'ocean', name: '海蓝', colors: ['#0D47A1', '#1976D2', '#2196F3'] },
  { id: 'pastel', name: '粉彩', colors: ['#E7C2C0', '#F3D4B2', '#A8D4CC'] },
  { id: 'earth', name: '大地', colors: ['#745C5C', '#4C5765', '#76B18A', '#9DB6A5', '#CEBBA8'] },
  { id: 'dusk', name: '暮色', colors: ['#0B5D99', '#534E96', '#7B4083', '#A23E6A', '#C34150'] },
  { id: 'coral', name: '珊瑚', colors: ['#FFA787', '#F19896', '#DEC4CA', '#5BAFC4', '#FFBE71'] },
  { id: 'forest', name: '森林', colors: ['#D3BD6C', '#ADB66B', '#76B18A', '#54A39B'] },
];
export const paletteColors = (id, themeName = 'light') => PALETTES.find(p => p.id === id)?.colors || THEMES[themeName].branch.slice(0, 3);
// 对比度（WCAG）：不足时沿 HSL 亮度加深（浅底）或调亮（深底）
const lum = c => { const r = d3.rgb(c); return [r.r, r.g, r.b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0); };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export function readable(c, bg, min = 4.5) {
  if (contrast(c, bg) >= min) return c;
  const h = d3.hsl(c), dark = lum(bg) < 0.2;
  for (let i = 0; i < 40 && contrast(h.formatHex(), bg) < min; i++) h.l = Math.max(0, Math.min(1, h.l + (dark ? 0.025 : -0.025)));
  return h.formatHex();
}

const sq = d => d.replace(/Q[-\d.e]+,[-\d.e]+ [-\d.e]+,[-\d.e]+/g, '');
const SERIF = '"Noto Serif SC","Source Han Serif SC","Noto Serif CJK SC","Songti SC","STSong","SimSun",serif';
const SANS = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",sans-serif';
const STUB = 10;   // 展开按钮之后到主干的引线
const TWIG = 16;   // 主干到子节点的横枝
const BADGE = 17;  // 节点右缘到展开按钮外缘
const HGAP = BADGE + STUB + TWIG;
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

const LONG = 20; // 标题超过约 20 字 → XMind 式长文字块
// 注释换行：保留原有分段，不限行数
function wrapAll(text, size, maxW) {
  const out = [];
  for (const para of text.split(/\n+/)) {
    let cur = '';
    for (const ch of para) {
      if (cur && tw(cur + ch, size) > maxW) { out.push(cur); cur = ch; } else cur += ch;
    }
    if (cur) out.push(cur);
  }
  return out;
}
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)');
const NOTE_MAX = 8; // 超过 8 行折叠，块内「展开全文」

function style(depth, radial, long) {
  if (depth === 0) return { fs: 24, fw: 700, px: 20, py: 12, maxW: 380, sub: 13, rx: 6, lines: 1 };
  if (long) return { fs: 12.5, fw: 400, px: 10, py: 8, maxW: radial ? 200 : 260, sub: 11.5, rx: 4, lines: 4, long: true };
  if (depth === 1) return { fs: 18, fw: 700, px: 6, py: 6, maxW: radial ? 190 : 330, sub: 12.5, rx: 6, lines: 1 };
  return { fs: 14, fw: 400, px: 6, py: 5, maxW: radial ? 150 : 290, sub: 12, rx: 6, lines: 1 };
}

export class MindMap {
  constructor(el, { onClick, onToggle, onHover, onNote, onGroup, onGroups, onRail } = {}) {
    this.el = el;
    this.cb = { onClick, onToggle, onHover, onNote, onGroup, onGroups, onRail };
    this.layout = 'h';
    this.arrange = 'top';     // 横排的排列方式：top 顶对齐（固定层级列）| center 居中（XMind 式）
    this.theme = THEMES.dark;
    this.palette = 'classic';
    this.expanded = new Set();
    this.selected = null;
    this.focus = null;       // Set<id>：讲解聚焦时，其余节点变暗
    this.matches = new Set(); // 检索命中
    this.pos = new Map();     // 上一次渲染的位置，用于动画起点
    this.bottomPad = 0;
    // 注释与概要：导图上可以揭开的一层，只有“显示 / 隐藏”两种状态
    this.level = 'gang';          // 三档：gang 纲（都隐藏）| zhu 注（全部注释）| quan 全（注释 + 概要）
    this.noteOv = new Map();      // 单独揭开 / 收起：节点 id → true/false（覆盖档位）
    this.groupOv = new Map();     // "<父节点id>#<序号>" → true/false
    this.layers = {               // 额外揭开层：讲解路线（板书式累积）、检索命中
      tour: { notes: new Set(), groups: new Set() },
      search: { notes: new Set(), groups: new Set() },
    };
    this.noteFull = new Set();    // 长注释已“展开全文”
    this.shownGroups = new Set(); // 上一次渲染时已显示的概要（新出现的才做描画动画）
    this.shownNotes = new Set();

    this.svg = d3.select(el).append('svg').attr('role', 'img');
    this.gz = this.svg.append('g');
    this.gGroups = this.gz.append('g');
    this.gLinks = this.gz.append('g');
    this.gBr = this.gz.append('g');
    this.gSel = this.gz.append('g');
    this.gNodes = this.gz.append('g');
    this.zoom = d3.zoom().scaleExtent([0.12, 3]).on('zoom', e => { this.gz.attr('transform', e.transform); if (e.sourceEvent) this.userMoved = true; this.drawRail(); });
    this.svg.call(this.zoom).on('dblclick.zoom', null);
    // 题签栏（横排）：HTML 层固定在画面最左侧，不随缩放平移；总干与 A 级横线画在屏幕坐标的 SVG 层
    this.railSvg = d3.select(el).append('svg').attr('class', 'rail-lines').attr('aria-hidden', 'true');
    this.rail = d3.select(el).append('div').attr('class', 'rail').attr('role', 'button').attr('tabindex', '-1')
      .on('click', e => { e.stopPropagation(); this.cb.onRail?.(); });
    this.railName = this.rail.append('span').attr('class', 'rail-name');
    this.railNames = { full: '', short: '' };
  }

  setModel(model) { this.model = model; this.clear(); }
  clear() { this.pos.clear(); this.base = null; [this.gGroups, this.gLinks, this.gBr, this.gSel, this.gNodes].forEach(g => g.selectAll('*').remove()); }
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

  /* ---------- 注释 / 概要的显示状态 ---------- */
  static hasNote(d) { return !!(d?.note && d.note.trim()); }
  inLayer(kind, k) { return Object.values(this.layers).some(L => L[kind].has(k)); }
  noteShown(id) {
    const d = this.model.get(id)?.node;
    if (!MindMap.hasNote(d)) return false;
    if (this.noteOv.has(id)) return this.noteOv.get(id);
    return this.level !== 'gang' || this.inLayer('notes', id);
  }
  groupShown(key) {
    if (this.groupOv.has(key)) return this.groupOv.get(key);
    return this.level === 'quan' || this.inLayer('groups', key);
  }
  groupKeys(id) { return (this.model.get(id)?.node.groups || []).map((g, i) => `${id}#${i}`); }
  setNote(id, on) { this.noteOv.set(id, on); }
  setGroup(key, on) { this.groupOv.set(key, on); }
  toggleNote(id) { this.setNote(id, !this.noteShown(id)); }
  /** 「概」标记：该节点的概要全部揭开 / 全部收起 */
  toggleGroups(id) { const ks = this.groupKeys(id), on = !ks.some(k => this.groupShown(k)); ks.forEach(k => this.setGroup(k, on)); }
  setLevel(lv) { this.level = lv; this.noteOv.clear(); this.groupOv.clear(); this.noteFull.clear(); }

  /* ---------- 尺寸测量 ---------- */
  measure(n) {
    const radial = this.layout === 'radial', d = n.data;
    const title = firstLine(d.title);
    const s = style(n.depth, radial, n.depth > 0 && [...title].length > LONG);
    const lw = d.label ? tw(d.label, s.fs, 700, SERIF) : 0;
    const gap = lw ? s.fs * 0.4 : 0;
    const ls = n.depth <= 1 ? 1 : 0.3;
    const lines = s.long
      ? wrap(title, s.fs, s.maxW - lw - gap, s.lines)
      : [clip(title, s.fs, s.fw, s.maxW - lw - gap, SERIF, ls)];
    const lh = s.fs * 1.45;
    const sub = !radial && d.subtitle ? clip(d.subtitle, s.sub, 400, s.maxW) : null;
    const tW = Math.max(...lines.map(l => tw(l, s.fs, s.fw, SERIF, ls)));
    // 「注」「概」小标记：跟在标题第一行后（只在屏幕上显示，导出时去掉）
    const hasNote = n.depth > 0 && MindMap.hasNote(d);
    const hasGroups = !radial && !!d.groups?.length && !!n.children;
    const iconS = Math.round(Math.max(11, s.fs * 0.75));
    let ix = s.px + lw + gap + tw(lines[0], s.fs, s.fw, SERIF, ls) + 5;
    const icon = hasNote ? { x: ix, s: iconS } : null;
    if (hasNote) ix += iconS + 2 + 3;
    const gicon = hasGroups ? { x: ix, s: iconS } : null;
    const iconW = (hasNote ? 5 + iconS + 2 : 0) + (hasGroups ? (hasNote ? 3 : 5) + iconS + 2 : 0);
    let w = Math.max(lw + gap + tW + iconW, sub ? tw(sub, s.sub) : 0) + s.px * 2;
    let h = lh * lines.length + (sub ? s.sub * 1.4 + 2 : 0) + s.py * 2;
    const anchor = radial ? null : s.py + lh * lines.length / 2; // 连线接在标题行
    // 展开的注释块：标题下方浅灰小块
    let note = null;
    if (hasNote && (this._forceNote || this.noteShown(d.id))) {
      const fs = 12.5, nlh = fs * 1.5, pad = 8, maxW = radial ? 220 : 280;
      let nl = wrapAll(d.note.trim(), fs, maxW - pad * 2);
      const long = nl.length > NOTE_MAX, full = this.noteFull.has(d.id);
      if (long && !full) { nl = nl.slice(0, NOTE_MAX); nl[NOTE_MAX - 1] = clip(nl[NOTE_MAX - 1] + '……', fs, 400, maxW - pad * 2); }
      const more = long ? (full ? '收起 ▴' : '展开全文 ▾') : null;
      const nw = Math.max(...nl.map(l => tw(l, fs)), more ? tw(more, 12) : 0) + pad * 2;
      note = { lines: nl, more, fs, lh: nlh, pad, x: s.px, y: h - s.py + 4, w: nw, h: (nl.length + (more ? 1 : 0)) * nlh + pad * 2 - 2 };
      h = note.y + note.h + s.py;
      w = Math.max(w, note.x + note.w + s.px);
    }
    n.box = { w, h, lines, lh, sub, lw, gap, ls, s, icon, gicon, note, anchor: anchor ?? h / 2 };
  }

  /** 全树（含未展开）的基准尺寸：每级列宽、每科"顶端到标题行"的距离。与展开、揭开状态无关，只算一次。 */
  baseLayout() {
    if (this.base) return this.base;
    const M = this.model, colW = [], up = new Map();
    this._forceNote = true; // 列宽按注释揭开时的宽度预留，揭开注释也不挪列
    for (const inf of M.info.values()) {
      const n = { depth: inf.depth, data: inf.node };
      this.measure(n);
      colW[inf.rank] = Math.max(colW[inf.rank] || 0, n.box.w);
      up.set(inf.id, n.box.anchor);
    }
    this._forceNote = false;
    // up：本科及其首个下级（递归）标题行以上需要的高度 —— 预先按全树算，展开时上方不挪
    const fu = id => {
      const k = M.children(id), a = up.get(id);
      const v = k.length ? Math.max(a, fu(k[0].id)) : a;
      up.set(id, v); return v;
    };
    fu(M.root.id);
    const colX = [0];
    for (let r = 1; r < colW.length; r++) colX[r] = colX[r - 1] + (colW[r - 1] || 0) + HGAP;
    return (this.base = { colW, colX, up });
  }

  layoutH(root) { return this.arrange === 'center' ? this.layoutCenter(root) : this.layoutTop(root); }

  layoutCenter(root) {
    // XMind 式：子树按高度纵向堆叠，父节点的标题行对齐到子节点（首末）标题行的中间，保证不重叠。
    // span：子树总高；up：子树顶端到本节点标题行（锚点）的距离。
    const GAP = 8;
    const measureSpan = n => {
      const a = n.box.anchor, h = n.box.h;
      if (!n.children) { n.span = h; n.up = a; return; }
      n.children.forEach(measureSpan);
      let y = 0; const anchors = [];
      for (const c of n.children) { anchors.push(y + c.up); y += c.span + GAP; }
      const kidsH = y - GAP, kidsMid = (anchors[0] + anchors[anchors.length - 1]) / 2;
      const top = Math.min(-a, -kidsMid), bot = Math.max(h - a, kidsH - kidsMid);
      n.span = bot - top; n.up = -top; n.kidsMid = kidsMid;
    };
    measureSpan(root);
    const place = (n, top) => {
      n.x = top + n.up;
      if (!n.children) return;
      let y = n.x - n.kidsMid;
      for (const c of n.children) { place(c, y); y += c.span + GAP; }
    };
    place(root, 0);
    root.each(n => {
      n.py = n.x;
      n.px = n.parent ? n.parent.px + n.parent.box.w + HGAP : 0;
      n.tx = n.px; n.ty = n.py - n.box.anchor;
      n.ox = n.px + n.box.w; n.oy = n.py; n.ix = n.px; n.iy = n.py;
    });
  }

  layoutTop(root) {
    // 顶对齐 + 固定层级列：父节点标题行与第一个下级同一行，下级依次往下排；
    // 横向位置只由科判字母（rank）决定，展开 / 收起只影响下方内容。
    const GAP = 8, B = this.baseLayout(), M = this.model;
    const place = (n, top) => {
      const up = B.up.get(n.data.id), a = n.box.anchor;
      n.py = top + up;
      let bot = n.py - a + n.box.h;
      if (n.children) {
        const c0 = n.children[0];
        let y = n.py - B.up.get(c0.data.id);
        for (const c of n.children) { y = place(c, y) + GAP; }
        bot = Math.max(bot, y - GAP);
      }
      return bot;
    };
    place(root, 0);
    root.each(n => {
      n.px = B.colX[M.get(n.data.id).rank];
      n.tx = n.px; n.ty = n.py - n.box.anchor;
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
    const T = this.theme, cs = PALETTES.find(p => p.id === this.palette)?.colors;
    if (!cs) return T.branch[inf.branch % T.branch.length];
    const c = cs[inf.branch % cs.length];
    return T === THEMES.dark ? readable(c, T.bg) : c; // 暗色：太深的调亮
  }
  /** 文字用的分支色（序号、按钮数字等）：与背景对比度 ≥ 4.5 */
  inkOf(id) { return readable(this.colorOf(id), this.theme.bg); }

  linkPath(s, t) {
    if (this.layout === 'radial') {
      return d3.linkRadial().angle(d => d.a).radius(d => d.r)({ source: s, target: t });
    }
    const x0 = s.ox + (s.hasKids ? 17 : 0), y0 = s.oy, x1 = t.ix, y1 = t.iy, mx = (x0 + x1) / 2;
    return `M${x0},${y0}C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
  }

  /* ---------- 括号式连线（横向） ---------- */
  // 每个父节点一条 path：引线 + 竖直主干（两端圆角）+ 横枝。根节点各一级分支颜色不同，主干按分支切段，互不重叠。
  // 所有层级括号转角改为直角：去掉圆角的二次曲线段
  brackets(root) { return (this.arrange === 'center' ? this.bracketsCenter(root) : this.bracketsTop(root)).map(it => ({ ...it, d: sq(it.d) })); }
  elbow(p, c) { return sq(this.arrange === 'center' ? this.elbowCenter(p, c) : this.elbowTop(p, c)); }

  bracketsCenter(root) {
    const out = [];
    for (const p of root.descendants()) {
      const kids = p.children; if (!kids?.length) continue;
      const x0 = p.ox + BADGE, tx = x0 + STUB, py = p.oy;
      const w = p.depth === 0 ? 3 : 2, hw = w / 2;
      if (kids.length === 1) {
        const c = kids[0];
        out.push({ key: p.data.id, parent: p, color: c.color, width: w, ids: [p.data.id, c.data.id],
          d: Math.abs(c.iy - py) < 0.5 ? `M${x0},${py}H${c.ix}` : this.elbowCenter(p, c) });
        continue;
      }
      const ys = kids.map(k => k.iy);
      const gapMin = d3.min(ys.slice(1).map((y, i) => y - ys[i]));
      const r = 0;
      const yA = ys[0], yB = ys[ys.length - 1];
      const twig = k => `M${tx + hw},${k.iy}H${k.ix}`;
      if (p.depth > 0) {
        // 引线；主干一笔画成：顶端横枝 → 圆角 → 竖线 → 圆角 → 底端横枝；中间横枝从主干引出
        let d = `M${x0},${py}H${tx - hw}` + `M${kids[0].ix},${yA}H${tx + r}Q${tx},${yA} ${tx},${yA + r}V${yB - r}Q${tx},${yB} ${tx + r},${yB}H${kids[kids.length - 1].ix}`;
        for (const k of kids.slice(1, -1)) d += twig(k);
        out.push({ key: p.data.id, parent: p, color: kids[0].color, width: w, ids: [p.data.id, ...kids.map(k => k.data.id)], d });
      } else {
        // 根：每个一级分支一段，主干从"离根更近的上一个分支"画到本分支
        const above = kids.filter(k => k.iy < py), below = kids.filter(k => k.iy >= py);
        const near = [...kids].sort((a, b) => Math.abs(a.iy - py) - Math.abs(b.iy - py))[0];
        out.push({ key: p.data.id + '#stub', parent: p, color: near.color, width: w, ids: [p.data.id, near.data.id], d: `M${x0},${py}H${tx - hw}` });
        const seg = (k, fromY, isEnd) => {
          const dir = Math.sign(k.iy - fromY) || 1;
          let d = isEnd
            ? `M${tx},${fromY}V${k.iy - dir * r}Q${tx},${k.iy} ${tx + r},${k.iy}H${k.ix}`
            : `M${tx},${fromY}V${k.iy}M${tx + hw},${k.iy}H${k.ix}`;
          out.push({ key: k.data.id, parent: p, color: k.color, width: w, ids: [k.data.id], d });
        };
        [...above].reverse().forEach((k, i, arr) => seg(k, i === 0 ? py : arr[i - 1].iy, i === arr.length - 1));
        below.forEach((k, i, arr) => seg(k, i === 0 ? py : arr[i - 1].iy, i === arr.length - 1));
      }
    }
    return out;
  }
  // 父 → 某一子的单条圆角折线（单子节点、选中路径用）
  elbowCenter(p, c) {
    const x0 = p.ox + BADGE, tx = x0 + STUB, py = p.oy, y = c.iy;
    if (Math.abs(y - py) < 0.5) return `M${x0},${py}H${c.ix}`;
    const dir = Math.sign(y - py), r = 0;
    return `M${x0},${py}H${tx - r}Q${tx},${py} ${tx},${py + dir * r}V${y - dir * r}Q${tx},${y} ${tx + r},${y}H${c.ix}`;
  }

  bracketsTop(root) {
    // 顶对齐括号：引线从父节点直通第一个下级；主干从第一个画到最后一个下级，只在下端圆角。
    // 根节点各一级分支颜色不同，主干按分支切段。
    const out = [];
    for (const p of root.descendants()) {
      const kids = p.children; if (!kids?.length) continue;
      const x0 = p.ox + BADGE, py = p.oy, tx = Math.min(...kids.map(k => k.ix)) - TWIG;
      const w = p.depth === 0 ? 3 : 2, hw = w / 2;
      const ys = kids.map(k => k.iy);
      const gapMin = kids.length > 1 ? d3.min(ys.slice(1).map((y, i) => y - ys[i])) : 16;
      const r = 0;
      const segs = kids.map((k, i) => {
        if (i === 0) return `M${x0},${py}H${k.ix}`;
        const y0 = ys[i - 1], y = k.iy;
        return i === kids.length - 1
          ? `M${tx},${y0}V${y - r}Q${tx},${y} ${tx + r},${y}H${k.ix}`
          : `M${tx},${y0}V${y}M${tx + hw},${y}H${k.ix}`;
      });
      if (p.depth > 0) out.push({ key: p.data.id, parent: p, color: kids[0].color, width: w, ids: [p.data.id, ...kids.map(k => k.data.id)], d: segs.join('') });
      else kids.forEach((k, i) => out.push({ key: i ? k.data.id : p.data.id + '#stub', parent: p, color: k.color, width: w, ids: i ? [k.data.id] : [p.data.id, k.data.id], d: segs[i] }));
    }
    return out;
  }
  // 父 → 某一子的单条折线（选中路径用）：引线到主干，向下，下端圆角
  elbowTop(p, c) {
    const x0 = p.ox + BADGE, py = p.oy, y = c.iy, tx = c.ix - TWIG;
    if (Math.abs(y - py) < 0.5) return `M${x0},${py}H${c.ix}`;
    const r = 0;
    return `M${x0},${py}H${tx}M${tx},${py}V${y - r}Q${tx},${y} ${tx + r},${y}H${c.ix}`;
  }

  /* ---------- 渲染 ---------- */
  render({ animate = true, dur: durOv } = {}) {
    const T = this.theme, self = this, M = this.model;
    if (this.railOn()) this.expanded.add(M.root.id); // 根节点由题签栏代替，始终展开
    const root = d3.hierarchy(M.root, d => (this.expanded.has(d.id) ? d.children : null));
    root.each(n => { this.measure(n); n.hasKids = !!n.data.children?.length; n.color = this.colorOf(n.data.id); });
    if (this.layout === 'radial') this.layoutRadial(root); else this.layoutH(root);
    this.root = root;
    this.nodes = root.descendants();
    const railOn = this.railOn();
    this.drawn = railOn ? this.nodes.filter(n => n.depth > 0) : this.nodes; // 横排：根节点由题签栏代替，导图中不画
    this.byId = new Map(this.nodes.map(n => [n.data.id, n]));
    const selPath = new Set(this.selected && this.byId.has(this.selected) ? M.get(this.selected).path : []);
    this.animOK = animate && !REDUCE.matches; // 尊重 prefers-reduced-motion
    const top = this.layout === 'h' && this.arrange !== 'center';
    const dur = this.animOK ? (durOv ?? (top ? 350 : 600)) : 0;
    this.dur = dur;
    const tr = this.svg.transition().duration(dur).ease(d3.easeCubicOut);
    const prevOf = id => this.pos.get(this.visibleAncestorIn(id, this.pos)) || null;
    const nowOf = id => this.byId.get(this.visibleAncestor(id));
    const op = id => (this.focus && !this.focus.has(id) ? 0.2 : 1);

    // —— 连线 ——
    if (this.layout === 'radial') {
      this.gBr.selectAll('*').remove();
      const links = this.gLinks.selectAll('path.link').data(root.links(), d => d.target.data.id);
      links.enter().append('path').attr('class', 'link').attr('fill', 'none').attr('stroke-linecap', 'round')
        .attr('d', d => { const p = prevOf(d.source.data.id) || d.source; return this.linkPath(p, p); })
        .attr('stroke-opacity', 0)
        .merge(links)
        .attr('stroke', d => d.target.color)
        .attr('stroke-width', d => (d.source.depth === 0 ? 3 : 2) + (selPath.has(d.target.data.id) ? 1 : 0))
        .transition(tr)
        .attr('d', d => this.linkPath(d.source, d.target))
        .attr('stroke-opacity', d => op(d.target.data.id));
      links.exit().transition(tr)
        .attr('d', d => { const p = nowOf(d.source.data.id) || d.source; return this.linkPath(p, p); })
        .attr('stroke-opacity', 0).remove();
    } else {
      this.gLinks.selectAll('path.link').remove();
      const items = this.brackets(root).filter(it => !railOn || it.parent.depth > 0);
      const opOf = it => (it.ids.some(id => op(id) === 1) ? 1 : 0.2);
      const shift = it => {
        const p = prevOf(it.parent.data.id), n = it.parent;
        return p && this.pos.has(it.parent.data.id) ? null : p ? `translate(${p.ox - n.ox},${p.oy - n.oy})` : null;
      };
      const br = this.gBr.selectAll('path.br').data(items, it => it.key);
      br.enter().append('path').attr('class', 'br').attr('fill', 'none').attr('stroke-linecap', 'butt').attr('stroke-linejoin', 'miter')
        .attr('d', it => it.d).attr('transform', shift).attr('stroke-opacity', 0)
        .merge(br)
        .attr('stroke', it => it.color).attr('stroke-width', it => it.width)
        .transition(tr)
        .attr('d', it => it.d).attr('transform', null)
        .attr('stroke-opacity', opOf);
      br.exit().transition(tr).attr('stroke-opacity', 0).remove();
      // 选中路径：在括号上叠一条加粗 1px 的同色线
      const selItems = [];
      for (const id of selPath) {
        const n = this.byId.get(id);
        if (n?.parent && !(railOn && n.parent.depth === 0)) selItems.push({ key: id, d: this.elbow(n.parent, n), color: n.color, width: (n.parent.depth === 0 ? 3 : 2) + 1, id });
      }
      const sp = this.gSel.selectAll('path').data(selItems, it => it.key);
      sp.enter().append('path').attr('fill', 'none').attr('stroke-linecap', 'butt').attr('stroke-linejoin', 'miter')
        .attr('stroke-opacity', 0).attr('d', it => it.d)
        .merge(sp)
        .attr('stroke', it => it.color).attr('stroke-width', it => it.width)
        .transition(tr).attr('d', it => it.d).attr('stroke-opacity', it => op(it.id));
      sp.exit().remove();
    }

    // —— 节点 ——
    const nodes = this.gNodes.selectAll('g.node').data(this.drawn, d => d.data.id);
    const enter = nodes.enter().append('g').attr('class', 'node').attr('opacity', 0)
      .attr('transform', d => {
        const p = d.parent ? prevOf(d.parent.data.id) : null;
        if (!p) return `translate(${d.tx},${d.ty})`;
        // 横排：从父节点处向右滑出（纵向已在终点）；放射：从父节点处放大
        return top ? `translate(${p.ox},${d.ty})` : `translate(${p.ox},${p.oy - d.box.h / 2}) scale(.6)`;
      });
    enter.append('rect').attr('class', 'bg');
    enter.append('rect').attr('class', 'hl');
    enter.append('rect').attr('class', 'hov');
    enter.append('text').attr('class', 'chipt');
    enter.append('text').attr('class', 'title');
    enter.append('text').attr('class', 'sub');
    enter.append('circle').attr('class', 'dot');
    const ni = enter.append('g').attr('class', 'nicon');
    ni.append('rect'); ni.append('text'); ni.append('title');
    const gi = enter.append('g').attr('class', 'gicon');
    gi.append('rect'); gi.append('text'); gi.append('title');
    const nb = enter.append('g').attr('class', 'nblock');
    nb.append('rect'); nb.append('text');
    nb.append('text').attr('class', 'nmore');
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
    all.select('.nicon').on('click', (e, d) => { e.stopPropagation(); this.cb.onNote?.(d.data.id); })
      .on('dblclick', e => e.stopPropagation());
    all.select('.gicon').on('click', (e, d) => { e.stopPropagation(); this.cb.onGroups?.(d.data.id); })
      .on('dblclick', e => e.stopPropagation());
    all.select('.nmore').on('click', (e, d) => {
      e.stopPropagation(); const id = d.data.id;
      if (this.noteFull.has(id)) this.noteFull.delete(id); else this.noteFull.add(id);
      this.render();
    });
    all.transition(tr).attr('transform', d => `translate(${d.tx},${d.ty})`).attr('opacity', d => op(d.data.id));
    nodes.exit().transition(tr)
      .attr('transform', function (d) {
        const p = nowOf(d.data.id);
        if (!p) return d3.select(this).attr('transform');
        return top ? `translate(${p.ox},${d.ty})` : `translate(${p.ox - 20},${p.oy - 10}) scale(.4)`;
      })
      .attr('opacity', 0).remove();

    this.renderGroups(dur);
    this.updateRail(dur);
    this.shownNotes = new Set(this.nodes.filter(n => n.box.note).map(n => n.data.id));
    this.pos = new Map(this.nodes.map(n => [n.data.id, { ox: n.ox, oy: n.oy, ix: n.ix, iy: n.iy, tx: n.tx, ty: n.ty, a: n.a, r: n.r, hasKids: n.hasKids }]));
  }

  visibleAncestorIn(id, map) {
    let cur = id;
    while (cur && !map.has(cur)) cur = this.model.parentOf(cur);
    return cur;
  }

  paint(g, d) {
    const T = this.theme, b = d.box, s = b.s, c = d.color, depth = d.depth, ink = depth ? this.inkOf(d.data.id) : c;
    const id = d.data.id, sel = id === this.selected, hit = this.matches.has(id);
    const isRoot = depth === 0;
    const text = isRoot ? T.rootText : T.text;
    // 底：只有根节点与长文字块有底色；其余无框
    g.select('.bg').attr('width', b.w).attr('height', b.h).attr('rx', s.rx).attr('stroke', 'none')
      .attr('fill', isRoot ? T.root[0] : s.long ? T.longFill : this.layout === 'radial' ? T.bg : 'none'); // 放射：画布色底遮住穿过的连线
    // 选中 / 命中浅底
    const hl = sel ? [c, 0.12] : hit ? [T.hit, 0.3] : null;
    g.select('.hl').attr('width', b.w).attr('height', b.h).attr('rx', s.rx)
      .attr('display', hl && !isRoot ? null : 'none')
      .attr('fill', hl ? hl[0] : 'none').attr('fill-opacity', hl ? hl[1] : 0);
    g.select('.hov').attr('width', b.w).attr('height', b.h).attr('rx', s.rx)
      .attr('fill', isRoot ? '#fff' : c).attr('fill-opacity', 0.06).attr('opacity', 0); // 写在属性上：导出图片时不显示
    const y0 = s.py + b.lh / 2;
    g.select('.chipt').attr('display', d.data.label ? null : 'none')
      .attr('x', s.px).attr('y', y0).attr('dominant-baseline', 'central')
      .attr('font-family', SERIF).attr('font-size', s.fs).attr('font-weight', 700)
      .attr('fill', isRoot ? T.rootText : ink).text(d.data.label || '');
    const tx = s.px + b.lw + b.gap;
    const tt = g.select('.title').attr('x', tx).attr('y', y0).attr('dominant-baseline', 'central')
      .attr('font-family', SERIF).attr('font-size', s.fs).attr('font-weight', s.fw).attr('fill', text)
      .attr('letter-spacing', b.ls).text(null);
    b.lines.forEach((l, i) => tt.append('tspan').attr('x', tx).attr('y', y0 + i * b.lh).text(l));
    g.select('.sub').attr('display', b.sub ? null : 'none')
      .attr('x', s.px).attr('y', s.py + b.lh * b.lines.length + 2 + s.sub * 0.7).attr('dominant-baseline', 'central')
      .attr('font-family', SERIF).attr('font-size', s.sub).attr('fill', isRoot ? 'rgba(255,255,255,.8)' : T.muted).text(b.sub || '');
    const hasText = this.model.get(id)?.own.size > 0;
    // 「注」「概」小标记（分支色、较淡；揭开时实心）
    const mark = (sel, ic, txt, on, tip) => {
      const m = g.select(sel).attr('display', ic ? null : 'none');
      if (!ic) return;
      m.attr('transform', `translate(${ic.x},${s.py + b.lh / 2 - ic.s / 2 - 1})`);
      m.select('rect').attr('width', ic.s + 2).attr('height', ic.s + 2).attr('rx', 3)
        .attr('fill', c).attr('fill-opacity', on ? 0.9 : 0.12).attr('stroke', 'none');
      m.select('text').attr('x', (ic.s + 2) / 2).attr('y', (ic.s + 2) / 2).attr('text-anchor', 'middle').attr('dominant-baseline', 'central')
        .attr('font-family', SERIF).attr('font-size', ic.s - 2).attr('font-weight', 700)
        .attr('fill', on ? T.bg : ink).attr('fill-opacity', on ? 1 : 0.75).text(txt);
      m.select('title').text(tip);
    };
    const gOn = b.gicon && this.groupKeys(id).some(k => this.groupShown(k));
    mark('.nicon', b.icon, '注', !!b.note, b.note ? '收起注释' : '揭开注释');
    mark('.gicon', b.gicon, '概', gOn, gOn ? '收起概要' : '揭开概要');
    // 注释块：新揭开时从标题下方淡入并下移展开
    const nt = b.note, nbg = g.select('.nblock').attr('display', nt ? null : 'none');
    if (nt) {
      nbg.select('rect').attr('x', nt.x).attr('y', nt.y).attr('width', nt.w).attr('height', nt.h).attr('rx', 4).attr('fill', T.longFill);
      const t = nbg.select('text:not(.nmore)').attr('font-family', SERIF).attr('font-size', nt.fs).attr('fill', T.text).text(null);
      nt.lines.forEach((l, i) => t.append('tspan').attr('x', nt.x + nt.pad).attr('y', nt.y + nt.pad + nt.lh * (i + 0.5)).attr('dominant-baseline', 'central').text(l));
      nbg.select('.nmore').attr('display', nt.more ? null : 'none').style('cursor', 'pointer')
        .attr('x', nt.x + nt.pad).attr('y', nt.y + nt.pad + nt.lh * (nt.lines.length + 0.5)).attr('dominant-baseline', 'central')
        .attr('font-family', SANS).attr('font-size', 12).attr('fill', ink).text(nt.more || '');
      if (!this.shownNotes.has(id) && this.animOK) {
        nbg.interrupt().attr('opacity', 0).attr('transform', 'translate(0,-6)')
          .transition().delay(200).duration(400).ease(d3.easeCubicOut).attr('opacity', 1).attr('transform', null);
      } else if (!nbg.attr('opacity') || +nbg.attr('opacity') !== 1) nbg.interrupt().attr('opacity', 1).attr('transform', null);
    }
    g.select('.dot').attr('display', hasText ? null : 'none')
      .attr('cx', b.w - 2).attr('cy', 3).attr('r', 2.5)
      .attr('fill', isRoot ? T.rootText : c).attr('opacity', 0.8);
    const bd = g.select('.badge').attr('display', d.hasKids ? null : 'none')
      .attr('transform', this.layout === 'radial' ? `translate(${b.w / 2},${b.h})` : `translate(${b.w + 9},${b.anchor})`);
    const open = this.expanded.has(id);
    const n = d.data.children?.length || 0;
    bd.select('circle').attr('r', 8).attr('fill', T.bg).attr('stroke', c).attr('stroke-width', 1.5);
    bd.select('text').attr('text-anchor', 'middle').attr('dominant-baseline', 'central')
      .attr('font-family', SANS).attr('font-size', open ? 12 : 10).attr('font-weight', 700)
      .attr('fill', ink).text(open ? '−' : n);
    const full = (d.data.label ? d.data.label + ' ' : '') + d.data.title + (d.data.subtitle ? '｜' + d.data.subtitle : '');
    g.select('title').text(full);
  }

  renderGroups(dur) {
    this.gGroups.selectAll('*').remove();
    const nowShown = new Set();
    if (this.layout !== 'h') { this.shownGroups = nowShown; return; }
    const T = this.theme;
    for (const n of this.nodes) {
      const groups = n.data.groups;
      if (!groups || !n.children) continue;
      groups.forEach((g, gi) => {
        const key = `${n.data.id}#${gi}`;
        const kids = n.children.slice(g.from, g.to + 1);
        if (!kids.length) return;
        const top = d3.min(kids, k => k.ty) - 2;
        const bot = d3.max(kids, k => k.ty + k.box.h) + 2;
        const right = d3.max(kids.flatMap(k => k.descendants()), k => k.tx + k.box.w + (k.hasKids ? BADGE : 0)) + 10;
        const c = g.color || T.summary;
        const h = bot - top, m = (top + bot) / 2;
        const bulge = Math.min(12, Math.max(5, h / 8));
        const R = (h * h / 4 + bulge * bulge) / (2 * bulge);
        const op = this.focus && !this.focus.has(n.data.id) ? 0.2 : 1;
        if (!this.groupShown(key)) return; // 隐藏：括号与标签都不画（父节点上有「概」标记）
        const fresh = !this.shownGroups.has(key) && this.animOK;
        nowShown.add(key);
        const toggle = e => { e.stopPropagation(); this.cb.onGroup?.(key); };
        const gg = this.gGroups.append('g').attr('class', 'gfull').style('cursor', 'pointer').attr('opacity', fresh ? 1 : 0).on('click', toggle);
        gg.append('path').attr('fill', 'none').attr('stroke', 'transparent').attr('stroke-width', 14)
          .attr('d', `M${right},${top}A${R},${R} 0 0 1 ${right},${bot}`);
        const arc = gg.append('path').attr('class', 'garc').attr('fill', 'none').attr('stroke', c).attr('stroke-width', 2).attr('stroke-linecap', 'round')
          .attr('d', `M${right},${top}A${R},${R} 0 0 1 ${right},${bot}`);
        const lab = gg.append('g').attr('class', 'glab');
        const lines = wrap(g.title, 13, 250, 4);
        const lw = d3.max(lines, l => tw(l, 13)) + 20, lh = lines.length * 19 + 10;
        const lx = right + bulge + 8, ly = m - lh / 2;
        lab.append('rect').attr('x', lx).attr('y', ly).attr('width', lw).attr('height', lh).attr('rx', 6).attr('fill', c);
        lines.forEach((l, i) => lab.append('text').attr('x', lx + 10).attr('y', ly + 5 + 19 * i + 9.5)
          .attr('dominant-baseline', 'central').attr('font-family', SERIF).attr('font-size', 13).attr('fill', '#FFFFFF').text(l));
        gg.append('title').text(g.title + '（点击收起）');
        if (fresh) {
          // 括号从上往下画出（stroke-dashoffset，约 400ms），标签随后淡入
          const L = arc.node().getTotalLength();
          arc.attr('stroke-dasharray', `${L} ${L}`).attr('stroke-dashoffset', L)
            .transition().delay(dur * 0.6).duration(400).ease(d3.easeCubicInOut).attr('stroke-dashoffset', 0)
            .on('end', function () { d3.select(this).attr('stroke-dasharray', null).attr('stroke-dashoffset', null); });
          lab.attr('opacity', 0).transition().delay(dur * 0.6 + 350).duration(250).attr('opacity', 1);
          gg.attr('opacity', op);
        } else gg.transition().delay(dur * 0.6).duration(dur ? 400 : 0).attr('opacity', op);
      });
    }
    this.shownGroups = nowShown;
  }

  /* ---------- 题签栏 ---------- */
  railOn() { return this.layout === 'h' && !!this.model; }
  railW() { return this.railOn() ? this.rail.node().offsetWidth : 0; }
  railTitle() {
    const t = firstLine(this.model.root.title || '');
    return [...t].length > 8 ? (this.railNames.short || t) : t; // 太长只显示简称，悬停看全名
  }
  updateRail(dur = 0) {
    const on = this.railOn();
    this.rail.style('display', on ? null : 'none');
    this.el.parentNode?.classList.toggle('has-rail', on);
    if (!on) { this.railSvg.selectAll('*').remove(); return; }
    this.railName.text(this.railTitle());
    this.rail.attr('title', this.railNames.full || this.model.root.title).attr('aria-label', '全经：' + (this.railNames.full || this.model.root.title))
      .classed('sel', this.selected === this.model.root.id);
    // 节点位移动画期间逐帧重画横线
    this.railTimer?.stop();
    this.drawRail();
    if (dur) this.railTimer = d3.timer(el => { this.drawRail(); if (el > dur + 60) this.railTimer.stop(); });
  }
  /** 总干（题签栏右缘的竖线）+ 每个 A 级节点的横线，按节点当前的屏幕坐标画 */
  drawRail() {
    // 根节点直角括号（屏幕坐标）：经题右侧引线 → 汇合点（经题高度）→ 每个 A 级各一条分支色折线；离汇合点近的在上层
    if (!this.railOn()) return;
    const R = this.railW(), t = d3.zoomTransform(this.svg.node());
    const er = this.el.getBoundingClientRect(), nr = this.railName.node().getBoundingClientRect();
    const jx = R + 10, jy = nr.top - er.top + nr.height / 2, x0 = nr.right - er.left + 6;
    const arms = [];
    this.gNodes.selectAll('g.node').each(function (d) {
      if (d.depth !== 1) return;
      const m = this.transform.baseVal.consolidate()?.matrix; if (!m) return;
      const x = t.applyX(m.e), y = t.applyY(m.f + d.box.anchor * m.d);
      arms.push({ id: d.data.id, d: `M${jx},${jy}V${y}H${Math.max(jx, x - 4)}`, dist: Math.abs(y - jy), y, color: d.color, op: +this.getAttribute('opacity') });
    });
    arms.sort((a, b) => b.dist - a.dist); // 远的先画，近的在上层
    const near = arms[arms.length - 1];
    this.railSvg.selectAll('line.trunk').remove();
    const lead = this.railSvg.selectAll('path.lead').data(near ? [near] : []);
    lead.exit().remove();
    const ps = this.railSvg.selectAll('path.a').data(arms, d => d.id);
    ps.exit().remove();
    ps.enter().append('path').attr('class', 'a').attr('fill', 'none').attr('stroke-linejoin', 'miter').attr('stroke-linecap', 'butt').merge(ps)
      .attr('d', d => d.d).attr('stroke', d => d.color).attr('stroke-width', 3).attr('stroke-opacity', d => d.op).order();
    lead.enter().append('path').attr('class', 'lead').attr('fill', 'none').merge(lead)
      .attr('d', `M${x0},${jy}H${jx + 1.5}`).attr('stroke', d => d.color).attr('stroke-width', 3).raise();
  }

  /** 初始镜头：横排时 A 级第一列紧挨题签栏、整组 A 级上下居中；其他视图 = 适应屏幕 */
  homeView({ dur = 0 } = {}) {
    if (!this.railOn()) return this.fitAll({ dur, maxScale: 1 });
    this.userMoved = false;
    const b = this.bbox(this.drawn.filter(n => n.depth === 1).map(n => n.data.id)); if (!b) return;
    const H = this.el.clientHeight - this.bottomPad, m = 40;
    const k = Math.max(0.12, Math.min(1, (H - m * 2) / Math.max(b.h, 1)));
    const t = d3.zoomIdentity.translate(this.railW() + 28 - k * b.x, H / 2 - k * (b.y + b.h / 2)).scale(k);
    this.svg.transition().duration(dur).ease(d3.easeCubicInOut).call(this.zoom.transform, t);
  }

  /* ---------- 镜头 ---------- */
  bbox(ids) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const id of ids) {
      const n = this.byId.get(id); if (!n || (n.depth === 0 && this.railOn())) continue;
      x0 = Math.min(x0, n.tx); y0 = Math.min(y0, n.ty);
      x1 = Math.max(x1, n.tx + n.box.w + 14); y1 = Math.max(y1, n.ty + n.box.h);
      if (this.layout === 'h' && n.parent?.data.groups) x1 = Math.max(x1, n.tx + n.box.w + 300); // 概要括号与说明
    }
    if (x0 === Infinity) return null;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  fitBox(b, { pad = 60, maxScale = 1.25, dur = 850 } = {}) {
    if (!b) return;
    const L = this.railW(), W = this.el.clientWidth - L, H = this.el.clientHeight - this.bottomPad; // 扣除题签栏
    let k = Math.min(maxScale, (W - pad * 2) / Math.max(b.w, 1), (H - pad * 2) / Math.max(b.h, 1));
    k = Math.max(0.12, k);
    const t = d3.zoomIdentity.translate(L + W / 2 - k * (b.x + b.w / 2), H / 2 - k * (b.y + b.h / 2)).scale(k);
    this.svg.transition().duration(dur).ease(d3.easeCubicInOut).call(this.zoom.transform, t);
  }
  fitAll(opts) {
    this.userMoved = false;
    const b = this.bbox(this.drawn.map(n => n.data.id));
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
    const L = this.railW(), W = this.el.clientWidth, H = this.el.clientHeight - this.bottomPad, m = 40;
    const sx0 = t.applyX(b.x), sy0 = t.applyY(b.y), sx1 = t.applyX(b.x + b.w), sy1 = t.applyY(b.y + b.h);
    if (sx0 >= L + m && sy0 >= m && sx1 <= W - m && sy1 <= H - m) return;
    if (b.w * t.k > W - L - 2 * m || b.h * t.k > H - 2 * m) return this.fitBox(b, { maxScale: t.k, dur: 700 });
    let dx = 0, dy = 0;
    if (sx0 < L + m) dx = L + m - sx0; else if (sx1 > W - m) dx = W - m - sx1;
    if (sy0 < m) dy = m - sy0; else if (sy1 > H - m) dy = H - m - sy1;
    this.svg.transition().duration(600).ease(d3.easeCubicOut).call(this.zoom.translateBy, dx / t.k, dy / t.k);
  }
  /** 点击展开 / 收起后的镜头：被点节点在屏幕上不动（位移补偿）；新内容超出画面时才做最小平移，不缩放 */
  follow(id, prev, ids, { pan = true } = {}) {
    const n = this.byId.get(id); if (!n) return;
    const t = d3.zoomTransform(this.svg.node()), k = t.k;
    let ex = prev ? (prev.tx - n.tx) * k : 0, ey = prev ? (prev.ty - n.ty) * k : 0; // 补偿后的屏幕平移
    const b = pan ? this.bbox(ids || [id]) : null;
    if (b) {
      const W = this.el.clientWidth, H = this.el.clientHeight - this.bottomPad, m = 40;
      // keep：平移后必须仍 ≥ m 的屏幕坐标（父节点左缘 / 被点节点上缘），新内容放不下的部分留给用户拖
      const L = this.railW();
      const axis = (lo, hi, size, keep, m0) => {
        if (lo < m0) return m0 - lo;
        if (hi > size - m) return Math.min(0, Math.max(size - m - hi, m0 - keep));
        return 0;
      };
      const par = n.parent && !(n.parent.depth === 0 && this.railOn()) ? n.parent : n; // 根节点在题签栏里
      const sx0 = t.applyX(b.x) + ex, sx1 = t.applyX(b.x + b.w) + ex, sy0 = t.applyY(b.y) + ey, sy1 = t.applyY(b.y + b.h) + ey;
      // 超出时只平移到刚好放下；放不下时以左上角（被点节点）为准，不把它推出画面
      const keepX = t.applyX(par.tx) + ex, keepY = Math.min(t.applyY(n.ty), t.applyY(par.ty)) + ey;
      ex += axis(Math.min(sx0, keepX), sx1, W, keepX, L + m); ey += axis(Math.min(sy0, keepY), sy1, H, keepY, m);
    }
    if (Math.abs(ex) < 0.5 && Math.abs(ey) < 0.5) return;
    this.svg.transition().duration(this.dur || 0).ease(d3.easeCubicOut).call(this.zoom.translateBy, ex / k, ey / k);
  }
  zoomBy(f) { this.userMoved = true; this.svg.transition().duration(300).call(this.zoom.scaleBy, f); }
  subtreeIds(id) {
    const n = this.byId.get(id); return n ? n.descendants().map(x => x.data.id) : [id];
  }

  /* ---------- 导出 ---------- */
  exportSVG() {
    const b = this.bbox(this.drawn.map(n => n.data.id));
    const rail = this.railOn(), title = rail ? [...this.railTitle()] : [];
    const FS = 26, TW = rail ? 110 : 0;
    if (rail) { // 经题竖排放得下
      const need = title.length * FS * 1.15 + 20;
      if (b.h < need) { b.y -= (need - b.h) / 2; b.h = need; }
      b.x -= TW; b.w += TW;
    }
    try { const gb = this.gGroups.node().getBBox(); if (gb.width) b.w = Math.max(b.w, gb.x + gb.width - b.x); } catch (e) { /* ignore */ }
    const pad = 40;
    const clone = this.svg.node().cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('viewBox', `${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}`);
    clone.setAttribute('width', b.w + pad * 2); clone.setAttribute('height', b.h + pad * 2);
    clone.querySelector('g').removeAttribute('transform');
    clone.querySelectorAll('.link').forEach(p => { p.removeAttribute('class'); });
    // 按屏幕显示状态导出：概要记号、「注」图标、展开按钮外的交互记号都不导出；隐藏元素去掉
    clone.querySelectorAll('.nicon, .gicon, .nmore, .hov, [display="none"]').forEach(e => e.remove());
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    Object.entries({ x: b.x - pad, y: b.y - pad, width: b.w + pad * 2, height: b.h + pad * 2, fill: this.theme.bg })
      .forEach(([k, v]) => bg.setAttribute(k, v));
    clone.insertBefore(bg, clone.querySelector('g'));
    if (rail) { // 题签：经题竖排 + 总干 + A 级横线
      const NS = 'http://www.w3.org/2000/svg', g = document.createElementNS(NS, 'g');
      const el = (tag, attrs, parent = g) => { const e = document.createElementNS(NS, tag); Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v)); parent.appendChild(e); return e; };
      const As = this.drawn.filter(n => n.depth === 1), ax = Math.min(...As.map(n => n.ix)), trunkX = ax - 28, cy = b.y + b.h / 2;
      // 根节点直角括号：汇合点在经题高度，离它近的分支画在上层
      [...As].sort((p, q) => Math.abs(q.iy - cy) - Math.abs(p.iy - cy)).forEach(n =>
        el('path', { d: `M${trunkX},${cy}V${n.iy}H${n.ix - 4}`, fill: 'none', stroke: n.color, 'stroke-width': 3, 'stroke-linejoin': 'miter' }));
      const nearA = [...As].sort((p, q) => Math.abs(p.iy - cy) - Math.abs(q.iy - cy))[0];
      if (nearA) el('path', { d: `M${trunkX - 40 + FS / 2 + 6},${cy}H${trunkX + 1.5}`, fill: 'none', stroke: nearA.color, 'stroke-width': 3 });
      const tx = el('text', { 'font-family': SERIF, 'font-size': FS, 'font-weight': 700, fill: this.theme.text, 'text-anchor': 'middle' });
      const y0 = cy - (title.length - 1) * FS * 1.15 / 2;
      title.forEach((ch, i) => { const sp = el('tspan', { x: trunkX - 40, y: y0 + i * FS * 1.15, 'dominant-baseline': 'central' }, tx); sp.textContent = ch; });
      clone.appendChild(g);
    }
    return { svg: new XMLSerializer().serializeToString(clone), w: b.w + pad * 2, h: b.h + pad * 2 };
  }
}
