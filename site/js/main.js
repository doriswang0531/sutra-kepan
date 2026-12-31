// 应用入口：路由、状态与各模块的协调
// 路由：#/            书架
//       #/<work>/<outline>?n=<节点id>&tour=<路线id>&step=<步>
//       #/<work>/qa?juan=<卷>&q=<问题id>   问答页
import * as D from './data.js';
import { buildModel, defaultDepth, firstLine } from './model.js';
import { MindMap, PALETTES, paletteColors } from './mindmap.js';
import { Panel, esc } from './panel.js';
import { buildIndex, buildQAIndex, search, renderResults } from './search.js';
import { TourPlayer, TourRecorder } from './tour.js';
import * as Z from './zh.js';
import { mountCovers, repaintCovers } from './cover.js';
import { QAView } from './qa.js';

const $ = id => document.getElementById(id);
const store = {
  get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};
/** 排版名：旧值 top → 树形图，center → 逻辑图 */
function normArrange(v) { return { top: 'tree', center: 'logic' }[v] || (['logic', 'brace', 'org', 'tree'].includes(v) ? v : 'logic'); }
const S = {
  theme: store.get('kepan.theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  script: store.get('kepan.script', 'hans'),
  mode: store.get('kepan.mode', 'h'),
  arrange: normArrange(store.get('kepan.arrange', 'logic')), // 导图排版（链接参数 ?layout= 优先，但不改存下的选择）
  palette: PALETTES.some(p => p.id === store.get('kepan.palette')) ? store.get('kepan.palette') : 'rainbow', // 导图配色（?palette= 优先，不改存下的选择）
  focusExpand: store.get('kepan.focusExpand', '0') === '1', // 专注展开：展开一科时收起同级其他科
  level: ['gang', 'zhu', 'quan'].includes(store.get('kepan.level')) ? store.get('kepan.level') : 'gang', // 纲 / 注 / 全
  workId: null, outlineId: null, work: null, model: null, tours: [], index: [], sel: null, depth: null, tab: 'detail',
};
const isNarrow = () => matchMedia('(max-width:760px)').matches;
let mm, panel, player, recorder, qaView;

/* ============ 启动 ============ */
async function init() {
  document.documentElement.dataset.theme = S.theme;
  Z.setScript(S.script);
  document.documentElement.lang = S.script === 'hant' ? 'zh-Hant' : 'zh-Hans';
  try { Z.setOverrides(await D.loadJSON('zh-overrides.json')); } catch (e) { console.warn('简繁保护表载入失败', e); }
  Z.watchUI();
  mm = new MindMap($('map'), {
    onClick: nodeClick, onToggle: id => toggle(id),
    onNote: id => { mm.toggleNote(id); draw(); },
    onGroups: id => { mm.toggleGroups(id); draw(); },
    onGroup: key => { mm.setGroup(key, false); draw(); },
  });
  mm.level = S.level;
  mm.setTheme(S.theme);
  mm.layout = S.mode === 'radial' ? 'radial' : 'h';
  panel = new Panel({
    detailEl: $('tabDetail'), textEl: $('tabText'),
    onSelect: id => select(id, { center: true, expand: true }),
    colorOf: id => mm.inkOf(id),
    actions: {
      readHere: () => { setTab('text'); panel.highlightText(S.sel, true); },
      copyText: d => { navigator.clipboard?.writeText(panel.segText(d.id)).then(() => toast('已复制本科经文')); },
    },
  });
  mm.arrange = S.arrange; mm.palette = S.palette;
  buildStyle();
  player = new TourPlayer({ apply: applyStep, onEnd: () => toast('讲解结束'), model: null });
  recorder = new TourRecorder({ model: null, outlineId: '', workId: '', onPlay: t => openTour(t, 0, true) });
  qaView = new QAView({ el: $('qa'), store });
  wireUI();
  addEventListener('hashchange', route);
  route();
}

function parseHash() {
  const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  const [path, qs] = h.split('?');
  return { parts: path.split('/').filter(Boolean), q: Object.fromEntries(new URLSearchParams(qs || '')) };
}
function updateHash(extra = {}) {
  if (!S.workId) return;
  const q = new URLSearchParams();
  if (S.sel && S.sel !== S.model.root.id) q.set('n', S.sel);
  for (const [k, v] of Object.entries(extra)) if (v != null) q.set(k, v);
  q.set('layout', S.arrange); // 分享链接带上排列方式与配色
  q.set('palette', S.palette);
  const h = `#/${S.workId}/${S.outlineId}${q.toString() ? '?' + q : ''}`;
  if (location.hash !== h) history.replaceState(null, '', h);
}

async function route() {
  const { parts, q } = parseHash();
  if (q.palette === 'classic') q.palette = 'rainbow'; // 旧链接
  if (q.palette && q.palette !== S.palette && PALETTES.some(p => p.id === q.palette)) { if (S.model) setPalette(q.palette, false); else { S.palette = q.palette; mm.palette = q.palette; syncToggles(); } }
  if (q.layout && normArrange(q.layout) !== S.arrange) { const a = normArrange(q.layout); if (S.model && parts[0] === S.workId && parts[1] === S.outlineId) setArrange(a, false); else { S.arrange = a; mm.arrange = a; syncToggles(); } }
  try {
    $('err').hidden = true;
    if (!parts[0]) return await showHome();
    if (parts[1] === 'qa') return await showQA(parts[0], q);
    await openOutline(parts[0], parts[1], q);
  } catch (e) { showErr(e); }
}

/* ============ 书架 ============ */
async function showHome() {
  $('viewer').hidden = true; $('qa').hidden = true; $('home').hidden = false;
  document.title = '科判导图 · 佛经科判学习平台';
  player.stop();
  const cat = await D.getCatalog();
  const works = await Promise.all(cat.works.map(D.getWork));
  const covers = [];
  const cards = await Promise.all(works.map(async w => {
    const outlines = await Promise.all(w.outlines.map(o => D.getOutline(w.id, o)));
    const tours = await Promise.all((w.tours || []).map(t => D.getTour(w.id, t).catch(() => null)));
    const qa = w.qa ? await D.getQA(w.id, w.qa).catch(() => null) : null;
    const nodeCount = o => { let c = 0; const r = n => { c++; (n.children || []).forEach(r); }; r(o.root); return c; };
    const depthOf = o => { let c = 0; const r = (n, d) => { if (d === 3) c++; if (d < 3) (n.children || []).forEach(k => r(k, d + 1)); }; r(o.root, 0); return c < 15 ? 4 : 3; };
    covers.push({ id: w.id, outline: outlines[0], depth: depthOf(outlines[0]) });
    const name = (w.shortTitle || w.title).replace(/[经經]$/, '');
    return `<article class="book" data-work="${w.id}">
      <a class="cover" href="#/${w.id}/${w.outlines[0]}" title="${esc(w.title)}"><span class="cover-face">
        <span class="cover-title">${esc(name)}</span><span class="cover-seal">經</span></span></a>
      <div class="book-meta">${esc(w.translator || '')}${w.canonRef ? ' · ' + esc(w.canonRef) : ''}</div>
      <div class="links">
      ${outlines.map(o => `<a href="#/${w.id}/${o.id}"><span>${esc(o.title)}${o.status === 'demo' ? ' <span class="badge-demo">演示</span>' : ''}</span><small>${nodeCount(o)} 科 ›</small></a>`).join('')}
      ${tours.filter(Boolean).map(t => `<a href="#/${w.id}/${t.outline}?tour=${t.id}"><span>▶ ${esc(t.title)}</span><small>${t.steps.length} 步</small></a>`).join('')}
      ${qa ? `<a href="#/${w.id}/qa"><span>问答</span><small>${qa.questions.length} 题 ›</small></a>` : ''}
      </div></article>`;
  }));
  $('shelf').innerHTML = cards.join('');
  Z.refreshUI($('shelf'));
  mountCovers(covers.map(c => ({ ...c, card: $('shelf').querySelector(`[data-work="${c.id}"]`) })));
}

/* ============ 问答页 ============ */
async function showQA(w, q) {
  if (S.model) closeTour(true);
  await qaView.show(w, q);
  $('home').hidden = true; $('viewer').hidden = true;
}

/* ============ 打开科判 ============ */
const indexQA = () => { S.qaIndex = S.qaRaw ? buildQAIndex(S.qaRaw[0], S.qaRaw[1].sources) : []; };
async function openOutline(w, o, q) {
  const work = await D.getWork(w);
  o = o || work.outlines[0];
  $('qa').hidden = true;
  if (S.workId !== w || S.outlineId !== o || S.modelScript !== S.script) { // 在别的页面换过简繁：重建
    const outline = await D.getOutline(w, o);
    const text = outline.textBinding ? await D.getText(w, outline.textBinding) : null;
    const tours = (await Promise.all((work.tours || []).map(t => D.getTour(w, t).catch(() => null)))).filter(t => t && t.outline === o);
    const allOutlines = await Promise.all(work.outlines.map(id => D.getOutline(w, id)));
    Object.assign(S, { workId: w, outlineId: o, work, tours, sel: null, modelScript: S.script, raw: { outline, text }, model: buildModel(Z.zhData(outline), Z.zhData(text)) });
    S.index = buildIndex(S.model);
    // 问答载入失败不影响导图，只是检索里没有问答
    S.qaRaw = work.qa ? await Promise.all([D.getQA(w, work.qa), D.loadJSON('sources.json')]).catch(() => null) : null;
    indexQA();
    $('qaBtn').hidden = !work.qa; $('qaBtn').href = `#/${w}/qa`;
    $('searchInput').placeholder = Z.zh(S.qaRaw ? '检索科判、经文与问答（/）' : '检索科判与经文（/）');
    player.model = S.model;
    recorder.bind(S.model, o, w);

    document.title = `${work.shortTitle || work.title} · ${outline.title}`;
    $('workTitle').textContent = work.shortTitle || work.title;
    $('outlineSelect').innerHTML = allOutlines.map(x => `<option value="${esc(x.id)}" ${x.id === o ? 'selected' : ''}>${esc(Z.zh(x.title))}</option>`).join('');
    $('demoBadge').hidden = outline.status !== 'demo';
    $('tourSelect').innerHTML = tours.map(t => `<option value="${esc(t.id)}">${esc(t.title)}</option>`).join('');
    $('tourBtn').disabled = false;
    $('depthBtns').innerHTML = S.model.levels.filter(l => l.rank < S.model.maxRank).map(l => `<button data-depth="${l.rank}" title="展开至 ${l.name} 级">${l.name}</button>`).join('') +
      `<button data-depth="${S.model.maxRank}" title="全部展开">全</button>`;
    $('searchInput').value = ''; $('searchResults').hidden = true;

    $('home').hidden = true; $('viewer').hidden = false;
    closeTour(true);
    mm.setModel(S.model); mm.focus = null; mm.matches = new Set();
    mm.setLevel(S.level); Object.values(mm.layers).forEach(L => { L.notes.clear(); L.groups.clear(); });
    panel.setModel(S.model, work);
    setDepth(defaultDepth(S.model), false);
    setMode(S.mode, true);
    if (isNarrow()) $('panel').classList.add('min');
    mm.userMoved = false;
    requestAnimationFrame(() => mm.homeView());
  } else if ($('viewer').hidden) { // 从书架 / 问答页回到同一套科判
    $('home').hidden = true; $('viewer').hidden = false;
    document.title = `${work.shortTitle || work.title} · ${S.raw.outline.title}`;
    draw(false);
  }
  if (q.n && S.model.has(q.n)) select(q.n, { center: true });
  else if (!S.sel) select(S.model.root.id, { render: false });
  if (q.tour) {
    const t = S.tours.find(t => t.id === q.tour);
    if (t) openTour(t, +q.step || 0, false);
  }
}

/* 手机 ⋯ 底部面板：与科判详情面板互斥 */
function openSheet() { $('opts').classList.add('open'); $('panel').classList.add('min'); }
function closeSheet() { $('opts')?.classList.remove('open'); }

/* ============ 选择 / 展开 ============ */
function draw(animate = true) {
  if (S.mode === 'list') renderList(); else mm.render({ animate });
  document.querySelectorAll('#depthBtns button').forEach(b => b.classList.toggle('on', S.depth === +b.dataset.depth));
}

function select(id, { center = false, expand = false, render = true } = {}) {
  if (!S.model.has(id)) return;
  S.sel = id; mm.selected = id;
  if (!mm.isVisible(id)) mm.reveal(id);
  if (expand && S.model.children(id).length && !mm.expanded.has(id)) { mm.expanded.add(id); S.depth = null; }
  if (render) draw();
  if (center && S.mode !== 'list') mm.ensureVisible(expand ? mm.subtreeIds(id).slice(0, 40) : [id]);
  if (S.mode === 'list') document.querySelector('.lv-row.sel')?.scrollIntoView({ block: 'nearest' });
  panel.showDetail(id);
  if (S.tab === 'text') panel.highlightText(id, true);
  if (isNarrow() && render) { $('panel').classList.remove('min'); closeSheet(); }
  updateHash();
}

function nodeClick(id) {
  if (recorder.active) recorder.add(id);
  if (player.playing) player.pause();
  if (mm.focus) { mm.focus = null; }
  const hasKids = S.model.children(id).length > 0;
  if (S.sel === id && hasKids) return toggle(id);
  const prev = mm.pos.get(id), opening = hasKids && !mm.expanded.has(id);
  if (opening) focusCollapse(id);
  if (S.mode !== 'h') return select(id, { expand: hasKids, center: true }); // 放射：原有镜头
  select(id, { expand: hasKids });
  mm.follow(id, prev, opening ? mm.subtreeIds(id).slice(0, 40) : [id]);
}

const topMode = () => S.mode === 'h'; // 导图（四种排版）：点击展开用位移补偿镜头
/** 切换排列方式：位移动画过渡，选中节点在屏幕上不动；展开、揭开、选中都保留 */
function setArrange(a, save = true) {
  if (save) store.set('kepan.arrange', a);
  const changed = a !== S.arrange; S.arrange = a; mm.arrange = a; syncToggles();
  setHashParam('layout', a);
  if (!changed || !S.model || S.mode !== 'h') return;
  const id = mm.byId?.has(S.sel) ? S.sel : S.model.root.id, prev = mm.pos.get(id);
  mm.render({ dur: 450 }); mm.dur = mm.animOK ? 450 : 0;
  mm.follow(id, prev, null, { pan: false });
}
/** 只改链接里的一个参数，保留讲解路线等其他参数 */
function setHashParam(k, v) {
  if (!S.workId || !location.hash.startsWith('#/')) return;
  const [path, qs] = location.hash.split('?'), q = new URLSearchParams(qs || '');
  q.set(k, v); history.replaceState(null, '', `${path}?${q}`);
}
/** 配色方案：只换分支色，位置不变 */
function setPalette(id, save = true) {
  if (!PALETTES.some(p => p.id === id)) return;
  if (save) store.set('kepan.palette', id);
  S.palette = id; mm.palette = id; syncToggles(); setHashParam('palette', id);
  if (!S.model) return;
  draw(false);
  if (S.sel) panel.showDetail(S.sel);
}
/** 样式面板（电脑：样式按钮弹出；手机：⋯ 面板里）：排列方式 + 配色方案 */
const ARR_ICON = {
  logic: '<svg width="60" height="36" viewBox="0 0 60 36" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="14" width="14" height="8" rx="2"/><path d="M17 18H26M26 6V30M26 6H32M26 18H32M26 30H32"/><rect x="32" y="2" width="22" height="8" rx="2"/><rect x="32" y="14" width="22" height="8" rx="2"/><rect x="32" y="26" width="22" height="8" rx="2"/></svg>',
  brace: '<svg width="60" height="36" viewBox="0 0 60 36" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="14" width="14" height="8" rx="2"/><path d="M17 18H21M31 4Q27 4 27 8V14Q27 18 22 18Q27 18 27 22V28Q27 32 31 32"/><rect x="33" y="2" width="22" height="8" rx="2"/><rect x="33" y="14" width="22" height="8" rx="2"/><rect x="33" y="26" width="22" height="8" rx="2"/></svg>',
  org: '<svg width="60" height="36" viewBox="0 0 60 36" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="21" y="2" width="18" height="7" rx="2"/><path d="M30 9V13M10 13H50M10 13V16M30 13V16M50 13V16M6 23V31H10"/><rect x="2" y="16" width="16" height="6" rx="2"/><rect x="22" y="16" width="16" height="6" rx="2"/><rect x="42" y="16" width="16" height="6" rx="2"/><rect x="10" y="28" width="12" height="6" rx="2"/></svg>',
  tree: '<svg width="60" height="36" viewBox="0 0 60 36" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="4" y="2" width="20" height="7" rx="2"/><path d="M9 9V30M9 18H16M9 30H16M21 22V27H26"/><rect x="16" y="15" width="22" height="6" rx="2"/><rect x="16" y="27" width="22" height="6" rx="2"/></svg>',
};
function buildStyle() {
  const ring = cs => { const n = cs.length; return `conic-gradient(${cs.map((c, i) => `${c} ${i * 360 / n}deg ${(i + 1) * 360 / n}deg`).join(',')})`; };
  const html = `<div class="st-h">排版</div>
    <div class="arr-opts">${[['logic', '逻辑图'], ['brace', '括号图'], ['org', '组织结构图'], ['tree', '树形图']].map(([k, n]) => `<button class="arr-opt" data-arrange="${k}" title="${n}" aria-label="排版：${n}" aria-pressed="false">${ARR_ICON[k]}</button>`).join('')}</div>
    <div class="st-h">配色方案</div>
    <div class="pals">${PALETTES.map(p => `<button class="pal" data-palette="${p.id}" title="${p.name}" aria-label="配色：${p.name}" aria-pressed="false" style="--g:${ring(paletteColors(p.id, 'light'))}"></button>`).join('')}</div>`;
  for (const el of [$('stylePanel'), $('styleSheet')]) {
    el.innerHTML = html;
    el.onclick = e => {
      e.stopPropagation();
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.arrange) setArrange(b.dataset.arrange); else if (b.dataset.palette) setPalette(b.dataset.palette);
    };
  }
  $('styleBtn').onclick = e => { e.stopPropagation(); const p = $('stylePop'); p.hidden = !p.hidden; $('styleBtn').setAttribute('aria-expanded', !p.hidden); $('menuPop').hidden = true; };
  document.addEventListener('click', e => { if (!e.target.closest('.style-wrap')) { $('stylePop').hidden = true; $('styleBtn').setAttribute('aria-expanded', false); } });
}
/** 专注展开：收起与它同级的其他已展开科（讲解播放不经过这里） */
function focusCollapse(id) {
  if (!S.focusExpand) return;
  const p = S.model.parentOf(id); if (!p) return;
  for (const c of S.model.children(p)) if (c.id !== id) mm.expanded.delete(c.id);
}

