// 数据载入层。所有数据都是 data/ 下的静态 JSON（GitHub Pages 直接托管）。
// 将来接入后端（Level 3+ 语义检索 / RAG）时，只需替换这里的实现，界面代码不用改。
const BASE = 'data/';
const cache = new Map();

export function loadJSON(path) {
  // 单文件离线版（tools/build.py --standalone）会把所有数据内联到 window.__KEPAN_DATA__
  const inline = window.__KEPAN_DATA__;
  if (inline && path in inline) return Promise.resolve(inline[path]);
  if (!cache.has(path)) {
    cache.set(path, fetch(BASE + path).then(r => {
      if (!r.ok) throw new Error(`无法载入 ${path}（${r.status}）`);
      return r.json();
    }));
  }
  return cache.get(path);
}

/** 图片等文件的网址；单文件离线版里是内联的 data URI */
export const mediaURL = path => window.__KEPAN_DATA__?.[path] || BASE + path;

export const getCatalog = () => loadJSON('catalog.json');
export const getWork = w => loadJSON(`works/${w}/work.json`);
export const getOutline = (w, id) => loadJSON(`works/${w}/outlines/${id}.json`);
export const getText = (w, id) => loadJSON(`works/${w}/texts/${id}.json`);
export const getQA = (w, id) => loadJSON(`works/${w}/qa/${id}.json`);
export const getTour = (w, id) => loadJSON(`works/${w}/tours/${id}.json`);
