// 简繁转换（只转换显示，数据文件不改）。
// - opencc-js 1.4（site/vendor/opencc-full.js，本地托管）；繁体用 tw 字形（眾、為、說、著），与 CBETA 一致
// - 佛经词组保护表 data/zh-overrides.json：转换前把表中词换成占位符，转换后还原
// - norm()：检索用的统一字形（一律转简体），查询词与被检索文字都先 norm 再比对

const OC = window.OpenCC;
const conv = OC
  ? { hant: OC.Converter({ from: 'cn', to: 'tw' }), hans: OC.Converter({ from: 'tw', to: 'cn' }) }
  : { hant: s => s, hans: s => s };

let rules = { hant: [], hans: [] };
export let script = 'hans';
const cache = new Map();

export function setOverrides(o) {
  rules = { hant: o?.toHant || [], hans: o?.toHans || [] };
  cache.clear();
}
export function setScript(s) { script = s === 'hant' ? 'hant' : 'hans'; }

function convert(s, to) {
  if (!s || typeof s !== 'string') return s;
  const key = to + '\u0000' + s;
  let t = cache.get(key);
  if (t !== undefined) return t;
  // 已是目标字形的文字不再转换：例如繁体原文再转繁，opencc 会把「五周」误改成「五週」、「了然」改成「瞭然」
  if (scriptOf(s) === to) { cache.set(key, s); return s; }
  const rs = rules[to];
  t = s;
  rs.forEach(([from], i) => { t = t.split(from).join(`${i}`); });
  t = conv[to](t);
  rs.forEach(([, target], i) => { t = t.split(`${i}`).join(target); });
  cache.set(key, t);
  return t;
}

// 逐字判断字形：含繁体专用字而无简体专用字 → 'hant'；反之 → 'hans'；都没有或混杂 → null
const charKind = new Map();
function kindOf(ch) {
  let k = charKind.get(ch);
  if (k === undefined) {
    k = conv.hans(ch) !== ch ? 'hant' : conv.hant(ch) !== ch ? 'hans' : '';
    charKind.set(ch, k);
  }
  return k;
}
function scriptOf(s) {
  let t = false, h = false;
  for (const ch of s) { const k = kindOf(ch); if (k === 'hant') t = true; else if (k === 'hans') h = true; if (t && h) return null; }
  return t ? 'hant' : h ? 'hans' : null;
}

/** 转成当前字形 */
export const zh = s => convert(s, script);
/** 繁体原文：繁体下一字不改（避免「規矩云」被误转成「規矩雲」），简体下才转换 */
export const orig = s => (script === 'hant' ? s : convert(s, 'hans'));
/** 检索归一：统一转简体 */
export const norm = s => convert(s, 'hans');

// 数据里需要转换的文字字段（id、label 等不动）
const KEYS = new Set(['title', 'shortTitle', 'subtitle', 'note', 'text', 'caption', 'description', 'translator', 'speaker', 'statusNote', 'author', 'source']);
/** 深拷贝并转换显示用文字 */
export function zhData(x) {
  if (Array.isArray(x)) return x.map(zhData);
  if (!x || typeof x !== 'object') return x;
  const o = {};
  for (const [k, v] of Object.entries(x)) o[k] = typeof v === 'string' && KEYS.has(k) ? zh(v) : zhData(v);
  return o;
}

// —— 界面文字：观察 DOM，把文字节点与 placeholder/title/aria-label 转成当前字形 ——
const SKIP = 'script,style,textarea,input,svg,[data-orig]'; // data-orig：已用 orig() 处理过的原文，不再碰
const ATTRS = ['placeholder', 'title', 'aria-label'];
function fixEl(el) {
  if (el.hasAttribute?.('data-orig')) return;
  for (const a of ATTRS) { const v = el.getAttribute?.(a); if (v) { const t = zh(v); if (t !== v) el.setAttribute(a, t); } }
}
function fixTree(root) {
  if (root.nodeType === 3) {
    if (root.parentElement?.closest(SKIP)) return;
    const t = zh(root.nodeValue); if (t !== root.nodeValue) root.nodeValue = t;
    return;
  }
  if (root.nodeType !== 1 || root.closest('svg')) return;
  fixEl(root); // placeholder/title 等属性：输入框也转换（只跳过其中的文字内容）
  root.querySelectorAll('*').forEach(e => { if (!e.closest('svg')) fixEl(e); });
  if (root.closest(SKIP)) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.parentElement?.closest(SKIP)) continue;
    const t = zh(n.nodeValue); if (t !== n.nodeValue) n.nodeValue = t;
  }
}
export function watchUI(root = document.body) {
  fixTree(root);
  new MutationObserver(ms => {
    for (const m of ms) {
      if (m.type === 'characterData') fixTree(m.target);
      else if (m.type === 'attributes') fixEl(m.target);
      else m.addedNodes.forEach(fixTree);
    }
  }).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
export const refreshUI = (root = document.body) => fixTree(root);