function toggle(id) {
  if (!S.model.children(id).length) return;
  S.depth = null;
  const opening = !mm.expanded.has(id), prev = mm.pos.get(id);
  if (opening) { focusCollapse(id); mm.expanded.add(id); } else mm.expanded.delete(id);
  draw();
  if (topMode()) mm.follow(id, prev, opening ? mm.subtreeIds(id).slice(0, 40) : [id]);
  else if (opening && S.mode !== 'list') mm.ensureVisible(mm.subtreeIds(id).slice(0, 40)); // 居中：原有镜头
}

function setDepth(d, render = true) {
  S.depth = d;
  mm.expandTo(d);
  if (S.sel && !mm.isVisible(S.sel)) { S.sel = S.model.root.id; mm.selected = S.sel; }
  if (render) { draw(); if (S.mode !== 'list') setTimeout(() => mm.fitAll({ maxScale: 1.1 }), 50); }
}

function setMode(m, initial = false) {
  S.mode = m; store.set('kepan.mode', m);
  document.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  const list = m === 'list';
  $('map').hidden = list; $('listView').hidden = !list;
  document.querySelector('.zoom-ctl').hidden = list;
  if (!list) {
    const lay = m === 'radial' ? 'radial' : 'h';
    if (mm.layout !== lay || initial) { mm.layout = lay; mm.clear(); }
  }
  draw();
  if (!list && !initial) setTimeout(() => mm.fitAll({ maxScale: 1.1 }), 30);
}

