# Paper IELTS Reader for Zotero

**Turn reading any scientific paper into an interactive, all-English IELTS Computer-Delivered reading comprehension & critical-synthesis exam—right inside Zotero.**

[English](README.md) | [简体中文](README_CN.md)

[![Zotero 7–10+](https://img.shields.io/badge/Zotero-7.0%20--%2012.*-cc2936)](https://www.zotero.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-16a34a)](#build-from-source)

---

## Why Paper IELTS Reader?

Passive PDF skimming creates the illusion of understanding. **Paper IELTS Reader** transforms any paper in your Zotero library (across any discipline: experimental, computational/algorithmic, theoretical, or review) into a structured **4-Passage, 16-Question Academic English Reading Exam** inside a native Zotero tab:

- **Original PDF Directly on the Left (No Re-Typesetting!)**: Resizable dual-pane IELTS Computer-Delivered workspace embedding Zotero's built-in PDF.js viewer directly on the left—preserving every original figure, table, micrograph, equation, and page layout verbatim—paired with questions on the right and the classic bottom IELTS navigator bar.
- **Zero-Friction Click-to-Jump & Auto-Highlight on the Real PDF**: Every question carries its exact PDF page and section badge (`📍 p. 4 · Results (Fig. 3)`). Clicking **`Locate in PDF (p. 4) ↗`** (or any bottom question pill) instantly flips the left PDF to that exact page and highlights the verbatim anchor phrase right on the PDF—plus a toggleable **Excerpt View** when importing curated `exam_data.json` packs.
- **Universal 4-Passage Epistemic Framework** (discipline-agnostic):
  1. **Passage 1**: Framing, Research Gap & Load-Bearing Design
  2. **Passage 2**: Primary Quantitative Evidence, Controls & Statistical Boundaries
  3. **Passage 3**: Core Performance Landscape, Equations & Scaling
  4. **Passage 4**: Underlying Mechanisms, Paradoxes & Constructive Frontiers
- **100% Essay-Driven, Constructive Pedagogy (4 Passages × 3 Deep Essays = 12 Essays)**:
  - **Feynman Mechanism**: Explain the core logic, equation, or experimental mechanism in your own words.
  - **Evidence Boundary**: Articulate precisely how far the data actually reach—distinguishing proved claims from statistical caveats or untested assumptions.
  - **Constructive Improvement**: Analyze simplifying assumptions or physical/methodological trade-offs and propose actionable next-generation improvements (constructive engineering mindset, not hostile nitpicking).
- **Live Multi-Provider LLM API Grading & Multi-Turn Follow-up (Zero CORS)**:
  - Runs natively inside Zotero via `Zotero.HTTP.request`—no external backend server required.
  - Supports **Alibaba DashScope (Qwen3.7-Plus / Qwen3.8-Flash / Qwen4-Max)**, **DeepSeek**, **OpenAI**, **Google Gemini**, **Anthropic Claude**, **SiliconFlow**, **OpenRouter**, **Ollama**, and any OpenAI-compatible endpoint.
  - Built-in **Fast Mode** (`enable_thinking: false` for thinking-by-default models), **PDF-first lightweight generation** (no re-typesetting overhead, ~65% fewer output tokens!), **parallel 2-half exam generation**, and **automatic References trimming** for ~10–20 s exam generation.
  - Grades essays strictly against the **exact original PDF pages** around each question in crisp **Academic English** across **Accuracy / Mechanistic Depth / Constructive Insight (0–10)**, provides an **Academic English Upgrade** polishing your own argument, and supports unlimited **multi-turn follow-up discussion** under every question.
- **One-Click Native Zotero A4 PDF Report Attachment**:
  - Generates a publication-grade **A4 Academic English Reading & Improvement Report PDF** (Executive Summary, Mastery Scorecard, Consolidated Improvement Roadmap, objective calibration table, your essays, AI feedback, and follow-up highlights) via local headless Edge/Chrome and **automatically attaches it as a child PDF under the Zotero item** using Zotero's official `Zotero.Attachments.importFromFile` API (never touches `zotero.sqlite` directly).
  - Also supports one-click **Save Zotero Child Note** and importing externally crafted `exam_data.json` packages.

---

## Installation (Zotero 7 / 8 / 10+)

1. Download the latest `paper-ielts-reader-*.xpi` from [**GitHub Releases**](https://github.com/fsi17/zotero-paper-ielts-reader/releases).
2. In Zotero, open **Tools → Plugins** (`工具 → 插件`).
3. Click the gear icon (`⚙`) → **Install Plugin From File…** (`从文件安装插件…`) and select the `.xpi` file.

---

## Quick Start

1. **Configure Your LLM API**:
   - Open **Edit → Settings → Paper IELTS Reader**, or click **API Settings** in the top-right bar of any exam tab.
   - Choose a preset (e.g., **Alibaba DashScope `qwen3.7-plus` / `qwen3.8-flash` / `qwen4-max`**, **OpenAI**, **DeepSeek**, **Google Gemini**, **Anthropic Claude**, **Ollama**), paste your API key, and click **Test Connection** → **Save Configuration**.
   - Keep **Fast Mode** checked on Qwen / DashScope models to disable hidden chain-of-thought latency during JSON generation and grading.
   - API keys are stored locally in your Zotero profile preferences only and are never synced or uploaded anywhere except your chosen API endpoint.
2. **Launch an Exam on Any Paper**:
   - **Right-click any paper** in your Zotero library → **Open Paper IELTS Reading Exam** (or **Paper IELTS Reader · More → Generate / Import JSON**), **OR**
   - Click the **Paper IELTS Reader** icon in Zotero's right-hand **Item Pane** (works in both Library view and PDF Reader view).
3. **Read, Write & Discuss**:
   - Click **✦ Generate 4-Passage Exam from Zotero PDF (AI)** (or import a custom `exam_data.json`).
   - Answer objective checks, write essays, click **✦ Analyze My Answer with AI (API)**, and continue with multi-turn follow-up questions.
4. **Archive Directly to Zotero**:
   - Click **✦ Synthesis** to generate the Page-1 Executive Brief and Consolidated Improvement Roadmap.
   - Click **⬇ Attach PDF to Zotero** to generate and attach the A4 Reading Report PDF straight under the Zotero item.

---

## Bonus: Standalone AI Coding Agent Skill (`agent-skill/`)

This repository also includes a zero-dependency standalone skill under [`agent-skill/`](agent-skill/) (compatible with Antigravity / Codex / Claude Code skill directories) featuring:
- [`agent-skill/SKILL.md`](agent-skill/SKILL.md) and universal reading rubric ([`reading-framework.md`](agent-skill/references/reading-framework.md))
- [`agent-skill/scripts/server.mjs`](agent-skill/scripts/server.mjs): a zero-dependency Node.js (`>= 18`) local exam server + LLM proxy + headless PDF exporter for generating custom figure-rich `exam_data.json` packs and importing them into Zotero.

---

## Build From Source

No `npm install` or bundler required—pure Web Standards, vanilla JS, and native Zotero 7–10 APIs.

**Windows (PowerShell):**
```powershell
powershell -ExecutionPolicy Bypass -File .\build-xpi.ps1
```

**macOS / Linux:**
```bash
chmod +x ./build-xpi.sh
./build-xpi.sh
```

The packaged `.xpi` is created in `dist/paper-ielts-reader-<version>.xpi`.

---

## Repository Layout

```text
zotero-paper-ielts-reader/
├── manifest.json              # Zotero 7–12 Manifest v2
├── bootstrap.js               # Zotero plugin lifecycle & chrome:// registration
├── prefs.js                   # Default local preferences
├── update.json                # Zotero auto-update manifest
├── build-xpi.ps1 / .sh        # Cross-platform zero-dependency XPI packagers
├── content/
│   ├── paper-ielts-reader.js  # Core Zotero controller (PDFWorker, HTTP, Tabs, Attachments)
│   ├── exam.html              # IELTS Computer-Delivered dual-pane exam UI
│   ├── report_template.html   # Publication-grade A4 Academic English PDF template
│   ├── preferences.xhtml      # Native Zotero Settings panel
│   └── icons/                 # Adaptive context-fill SVG icons
├── locale/                    # Fluent localizations (en-US, zh-CN)
└── agent-skill/               # Optional standalone AI agent skill & Node.js server
```

## License

[MIT](LICENSE) © 2026 fsi17
