---
name: paper-ielts-reader
description: >-
  Transform any scientific paper (PDF, text, or manuscript across any discipline) into an interactive,
  all-English IELTS Computer-Delivered dual-pane reading comprehension and critical-synthesis exam
  with exact paragraph/page/figure locators, live LLM API grading and multi-turn follow-up discussion,
  and one-click A4 Academic English PDF report export ready to drag into Zotero.
  Use when the user asks to read a paper like an exam/reading comprehension (把文献当阅读理解做,
  文献阅读agent, 论文出题精读, IELTS reading exam for a paper, active paper reading test).
---

# Paper IELTS Reader — Universal Active Literature Reading Agent

Turn passive paper skimming into an **all-English, IELTS Computer-Delivered dual-pane reading comprehension & critical-synthesis experience**. Completing one exam guarantees the reader has absorbed every load-bearing element of the paper, articulated core mechanisms in their own words, and analyzed constructive avenues for improvement—ending with a clean A4 Academic English **Reading & Improvement Report PDF** ready to attach in Zotero.

---

## Core Design Principles

1. **Cross-Domain & Paper-Type Adaptive**: Never hardcode a single discipline. Classify the paper first (`experimental`, `computational/algorithmic`, `theoretical/mathematical`, or `review/survey`) and adapt the universal 4-Passage Reading Architecture (see [reading-framework.md](./references/reading-framework.md)).
2. **Zero-Friction Source Anchoring**: Eliminate wasted time hunting across pages.
   - Every left-pane paragraph is labeled `[A]`, `[B]`, `[C]`, ... with exact PDF coordinates (e.g., `PDF p. 3 · Results · Para 2`) AND inline clickable `[Q#]` badges showing which questions map to that paragraph.
   - Every right-pane question carries an explicit locator banner (`Q5 · TRUE / FALSE / NOT GIVEN · Target: Para [A] & Table 1 · PDF pp. 3–4`) with a one-click **`Locate ↗`** button that scrolls and flashes the exact evidence span in the left pane.
3. **100% Academic English Environment**:
   - Left passages, embedded figures/tables, question stems, objective options, objective explanations, live API grading feedback, multi-turn follow-up coaching, and the exported Zotero PDF report are **all in crisp Academic English** (helping the reader simultaneously train academic English reading, argumentation, and writing).
   - If the user occasionally enters mixed Chinese/English rough thoughts in an essay box, the grading API understands the substantive ideas, evaluates them accurately, responds in Academic English, and offers a polished Academic English reformulation of the user's own idea.
4. **Essay-Forward, Constructive Pedagogy** (Not Hostile Nitpicking):
   - Balance per Passage: **2 IELTS Objective Anchors** (MCQ, TRUE/FALSE/NOT GIVEN for evidence boundaries, or Matching) + **2 Deep Essay Prompts** (1 **Feynman Mechanism/Logic Reconstruction** + 1 **Constructive Improvement & Next-Step Analysis**).
   - Total default exam: **4 Passages × 4 Questions = 16 Questions** (8 objective + 8 essays).
   - Never ask trivial memory trivia or hostile nitpicking questions. Frame limitations as **constructive engineering/scientific levers for improvement**.
5. **Strict Grounding & Evidence Boundaries**:
   - Every numerical figure, equation, statistical caveat, and citation in passages and rubrics must be verbatim-faithful to the supplied source paper. Never fabricate unstated metrics or claim "significant" when the authors note non-significance.
6. **Live API Grading + Safe Zotero PDF Export**:
   - Serve via the bundled zero-dependency Node.js server (`scripts/server.mjs`, Node >= 18) so arbitrary LLM APIs (OpenAI-compatible, DeepSeek, Gemini, Anthropic, Ollama, custom relays) run cleanly without browser CORS blocks.
   - Export a clean, structured 4–6 page **A4 Academic English Reading & Improvement Report PDF** via local Edge/Chrome headless printing (`--print-to-pdf`), auto-revealed in Explorer (`explorer /select`) for zero-risk drag-and-drop into Zotero (never writing to `zotero.sqlite`).

---

## Workflow (Step-by-Step)

