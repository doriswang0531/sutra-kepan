// 讲解路线（Tour）：按法师讲解顺序逐步聚焦科判。
// 数据格式见 docs/DATA_FORMAT.md：
//   { id, outline, title, speaker, media?: {type:'audio', src}, steps: [{node, caption, expand?, hold?, t?}] }
// - 无 media：按 hold（秒）或字幕长度自动换步
// - 有 media + 每步 t（秒）：跟随录音时间轴换步（讲经录音同步）
import { esc } from './panel.js';

const $ = id => document.getElementById(id);

export class TourPlayer {
  constructor({ apply, onEnd, model }) {
    this.apply = apply; this.onEnd = onEnd; this.model = model;
    this.tour = null; this.i = 0; this.playing = false; this.timer = null; this.raf = null;
    this.audio = $('tourAudio');
    $('tourPrev').onclick = () => this.go(this.i - 1, true);
    $('tourNext').onclick = () => this.go(this.i + 1, true);
    $('tourPlay').onclick = () => (this.playing ? this.pause() : this.play());
    $('tourDots').onclick = e => { const b = e.target.closest('button'); if (b) this.go(+b.dataset.i, true); };
    this.audio.addEventListener('timeupdate', () => this.syncAudio());
  }

  load(tour, startAt = 0) {
    this.stop();
    this.tour = tour; this.i = -1;
    $('tourMeta').textContent = [tour.speaker, `${tour.steps.length} 步`, tour.status === 'demo' ? '示例' : ''].filter(Boolean).join(' · ');
    $('tourDots').innerHTML = tour.steps.map((s, i) => `<button data-i="${i}" title="${esc(this.model.name(s.node))}" aria-label="第 ${i + 1} 步"></button>`).join('');
    const media = tour.media?.type === 'audio' && tour.media.src;
    this.audio.hidden = !media;
    if (media) { this.audio.src = tour.media.src; this.audio.controls = true; }
    this.go(startAt, false);
  }

  go(i, manual) {
    if (!this.tour) return;
    const n = this.tour.steps.length;
    if (i >= n) { this.pause(); this.onEnd?.(); return; }
    i = Math.max(0, i);
    this.i = i;
    const step = this.tour.steps[i];
    this.apply(step, i);
    const cap = $('tourCaption');
    cap.classList.remove('in'); void cap.offsetWidth; cap.classList.add('in');
    cap.innerHTML = `<span class="lab">${i + 1} / ${n} · ${esc(this.model.name(step.node))}</span>${esc(step.caption || '')}`;
    [...$('tourDots').children].forEach((b, k) => { b.classList.toggle('done', k < i); b.classList.toggle('cur', k === i); });
    if (this.hasAudioSync() && manual && step.t != null) this.audio.currentTime = step.t;
    this.speak(step.caption);
    if (this.playing && !this.hasAudioSync()) this.schedule();
  }

  hasAudioSync() { return !this.audio.hidden && this.tour?.steps.some(s => s.t != null); }
  holdFor(step) { return (step.hold ?? Math.max(4.5, (step.caption || '').length * 0.24)) * 1000; }

  schedule() {
    clearTimeout(this.timer); cancelAnimationFrame(this.raf);
    const step = this.tour.steps[this.i], dur = this.holdFor(step), t0 = performance.now();
    const fill = $('tourFill');
    const tick = () => {
      const p = Math.min(1, (performance.now() - t0) / dur);
      fill.style.width = (p * 100) + '%';
      if (p < 1 && this.playing) this.raf = requestAnimationFrame(tick);
    };
    tick();
    this.timer = setTimeout(() => {
      if (!this.playing) return;
      // 朗读未结束时等待
      if ($('tourSpeak').checked && window.speechSynthesis?.speaking) return this.waitSpeech();
      this.go(this.i + 1);
    }, dur);
  }
  waitSpeech() {
    const iv = setInterval(() => {
      if (!this.playing) return clearInterval(iv);
      if (!window.speechSynthesis.speaking) { clearInterval(iv); this.go(this.i + 1); }
    }, 300);
  }

