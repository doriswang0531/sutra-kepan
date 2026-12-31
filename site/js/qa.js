// 问答页：卷 → 问题 → 内容（桌面三栏；手机逐层进入）。
// 路由：#/<work>/qa?juan=2&q=q011 —— 层级完全由网址决定，手机返回键可用。
import * as D from './data.js';
import { firstLine } from './model.js';
import { esc } from './panel.js';
import { orig, zh } from './zh.js';
import { UNKNOWN, juanName } from './search.js';

// 数据里各色高亮都有；界面目前只显示黄色。要打开绿 / 青，在这里加 'green' / 'cyan'。
const SHOW_HL = new Set(['yellow']);
const CN = '一二三四五六七八九十';
const MODES = ['read', 'compare', 'think'];
const O = s => esc(orig(s)); // 原文：繁体下原样，简体下转换；外层元素要带 data-orig

/** 一段文字 + 高亮（起止按字数，与 Python 一致，不按 UTF-16） */
function paraHTML(text, spans) {
  const raw = [...text], whole = [...orig(text)];
  const piece = (a, b) => esc(whole.length === raw.length ? whole.slice(a, b).join('') : orig(raw.slice(a, b).join('')));
  let at = 0, html = '';
  for (const [a, b, c] of spans) {
    if (a < at) continue;
    html += `${piece(at, a)}<mark class="hl-${esc(c)}">${piece(a, b)}</mark>`; at = b;
  }
  return `<p>${html}${piece(at, raw.length)}</p>`;
}

export class QAView {
  constructor({ el, store }) {
    this.el = el; this.store = store;
    const m = store.get('kepan.qa.mode', 'read');
    this.mode = MODES.includes(m) ? m : 'read';
    this.reset();
    el.addEventListener('click', e => this.click(e));
    addEventListener('resize', () => { if (!el.hidden) this.clamp(); });
  }
  $(s) { return this.el.querySelector(s); }
  /** 换题时清掉的临时状态 */
  reset() { this.filter = 'all'; this.pick = null; this.full = new Set(); this.open = new Set(); }

  async show(workId, q) {
    const work = await D.getWork(workId);
    if (!work.qa) throw new Error(`《${work.shortTitle || work.title}》还没有问答`);
    const [qa, src] = await Promise.all([D.getQA(workId, work.qa), D.loadJSON('sources.json')]);
    if (this.qa !== qa) {
      Object.assign(this, { work, qa, byId: new Map(qa.questions.map(x => [x.id, x])), sources: new Map(src.sources.map(s => [s.id, s])), nodes: new Map(), cur: null });
      this.reset();
      this.seen = new Set((this.store.get(this.seenKey, '') || '').split(',').filter(Boolean));
      // 有已确认的科判对应时才载入科判；没有就整页不出现科判标签
      if (qa.questions.some(x => x.nodes.length)) {
        const ol = await D.getOutline(workId, work.outlines[0]);
        const walk = (n, path) => { const p = [...path, n]; this.nodes.set(n.id, p); (n.children || []).forEach(c => walk(c, p)); };
        walk(ol.root, []);
      }
    }
    // 网址 → 层级
    const id = q.q || null, hit = this.byId.get(id);
    this.missing = !!id && !hit;
    const j = hit ? hit.juan : +q.juan || (this.missing && qa.removed?.[id]) || null;
    const ok = j >= 1 && j <= 10;
    this.juan = ok ? j : qa.questions[0]?.juan || 1;
    this.level = hit ? 'q' : ok || this.missing ? 'list' : 'juan';
    // 没指定题：桌面右栏先放本卷第一题（手机停在目录）；题已移除则右栏显示说明
    const cur = hit || (this.missing ? null : this.inJuan(this.juan)[0] || null);
    if (cur?.id !== this.cur?.id) this.reset();
    this.cur = cur;
    this.el.hidden = false;
    this.render();
    this.$('.qa-main').scrollTop = 0;
    this.$('.qa-toc .on')?.scrollIntoView({ block: 'nearest' });
    this.jumpTo();
    document.title = `${work.shortTitle || work.title} · 问答${hit ? ' · ' + orig(hit.title) : ''}`;
  }
  /** 从检索结果进来：展开命中的那一家，滚到命中的段落（jump 由 main.js 设定，用一次就清掉） */
  jumpTo() {
    const t = this.jump; this.jump = null;
    if (!t || t.q !== this.cur?.id || t.answer == null) return;
    const i = t.answer;
    this.filter = 'all'; this.full.add(i);
    if (this.mode === 'compare' && this.cur.answers.length > 1) this.pick = [i, i ? 0 : 1].sort((x, y) => x - y);
    if (this.mode === 'think') { this.open.add(i); this.markSeen(); }
    this.renderMain();
    const body = this.$(`.qa-card[data-i="${i}"] .qa-body`);
    const p = t.fig != null ? body?.querySelector(`.qa-fig[data-f="${t.fig}"]`) : body?.querySelectorAll(':scope > p')[t.para];
    if (p) { p.classList.add('qa-hit'); p.scrollIntoView({ block: 'center', inline: 'nearest' }); }
  }
  markSeen() {
    if (this.seen.has(this.cur.id)) return;
    this.seen.add(this.cur.id); this.store.set(this.seenKey, [...this.seen].join(','));
    const y = this.$('.qa-toc').scrollTop; this.renderToc(); this.$('.qa-toc').scrollTop = y;
  }
  get seenKey() { return `kepan.qa.seen.${this.work.id}`; }
  inJuan(j) { return this.qa.questions.filter(q => q.juan === j); }
  href(j, id) { return `#/${this.work.id}/qa${j ? `?juan=${j}${id ? `&q=${id}` : ''}` : ''}`; }
  /** 卡头：统一用 sources.json 的名称，悬停提示文档里的原写法 */
  head(a) { return a.label ? `<span data-orig title="${esc(zh('文档原写法：'))}${O(a.label)}">${this.srcName(a.source).replace(/<[^>]*>/g, '')}</span>` : this.srcName(a.source); }
  srcName(id) { return id === UNKNOWN ? '出处待补' : `<span data-orig>${O(this.sources.get(id)?.name || id)}</span>`; }