function renderList() {
  const M = S.model;
  const rec = n => {
    const kids = n.children || [], open = mm.expanded.has(n.id), c = mm.colorOf(n.id);
    const dim = mm.focus && !mm.focus.has(n.id) ? ' style="opacity:.35"' : '';
    return `<li${dim}><div class="lv-row ${S.sel === n.id ? 'sel' : ''}" data-node="${esc(n.id)}">
      <button class="lv-tog" data-tog="${esc(n.id)}" aria-label="展开/收起">${kids.length ? (open ? '▾' : '▸') : '·'}</button>
      ${n.label ? `<span class="lv-lab" style="background:${c}">${esc(n.label)}</span>` : ''}<span>${esc(firstLine(n.title))}</span>
      ${n.subtitle ? `<span class="lv-sub">${esc(n.subtitle)}</span>` : ''}</div>${kids.length && open ? `<ul>${kids.map(rec).join('')}</ul>` : ''}</li>`;
  };
  $('listView').innerHTML = `<ul>${rec(M.root)}</ul>`;
}

/* ============ 讲解路线 ============ */
function visibleSubtree(id) {
  const out = [id];
  if (mm.expanded.has(id)) for (const c of S.model.children(id)) out.push(...visibleSubtree(c.id));
  return out;
}
/* ============ 注释 / 概要：三档与逐层揭开 ============ */
function setLevel(lv) {
  S.level = lv; store.set('kepan.level', lv);
  mm.setLevel(lv); // 切换档位：重置所有单独揭开的状态
  syncToggles();
  if (S.model) draw();
}
const kidsWithNotes = id => S.model.children(id).filter(c => MindMap.hasNote(c)).map(c => c.id);
/** 讲解路线 reveal 元素："note:<id>" | "notes:<id>"（下级科全部注释）| "group:<父id>:<序号>" */
function parseReveal(r, L) {
  const [kind, id, idx] = String(r).split(':');
  if (kind === 'note') L.notes.add(id);
  else if (kind === 'notes' && S.model.has(id)) kidsWithNotes(id).forEach(c => L.notes.add(c));
  else if (kind === 'group') L.groups.add(`${id}#${+idx}`);
}
/** 现场讲解：选中一科后，空格依次揭开 —— 展开下级科 → 逐条下级科注释 → 逐条本层概要；退格反向 */
function revealSeq(id) {
  const M = S.model, seq = [];
  if (!M.children(id).length) return seq;
  seq.push({ done: () => mm.expanded.has(id), on: () => mm.expanded.add(id), off: () => mm.expanded.delete(id), focus: [id] });
  for (const c of kidsWithNotes(id))
    seq.push({ done: () => mm.noteShown(c), on: () => mm.setNote(c, true), off: () => mm.setNote(c, false), focus: [c] });
  for (const k of mm.groupKeys(id)) {
    const g = M.get(id).node.groups[+k.split('#')[1]], kids = M.children(id).slice(g.from, g.to + 1).map(c => c.id);
    seq.push({ done: () => mm.groupShown(k), on: () => mm.setGroup(k, true), off: () => mm.setGroup(k, false), focus: [id, ...kids] });
  }
  return seq;
}
function revealStep(dir) {
  const id = S.sel; if (!id || S.mode === 'list') return;
  const seq = revealSeq(id);
  const it = dir > 0 ? seq.find(x => !x.done()) : [...seq].reverse().find(x => x.done());
  if (!it) { toast(dir > 0 ? '这一层已全部揭开' : '已退回到起点'); return; }
  if (dir > 0) it.on(); else it.off();
  S.depth = null;
  draw();
  mm.ensureVisible(dir > 0 ? [...it.focus, ...(it.focus.length === 1 && mm.expanded.has(it.focus[0]) ? S.model.children(it.focus[0]).map(c => c.id) : [])] : [id]);
}

