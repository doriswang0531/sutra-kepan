// 右侧面板：科判详情 + 全经阅读（经文中嵌入科判标签，经文 ↔ 导图双向定位）
import { firstLine } from './model.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class Panel {
  constructor({ detailEl, textEl, onSelect, colorOf, actions }) {
    Object.assign(this, { detailEl, textEl, onSelect, colorOf, actions });
    detailEl.addEventListener('click', e => this.click(e));
    textEl.addEventListener('click', e => this.click(e));
  }
  setModel(model, work) { this.model = model; this.work = work; this.readerBuilt = false; }

  click(e) {
    const t = e.target.closest('[data-node]');
    if (t) { e.preventDefault(); this.onSelect(t.dataset.node, { from: 'panel' }); return; }
    const a = e.target.closest('[data-act]');
    if (a) this.actions?.[a.dataset.act]?.(a.dataset);
  }

  showDetail(id) {
    const M = this.model, inf = M.get(id);
    if (!inf) return;
    const n = inf.node, color = this.colorOf(id);
    const crumbs = inf.path.slice(0, -1).map(pid =>
      `<button data-node="${esc(pid)}">${esc(M.name(pid))}</button>`).join('<span>›</span>');
    const parts = [];
    const st = M.outline.status === 'demo' ? `<div class="status">${esc(M.outline.statusNote || '演示数据')}</div>` : '';
    parts.push(`${st}<div class="crumbs">${crumbs}</div>
      <div class="d-head">${n.label ? `<span class="d-lab" style="background:${color}">${esc(n.label)}</span>` : ''}
      <div><h2 class="d-title">${esc(n.title)}</h2>${n.subtitle ? `<p class="d-sub">${esc(n.subtitle)}</p>` : ''}</div></div>`);
    if (n.note) parts.push(`<div class="d-sec"><h4>按语 / 备注</h4><div class="d-note">${esc(n.note)}</div></div>`);
    if (n.groups?.length) {
      parts.push(`<div class="d-sec"><h4>概要</h4>${n.groups.map(g => {
        const names = (n.children || []).slice(g.from, g.to + 1).map(c => c.label || firstLine(c.title)).join('、');
        return `<div class="d-group" style="border-color:${g.color || color}"><b>${esc(names)}</b>：${esc(g.title)}</div>`;
      }).join('')}</div>`);
    }
    if (M.text) {
      const ranges = M.ranges(id);
      if (ranges.length) {
        const segs = M.text.segments;
        const html = ranges.map(([a, b]) => `<p>${segs.slice(a, b + 1).map(s => esc(s.text)).join('')}</p>`).join('');
        parts.push(`<div class="d-sec"><h4>经文</h4><div class="d-text">${html}</div>
          <div class="d-actions"><button data-act="readHere">在全经中定位</button><button data-act="copyText" data-id="${esc(id)}">复制本科经文</button></div></div>`);
      } else parts.push(`<div class="d-sec"><h4>经文</h4><p class="d-empty">本科尚未挂接经文。</p></div>`);
    }
    if (n.children?.length) {
      parts.push(`<div class="d-sec"><h4>下分 ${n.children.length} 科</h4><div class="d-kids">${n.children.map(c =>
        `<button data-node="${esc(c.id)}">${c.label ? `<b style="color:${this.colorOf(c.id)}">${esc(c.label)}</b>` : ''}<span>${esc(firstLine(c.title))}</span></button>`).join('')}</div></div>`);
    }
    this.detailEl.innerHTML = parts.join('');
    this.detailEl.scrollTop = 0;
  }

  /** 全经阅读：在每个科判区段起点插入科判标签 */
  buildReader() {
    const M = this.model;
    if (!M.text) {
      this.textEl.innerHTML = `<p class="d-empty">《${esc(this.work.shortTitle || this.work.title)}》经文尚未录入。录入后在科判节点上用 anchors 挂接段落即可显示。参见 docs/DATA_FORMAT.md。</p>`;
      this.readerBuilt = true; return;
    }
    const segs = M.text.segments;
    let html = '', prevOwner = null, open = false;
    segs.forEach((s, i) => {
      if (s.para || i === 0) { if (open) html += '</p>'; html += '<p>'; open = true; }
      const owner = M.segOwner.get(i);
      if (owner && owner !== prevOwner) {
        const inf = M.get(owner);
        const lab = inf.path.slice(1).map(p => M.get(p).node.label).filter(Boolean).join('·');
        html += `<span class="k-tag" data-node="${esc(owner)}" style="--tag:${this.colorOf(owner)}" title="${esc(M.name(owner))}">${esc(lab)} ${esc(firstLine(inf.node.title))}</span>`;
      }
      prevOwner = owner;
      html += `<span class="text-seg" data-seg="${i}" ${owner ? `data-node="${esc(owner)}"` : ''}>${esc(s.text)}</span>`;
    });
    if (open) html += '</p>';
    const st = M.text.status === 'draft' ? `<div class="status">${esc(M.text.statusNote || '经文待校对')}</div>` : '';
    this.textEl.innerHTML = `${st}<div class="reader"><h3>${esc(M.text.title)}</h3>${html}</div>`;
    this.readerBuilt = true;
  }

  highlightText(id, scroll) {
    if (!this.readerBuilt) this.buildReader();
    const segs = this.model.get(id)?.segs || new Set();
    let first = null;
    this.textEl.querySelectorAll('.text-seg').forEach(el => {
      const on = segs.has(+el.dataset.seg);
      el.classList.toggle('on', on);
      if (on && !first) first = el;
    });
    if (scroll && first) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  segText(id) {
    const M = this.model;
    return M.ranges(id).map(([a, b]) => M.text.segments.slice(a, b + 1).map(s => s.text).join('')).join('\n');
  }
}
