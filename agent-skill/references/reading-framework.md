# Universal 4-Passage Academic Reading Framework

This framework makes active literature reading discipline-agnostic. Regardless of whether the paper is fluid mechanics, machine learning, materials chemistry, biology, or economics, every strong research reader needs to extract the same **four epistemic pillars**.

---

## Step 1: Classify the Paper Archetype

| Archetype | Typical Disciplines | What "Load-Bearing" Means | Primary Improvement Levers |
|---|---|---|---|
| **Experimental / Empirical** | Physics, Chemistry, Materials, Bio, Fluids, Medicine | Controls, measurement fidelity, statistical power, isolation of variables, confounding factors | Instrumentation, dynamic visualization, realistic boundary/material analogs, durability trade-offs |
| **Computational / Algorithmic** | ML/AI, CFD, Numerical Methods, Robotics, Systems | Problem formulation, baseline parity, ablations, scaling complexity, generalization/OOD behavior | Architecture simplification, better inductive bias, compute/memory efficiency, real-world transfer |
| **Theoretical / Mathematical** | Applied Math, Theoretical Physics, Econ Theory | Axioms/assumptions, key theorem proof mechanism, asymptotic regime validity, edge cases | Relaxing idealized assumptions, tighter bounds, finite-size / nonlinear extensions |
| **Review / Perspective** | Any field | Taxonomy axes, competing schools of evidence, consensus vs. contradiction, open bottlenecks | Missing bridge experiments, standardized benchmarks, cross-scale synthesis |

---

## Step 2: Map the Paper onto 4 Passages

### Passage 1 — Framing, Research Gap & Core Bet
- **Reading Goal**: Understand the exact failure/gap in prior literature, what concrete bet the authors placed, and why their chosen model/platform/setup can answer the question.
- **Suggested Visual**: System/fabrication/architecture schematic + baseline/material characterization table or chart.
- **Questions (Q1–Q4)**:
  - `Q1` (MCQ): The concrete research gap or motivation for the chosen methodology.
  - `Q2` (Matching or TFNG): Experimental groups / baseline configurations / model components and their exact distinct roles.
  - `Q3` (Essay · `feynman`): Explain *why* the core design/formulation works physically or mathematically (the load-bearing mechanism of the setup).
  - `Q4` (Essay · `improvement`): Analyze one key simplifying assumption in the framing/inputs (e.g., synthetic analog vs. natural system, synthetic benchmark vs. real data) and propose how to bridge that gap cleanly.

### Passage 2 — Primary Evidence, Controls & Statistical Boundaries
- **Reading Goal**: Read the primary quantitative figures and tables critically—distinguishing headline averages from error bars, sample sizes, statistical significance, and diagnostic measurements.
- **Suggested Visual**: Primary summary table + key diagnostic plot (e.g., error-bar trend, ablation table, boundary-layer or calibration profile).
- **Questions (Q5–Q8)**:
  - `Q5` (TRUE / FALSE / NOT GIVEN): Test a sharp **evidence boundary** (e.g., statistical significance claim, untested control group, or over-generalized scope).
  - `Q6` (MCQ): Interpret a quantitative subtlety in a primary figure/table (e.g., valid analysis domain, regime breakdown, signal vs. noise).
  - `Q7` (Essay · `feynman`): Reconstruct a comparative quantitative argument from the data (how two metrics or conditions together confirm or rule out an explanation).
  - `Q8` (Essay · `improvement`): Diagnose where measurement uncertainty, regime breakdown, or missing control tests limit precision, and propose targeted experimental/diagnostic upgrades.

### Passage 3 — Core Performance Landscape, Equations & Scaling
- **Reading Goal**: Master the main results across parameter space, the governing equations/metrics, and where performance peaks, plateaus, or turns negative.
- **Suggested Visual**: Governing equations / metric definitions card + performance landscape summary (parameter ranges, peak coordinates, group comparisons).
- **Questions (Q9–Q12)**:
  - `Q9` (MCQ): Parameter-space behavior, peak regimes, or exact physical meaning of governing equations/metrics.
  - `Q10` (TRUE / FALSE / NOT GIVEN): Distinguish what the authors actually measured vs. what they only hypothesized or held fixed.
  - `Q11` (Essay · `feynman`): Explain *why* the central result matters (breadth vs. magnitude, parameter coupling, causal link from Passage 2 diagnostics to Passage 3 performance).
  - `Q12` (Essay · `improvement`): Propose concrete upgrades to the test regime, kinematics/dynamics, simulation fidelity, or direct mechanistic diagnostics (e.g., flow visualization, interpretability probes, real-world coupling).

### Passage 4 — Mechanistic Paradoxes, Trade-offs & Research Roadmap
- **Reading Goal**: Grasp the deepest physical/theoretical explanation—especially counter-intuitive results—and synthesize a constructive forward-looking research roadmap.
- **Suggested Visual**: Mechanistic comparison diagram + Gap/Trade-off Matrix linking the paper's model to real-world systems.
- **Questions (Q13–Q16)**:
  - `Q13` (MCQ): Resolving a counter-intuitive result or theoretical paradox in the Discussion.
  - `Q14` (Matching): Mapping distinct physical/theoretical mechanisms or future design levers to their exact definitions and scope.
  - `Q15` (Essay · `feynman`): Synthesize competing coupled effects (e.g., a fundamental trade-off governing performance vs. stability) and articulate subtle conceptual distinctions emphasized by the authors.
  - `Q16` (Essay · `improvement` · Capstone): Step back across the full paper and design a concrete next-generation improvement strategy addressing 2+ biological/real-world gaps while respecting the core physical trade-off.

---

## Step 3: Essay Crafting & AI Grading Standards

### How to Write Great Essay Prompts
1. **Never ask "Summarize Passage 2."** Always anchor the prompt to a concrete tension, quantitative contrast, paradox, or trade-off in the text.
2. **Constructive Improvement Framing**: Instead of *"Find flaws in the authors' work"*, ask *"Given simplification X and trade-off Y, how would you extend or redesign Z to push performance/realism further while controlling for confounding factor W?"*
3. **Explicit Target Coordinates**: Every essay must cite the exact `[Para]` labels, `Figure/Table` IDs, and `PDF pp.` where the relevant facts live.
4. **Structured Grading Rubric in `exam_data.json`**: Every essay includes:
   - `corePoints`: 3–4 non-negotiable factual/logical points grounded in the paper.
   - `constructiveAngles`: 2–3 promising, physically sound directions for improvement (reminding the AI grader that valid novel user ideas outside this list should ALSO be credited!).
   - `commonPitfalls`: 1–2 typical misreadings or over-claims to watch out for.
   - `referenceSynthesis`: A crisp 4–6 sentence model Academic English response.
