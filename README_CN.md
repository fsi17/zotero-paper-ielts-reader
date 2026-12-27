# Paper IELTS Reader — Zotero 文献雅思精读插件

**把看科研文献变成做一套全英文“雅思机考阅读理解 + 深度论述”——直接内嵌在 Zotero 里，接任意大模型 API 实时批改追问，一键生成结构化 A4 英文复盘 PDF 并直接挂载回当前文献条目。**

[English](README.md) | [简体中文](README_CN.md)

---

## 核心特色

- **原生 Zotero 7 / 8 / 10+ 双栏雅思机考标签页**：
  - 左侧为可自由拖拽宽度的英文精读栏（支持划词黄/绿/粉高亮自动保存、字号调节、明亮/护眼纸张/暗黑三套主题、实时计时器）；
  - 右侧为题目与论述作答区，底部带经典雅思机考题号导航栏与标记旗帜。
- **零摩擦原文定位（绝不在对照题目上浪费时间）**：
  - 每段标注 `[A]` `[B]` `[C]` `[D]`、精确 `PDF p. X` 页码坐标以及可点击跳转的 **`[Q# →]`** 按钮；
  - 每道题顶部标明目标段落/图表与 PDF 页码，点 **`Locate in Passage ↗`** 左侧立刻滚动并金色高亮对应证据句；点击 **`PDF p. X ↗`** 可直接跳转到 Zotero 内置 PDF 阅读器的对应页码。
- **跨学科通用“四维科研精读框架”**（自动适配实验、算法/计算、理论、综述论文）：
  1. **Passage 1**：研究切口、痛点空白与承重设计（Framing & Design）
  2. **Passage 2**：核心数据证据、对照控制与统计边界（Primary Evidence & Rigor）
  3. **Passage 3**：性能全貌、控制方程与参数尺度规律（Performance & Scaling）
  4. **Passage 4**：底层机理、反直觉现象解析与前沿改进路线（Mechanisms & Frontiers）
- **偏重“费曼讲透机理 + 建设性改进分析”的全英文论述题**：
  - 每篇 Passage 配 **2 道雅思客观校准题**（单选、`TRUE / FALSE / NOT GIVEN` 专测证据边界、特征配对）+ **2 道英文论述题**（1 道 **Feynman Mechanism** 讲透机理 + 1 道 **Constructive Improvement** 建设性分析可改进方向，不搞恶意挑刺）；
  - 点击 **✦ Analyze My Answer with AI (API)**，模型从 **Accuracy / Mechanistic Depth / Constructive Insight** 三个维度进行全英文打分点评，自动把你的个人观点润色为地道学术表达（**Academic English Upgrade**），并支持题下无限**多轮英文追问**。
- **免本地服务、零 CORS、极速并发出题**：
  - 直接通过 Zotero 特权 `Zotero.HTTP.request` 与 `Zotero.PDFWorker` 运行，无需额外启动外部服务器；
  - 内置 **阿里云百炼（`qwen3.7-plus` / `qwen3.8-flash` / `qwen4-max`）**、**DeepSeek**、**OpenAI**、**Google Gemini**、**Anthropic Claude**、**SiliconFlow**、**OpenRouter**、**Ollama** 一键预设；
  - 内置 **Fast Mode**（自动为百炼 Qwen 等默认思考模型传 `enable_thinking: false` 提速 5 倍）、**自动裁剪文末 References 参考文献**、以及 **Passages 1–2 与 3–4 双路并发生成**，大幅压缩等待时间。
- **一键生成 A4 英文复盘 PDF 并直接挂载到 Zotero 条目下**：
  - 做完后点 **✦ Synthesis** 生成首页执行摘要与综合改进路线图，再点 **⬇ Attach PDF to Zotero**；
  - 调用本机 Edge/Chrome 无头生成干净的 A4 学术复盘 PDF，并通过 Zotero 官方安全接口 `Zotero.Attachments.importFromFile` **直接作为 PDF 子附件挂载在当前文献条目下**（绝不直接写 `zotero.sqlite`）；也支持一键同步保存 **Zotero 子笔记** 以及导入外部精工制作的 `exam_data.json`。

---

## 两步安装

1. 前往 [**Releases 页面**](https://github.com/fsi17/zotero-paper-ielts-reader/releases) 下载最新的 `paper-ielts-reader-*.xpi`。
2. 打开 Zotero → **工具 → 插件（Tools → Plugins）** → 点击右上角齿轮 `⚙` → **从文件安装插件…** → 选中 `.xpi` 文件即可。

---

## 快速上手

1. **配置 API**：点击 **编辑 → 设置 → Paper IELTS Reader**（或任意试卷标签页右上角 **API Settings**），推荐点击快捷预设（如 **阿里云百炼 `qwen3.7-plus` / `qwen3.8-flash` / `qwen4-max`**），填入 API Key，保持勾选 **Fast Mode**，点 **Test Connection** 测通后点 **Save Configuration**。
   - *安全说明*：API Key 仅保存在本机 Zotero 本地偏好设置中，不会同步到云端。
2. **开始精读**：
   - 在文库中**右键任意论文** → 点击 **「打开文献雅思精读 (Paper IELTS)」**（或右侧条目栏侧边栏点击插件图标）；
   - 点击 **✦ Generate 4-Passage Exam from Zotero PDF (AI)** 自动从当前 PDF 出题，或点 **📂 Import Pre-built exam_data.json…** 导入外部出好的精读卷。
3. **导出归档**：完成作答与 AI 批改后，点 **✦ Synthesis** → **⬇ Attach PDF to Zotero**，A4 复盘报告 PDF 会自动挂载到这篇论文下方。

---

## 附赠：通用 AI Coding Agent Skill（`agent-skill/`）

仓库内同步附带了一套零依赖通用技能目录 [`agent-skill/`](agent-skill/)（可直接放入 Antigravity / Codex / Claude Code 的 `skills/` 目录），用于在对话中为任意 PDF 论文精工生成带自定义 SVG 示意图的 `exam_data.json`，也可通过零依赖 `node agent-skill/scripts/server.mjs` 在独立浏览器中运行或导入 Zotero 插件。

---

## 从源码打包 `.xpi`

本项目零第三方构建依赖（无需 `npm install`）：

```powershell
# Windows PowerShell
powershell -ExecutionPolicy Bypass -File .\build-xpi.ps1
```

```bash
# macOS / Linux
chmod +x ./build-xpi.sh && ./build-xpi.sh
```

## 开源协议

[MIT License](LICENSE) © 2026 fsi17