function applyStep(step, i) {
  const M = S.model;
  if (!M.has(step.node)) { toast(`路线中的节点 ${step.node} 不在当前科判里`); return; }
  // reveal 像板书一样累积：只保留到这一步为止的揭开
  const L = mm.layers.tour; L.notes.clear(); L.groups.clear();
  (player.tour?.steps || []).slice(0, i + 1).forEach(st => (st.reveal || []).forEach(r => parseReveal(r, L)));
  mm.expanded = new Set(M.ancestors(step.node));
  mm.expandDown(step.node, step.expand ?? 1);
  S.depth = null; S.sel = step.node; mm.selected = step.node;
  const sub = visibleSubtree(step.node);
  mm.focus = new Set([...M.get(step.node).path, ...sub]);
  mm.bottomPad = $('tourBar').offsetHeight + 24;
  draw();
  if (S.mode !== 'list') {
    const parent = M.parentOf(step.node);
    mm.fitIds(parent ? [parent, ...sub] : sub, { maxScale: 1.35, pad: 70, dur: 1000 });
  }
  panel.showDetail(step.node);
  if (S.tab === 'text') panel.highlightText(step.node, true);
  updateHash({ tour: player.tour?.status === 'draft' ? null : player.tour?.id, step: i || null });
}
function openTour(tourOrId, step = 0, autoplay = true) {
  const t = typeof tourOrId === 'string' ? S.tours.find(x => x.id === tourOrId) : tourOrId;
  if (!t) { toast('这套科判还没有讲解路线。可在 ⋯ 菜单中“录制讲解路线”。'); return; }
  $('tourBar').hidden = false;
  if (S.tours.includes(t)) $('tourSelect').value = t.id;
  player.load(t, step);
  if (autoplay) player.play();
}
function closeTour(silent) {
  player.stop();
  const L = mm.layers.tour;
  if (L.notes.size || L.groups.size) { L.notes.clear(); L.groups.clear(); if (!silent) draw(false); }
  $('tourBar').hidden = true;
  mm.bottomPad = 0;
  if (mm.focus) { mm.focus = null; if (!silent) draw(); }
  if (!silent) updateHash();
}