  play() {
    if (!this.tour) return;
    this.playing = true; $('tourPlay').textContent = '❚❚';
    if (this.hasAudioSync()) { this.audio.play(); return; }
    if (this.i >= this.tour.steps.length - 1) this.go(0); else this.schedule();
  }
  pause() {
    this.playing = false; $('tourPlay').textContent = '▶';
    clearTimeout(this.timer); cancelAnimationFrame(this.raf); $('tourFill').style.width = '0';
    if (!this.audio.hidden) this.audio.pause();
    window.speechSynthesis?.cancel();
  }
  stop() { this.pause(); this.tour = null; }

  syncAudio() {
    if (!this.tour) return;
    const t = this.audio.currentTime;
    let k = 0;
    this.tour.steps.forEach((s, i) => { if (s.t != null && s.t <= t) k = i; });
    if (k !== this.i) this.go(k);
  }

  speak(text) {
    const ss = window.speechSynthesis;
    if (!ss || !$('tourSpeak').checked || !text) return;
    ss.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-CN'; u.rate = 0.95;
    ss.speak(u);
  }
}

/** 录制讲解路线：在导图上依次点击节点，填写字幕，导出为 tours/*.json */
export class TourRecorder {
  constructor({ model, outlineId, workId, onPlay }) {
    this.onPlay = onPlay; this.active = false;
    this.bind(model, outlineId, workId);
    $('recSteps').addEventListener('input', e => {
      const ta = e.target.closest('textarea'); if (!ta) return;
      this.steps[+ta.dataset.i].caption = ta.value; this.save();
    });
    $('recSteps').addEventListener('click', e => {
      const b = e.target.closest('button[data-op]'); if (!b) return;
      const i = +b.dataset.i, s = this.steps;
      if (b.dataset.op === 'del') s.splice(i, 1);
      if (b.dataset.op === 'up' && i > 0) [s[i - 1], s[i]] = [s[i], s[i - 1]];
      if (b.dataset.op === 'exp') s[i].expand = ((s[i].expand ?? 1) + 1) % 4;
      this.save(); this.renderList();
    });
    $('recTitle').oninput = () => this.save();
    $('recPlay').onclick = () => this.steps.length && this.onPlay(this.toTour());
    $('recExport').onclick = () => this.download();
    $('recClear').onclick = () => { if (confirm('清空已录制的步骤？')) { this.steps = []; this.save(); this.renderList(); } };
  }
  bind(model, outlineId, workId) {
    this.model = model; this.outlineId = outlineId; this.workId = workId;
    this.key = `kepan.rec.${workId}.${outlineId}`;
    try { const d = JSON.parse(localStorage.getItem(this.key) || 'null'); this.steps = d?.steps || []; $('recTitle').value = d?.title || ''; }
    catch { this.steps = []; }
    if (this.active) this.renderList();
  }
  start() { this.active = true; $('recBar').hidden = false; this.renderList(); }
  end() { this.active = false; $('recBar').hidden = true; }
  add(id) {
    if (this.steps.at(-1)?.node === id) return;
    this.steps.push({ node: id, caption: '', expand: 1 });
    this.save(); this.renderList();
    const list = $('recSteps'); list.lastElementChild?.querySelector('textarea')?.focus({ preventScroll: true });
    list.scrollTop = list.scrollHeight;
  }
  save() { try { localStorage.setItem(this.key, JSON.stringify({ title: $('recTitle').value, steps: this.steps })); } catch { /* 隐私模式 */ } }
  renderList() {
    $('recSteps').innerHTML = this.steps.length ? this.steps.map((s, i) => `<li><div class="row">
      <span class="nm" title="${esc(this.model.name(s.node))}">${esc(this.model.name(s.node))}</span>
      <textarea data-i="${i}" placeholder="这一步的讲解字幕…">${esc(s.caption)}</textarea>
      <button class="mini" data-op="exp" data-i="${i}" title="同时展开下几层">展${s.expand ?? 1}</button>
      <button class="mini" data-op="up" data-i="${i}" title="上移">↑</button>
      <button class="mini" data-op="del" data-i="${i}" title="删除">×</button></div></li>`).join('')
      : '<p class="d-empty" style="margin:8px 0">还没有步骤。点击导图上的节点开始。</p>';
  }
  toTour() {
    const title = $('recTitle').value.trim() || '未命名讲解路线';
    return { id: 'draft-' + Date.now().toString(36), outline: this.outlineId, title, speaker: '', status: 'draft', steps: this.steps.map(s => ({ ...s })) };
  }
  download() {
    const t = this.toTour();
    const blob = new Blob([JSON.stringify(t, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${this.outlineId}-tour.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
}
