# HANDOFF — 交接给 Claude Code

> 先读本文件，再读 `CLAUDE.md`（项目约定）、`docs/ARCHITECTURE.md`（整体架构）、`docs/DATA_FORMAT.md`（数据格式）。

## 1. 项目是什么

**科判驱动的佛经学习平台**（Structure-driven Buddhist Scripture Learning Platform）。

- 普通电子佛典以经文为中心，AI 问答以问题为中心，背诵软件以记忆片段为中心；本平台**以科判为学习导航，以经文为根本，以祖师注疏为参考，以个人修学为目的**。
- 通用化的是底层数据结构和工具，不是某一套科判：任何经、论、祖师著作、讲义都能放进来；**同一部经可以挂多套科判**。
- 使用者：发起人（repo 主人）和同学们。网站用 GitHub Pages 托管，分享公开链接。
- 长期路线：Level 1 精确检索 → Level 2 结构化检索 → Level 3 语义检索 → Level 4 跨经典关联 → Level 5 基于审核资料库的 RAG 问答（逐条标出处）。见 `docs/ARCHITECTURE.md` §4。

**当前阶段：Level 1.1 —— 交互式科判思维导图。** 原型已完成并可运行。

## 2. 现状（已完成）

| 模块 | 文件 | 说明 |
|---|---|---|
| 数据载入 | `site/js/data.js` | 读 `data/` 静态 JSON；单文件版从 `window.__KEPAN_DATA__` 读 |
| 科判模型 | `site/js/model.js` | 路径、`rank`（按 A/B/C 字母定层级）、经文段落汇总、段落→最深科判归属 |
| 导图渲染 | `site/js/mindmap.js` | D3 + SVG；横向 / 放射两种布局；展开收起动画；XMind 括号式连线与概要括号；讲解聚焦变暗；镜头 fit/ensureVisible；导出 SVG/PNG |
| 右侧面板 | `site/js/panel.js` | 科判详情（路径、按语、概要、本科经文、下分各科）；全经阅读（科判标签嵌入经文，点经文定位导图） |
| 检索 | `site/js/search.js` | Level 1 精确字串检索，结果分「科判 / 经文 / 问答」三组；问答可按来源筛选，点了直接到命中的那一家 |
| 问答页 | `site/js/qa.js` | 卷 → 问题 → 内容；阅读 / 并排对照 / 先思后看。来源名称统一用 `data/sources.json`，文档原写法在卡头悬停提示里。入口：首页、导图顶栏（`work.json` 有 `qa` 才显示） |
| 讲解路线 | `site/js/tour.js` | 播放（自动换步、字幕、朗读、可同步录音时间轴）；录制（点节点 + 写字幕 → 导出 JSON） |
| 书架封面 | `site/js/cover.js` | 封面（竖排经名 + 經印）⇄ 科判缩略图的液态切换：Canvas 2D 画两面，原生 WebGL 噪声位移混合；无 WebGL / 减少动态效果时淡入淡出；触屏首次滚入自动演示一次 |
| 路由与状态 | `site/js/main.js` | `#/` 书架；`#/<work>/<outline>?n=&tour=&step=` |
| 样式 | `site/css/app.css` | 导图页：亮 / 暗两主题（XMind 配色，CSS 变量）；首页：楞严咒卡片配色（纸色 / 墨色 / 印泥红，只用于 `#home`）；手机布局（≤760px 顶栏两行，视图与各开关收进 ⋯ 底部面板，详情面板为底部抽屉，两者互斥） |
| 图标 | `site/assets/brand/` `site/manifest.webmanifest` | 科判印 logo、favicon、apple-touch-icon、manifest 图标；单文件版把 SVG 内嵌为 data URI |
| 工具 | `tools/xmind2json.py` `tools/validate.py` `tools/build.py` | XMind 导入；数据校验；组装 `_site/` 与单文件离线版 |
| CI | `.github/workflows/pages.yml` | push 到 main：校验 → 组装 → 发布 Pages |

