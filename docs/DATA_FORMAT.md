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

## tours/<路线>.json
```json
{
  "id": "amtj-overview", "outline": "amtj",
  "title": "某法师第一讲：全经脉络", "speaker": "某法师", "status": "demo",
  "media": { "type": "audio", "src": "https://…/lecture01.mp3" },   // 可选
  "steps": [
    { "node": "a2", "caption": "正宗分是全经核心，分五大段。", "expand": 1, "hold": 6, "t": 125.5 },
    { "node": "d2", "caption": "十番显见分三组，看右侧概要。", "showGroups": true, "showNotes": true }
  ]
}
```
- `expand`：除本科外再展开几层（默认 1）。`hold`：自动播放停留秒数（默认按字幕长度）。
- `t`：录音中的秒数；有 `media` 且步骤带 `t` 时，导图跟随录音换步。
- `showNotes`（可选，true/false）：播到这一步时在导图上展开该节点的注释；`showGroups`（可选）：展开该节点的全部概要括号。离开这一步时恢复原状。导图上的注释与概要默认隐藏（点「注」图标 / 概要记号显示），右侧面板始终显示。
- 新路线也可在网页“⋯ → 录制讲解路线”中点选生成，导出后放入 `tours/` 并在 work.json 的 `tours` 里登记。
