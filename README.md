# 科判导图 · 科判驱动的佛经学习平台

以科判为学习导航，以经文为根本，以祖师注疏为参考，以个人修学为目的。

当前收录：
- 《佛说阿弥陀经》：AMTJ 原图科判，全经经文已逐段挂接（经文待对照 CBETA 校对）；另附一套“信·愿·行”演示科判，用来展示同一部经挂多套科判
- 《楞严经》五周科判（由 XMind 导入，含按语与概要括号）

## 功能（Level 1.1）
- 交互式导图：点击展开/收起，按 A/B/C… 级一键展开，横向 / 放射 / 大纲三种视图
- XMind 概要括号（如“十番显见”分破想、行、识三蕴）
- 右侧面板：科判路径、按语、本科经文、下分各科
- 全经阅读：科判标签嵌入经文中，点击经文可定位导图
- 精确检索：科判、按语、经文
- **讲解路线**：按法师讲解顺序逐步聚焦、展开、配字幕；可朗读，可与讲经录音同步
- **录制讲解路线**：在网页上依次点击节点并写字幕，导出 JSON，不需要写代码
- 亮 / 暗两种主题（XMind 配色）、简 / 繁切换，全屏投影，导出 PNG / SVG，深链接（可分享某一科或某一步讲解）
- 手机可用；也可生成单文件离线版直接发给同学

## 发布到 GitHub Pages
1. 把本仓库推到 GitHub（默认分支 `main`）。
2. 仓库 Settings → Pages → Build and deployment → Source 选 **GitHub Actions**。
3. 之后每次推送，Actions 会校验数据并发布。网址为 `https://<用户名>.github.io/<仓库名>/`。
   - 分享某一科：`…/#/amitabha/amtj?n=a2b3c2`
   - 分享某条讲解：`…/#/amitabha/amtj?tour=amtj-overview`
   - 单文件离线版：`…/kepan-standalone.html`

## 本地预览
```bash
python3 tools/build.py --serve     # http://localhost:8000
```
（不要直接双击 site/index.html：浏览器禁止本地文件读取 JSON。）

## 参与方式
- 新增 / 修改科判：在 XMind 中编辑，用 `tools/xmind2json.py` 导入；或直接编辑 JSON。格式见 [docs/DATA_FORMAT.md](docs/DATA_FORMAT.md)。
- 新增讲解路线：网页 ⋯ → 录制讲解路线 → 导出 JSON → 放入 `data/works/<经>/tours/` 并在 `work.json` 登记。
- 提交前运行 `python3 tools/validate.py`。

整体架构与后续路线图（注疏对照、结构化检索、语义检索、跨经关联、RAG 问答）见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 资料来源与授权
- 经文据《大正藏》通行本录入，以 CBETA 为准（CC BY-NC-SA）。
- 科判归原编者 / 讲者所有，见各科判文件的 `author` 与 `source` 字段。标“演示”的数据不是任何祖师或法师的科判，请勿引用。