### 数据
- `data/works/amitabha/`：AMTJ 原图科判（47 节点，来自发起人的 HTML，原件在 `sources/`）；鸠摩罗什译本经文 33 段，**已逐段挂接到科判叶节点**；一套「信·愿·行」演示科判（`status: demo`，非祖师科判，只为演示多科判切换）；一条示例讲解路线。
- `data/works/shurangama/`：五周科判（140 节点，由发起人的 XMind 导入，含按语与概要括号，原件在 `sources/`）；一条示例讲解路线；**经文尚未录入**；问答 28 题（`qa/`，由法师的 Word 转出，科判对应待确认）。

## 3. 必须遵守（重要）
1. **节点 id、段落 id 发布后不可修改。** 讲解路线、分享链接依赖它们。改序号改 `label`。
2. **经文不可凭记忆补写或“修正”。** 以 CBETA 为准；未经人工校对的标 `status: "draft"`。
3. **祖师科判、法师讲解归原作者所有**，写清 `author` / `source`；示例数据标 `status: "demo"`，界面会显示“演示”。
4. **国内可访问**：不用 CDN、不用 Google Fonts。依赖下载到 `site/vendor/` 本地托管。
5. 前端零构建（原生 ES 模块）。引入框架或构建步骤前先和发起人讨论。
6. 导图颜色写在 SVG 属性上，导出图片才保真。
7. 改完数据必跑 `python3 tools/validate.py`；改完前端用 Playwright 截图检查（桌面 1440 宽 + 手机 390 宽），控制台无报错。

## 4. 待办（按优先级）

### A. 数据（需要发起人确认的，先问再改）
- [ ] **阿弥陀经经文逐字校对**：对照 CBETA T12n0366。建议**改以繁体原文为底本**（CBETA 原文为繁体），简体由程序转换（见下方 4.C 繁简）。
- [ ] **阿弥陀经 33 段与科判的对应关系**请发起人对照 AMTJ.pdf 确认。
- [ ] 原 HTML 中 D 级“现向称赞”已统一为“现相称赞”，请发起人确认。
- [ ] 楞严科判 A2/B1 标题为“妙三摩”，是否应为“妙三摩地／三摩提”？**只问不改**。
- [ ] 两套科判的 `author`（编者/讲者）字段待填。
- [ ] 两条讲解路线的字幕是占位示例，待换成法师的实际讲解。
- [ ] 楞严经经文录入、分段，并挂接到五周科判（下一个大工作）。可写一个分段辅助脚本：按句读切分 → 输出待人工调整的段落表。

### B. 已知问题 / 小改进
- [ ] 深链接 `?n=` 打开时只显示节点，不自动展开它（有概要括号的节点看不到括号）。考虑打开时展开一层。
- [ ] 放射视图节点多时仍有局部重叠（`layoutRadial` 的半径/间距估算较粗）。
- [ ] 在 Claude 预览环境中下载（导出图片、导出录制 JSON）无效，GitHub Pages 上正常——不用修。
- [x] 检索繁简互通（查询词与被检索文字统一转简体再比对）。
- [ ] 讲解路线的录音同步（`media` + `t`）已实现但未用真实录音测试过。
- [ ] 无障碍：节点目前只能鼠标/键盘（方向键）浏览，屏幕阅读器支持较弱，可在大纲视图补 ARIA tree 语义。