/* ============ 界面事件 ============ */
function setTab(tab) {
  S.tab = tab;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  $('tabDetail').hidden = tab !== 'detail'; $('tabText').hidden = tab !== 'text';
  if (tab === 'text' && S.sel) panel.highlightText(S.sel, true);
}

function wireUI() {
  $('outlineSelect').onchange = e => { location.hash = `#/${S.workId}/${e.target.value}`; };
  $('depthBtns').onclick = e => { const b = e.target.closest('button'); if (b) setDepth(+b.dataset.depth); };
  document.querySelectorAll('.mode-btn').forEach(b => (b.onclick = () => setMode(b.dataset.mode)));
  document.querySelectorAll('.tabs button').forEach(b => (b.onclick = () => setTab(b.dataset.tab)));
  document.querySelector('.zoom-ctl').onclick = e => {
    const z = e.target.closest('button')?.dataset.z;
    if (z === 'in') mm.zoomBy(1.3); else if (z === 'out') mm.zoomBy(1 / 1.3); else if (z === 'fit') mm.fitAll();
  };
  $('tourBtn').onclick = () => ($('tourBar').hidden ? openTour(S.tours[0]) : closeTour());
  $('tourClose').onclick = () => closeTour();
  $('tourSelect').onchange = e => openTour(e.target.value, 0, true);
  $('recClose').onclick = () => recorder.end();
  $('panelHandle').onclick = () => { if (!$('panel').classList.toggle('min')) closeSheet(); };
  document.querySelectorAll('.tog').forEach(t => (t.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.arrange) setArrange(b.dataset.arrange); else if (b.dataset.theme) setTheme(b.dataset.theme); else if (b.dataset.script) setScript(b.dataset.script); else setLevel(b.dataset.level);
  }));
  syncToggles();

  $('listView').onclick = e => {
    const t = e.target.closest('[data-tog]');
    if (t) { toggle(t.dataset.tog); return; }
    const r = e.target.closest('[data-node]');
    if (r) nodeClick(r.dataset.node);
  };

  // 菜单
  $('menuBtn').onclick = e => {
    e.stopPropagation();
    $('stylePop').hidden = true;
    if (isNarrow()) { if ($('opts').classList.contains('open')) closeSheet(); else openSheet(); return; }
    $('menuPop').hidden = !$('menuPop').hidden;
  };
  document.addEventListener('click', e => { $('menuPop').hidden = true; if (!e.target.closest('#opts')) closeSheet(); });
  // 手机底部面板：下滑关闭
  let sy = null;
  $('opts').addEventListener('touchstart', e => { sy = e.touches[0].clientY; }, { passive: true });
  $('opts').addEventListener('touchmove', e => {
    if (sy === null) return; const dy = e.touches[0].clientY - sy;
    if (dy > 0) $('opts').style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  $('opts').addEventListener('touchend', e => {
    const dy = sy === null ? 0 : e.changedTouches[0].clientY - sy; sy = null;
    $('opts').style.transform = ''; if (dy > 60) closeSheet();
  });
  $('opts').querySelector('.opt-acts').onclick = e => { const act = e.target.closest('button')?.dataset.act; if (act) { closeSheet(); runAct(act); } };
  $('menuPop').onclick = e => {
    const act = e.target.closest('button')?.dataset.act;
    $('menuPop').hidden = true;
    runAct(act);
  };
  function runAct(act) {
    if (act === 'fit') mm.fitAll();
    if (act === 'focus') { S.focusExpand = !S.focusExpand; store.set('kepan.focusExpand', S.focusExpand ? '1' : '0'); syncToggles(); toast(S.focusExpand ? '专注展开：已开' : '专注展开：已关'); }
    if (act === 'full') present();
    if (act === 'record') { recorder.start(); toast('录制开始：依讲解顺序点击节点'); }
    if (act === 'png') exportImage('png');
    if (act === 'svg') exportImage('svg');
    if (act === 'help') $('helpDlg').showModal();
  };

  // 检索
  const si = $('searchInput'), sr = $('searchResults');
  let results = [], qaHits = [];
  const view = { source: 'all', open: new Set() };
  const showResults = () => renderResults(sr, [...results, ...qaHits], S.model, view);
  si.oninput = () => {
    results = search(S.index, si.value); qaHits = search(S.qaIndex, si.value, Infinity); view.open.clear();
    mm.matches = new Set(results.map(r => r.node));
    // 命中注释或概要里的文字：自动展开那一条
    const L = mm.layers.search; L.notes.clear(); L.groups.clear();
    results.forEach(r => { if (r.field === 'note') L.notes.add(r.node); if (r.field === 'group') { L.groups.add(`${r.node}#${r.gi}`); mm.expanded.add(r.node); } });
    if (!si.value.trim()) { sr.hidden = true; draw(false); return; }
    showResults(); sr.hidden = false; sr.scrollTop = 0;
    for (const id of mm.matches) mm.reveal(id);
    draw();
  };
  si.onkeydown = e => {
    if (e.key === 'Enter') { if (results[0]) pickResult(results[0].node); else if (qaHits[0]) pickQA(qaHits[0]); }
    if (e.key === 'Escape') { si.value = ''; si.oninput(); si.blur(); }
  };
  si.onfocus = () => { if (si.value.trim()) sr.hidden = false; };
  sr.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.node) return pickResult(d.node);
    if (d.qa) return pickQA(qaHits[+d.qa]);
    const y = sr.scrollTop;
    if (d.src) view.source = d.src; else if (d.more) view.open.add(d.more); else return;
    showResults(); sr.scrollTop = y;
    sr.querySelector(d.src ? `[data-src="${d.src}"]` : `[data-group="${d.more}"] button:nth-of-type(6)`)?.focus({ preventScroll: true });
  };
  document.addEventListener('click', e => { if (!e.composedPath().some(x => x.classList?.contains('search'))) sr.hidden = true; });
  function pickQA(r) {
    sr.hidden = true;
    qaView.jump = { q: r.q, answer: r.answer, fig: r.fig, para: r.norm.slice(0, r.pos).split('\n').length - 1 };
    location.hash = `#/${S.workId}/qa?juan=${r.juan}&q=${r.q}`;
  }
  function pickResult(id) { sr.hidden = true; select(id, { center: true }); }

  // 键盘
  addEventListener('keydown', e => {
    if ($('viewer').hidden || e.target.closest('input,textarea,select,dialog') || e.metaKey || e.ctrlKey || e.altKey) return;
    const M = S.model, id = S.sel;
    const sib = d => {
      const p = M.parentOf(id); if (!p) return null;
      const ch = M.children(p), i = ch.findIndex(c => c.id === id);
      return ch[i + d]?.id ?? null;
    };
    let handled = true;
    switch (e.key) {
      case 'ArrowRight': if (M.children(id).length) { if (!mm.expanded.has(id)) toggle(id); else select(M.children(id)[0].id, { center: true }); } break;
      case 'ArrowLeft': if (mm.expanded.has(id) && M.children(id).length) toggle(id); else if (M.parentOf(id)) select(M.parentOf(id), { center: true }); break;
      case 'ArrowDown': { const s = sib(1); if (s) select(s, { center: true }); break; }
      case 'ArrowUp': { const s = sib(-1); if (s) select(s, { center: true }); else if (M.parentOf(id)) select(M.parentOf(id), { center: true }); break; }
      case 'Enter': toggle(id); break;
      case ' ': revealStep(1); break;
      case 'Backspace': revealStep(-1); break;
      case '/': si.focus(); break;
      case 'f': case 'F': mm.fitAll(); break;
      case 'n': case 'N': if (id && MindMap.hasNote(M.get(id).node)) { mm.toggleNote(id); draw(); } break;
      case 'p': case 'P': if ($('tourBar').hidden) openTour(S.tours[0]); else (player.playing ? player.pause() : player.play()); break;
      case '.': if (!$('tourBar').hidden) player.go(player.i + 1, true); break;
      case ',': if (!$('tourBar').hidden) player.go(player.i - 1, true); break;
      case 'Escape': if (!$('tourBar').hidden) closeTour(); else handled = false; break;
      default:
        if (/^[0-9]$/.test(e.key)) setDepth(e.key === '0' ? M.maxRank : Math.min(+e.key, M.maxRank));
        else handled = false;
    }
    if (handled) e.preventDefault();
  });
  // 窗口大小改变 / 横竖屏切换：没手动拖动或缩放过就重新适应屏幕，否则只保证选中节点在视野内
  let rt;
  addEventListener('resize', () => {
    if (!$('tourBar').hidden) mm.bottomPad = $('tourBar').offsetHeight + 24;
    if (!isNarrow()) closeSheet();
    clearTimeout(rt);
    rt = setTimeout(() => {
      if (S.mode === 'list' || $('viewer').hidden) return;
      if (!mm.userMoved) mm.homeView();
      else if (S.sel) mm.ensureVisible([S.sel]);
    }, 150);
  });
}