  /* ---------- 渲染 ---------- */
  render() {
    const { el, qa, work } = this;
    el.dataset.level = this.level; el.dataset.mode = this.mode;
    this.$('.qa-title').innerHTML = `${esc(work.shortTitle || work.title)} · 问答`;
    this.$('.qa-map').href = `#/${work.id}/${work.outlines[0]}`;
    this.$('.qa-draft').hidden = qa.status !== 'draft';
    el.querySelectorAll('[data-qmode]').forEach(b => { const on = b.dataset.qmode === this.mode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    this.$('.qa-juan').innerHTML = Array.from({ length: 10 }, (_, i) => {
      const j = i + 1, n = this.inJuan(j).length, on = j === this.juan;
      return n ? `<a href="${this.href(j)}" class="${on ? 'on' : ''}" aria-label="${juanName(j)}，${n} 题"${on ? ' aria-current="true"' : ''}><span class="qa-n"><i>卷</i><b>${CN[i]}</b></span><small>${n} 题</small></a>`
        : `<span class="off" aria-disabled="true"><span class="qa-n"><i>卷</i><b>${CN[i]}</b></span><small>—</small></span>`;
    }).join('');
    this.renderToc();
    this.renderMain();
  }
  tags(q) {
    return q.nodes.map(n => this.nodes.get(n)?.at(-1)).filter(Boolean)
      .map(n => `<span class="qa-tag">${esc(n.label || zh(firstLine(n.title)))}</span>`).join('');
  }
  renderToc() {
    const list = this.inJuan(this.juan);
    this.$('.qa-toc').innerHTML = `<a class="qa-back" href="${this.href()}">‹ 各卷</a>
      <h2>${juanName(this.juan)}<small>${list.length} 题</small></h2>
      ${this.missing ? '<p class="qa-gone" role="status">此题已移除或合并</p>' : ''}
      ${list.length ? '' : '<p class="d-empty">本卷暂无问答。</p>'}
      ${list.map(q => {
        const on = q.id === this.cur?.id;
        return `<a href="${this.href(q.juan, q.id)}" class="qa-item${q.parent ? ' sub' : ''}${on ? ' on' : ''}"${on ? ' aria-current="true"' : ''}>
          <span class="qa-t"><span data-orig>${O(q.title)}</span>${this.tags(q)}${this.seen.has(q.id) ? '<i class="qa-seen" title="已看过解答" aria-label="已看过解答">✓</i>' : ''}</span>
          ${q.quote && q.quote !== q.title ? `<span class="qa-x" data-orig>${O(q.quote)}</span>` : ''}</a>`;
      }).join('')}`;
  }
  /** 段落 + 图表；图表按 at（它前面有几段）插在原位置 */
  body(a) {
    const figs = (a.figures || []).map((f, k) => ({ ...f, k }));
    const fig = at => figs.filter(f => f.at === at).map(f => this.figHTML(f)).join('');
    return fig(0) + a.paras.map((p, i) => paraHTML(p, a.highlights.filter(h => h[0] === i && SHOW_HL.has(h[3])).map(h => h.slice(1))) + fig(i + 1)).join('');
  }
  figHTML(f) {
    if (f.table) return `<div class="qa-table qa-fig" data-f="${f.k}" tabindex="0" role="region" aria-label="${esc(zh('表格'))}"><table>${f.table.map(r => `<tr>${r.map(c => `<td>${O(c)}</td>`).join('')}</tr>`).join('')}</table></div>`;
    const src = esc(D.mediaURL(`works/${this.work.id}/qa/${f.image}`));
    return `<figure class="qa-img qa-fig" data-f="${f.k}"><button data-zoom="${src}" aria-label="${esc(zh('放大图片'))}"><img src="${src}" alt="${esc(zh('图解'))}" loading="lazy"></button>${
      f.note ? `<figcaption>${esc(zh(f.note))}</figcaption>` : ''}</figure>`;
  }
  card(a, i) {
    const shut = this.mode === 'think' && !this.open.has(i);
    return `<article class="qa-card${shut ? ' shut' : ''}" data-i="${i}"><header><h3>${this.head(a)}</h3>${
      this.mode === 'think' ? `<button data-open="${i}" aria-expanded="${!shut}">${shut ? '看解答' : '收起'}</button>` : ''}</header>
      ${shut ? '' : `<div class="qa-body${this.mode !== 'think' && !this.full.has(i) && a.paras.length ? ' clamp' : ''}" data-orig>${this.body(a)}</div>${
        this.mode !== 'think' && a.paras.length ? `<button class="qa-more" data-more="${i}" hidden></button>` : ''}`}</article>`;
  }
  renderMain() {
    const q = this.cur, main = this.$('.qa-main');
    const foot = `<footer class="qa-foot">整理：法師　·　现代讲记出处待补</footer>`;
    if (!q) {
      main.innerHTML = `<div class="qa-none">${this.missing ? '<h2>此题已移除或合并</h2><p>法师整理时可能把它并入了别的题。请从本卷目录里另选一题。</p>' : '<p>本卷暂无问答。</p>'}</div>${foot}`;
      return;
    }
    const parent = this.byId.get(q.parent), subs = this.qa.questions.filter(x => x.parent === q.id), ans = q.answers;
    const link = x => `<a href="${this.href(x.juan, x.id)}" data-orig>${O(x.title)}</a>`;
    const paths = q.nodes.map(n => this.nodes.get(n)).filter(Boolean).map(p => {
      const to = n => `#/${this.work.id}/${this.work.outlines[0]}?n=${encodeURIComponent(n.id)}`, last = p.at(-1);
      return `<div class="qa-path"><span class="crumbs">${p.slice(1).map(n => `<a href="${to(n)}">${esc(`${n.label || ''} ${zh(firstLine(n.title))}`.trim())}</a>`).join('<span>›</span>')}</span><a class="btn" href="${to(last)}">在科判中定位 ›</a></div>`;
    }).join('');
    const quotes = [...(q.quote ? [{ quote: q.quote }] : []), ...(q.moreQuotes || [])]
      .map(x => `<blockquote class="qa-quote" data-orig>${x.title ? `<b>${O(x.title)}</b>` : ''}${O(x.quote)}</blockquote>`).join('');
    let tools = '', cards = '';
    if (this.mode === 'compare' && ans.length > 1) {
      if (!this.pick) this.pick = [0, 1];
      const dup = a => ans.filter(x => x.source === a.source).length > 1;
      const nth = (a, i) => (dup(a) ? ` ${ans.slice(0, i + 1).filter(x => x.source === a.source).length}` : '');
      tools = `<div class="qa-chips" role="group" aria-label="选择对照的解释"><span class="qa-hint">选 2–3 家</span>${ans.map((a, i) => `<button data-pick="${i}" class="${this.pick.includes(i) ? 'on' : ''}" aria-pressed="${this.pick.includes(i)}">${this.head(a)}${nth(a, i)}</button>`).join('')}</div>`;
      cards = `<div class="qa-cols" style="--n:${this.pick.length}">${this.pick.map(i => this.card(ans[i], i)).join('')}</div>`;
    } else {
      const ids = [...new Set(ans.map(a => a.source))];
      if (this.mode === 'read' && ids.length > 1)
        tools = `<div class="qa-chips" role="group" aria-label="按来源筛选">${['all', ...ids].map(s => `<button data-src="${esc(s)}" class="${this.filter === s ? 'on' : ''}" aria-pressed="${this.filter === s}">${s === 'all' ? '全部' : this.srcName(s)}</button>`).join('')}</div>`;
      if (this.mode === 'compare' && ans.length === 1) tools = '<p class="qa-hint">本题只有一家解释，无法对照。</p>';
      if (this.mode === 'think' && ans.length) tools = '<p class="qa-hint">先读经文，自己想一想，再逐家看解答。</p>';
      cards = ans.map((a, i) => (this.mode !== 'read' || this.filter === 'all' || this.filter === a.source ? this.card(a, i) : '')).join('');
    }
    main.innerHTML = `<div class="qa-in"><a class="qa-back" href="${this.href(q.juan)}">‹ ${juanName(q.juan)}目录</a>
      ${parent ? `<p class="qa-up">属于：${link(parent)}</p>` : ''}
      <h1 data-orig>${O(q.title)}</h1>${paths}${quotes}
      ${subs.length ? `<div class="qa-subs"><h4>本题分 ${subs.length} 小题</h4>${subs.map(link).join('')}</div>` : ''}
      ${!ans.length && !subs.length ? '<p class="d-empty">本题暂无解释。</p>' : ''}${tools}${cards}</div>${foot}`;
    this.clamp();
  }
  /** 阅读模式预览 1 行、并排对照 6 行（见 CSS）；超出才出现「展开全文」 */
  clamp() {
    this.el.querySelectorAll('.qa-more').forEach(b => {
      const i = +b.dataset.more, body = b.previousElementSibling, full = this.full.has(i);
      body.classList.add('clamp');
      const over = body.scrollHeight > body.clientHeight + 4;
      body.classList.toggle('clamp', !full); body.classList.toggle('over', over && !full);
      b.hidden = !over; b.textContent = full ? '收起' : '展开全文'; b.setAttribute('aria-expanded', full);
    });
  }

  /** 点图放大：全屏看原图，点任意处、Esc 关闭，焦点回到原图 */
  zoom(src, from) {
    const box = document.createElement('div');
    box.className = 'qa-zoom'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', zh('图片放大'));
    box.innerHTML = `<button class="qa-zoom-x" aria-label="${esc(zh('关闭'))}">×</button><img src="${src}" alt="${esc(zh('图解（放大）'))}">`;
    const close = () => { box.remove(); removeEventListener('keydown', key); from.focus({ preventScroll: true }); };
    const key = e => { if (e.key === 'Escape') close(); };
    box.addEventListener('click', e => { if (e.target.tagName !== 'IMG' || e.target.closest('.qa-zoom-x')) close(); });
    box.querySelector('img').addEventListener('click', e => { e.stopPropagation(); box.classList.toggle('full'); });
    addEventListener('keydown', key);
    this.el.append(box); box.querySelector('.qa-zoom-x').focus();
  }

  /* ---------- 操作 ---------- */
  click(e) {
    const b = e.target.closest('button'); if (!b || !this.qa) return;
    const d = b.dataset, main = this.$('.qa-main');
    if (d.zoom) return this.zoom(d.zoom, b);
    if (d.qmode) {
      this.mode = d.qmode; this.store.set('kepan.qa.mode', this.mode); this.filter = 'all'; this.open.clear(); this.full.clear();
      this.render(); main.scrollTop = 0; return;
    }
    let focus;
    if (d.src) { this.filter = d.src; focus = `[data-src="${d.src}"]`; }
    else if (d.pick) {
      const i = +d.pick, p = this.pick;
      if (p.includes(i)) { if (p.length > 2) this.pick = p.filter(x => x !== i); } else this.pick = [...p.slice(p.length > 2 ? 1 : 0), i].sort((x, y) => x - y);
      focus = `[data-pick="${i}"]`;
    } else if (d.more) { const i = +d.more; if (!this.full.delete(i)) this.full.add(i); focus = `[data-more="${i}"]`; }
    else if (d.open) {
      const k = +d.open;
      if (!this.open.delete(k)) {
        this.open.add(k);
        this.markSeen();
      }
      focus = `[data-open="${d.open}"]`;
    } else return;
    const y = main.scrollTop; this.renderMain(); main.scrollTop = y;
    this.$(focus)?.focus({ preventScroll: true });
  }
}
