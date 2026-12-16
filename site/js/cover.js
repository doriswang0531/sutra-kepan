// 书架封面的液态切换：A 面（经名 + 經印）⇄ B 面（该经科判缩略图）。
// - 两面都用 Canvas 2D 按设备像素比绘制；切换用原生 WebGL 片元着色器做噪声位移混合（零依赖）。
// - 不支持 WebGL 或「减少动态效果」时，改为 300ms 交叉淡入淡出。
// - 只在动画进行时 requestAnimationFrame；卡片不在可视区时不渲染。
import * as Z from './zh.js';

const DUR = 900, STRENGTH = 0.3;
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)');
const NOHOVER = matchMedia('(hover: none)');
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const VS = `attribute vec2 p; varying vec2 uv; void main(){ uv = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p,0.,1.); }`;
const FS = `precision mediump float;
varying vec2 uv; uniform sampler2D A, B; uniform float prog, str; uniform vec2 asp;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
void main(){
  vec2 q = uv*asp;
  float n = vn(q*3.)*.65 + vn(q*7.+11.)*.35;          // 两层 value noise 叠加作位移图
  vec2 d = vec2(n-.5, n*.8-.4);
  vec4 a = texture2D(A, clamp(uv + d*prog*str, 0., 1.));
  vec4 b = texture2D(B, clamp(uv - d*(1.-prog)*str, 0., 1.));
  gl_FragColor = mix(a, b, prog);
}`;

function css(el, name) { return getComputedStyle(el).getPropertyValue(name).trim(); }