function syncToggles() {
  document.querySelectorAll('.tog button').forEach(b => {
    const on = b.dataset.arrange ? b.dataset.arrange === S.arrange : b.dataset.theme ? b.dataset.theme === S.theme : b.dataset.script ? b.dataset.script === S.script : b.dataset.level === S.level;
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
  });
  document.querySelectorAll('[data-arrange]').forEach(b => { const on = b.dataset.arrange === S.arrange; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  document.querySelectorAll('[data-palette]').forEach(b => { const on = b.dataset.palette === S.palette; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  document.querySelectorAll('[data-act=focus]').forEach(b => { b.classList.toggle('on', S.focusExpand); b.setAttribute('aria-pressed', S.focusExpand); });
}

/** 简繁切换：重建模型（保留展开状态、选中节点与镜头位置） */
function setScript(sc) {
  if (sc === S.script) return;
  S.script = sc; store.set('kepan.script', sc);
  Z.setScript(sc);
  document.documentElement.lang = sc === 'hant' ? 'zh-Hant' : 'zh-Hans';
  syncToggles();
  Z.refreshUI();
  repaintCovers();
  if (!$('qa').hidden) qaView.render();
  if (!S.model || $('viewer').hidden) return;
  S.modelScript = sc;
  const exp = new Set(mm.expanded), sel = S.sel;
  S.model = buildModel(Z.zhData(S.raw.outline), Z.zhData(S.raw.text));
  S.index = buildIndex(S.model); indexQA();
  player.model = S.model;
  recorder.model = S.model;
  mm.setModel(S.model);
  mm.expanded = exp; mm.selected = sel;
  panel.setModel(S.model, S.work);
  if ($('searchInput').value.trim()) $('searchInput').oninput(); else draw(false);
  select(sel, { render: false });
  if (S.tab === 'text') panel.highlightText(sel, false);
}

function setTheme(th) {
  if (th === S.theme) return;
  S.theme = th;
  syncToggles();
  store.set('kepan.theme', S.theme);
  document.documentElement.dataset.theme = S.theme;
  repaintCovers();
  mm.setTheme(S.theme);
  panel.readerBuilt = false;
  if (!S.model) return; // 还在书架、尚未打开科判
  draw(false);
  if (S.tab === 'text') panel.highlightText(S.sel, false);
}

function present() {
  const v = $('viewer');
  if (!document.fullscreenElement) {
    (v.requestFullscreen?.() || Promise.resolve()).catch(() => {});
    v.classList.add('present');
  } else document.exitFullscreen();
  setTimeout(() => mm.fitAll(), 300);
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) { $('viewer').classList.remove('present'); setTimeout(() => mm.fitAll(), 200); } });

function exportImage(kind) {
  if (S.mode === 'list') { toast('请先切换到“导图”或“放射”视图'); return; }
  const { svg, w, h } = mm.exportSVG();
  const name = `${S.work.shortTitle || S.workId}-${S.model.outline.title}`.replace(/[^\p{L}\p{N} ._-]/gu, '');
  const dl = (blob, ext) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${name}.${ext}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); };
  if (kind === 'svg') return dl(new Blob([svg], { type: 'image/svg+xml' }), 'svg');
  const scale = Math.min(2, 12000 / Math.max(w, h));
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'); c.width = w * scale; c.height = h * scale;
    const ctx = c.getContext('2d'); ctx.scale(scale, scale); ctx.drawImage(img, 0, 0);
    c.toBlob(b => dl(b, 'png'));
  };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

let toastTimer;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 2600);
}
function showErr(e) {
  console.error(e);
  const el = $('err'); el.textContent = '出错了：' + (e.message || e) + '（若是直接双击打开 index.html，请改用本地服务器，见 README）'; el.hidden = false;
}

init();