### C. UI 改版 —— 已采用 XMind 配色（已完成）
- 放弃视觉实验（绀纸金泥 / 宣纸墨书、解体、聚散、像素溶解），不引入动画特效。
- 导图配色采用发起人 XMind「Energy」主题（参照物在 `docs/reference/`）：白底，分支红 / 黄 / 蓝循环，节点无框，序号粗体分支色，括号式圆角连线，概要为圆弧括号 + 实心标签，长标题只换行、不加底色（浅灰底只给注释块），换行遵守标点避头尾。亮 / 暗两套 token 见 `mindmap.js` 的 `THEMES` 与 `app.css` 的 CSS 变量。
- 横向布局改为 XMind 式子树堆叠（父节点居中于子节点），不再用 `d3.tree`。
- 顶栏两个开关：亮 / 暗（默认跟随系统）、简 / 繁，都存 localStorage。
- 简繁：`site/js/zh.js` + `site/vendor/opencc-full.js`（opencc-js 1.4，繁体用 `tw` 字形，与 CBETA 一致）。只转换显示，数据不改。佛经词组保护表 `data/zh-overrides.json`。已是目标字形的文字不再转换（避免繁体原文被二次转换成「五週」「雲何」「瞭然」）。检索两边统一转简体后比对。
- 注释与概要是可揭开的层：顶栏「纲 / 注 / 全」三档；空格逐层揭开、退格退回；讲解路线的 `reveal` 字段（见 DATA_FORMAT.md）。
- 窗口大小或横竖屏变化：用户没拖动 / 缩放过就重新适应屏幕，否则只保证选中节点在视野内。
- 导图排版（mindmap.js layoutH 分派）：logic 逻辑图（layoutCenter + 直角括号，默认）、brace 括号图（同布局 + 「{」）、org 组织结构图（layoutOrg：一级横排，其下 stackDown 竖排缩进）、tree 树形图（stackDown）。kepan.arrange / ?layout=，旧值 top→tree、center→logic。点击展开 / 收起用 mm.follow：被点节点位移补偿，超出时最小平移，保证它和父节点在画面内。⋯ 菜单「专注展开」（kepan.focusExpand）收起同级，讲解不受影响。
- 样式面板（顶栏「样式」，手机在 ⋯ 面板）：四种排版缩略图 + 配色色盘。PALETTES 在 mindmap.js，默认缤纷（旧 classic→rainbow）；序号和按钮数字用 inkOf 加深到对比度 4.5，暗色下 colorOf 也调亮。kepan.palette / ?palette= 规则同 layout。所有括号直角（sq 去掉圆角段，括号图除外）。
- 待办：保护表随经文录入持续补充；繁体「裡/裏」等异体字形如需与 CBETA 逐字一致，在保护表里加。

## 5. 常用命令
```bash
python3 tools/validate.py                 # 数据校验
python3 tools/build.py --serve            # 本地预览 http://localhost:8000
python3 tools/build.py --standalone       # 另生成 _site/kepan-standalone.html（需 node）
python3 tools/xmind2json.py in.xmind data/works/<经>/outlines/<id>.json --id <id> --work <经> --title "…" --author "…"
```

## 5.1 「同步楞严经 XMind」流程
发起人说「同步楞严经 XMind」时，按顺序做完，每步有问题就停下来问：
1. **读取**：Xmind MCP `xmind_read_mindmap`，文件「楞嚴經五周・科判導圖」（fileId `riN0Tx5E`），看最新内容、核对发起人说的修改。
2. **导出**：MCP 没有下载功能 → 请发起人在 Xmind 下载 .xmind，放进 `data/works/shurangama/sources/`。**文件名带日期**：当前版本为 `楞嚴經五周_科判導圖_<YYYY-MM-DD>.xmind`，`sources/` 下只留这一份；旧版移到 `sources/archive/`，文件名保留它自己的日期。wuzhou.json 的 `source.file` 写当前文件名。
3. **导入到临时文件**（不直接覆盖）：`python3 tools/xmind2json.py <xmind> <临时>.json --id wuzhou --work shurangama --title … --author …`（参数照 wuzhou.json 现有值）。
4. **比对**新旧 JSON 并报告：原有节点 id 是否全部保留（有消失的列出，**停止，不写入**）；新增节点数；每个父节点 groups 的新增 / 删除 / 编号变动；label 缺失或重复的节点（查笔误）。
5. **检查讲解路线**：`tours/` 下所有引用 wuzhou 的路线，每步的 `node` 和 `reveal`（特别是 `group:` 编号）是否仍指向原来的科和概要；概要编号变了就改成指向原来那一个，并报告改了哪里。
6. **写入** wuzhou.json，跑 `python3 tools/validate.py`。
7. **截图**：「注」档，四种排版（逻辑 / 括号 / 组织结构 / 树形）下检查七處徵心、七趣、五十陰魔三处：长注释折叠、长标题换行、不重叠；另看 390px 手机宽。
8. **提交并推送**：提交说明列出这次从 XMind 同步的主要内容变化。

## 5.2 更新问答
**法师的 Word 原件不进仓库**（仓库是公开的，`.gitignore` 已排除 `data/works/*/sources/qa/`）。新克隆的仓库里没有这个文件，网站和校验都不需要它，只有重新转换时才要。

**从哪里取**：法师的《楞嚴經問答》在 OneDrive 上共享，由发起人在浏览器里手动下载最新副本；链接向发起人要，不写进仓库。发起人另存有备份。程序匿名下载会被 OneDrive 拒绝，不要绕过。

步骤（每步有问题就停下来问）：
1. **放文件**：把副本放到 `data/works/shurangama/sources/qa/楞嚴經問答.docx`（文件夹没有就新建），覆盖旧的。不改 Word 内容。
2. **转换**：`pip install python-docx opencc-python-reimplemented`，再跑 `python3 tools/docx2qa.py`。题目 id 靠 `qa/qa-ids.json` 保持不变，这个文件必须留在仓库里，不要删、不要手改。
3. **看报告**：`qa/report.md` 列出待核对处，交发起人转告法师；不替法师改字。
4. **科判对应**：`python3 tools/qa_link.py`，建议在 `qa/qa-links-review.md`。发起人确认后，才把 `qa/qa-links.json` 里那一条的 `status` 改成 `confirmed`，再重跑一次。
5. **校验**：`python3 tools/validate.py`，看 `git diff` 里 `qa.json` 的变化是否合理，再截图检查问答页。
6. **提交**：提交前用 `git status` 确认没有 docx。

待办：
- [ ] 改用 OneDrive 共享文件夹同步到本地（法师建文件夹），届时比较文件哈希，有变化才转换、校验、提交。
- [ ] `report.md` 的待核对项、`sources.json` 的正式名称、科判对应，等发起人回复。
- [ ] 科判对应确认后：导图「问」标记、面板「本科问答」。
- [ ] **问答里的「小科判」图解**（等法师给出完整内容再做）。现状：卷一 q004 C3 的图解（「如來以不成見內為破」）是 Word 里的截图，下缘被截断，暂以图片显示，下方注「图解下半部待补」（`qa/figure-notes.json`）；来源 Word 没写，显示为「出处待补」，可能是《楞嚴經新表解》，待发起人确认。以后的方案：
  - **渲染**：用我们的导图引擎（mindmap.js）画，组织结构图排版（根在上、子节点横排向下，像截图那样），嵌在卡片里原图的位置；点击放大到全屏，可缩放平移。文字纳入检索和简繁转换，导出 PNG 保真（颜色仍写在 SVG 属性上）。
  - **数据**：沿用科判格式（`id` / `title` / `children` / `note`，颜色字段同 outlines），存成 `works/<经>/qa/diagrams/<id>.json`；`answers[].figures[]` 加一种 `{at, diagram: "<id>"}`。节点 id 同样发布后不变。
  - **导入**：法师直接在 XMind 里画图解，一张图一个 .xmind（或一个文件里一张画布一个图解），放 `sources/qa/diagrams/`；复用 `xmind2json.py` 的解析，转成上面的格式。XMind 的「组织结构图」结构可直接对应排版方向。Word 里的截图换成图解后，从 figures 里去掉 image 那一项。
  - 需先在 mindmap.js 加 org（自上而下）布局，并让引擎支持在卡片里嵌一个小实例（目前假定全屏一个）。

## 6. 发布
GitHub repo → Settings → Pages → Source 选 **GitHub Actions**。之后 push 到 `main` 自动发布到 `https://<用户名>.github.io/<仓库名>/`。

## 7. 工作方式
- 一次只做一件事，做完让发起人在浏览器里看过再继续。
- 涉及经文内容、科判归属、法师讲解的判断，一律先问发起人。
- 界面文字用简体中文；与发起人沟通用中文。
