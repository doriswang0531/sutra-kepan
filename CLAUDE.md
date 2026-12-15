# CLAUDE.md — 给 Claude Code 的项目说明

科判驱动的佛经学习平台。当前阶段：Level 1.1 交互式科判导图。整体设计见 docs/ARCHITECTURE.md，数据格式见 docs/DATA_FORMAT.md。

## 常用命令
- 校验数据：`python3 tools/validate.py`（每次改 data/ 后必须跑，CI 也会跑）
- 本地预览：`python3 tools/build.py --serve` → http://localhost:8000
- 单文件离线版：`python3 tools/build.py --standalone`（需要 node）
- 导入 XMind：`python3 tools/xmind2json.py <in.xmind> <out.json> --id … --work … --title … --author …`

## 约定
- 前端零构建：原生 ES 模块 + `site/vendor/d3.v7.min.js`（本地 vendored，不要改用 CDN：国内访问 CDN 不稳定）。不引入框架，除非先讨论。
- 不使用 Google Fonts 等外部资源，同样是为了国内可访问。
- 界面文字用简体中文；经文、科判保持原始繁/简，不要擅自转换。
- 导图颜色写在 SVG 属性上（不是 CSS class），这样导出 PNG/SVG 才保真。
- **节点 id、段落 id 发布后不能改**（讲解路线和链接依赖它们）。改序号改 `label`，不改 `id`。
- 经文内容不要凭记忆补写或“修正”；需要修改时注明出处（CBETA 编号），状态标为 `draft` 直到人工校对。
- 祖师科判、法师讲解属于原作者：数据里写清 `author` / `source`；示例数据必须标 `status: "demo"`。
- 新功能尽量放进对应模块：渲染→mindmap.js，面板→panel.js，检索→search.js，路线→tour.js，数据载入→data.js。

## 验证改动
用 Playwright（`pip install playwright && playwright install chromium`）打开预览页截图，检查控制台无报错，并在 390px 宽度下检查手机布局。
