# 数据格式说明

所有数据在 `data/`，UTF-8 JSON。改完请运行 `python3 tools/validate.py`。

## catalog.json
```json
{ "title": "科判学习平台", "works": ["amitabha", "shurangama"] }
```

## works/<经>/work.json
```json
{
  "id": "amitabha",                     // 与文件夹同名
  "title": "佛说阿弥陀经", "shortTitle": "阿弥陀经",
  "translator": "姚秦 鸠摩罗什 译", "canonRef": "CBETA T12n0366", "script": "zh-Hans",
  "texts": ["kumarajiva"],              // texts/ 下的文件名（不含 .json）
  "outlines": ["amtj", "xinyuanxing-demo"],  // 第一个为默认
  "tours": ["amtj-overview"],
  "description": "书架卡片上的一句话简介"
}
```

## texts/<经文>.json
```json
{
  "id": "kumarajiva", "work": "amitabha", "title": "佛说阿弥陀经（姚秦鸠摩罗什译）",
  "script": "zh-Hans", "canonRef": "CBETA T12n0366",
  "status": "draft", "statusNote": "待校对说明",
  "segments": [
    { "id": "s01", "text": "如是我闻。", "para": true },   // para: 在此处另起一段（阅读视图）
    { "id": "s02", "text": "一时，佛在舍卫国祇树给孤独园，" }
  ]
}
```
段落 id 发布后不要改；需要拆分时新增 id（如 `s17a`）。

## outlines/<科判>.json
```json
{
  "id": "amtj", "work": "amitabha", "title": "阿弥陀经科判（AMTJ 原图）",
  "author": "讲者 / 编者", "source": { "type": "xmind", "file": "…" },
  "status": "demo", "statusNote": "…",          // 可选
  "textBinding": "kumarajiva",                  // 本科判挂接的经文（可选）
  "root": {
    "id": "root", "title": "佛说阿弥陀经",
    "children": [
      {
        "id": "a2b3c2",                // 稳定 id（必填，科判内唯一）
        "label": "C2",                 // 序号（可选）；A/B/C… 字母决定“展开至某级”按钮
        "title": "持名念佛功德",          // 必填；可含换行，导图只显示第一行
        "subtitle": "第一卷至第三卷｜信",   // 可选，导图中显示为第二行小字
        "note": "按语 / 备注",            // 可选
        "anchors": [ { "text": "kumarajiva", "from": "s18", "to": "s18" } ],
        "groups": [ { "from": 0, "to": 3, "title": "破想蘊｜一至四", "color": "#FF6F00" } ],  // 概要括号，子节点下标（含）
        "children": []
      }
    ]
  }
}
```
- 只给最细一层挂 `anchors` 即可，上层会自动汇总。
- 从 XMind 导入：`python3 tools/xmind2json.py 文件.xmind data/works/<经>/outlines/<id>.json --id <id> --work <经> --title "…" --author "…"`。标题里的 `A1 ·`、`E1.`、`1.`、`a.` 自动成为 `label`，`｜` 之后成为 `subtitle`，XMind 备注成为 `note`，XMind 概要成为 `groups`。

## works/<经>/qa/qa.json（问答）
由 `tools/docx2qa.py` 从 Word 生成，**不要手改**；work.json 写 `"qa": "qa"` 才有问答页 `#/<经>/qa?juan=2&q=q011`。
- `questions[]`：`id`（发布后不变）、`juan`、`order`、`title`、`quote`（经文原句）、`moreQuotes`、`parent`（大题 id）、`nodes`（只放已确认的科判节点）、`answers[]`。
- `answers[]`：`source`（`data/sources.json` 的 id，未标来源为 `unattributed`）、`label`（文档原写法）、`paras`、`highlights`：`[段, 起, 止, 颜色]`，颜色为 `yellow` / `green` / `cyan`。界面显示哪些颜色由 `site/js/qa.js` 的 `SHOW_HL` 决定。
- `answers[].figures[]`：Word 里的表格、图片，放在原位置。`at` = 它前面有几段（0 = 在第一段之前）；表格为 `table: [[格, …], …]`（纳入检索与简繁转换），图片为 `image: "media/<哈希>.png"`（docx2qa 从 Word 取出，存在 `qa/media/`，文件名是内容哈希），可带 `note`（图下说明，来自 `qa/figure-notes.json`：`{"文件名": "说明"}`，由我们手写，不属于法师原文）。只有图没有文字的解释也算有效。
- `removed`：已从 Word 里消失的旧 id → 卷数，旧链接据此回到该卷目录。
- 同目录的 `qa-ids.json`（id 匹配表）、`qa-links.json`（科判对应，`confirmed` 才生效）、`figure-notes.json`、`report.md`、`qa-links-review.md` 只在仓库里用，不发布。

## tours/<路线>.json
```json
{
  "id": "amtj-overview", "outline": "amtj",
  "title": "某法师第一讲：全经脉络", "speaker": "某法师", "status": "demo",
  "media": { "type": "audio", "src": "https://…/lecture01.mp3" },   // 可选
  "steps": [
    { "node": "a2", "caption": "正宗分是全经核心，分五大段。", "expand": 1, "hold": 6, "t": 125.5 },
    { "node": "d2", "caption": "先逐番看注释。", "reveal": ["notes:d2"] },
    { "node": "d2", "caption": "十番显见分三组，看右侧概要。", "reveal": ["group:d2:0", "group:d2:1", "group:d2:2"] }
  ]
}
```
- `expand`：除本科外再展开几层（默认 1）。`hold`：自动播放停留秒数（默认按字幕长度）。
- `t`：录音中的秒数；有 `media` 且步骤带 `t` 时，导图跟随录音换步。
- `reveal`（可选）：播到这一步时在导图上揭开注释 / 概要，之后的步骤保留（像板书一样累积）；往回跳时只保留到那一步为止的揭开。元素：`"note:<节点id>"` 该节点的注释；`"notes:<节点id>"` 该节点所有下级科的注释；`"group:<父节点id>:<序号>"` 该节点的第几个概要（从 0 起）。
- 导图上的注释与概要默认隐藏（顶栏「纲 / 注 / 全」三档；节点上的「注」「概」小标记可单独揭开），右侧面板始终显示。
- 新路线也可在网页“⋯ → 录制讲解路线”中点选生成，导出后放入 `tours/` 并在 work.json 的 `tours` 里登记。