/* ---------- A 面：纸色底、竖排经名、經印 ---------- */
function drawFront(cv, card) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, home = document.getElementById('home');
  const ink = css(home, '--ink'), paper = css(home, '--paper'), red = css(home, '--cinnabar'), sealInk = css(home, '--seal-ink');
  const serif = css(document.documentElement, '--serif') || 'serif';
  g.fillStyle = paper; g.fillRect(0, 0, W, H);
  const chars = [...card.querySelector('.cover-title').textContent.trim()];
  const seal = card.querySelector('.cover-seal').textContent.trim();
  const fs = Math.min(W * 0.17, H * 0.6 / (chars.length + 1.3)), step = fs * 1.06, sealS = fs * 1.08;
  const total = chars.length * step + fs * 0.25 + sealS;
  let y = (H - total) / 2 - H * 0.05;
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${fs}px ${serif}`;
  for (const c of chars) { g.fillText(c, W / 2, y + step / 2); y += step; }
  y += fs * 0.25;
  g.fillStyle = red; g.fillRect(W / 2 - sealS / 2, y, sealS, sealS);
  g.fillStyle = sealInk; g.font = `700 ${sealS * 0.74}px ${serif}`; g.fillText(seal, W / 2, y + sealS * 0.54);
}

/* ---------- B 面：默认科判缩略图（横向括号连线） ---------- */
function drawBack(cv, outline, maxDepth) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, home = document.getElementById('home');
  const ink = css(home, '--ink'), paper = css(home, '--paper'), red = css(home, '--cinnabar');
  const serif = css(document.documentElement, '--serif') || 'serif';
  g.fillStyle = paper; g.fillRect(0, 0, W, H);
  // 按序号字母截断：展开到 C 级（或 D 级）为止；有的科跳过一级，所以不能只看深度
  const stopAt = 'ABCDEFG'[maxDepth - 1];
  const nodes = [];
  const walk = (n, d) => {
    const L = (n.label || '')[0];
    const kids = d < maxDepth && L !== stopAt ? (n.children || []) : [];
    const me = { n, d, kids: [], lab: n.label ? Z.zh(n.label) + ' ' : '', title: Z.zh(n.title || ''), deepest: L === stopAt && maxDepth >= 4 };  // 只有 D 级及更深才允许缩成前 4 字
    nodes.push(me);
    if (!kids.length) { me.leaf = true; return me; }
    me.kids = kids.map(c => walk(c, d + 1));
    return me;
  };
  const root = walk(outline.root, 0);
  const leaves = nodes.filter(x => x.leaf);
  const padY = H * 0.05, rowH = (H - 2 * padY) / leaves.length;
  leaves.forEach((x, i) => (x.y = padY + rowH * (i + 0.5)));
  const setY = x => { if (!x.leaf) { x.kids.forEach(setY); x.y = (x.kids[0].y + x.kids[x.kids.length - 1].y) / 2; } };
  setY(root);
  const depthMax = Math.max(...nodes.map(x => x.d));
  const rootChars = [...Z.zh(outline.root.title || '')].slice(0, 4);

  // 在字号 1 下量出每一级所需宽度（宽度与字号成正比），再按可用宽度求字号
  const textOf = (x, trunc) => (trunc && x.deepest ? [...x.title].slice(0, 4).join('') : x.title);
  const colWidths = trunc => {
    const w = new Array(depthMax + 1).fill(0);
    w[0] = 1.8;                                       // 根节点竖排方块
    g.font = `600 90px ${serif}`;
    for (const x of nodes) if (x.d) {
      const lw = g.measureText(x.lab).width / 100;
      g.font = `100px ${serif}`;
      w[x.d] = Math.max(w[x.d], lw + g.measureText(textOf(x, trunc)).width / 100);
      g.font = `600 90px ${serif}`;
    }
    return w;
  };
  const GAP = 1.6;                                    // 级与级之间留给括号的距离（字号倍数）
  const span = w => w.reduce((a, b) => a + b, 0) + GAP * depthMax;
  const fsRow = Math.min(rowH * 0.66, W * 0.04), avail = W * 0.92;
  let trunc = false, widths = colWidths(false), fs = Math.min(fsRow, avail / span(widths));
  if (fs < fsRow * 0.7 && nodes.some(x => x.deepest)) {     // 太小了：只有最深一级缩成序号 + 前 4 字
    const w2 = colWidths(true), fs2 = Math.min(fsRow, avail / span(w2));
    if (fs2 > fs) { trunc = true; widths = w2; fs = fs2; }
  }
  const colX = []; let acc = (W - span(widths) * fs) / 2;
  widths.forEach((w, d) => { colX[d] = acc; acc += (w + GAP) * fs; });

  g.textBaseline = 'middle';
  for (const x of nodes) {
    const lx = colX[x.d];
    let right;
    if (x.d === 0) {
      const s = fs * 1.3, hgt = rootChars.length * s + fs * 0.6;
      g.fillStyle = ink; g.fillRect(lx, x.y - hgt / 2, fs * 1.8, hgt);
      g.fillStyle = paper; g.textAlign = 'center'; g.font = `700 ${fs * 1.25}px ${serif}`;
      rootChars.forEach((c, i) => g.fillText(c, lx + fs * 0.9, x.y - hgt / 2 + fs * 0.3 + s * (i + 0.5)));
      right = lx + fs * 1.8;
    } else {
      g.textAlign = 'left';
      g.font = `600 ${fs * 0.9}px ${serif}`; g.fillStyle = red; g.fillText(x.lab, lx, x.y);
      const lw = g.measureText(x.lab).width;
      g.font = `${fs}px ${serif}`; g.fillStyle = ink;
      const t = textOf(x, trunc); g.fillText(t, lx + lw, x.y);
      right = lx + lw + g.measureText(t).width;
    }
    if (!x.kids.length) continue;
    // 括号：父 → 竖线 → 各子（圆角）
    const cx = colX[x.d + 1] - fs * 0.15, bx = colX[x.d + 1] - GAP * fs * 0.45;
    const y0 = x.kids[0].y, y1 = x.kids[x.kids.length - 1].y, r = Math.min(fs * 0.5, (y1 - y0) / 2);
    g.strokeStyle = red; g.lineWidth = Math.max(1, fs * (x.d === 0 ? 0.14 : 0.09)); g.lineCap = 'round';
    g.beginPath(); g.moveTo(right + fs * 0.2, x.y); g.lineTo(bx, x.y);
    if (x.kids.length === 1) g.lineTo(cx, y0);
    else {
      g.moveTo(cx, y0); g.lineTo(bx + r, y0); g.arcTo(bx, y0, bx, y0 + r, r);
      g.lineTo(bx, y1 - r); g.arcTo(bx, y1, bx + r, y1, r); g.lineTo(cx, y1);
      for (const k of x.kids.slice(1, -1)) { g.moveTo(bx, k.y); g.lineTo(cx, k.y); }
    }
    g.stroke();
  }
}

/* ---------- WebGL ---------- */
function makeGL(cv) {
  const gl = cv.getContext('webgl', { premultipliedAlpha: false, antialias: false });
  if (!gl) return null;
  const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; };
  const vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, FS);
  if (!vs || !fs) return null;
  const pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tex = [0, 1].map(i => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  });
  gl.uniform1i(gl.getUniformLocation(pr, 'A'), 0); gl.uniform1i(gl.getUniformLocation(pr, 'B'), 1);
  gl.uniform1f(gl.getUniformLocation(pr, 'str'), STRENGTH);
  return {
    upload(a, b) {
      [a, b].forEach((c, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex[i]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); });
      gl.uniform2f(gl.getUniformLocation(pr, 'asp'), 1, cv.height / cv.width);
    },
    draw(p) { gl.viewport(0, 0, cv.width, cv.height); gl.uniform1f(gl.getUniformLocation(pr, 'prog'), p); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); },
  };
}

/* ---------- 每张卡片 ---------- */
class Cover {
  constructor(card, outline, depth) {
    this.card = card; this.outline = outline; this.depth = depth;
    this.link = card.querySelector('.cover');
    this.a = document.createElement('canvas'); this.b = document.createElement('canvas');
    this.p = 0; this.target = 0; this.visible = false; this.raf = 0;
    this.cv = document.createElement('canvas'); this.cv.className = 'cover-gl';
    this.gl = REDUCE.matches ? null : makeGL(this.cv);
    if (this.gl) this.link.append(this.cv);
    else { this.a.className = 'cover-fade a'; this.b.className = 'cover-fade b'; this.link.append(this.a, this.b); }
    this.link.classList.add('has-canvas');
    this.paint();
    if (NOHOVER.matches) {
      this.link.addEventListener('click', e => { e.preventDefault(); this.go(this.target ? 0 : 1); });
    } else {
      this.link.addEventListener('mouseenter', () => this.go(1));
      this.link.addEventListener('mouseleave', () => this.go(0));
    }
  }
  paint() {
    const r = this.link.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    if (!r.width) return;
    for (const c of [this.a, this.b, this.cv]) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
    drawFront(this.a, this.card); drawBack(this.b, this.outline, this.depth);
    if (this.gl) { this.gl.upload(this.a, this.b); this.gl.draw(ease(this.p)); }
    else this.fade(this.target);
  }
  fade(on) { this.b.style.opacity = on ? 1 : 0; }
  go(t) {
    this.target = t;
    if (!this.gl) return this.fade(t);
    if (!this.visible) { this.p = t; return this.gl.draw(t); }
    if (this.raf) return;
    let last = performance.now();
    const tick = now => {
      const dt = (now - last) / DUR; last = now;
      this.p = this.target > this.p ? Math.min(this.target, this.p + dt) : Math.max(this.target, this.p - dt);
      this.gl.draw(ease(this.p));
      this.raf = this.p === this.target ? 0 : requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  demo() { // 触屏：第一次滚入画面时自动演示 A→B→A
    if (this.demoed) return; this.demoed = true;
    setTimeout(() => { this.go(1); setTimeout(() => this.go(0), DUR + 1500); }, 300);
  }
}

let covers = [], io, ro;
/** 为书架上的卡片挂上封面画布；items: [{card, outline, depth}] */
export async function mountCovers(items) {
  covers.forEach(c => cancelAnimationFrame(c.raf));
  io?.disconnect(); ro?.disconnect();
  try { await document.fonts?.ready; } catch (e) { /* 字体就绪与否不影响绘制 */ }
  covers = items.map(it => new Cover(it.card, it.outline, it.depth));
  io = new IntersectionObserver(es => es.forEach(e => {
    const c = covers.find(c => c.link === e.target); if (!c) return;
    c.visible = e.isIntersecting;
    if (!c.visible && c.raf) { cancelAnimationFrame(c.raf); c.raf = 0; c.p = c.target; }
    if (c.visible && NOHOVER.matches && e.intersectionRatio > 0.5) c.demo();
  }), { threshold: [0, 0.5] });
  covers.forEach(c => io.observe(c.link));
  ro = new ResizeObserver(() => covers.forEach(c => c.paint()));
  covers.forEach(c => ro.observe(c.link));
}
/** 亮/暗、简/繁切换后重画两面并更新纹理 */
export function repaintCovers() { requestAnimationFrame(() => covers.forEach(c => c.paint())); }