### Step 1: Read the Entire Source Paper Thoroughly
Read all sections (Abstract, Introduction, Results, Figures, Tables, Discussion, Limitations, Methods, and Supplementary info if provided). Extract:
- Bibliographic metadata (`title`, `authors`, `firstAuthor`, `year`, `journal`, `doi`, `shortTopic`, `paperType`).
- Exact PDF page numbers, section headings, figure/table numbers, key equations, statistical caveats, and counter-intuitive results.
- If a local `.pdf` file path is available on disk, optionally note its path in `meta.sourcePdfPath`; if the paper was pasted/attached in chat, reconstruct key tables, equation cards, and clean inline SVG schematics faithfully from the paper's verified data so the reader never has to leave the dual-pane UI.

### Step 2: Design the 4-Passage Universal Exam (`exam_data.json`)
Consult [reading-framework.md](./references/reading-framework.md) and conform strictly to [exam-schema.json](./references/exam-schema.json).
- **Passage 1 — Framing, Research Gap & Core Bet**: Why existing work falls short, central hypothesis/bet, and experimental/methodological architecture.
- **Passage 2 — Load-Bearing Methods, Controls & Primary Evidence**: Experimental/computational controls, primary data tables/figures, statistical rigor, and baseline comparisons.
- **Passage 3 — Core Performance, Quantitative Scaling & Dynamics**: Main performance landscapes, governing equations or algorithmic trade-offs, and where gains hold or break down.
- **Passage 4 — Underlying Mechanisms, Boundaries & Constructive Frontiers**: Counter-intuitive findings, mechanistic synthesis, simplifying assumptions, and actionable next-generation improvements.

Quality checklist before writing `exam_data.json`:
- Every `passage.paragraphs[i]` has a unique `label` (`A`, `B`, `C`...), exact `pdfLocation`, `linkedQuestions` array (`["Q1", "Q2"]`), and `<mark class="ev" data-q="Q1">...</mark>` anchor spans wrapped around the exact evidence sentences!
- Every `question` has `id` (`Q1`..`Q16`), `type` (`mcq`, `tfng`, `matching`, `essay`), `essayKind` (`feynman` or `improvement` for essays), `targetLabel` (e.g. `Para [B] & Table 1`), `pdfLocation` (e.g. `PDF pp. 3–4`), `anchorParagraph` (`B`), `anchorQuote`, and rich `gradingRubric` (for essays: `corePoints`, `constructiveAngles`, `referenceSynthesis`, `commonPitfalls`) so the grading API evaluates against ground-truth paper facts rather than vague generalities.
- Include at least one authentic **TRUE**, **FALSE**, and **NOT GIVEN** across the exam's `tfng` items (or clear evidence-boundary calibration).

### Step 3: Save Exam Package in the Output Directory
Choose a clean exam directory (default: `<workspace>/reading_exams/<YYYY>_<FirstAuthor>_<ShortTopic>/`, or a user-specified path):
- Write `exam_data.json` into that folder.
- Keep user progress (`session_state.json`) and exported PDFs (`<YYYY>_<FirstAuthor>_<ShortTopic>_ReadingReport.pdf`) inside the same exam folder.

### Step 4: Launch the Local IELTS Reading Server
Run the bundled zero-dependency Node server from this skill directory:

```powershell
node "<SKILL_DIR>/scripts/server.mjs" --exam "<EXAM_DIR>/exam_data.json" --port 4318 --open
```

Flags:
- `--exam <path>`: Path to `exam_data.json` (required).
- `--port <num>`: Preferred localhost port (default `4318`; auto-increments if busy).
- `--open`: Automatically opens the default browser (`http://127.0.0.1:<port>`).
- `--no-open`: Start server without auto-launching browser.

API configuration can be entered once in the web UI's **API Settings** drawer (stored securely in `~/.paper-ielts-reader/config.json`, **never** written into any workspace git repository) OR supplied via environment variables (`PAPER_READER_API_KEY`, `PAPER_READER_BASE_URL`, `PAPER_READER_MODEL`, `PAPER_READER_PROVIDER`).

### Step 5: Verify & Hand Off
1. Confirm the server responds `200 OK` on `/api/health` and `/api/exam`.
2. Tell the user the exact clickable URL (`http://127.0.0.1:<port>`), how to plug in their LLM API key in the top-right **API Settings** button, and where the exported Zotero PDF will be saved and auto-revealed in Explorer.
