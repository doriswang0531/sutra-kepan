// 科判树模型：把 outline JSON + 经文 JSON 组合成便于查询的结构。
// 关键概念：
//   - node.anchors: [{text, from, to}] 本科直接对应的经文段落范围（段落 id）
//   - info.segs: 本科及所有下级科对应的经文段落（集合，按段落序号）
//   - segOwner: 每个经文段落归属的“最深一层”科判节点，用于经文→导图的反向定位

export function buildModel(outline, text) {
  const info = new Map();
  const segIdx = new Map();
  (text?.segments || []).forEach((s, i) => segIdx.set(s.id, i));
  let maxDepth = 0;

  function rec(node, parent, depth, branch) {
    const own = new Set();
    for (const a of node.anchors || []) {
      if (!text || a.text !== text.id) continue;
      const i0 = segIdx.get(a.from), i1 = segIdx.get(a.to ?? a.from);
      if (i0 == null || i1 == null) continue;
      for (let i = i0; i <= i1; i++) own.add(i);
    }
    // rank：按科判字母定层级（A=1, B=2…），无字母标签的节点 = 上级 rank + 1。
    // 这样 A3 直接下接 C1 时，“展开至 C”也能对齐。
    const L = node.label && /^[A-Z]\d*$/.test(node.label) ? node.label.charCodeAt(0) - 64 : null;
    const rank = depth === 0 ? 0 : (L ?? (info.get(parent.id).rank + 1));
    const inf = {
      id: node.id, node, depth, branch, rank,
      parent: parent ? parent.id : null,
      path: parent ? [...info.get(parent.id).path, node.id] : [node.id],
      own, segs: new Set(own),
    };
    info.set(node.id, inf);
    maxDepth = Math.max(maxDepth, depth);
    (node.children || []).forEach((c, i) => {
      rec(c, node, depth + 1, depth === 0 ? i : branch);
      info.get(c.id).segs.forEach(s => inf.segs.add(s));
    });
  }
  rec(outline.root, null, 0, -1);

  const segOwner = new Map();
  for (const inf of info.values())
    for (const s of inf.own) {
      const cur = segOwner.get(s);
      if (cur == null || info.get(cur).depth < inf.depth) segOwner.set(s, inf.id);
    }

  // 层级按钮：出现过的科判字母（A、B、C…）
  let maxRank = 0;
  const letters = new Set();
  for (const inf of info.values()) {
    maxRank = Math.max(maxRank, inf.rank);
    if (inf.node.label && /^[A-Z]\d*$/.test(inf.node.label)) letters.add(inf.rank);
  }
  const levels = [...letters].sort((a, b) => a - b).map(r => ({ rank: r, name: String.fromCharCode(64 + r) }));

  const model = {
    outline, text, root: outline.root, info, maxDepth, maxRank, segOwner, levels,
    get: id => info.get(id),
    has: id => info.has(id),
    children: id => info.get(id)?.node.children || [],
    parentOf: id => info.get(id)?.parent ?? null,
    ancestors: id => (info.get(id)?.path || []).slice(0, -1),
    /** 节点显示名，例如 “B3 正示持名功德令知修证” */
    name: id => { const n = info.get(id)?.node; return n ? (n.label ? n.label + ' ' : '') + firstLine(n.title) : ''; },
    /** 连续的段落区间 [[i0,i1],…]（用于渲染经文） */
    ranges: id => toRanges([...(info.get(id)?.segs || [])].sort((a, b) => a - b)),
    /** 前序遍历顺序，用于键盘浏览 */
    order: [...info.keys()],
  };
  return model;
}

export const firstLine = s => (s || '').split('\n')[0];

function toRanges(arr) {
  const out = [];
  for (const i of arr) {
    const last = out[out.length - 1];
    if (last && last[1] === i - 1) last[1] = i; else out.push([i, i]);
  }
  return out;
}

/** 默认展开层级（rank）：让初始画面不超过约 36 个节点，至少到 B */
export function defaultDepth(model) {
  let best = 2;
  for (let r = 2; r <= model.maxRank; r++) {
    let c = 0;
    for (const inf of model.info.values()) if (inf.rank <= r) c++;
    if (c <= 36) best = r; else break;
  }
  return best;
}
