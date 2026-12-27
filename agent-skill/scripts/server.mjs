#!/usr/bin/env node
/**
 * Paper IELTS Reader — Zero-Dependency Local Server (Node >= 18)
 * Serves the dual-pane IELTS Reading Exam UI, proxies multi-provider LLM API grading/follow-ups,
 * persists local progress & highlights, and generates A4 Academic English PDF reports for Zotero.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn, execFile } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SKILL_ROOT = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(SKILL_ROOT, 'assets');
const GLOBAL_CONFIG_DIR = path.join(os.homedir(), '.paper-ielts-reader');
const GLOBAL_CONFIG_PATH = path.join(GLOBAL_CONFIG_DIR, 'config.json');

// ----------------------------- CLI Args -----------------------------
function parseArgs(argv) {
  const args = { exam: '', port: 4318, open: false, host: '127.0.0.1' };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--exam' && argv[i + 1]) {
      args.exam = path.resolve(argv[++i]);
    } else if (a === '--port' && argv[i + 1]) {
      args.port = parseInt(argv[++i], 10) || 4318;
    } else if (a === '--open') {
      args.open = true;
    } else if (a === '--no-open') {
      args.open = false;
    } else if (a === '--host' && argv[i + 1]) {
      args.host = argv[++i];
    }
  }
  return args;
}

const cli = parseArgs(process.argv);
if (!cli.exam || !fs.existsSync(cli.exam)) {
  console.error('[paper-ielts-reader] Error: --exam <path/to/exam_data.json> is required and must exist.');
  process.exit(1);
}

const EXAM_PATH = cli.exam;
const EXAM_DIR = path.dirname(EXAM_PATH);
const SESSION_PATH = path.join(EXAM_DIR, 'session_state.json');

function loadExam() {
  return JSON.parse(fs.readFileSync(EXAM_PATH, 'utf8'));
}

function defaultSessionState() {
  return {
    updatedAt: new Date().toISOString(),
    timerSeconds: 0,
    activePassageIndex: 0,
    objectiveAnswers: {},     // { Q1: "B" } or { Q2: { m1: "A", m2: "C" } }
    objectiveChecked: {},     // { Q1: true }
    essayDrafts: {},          // { Q3: "..." }
    aiGrades: {},             // { Q3: { verdict, scores, strengths, precisionCheck, improvementElevation, academicEnglishUpgrade, gradedAt, model } }
    followUps: {},            // { Q3: [ { role: "user"|"assistant", content: "...", ts } ] }
    overallSynthesis: null,   // { executiveTakeaway, masterySummary, keyCorrections, consolidatedImprovementRoadmap, recommendedNextSteps, generatedAt, model }
    highlights: {},           // { passageId: [ { id, paragraphLabel, text, color } ] }
    flagged: [],              // ["Q3", "Q7"]
    pdfExports: []            // [ { fileName, filePath, exportedAt } ]
  };
}

function loadSession() {
  try {
    if (fs.existsSync(SESSION_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(SESSION_PATH, 'utf8'));
      return { ...defaultSessionState(), ...parsed };
    }
  } catch (err) {
    console.warn('[paper-ielts-reader] Warning: failed to read session_state.json, resetting.', err.message);
  }
  return defaultSessionState();
}

function saveSession(state) {
  state.updatedAt = new Date().toISOString();
  fs.writeFileSync(SESSION_PATH, JSON.stringify(state, null, 2), 'utf8');
}

function loadApiConfig() {
  let fileCfg = {};
  try {
    if (fs.existsSync(GLOBAL_CONFIG_PATH)) {
      fileCfg = JSON.parse(fs.readFileSync(GLOBAL_CONFIG_PATH, 'utf8'));
    }
  } catch {
    fileCfg = {};
  }
  const envProvider = process.env.PAPER_READER_PROVIDER || '';
  const envBase = process.env.PAPER_READER_BASE_URL || '';
  const envModel = process.env.PAPER_READER_MODEL || '';
  const envKey =
    process.env.PAPER_READER_API_KEY ||
    process.env.OPENAI_API_KEY ||
    process.env.DEEPSEEK_API_KEY ||
    process.env.GEMINI_API_KEY ||
    '';

  return {
    provider: fileCfg.provider || envProvider || 'openai-compatible',
    baseUrl: fileCfg.baseUrl || envBase || 'https://api.deepseek.com/v1',
    model: fileCfg.model || envModel || 'deepseek-chat',
    apiKey: fileCfg.apiKey || envKey || '',
    temperature: typeof fileCfg.temperature === 'number' ? fileCfg.temperature : 0.3
  };
}

function saveApiConfig(incoming) {
  const existing = loadApiConfig();
  const next = {
    provider: incoming.provider || existing.provider || 'openai-compatible',
    baseUrl: (incoming.baseUrl ?? existing.baseUrl ?? '').trim(),
    model: (incoming.model ?? existing.model ?? '').trim(),
    apiKey: incoming.apiKey && incoming.apiKey !== '__KEEP_EXISTING__'
      ? incoming.apiKey.trim()
      : existing.apiKey,
    temperature: typeof incoming.temperature === 'number'
      ? Math.max(0, Math.min(1, incoming.temperature))
      : existing.temperature
  };
  fs.mkdirSync(GLOBAL_CONFIG_DIR, { recursive: true });
  fs.writeFileSync(GLOBAL_CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function maskKey(key) {
  if (!key) return '';
  if (key.length <= 8) return '****';
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
}

// ----------------------------- Text Helpers -----------------------------
function stripHtml(html = '') {
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' [Diagram] ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function findQuestionContext(exam, questionId) {
  for (const passage of exam.passages) {
    const q = passage.questions.find((item) => item.id === questionId);
    if (q) return { passage, question: q };
  }
  return null;
}

function buildPassageContextText(passage) {
  const paras = (passage.paragraphs || [])
    .map((p) => `[Para ${p.label} | ${p.pdfLocation}] ${p.heading ? p.heading + ': ' : ''}${stripHtml(p.html)}`)
    .join('\n\n');
  const visuals = (passage.visuals || [])
    .map((v) => `[Visual ${v.id}: ${v.title} | ${v.pdfLocation}] ${v.caption || ''} ${stripHtml(v.html).slice(0, 900)}`)
    .join('\n');
  return `${paras}${visuals ? '\n\nKEY FIGURES / TABLES IN THIS PASSAGE:\n' + visuals : ''}`;
}

function extractJsonObject(text) {
  const trimmed = String(text || '').trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip markdown code fences if present
    const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) {
      try {
        return JSON.parse(fence[1].trim());
      } catch {
        // continue
      }
    }
    const first = trimmed.indexOf('{');
    const last = trimmed.lastIndexOf('}');
    if (first !== -1 && last > first) {
      try {
        return JSON.parse(trimmed.slice(first, last + 1));
      } catch {
        // continue
      }
    }
  }
  return null;
}

// ----------------------------- Multi-Provider LLM Client -----------------------------
async function callLLM({ config, systemPrompt, messages, jsonMode = false, maxTokens = 1600 }) {
  if (!config.apiKey && !/^https?:\/\/(127\.0\.0\.1|localhost)/i.test(config.baseUrl)) {
    throw new Error('API key is not configured. Open "API Settings" in the top bar to enter your API key, Base URL, and Model.');
  }
  if (!config.model) {
    throw new Error('Model name is empty. Open "API Settings" to set a model (e.g., deepseek-chat, gpt-4o-mini, gemini-2.5-flash).');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90_000);

  try {
    const provider = (config.provider || 'openai-compatible').toLowerCase();

    if (provider === 'gemini') {
      const base = (config.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
      const endpoint = base.includes(':generateContent')
        ? base
        : `${base}/models/${encodeURIComponent(config.model)}:generateContent`;
      const url = endpoint.includes('key=')
        ? endpoint
        : `${endpoint}${endpoint.includes('?') ? '&' : '?'}key=${encodeURIComponent(config.apiKey)}`;

      const contents = messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }]
      }));

      const body = {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: {
          temperature: config.temperature ?? 0.3,
          maxOutputTokens: maxTokens,
          ...(jsonMode ? { responseMimeType: 'application/json' } : {})
        }
      };

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal
      });

      const raw = await res.text();
      if (!res.ok) {
        throw new Error(`Gemini API HTTP ${res.status}: ${raw.slice(0, 400)}`);
      }
      const data = JSON.parse(raw);
      const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
      if (!text) throw new Error('Gemini returned an empty response.');
      return text;
    }

    if (provider === 'anthropic') {
      const base = (config.baseUrl || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
      const url = base.endsWith('/messages') ? base : `${base}/messages`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': config.apiKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: maxTokens,
          temperature: config.temperature ?? 0.3,
          system: systemPrompt,
          messages: messages.map((m) => ({
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: m.content
          }))
        }),
        signal: controller.signal
      });
      const raw = await res.text();
      if (!res.ok) {
        throw new Error(`Anthropic API HTTP ${res.status}: ${raw.slice(0, 400)}`);
      }
      const data = JSON.parse(raw);
      const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      if (!text) throw new Error('Anthropic returned an empty response.');
      return text;
    }

    // Default: OpenAI-compatible (/v1/chat/completions)
    let base = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    let url = base;
    if (!/\/chat\/completions$/i.test(base)) {
      if (/\/v\d+$/i.test(base) || /\/openai$/i.test(base)) {
        url = `${base}/chat/completions`;
      } else {
        url = `${base}/v1/chat/completions`;
      }
    }

    const headers = { 'Content-Type': 'application/json' };
    if (config.apiKey) headers['Authorization'] = `Bearer ${config.apiKey}`;

    const payload = {
      model: config.model,
      temperature: config.temperature ?? 0.3,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: systemPrompt },
        ...messages.map((m) => ({ role: m.role, content: m.content }))
      ]
    };
    if (jsonMode) {
      payload.response_format = { type: 'json_object' };
    }

    let res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    // Retry cleanly if provider rejects json_object, max_tokens ceiling, or reasoning-model params
    if (!res.ok && (res.status === 400 || res.status === 422)) {
      const errRaw = await res.text();
      const errLower = errRaw.toLowerCase();
      let retry = false;
      if (jsonMode && payload.response_format) {
        delete payload.response_format;
        retry = true;
      }
      if (payload.max_tokens > 8192 && /max_tokens|maximum|range|8192|4096/i.test(errLower)) {
        payload.max_tokens = /4096/.test(errLower) ? 4096 : 8192;
        retry = true;
      }
      if (/max_completion_tokens|unsupported.*max_tokens/i.test(errLower)) {
        payload.max_completion_tokens = payload.max_tokens;
        delete payload.max_tokens;
        retry = true;
      }
      if (/temperature.*unsupported|only the default.*temperature/i.test(errLower)) {
        delete payload.temperature;
        retry = true;
      }
      if (retry) {
        res = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: controller.signal
        });
      } else {
        throw new Error(`API HTTP ${res.status} (${url}): ${errRaw.slice(0, 450)}`);
      }
    }

    const raw = await res.text();
    if (!res.ok) {
      throw new Error(`API HTTP ${res.status} (${url}): ${raw.slice(0, 450)}`);
    }
    const data = JSON.parse(raw);
    if (data.error) {
      const em = typeof data.error === 'string' ? data.error : (data.error.message || JSON.stringify(data.error));
      throw new Error(`API error: ${em.slice(0, 400)}`);
    }
    const msg = data.choices?.[0]?.message;
    const finishReason = data.choices?.[0]?.finish_reason || '';
    const reasoning = String(msg?.reasoning_content || msg?.reasoning || '').trim();
    let content = '';
    if (typeof msg?.content === 'string') content = msg.content.trim();
    else if (Array.isArray(msg?.content)) content = msg.content.map((p) => (typeof p === 'string' ? p : (p?.text || ''))).join('').trim();
    else if (typeof data.output_text === 'string') content = data.output_text.trim();
    else if (Array.isArray(data.candidates?.[0]?.content?.parts)) content = data.candidates[0].content.parts.filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
    if (!content) {
      if (reasoning) {
        throw new Error(`Model spent its token budget on reasoning (${reasoning.length} chars) leaving message.content empty (finish_reason=${finishReason}). Use a chat model or increase tokens.`);
      }
      throw new Error(`API returned empty message content (finish_reason=${finishReason}). Raw preview: ${raw.slice(0, 240)}`);
    }
    return content;
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('LLM API request timed out after 90 seconds.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

// ----------------------------- Academic English Prompts -----------------------------
function buildEssayGradingPrompt(exam, passage, question, userAnswer) {
  const isImprovement = question.essayKind === 'improvement';
  const rubric = question.gradingRubric || {};
  const systemPrompt = [
    'You are a rigorous yet constructive senior scientific advisor and IELTS Academic Writing coach.',
    'ALL output MUST be in crisp, idiomatic, publication-grade Academic English.',
    'Evaluate the reader\'s written response strictly against the supplied paper passage and rubric.',
    'CRITICAL RULES:',
    '1. Ground every factual claim strictly in the provided passage; never invent data, p-values, or mechanisms absent from the paper.',
    '2. Adopt a constructive, collegial tone: explain mechanisms deeply (Feynman clarity) and develop constructive improvement directions—NEVER engage in hostile or pedantic nitpicking.',
    '3. If the reader writes partially in Chinese or rough English, evaluate their underlying scientific reasoning fairly without penalizing language, and always craft a polished 2-4 sentence Academic English reformulation of THEIR OWN argument in `academicEnglishUpgrade`.',
    '4. For constructive improvement questions, credit physically sound, creative user ideas even if they go beyond the reference rubric!',
    '5. Return ONLY a valid JSON object matching this exact schema:',
    '{',
    '  "verdict": "Strong Mastery" | "Partially Accurate — Needs Refinement" | "Core Misconception Detected",',
    '  "scores": { "accuracy": 0-10, "mechanisticDepth": 0-10, "constructiveInsight": 0-10 },',
    '  "strengths": ["2-3 concise bullet strings highlighting what the reader accurately captured"],',
    '  "precisionCheck": ["2-3 concise bullet strings pointing out missing quantitative nuances, caveats, or corrections anchored to exact Para/Figure/PDF locations"],',
    '  "improvementElevation": "1 focused Academic English paragraph expanding or stress-testing the reader\'s constructive improvement angle (or connecting the Feynman mechanism to a concrete next-step improvement lever)",',
    '  "academicEnglishUpgrade": "A polished 2-4 sentence Academic English version of the reader\'s own response, preserving their core stance while elevating academic vocabulary, hedging precision, and cohesion."',
    '}'
  ].join('\n');

  const userPrompt = [
    `PAPER: ${exam.meta.title} (${exam.meta.authors}, ${exam.meta.journal} ${exam.meta.year})`,
    `PASSAGE ${passage.number}: ${passage.title} (${passage.pdfPages})`,
    '',
    '--- VERBATIM PASSAGE CONTEXT ---',
    buildPassageContextText(passage),
    '',
    '--- QUESTION ---',
    `Question ID: ${question.id} (${isImprovement ? 'Constructive Improvement & Extension Essay' : 'Feynman Mechanism & Logic Essay'})`,
    `Source Anchor: ${question.targetLabel} | ${question.pdfLocation}`,
    `Prompt: ${question.prompt}`,
    '',
    '--- GROUND-TRUTH RUBRIC ---',
    `Core Paper Facts to Verify:\n- ${(rubric.corePoints || []).join('\n- ')}`,
    `Constructive Improvement Angles (credit novel valid ideas too):\n- ${(rubric.constructiveAngles || []).join('\n- ')}`,
    `Common Misreading Pitfalls:\n- ${(rubric.commonPitfalls || []).join('\n- ')}`,
    `Reference Model Synthesis:\n${rubric.referenceSynthesis || ''}`,
    '',
    '--- READER\'S RESPONSE ---',
    userAnswer
  ].join('\n');

  return { systemPrompt, userPrompt };
}

function buildFollowUpPrompt(exam, passage, question, session) {
  const userAnswer = question.type === 'essay'
    ? (session.essayDrafts?.[question.id] || '(No essay written yet)')
    : JSON.stringify(session.objectiveAnswers?.[question.id] ?? '(Not answered yet)');
  const gradeSummary = session.aiGrades?.[question.id]
    ? JSON.stringify(session.aiGrades[question.id])
    : '(Not graded yet)';

  const systemPrompt = [
    'You are a sharp, encouraging senior scientific mentor conducting an all-English academic seminar discussion on a specific paper.',
    'ALL replies MUST be in clear, precise Academic English.',
    'Stay strictly grounded in the provided passage text and data. Explicitly cite paragraph letters (e.g., Para [B]), Figures/Tables, and PDF page numbers when referencing evidence.',
    'If the reader proposes a modification or improvement idea, evaluate its physical/methodological feasibility, identify key trade-offs or confounding factors to control, and help sharpen it into a testable research hypothesis.',
    'Keep each response focused, insightful, and well-structured (roughly 120-260 words unless deep derivation is requested).'
  ].join('\n');

  const contextIntro = [
    `PAPER: ${exam.meta.title} (${exam.meta.journal} ${exam.meta.year})`,
    `PASSAGE ${passage.number}: ${passage.title} (${passage.pdfPages})`,
    '',
    'PASSAGE CONTEXT:',
    buildPassageContextText(passage),
    '',
    `QUESTION ${question.id} (${question.type.toUpperCase()} | ${question.targetLabel} | ${question.pdfLocation}):`,
    question.prompt,
    question.explanation ? `\nOFFICIAL OBJECTIVE EXPLANATION: ${question.explanation}` : '',
    question.gradingRubric?.referenceSynthesis ? `\nRUBRIC SYNTHESIS: ${question.gradingRubric.referenceSynthesis}` : '',
    `\nREADER'S SUBMITTED ANSWER: ${userAnswer}`,
    `\nPREVIOUS AI EVALUATION: ${gradeSummary}`
  ].join('\n');

  return { systemPrompt, contextIntro };
}

function buildOverallSynthesisPrompt(exam, session) {
  const systemPrompt = [
    'You are compiling the Executive Summary page of a publication-grade A4 Academic English Reading & Improvement Report PDF to be archived in Zotero.',
    'ALL output MUST be in crisp, authoritative Academic English.',
    'Synthesize the reader\'s full performance across all passages, distilling their genuine takeaways, key conceptual corrections, and constructive improvement ideas into a durable research artifact.',
    'Return ONLY a valid JSON object matching this exact schema:',
    '{',
    '  "executiveTakeaway": "3-4 sentence high-density synthesis of what the paper actually proved, its mechanistic core, and its primary evidence boundaries.",',
    '  "masterySummary": "2-3 sentences evaluating the reader\'s comprehension strengths across objective checks and essays, and highlighting 1-2 areas worth revisiting.",',
    '  "keyCorrections": ["2-4 sharp bullets capturing the most important factual nuances, statistical caveats, or misconceptions clarified during this reading session"],',
    '  "consolidatedImprovementRoadmap": [',
    '    { "title": "Short imperative improvement theme", "rationale": "Why this addresses a real limitation/trade-off in the paper", "actionableDesign": "Concrete experimental/computational/material next step integrating the reader\'s own ideas where present" }',
    '  ],',
    '  "recommendedNextSteps": ["2-3 concrete follow-up papers, measurements, or experiments to explore next"]',
    '}'
  ].join('\n');

  // Summarize objective score and all essays/grades
  let objCorrect = 0;
  let objTotal = 0;
  const qaDigest = [];

  for (const p of exam.passages) {
    qaDigest.push(`\n=== PASSAGE ${p.number}: ${p.title} (${p.pdfPages}) ===`);
    for (const q of p.questions) {
      if (q.type === 'essay') {
        const draft = (session.essayDrafts?.[q.id] || '').trim();
        const grade = session.aiGrades?.[q.id];
        const fups = session.followUps?.[q.id] || [];
        qaDigest.push(
          `${q.id} [Essay - ${q.essayKind || 'feynman'} | ${q.targetLabel}, ${q.pdfLocation}]: ${q.prompt}\n` +
          `  Reader Draft: ${draft || '(Unanswered)'}\n` +
          `  AI Verdict: ${grade ? `${grade.verdict} (Acc:${grade.scores?.accuracy}/10, Mech:${grade.scores?.mechanisticDepth}/10, Imp:${grade.scores?.constructiveInsight}/10)` : 'Not graded'}\n` +
          (grade?.improvementElevation ? `  AI Elevation: ${grade.improvementElevation}\n` : '') +
          (fups.length ? `  Follow-up turns (${fups.length}): ${fups.map((m) => `${m.role}: ${m.content.slice(0, 220)}`).join(' | ')}` : '')
        );
      } else {
        objTotal++;
        const ans = session.objectiveAnswers?.[q.id];
        let ok = false;
        if (q.type === 'matching') {
          ok = (q.matchingItems || []).every((item) => ans && ans[item.id] === item.answer);
        } else {
          ok = ans === q.correctAnswer;
        }
        if (ok) objCorrect++;
        qaDigest.push(`${q.id} [${q.type.toUpperCase()} | ${q.targetLabel}]: ${ok ? 'CORRECT' : (ans ? 'INCORRECT' : 'UNANSWERED')}`);
      }
    }
  }

  const userPrompt = [
    `PAPER: ${exam.meta.title}`,
    `AUTHORS: ${exam.meta.authors}`,
    `JOURNAL: ${exam.meta.journal} (${exam.meta.year}) | DOI: ${exam.meta.doi || 'N/A'}`,
    `OBJECTIVE SCORE: ${objCorrect}/${objTotal}`,
    '',
    'SESSION RECORD:',
    qaDigest.join('\n')
  ].join('\n');

  return { systemPrompt, userPrompt };
}

// ----------------------------- Edge / Chrome Headless PDF Export -----------------------------
function findBrowserBinary() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/microsoft-edge'
  ];
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  return null;
}

function buildReportHtml(exam, session) {
  const templatePath = path.join(ASSETS_DIR, 'report_template.html');
  const template = fs.readFileSync(templatePath, 'utf8');
  const safeJson = (obj) => JSON.stringify(obj).replace(/<\//g, '<\\/');
  return template
    .replace('__EXAM_DATA_JSON__', safeJson(exam))
    .replace('__SESSION_STATE_JSON__', safeJson(session));
}

function sanitizeFilename(str) {
  return String(str || 'Paper')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 80);
}

async function exportZoteroPdf(exam, session, { reveal = true } = {}) {
  const browser = findBrowserBinary();
  if (!browser) {
    throw new Error('Could not find Microsoft Edge or Google Chrome for headless PDF generation. Use the "Preview & Browser Print" fallback button instead.');
  }

  const meta = exam.meta || {};
  const firstAuthor = sanitizeFilename((meta.firstAuthor || 'Author').split(/\s+/).pop());
  const shortTopic = sanitizeFilename(meta.shortTopic || meta.id || 'Paper');
  const year = meta.year || new Date().getFullYear();
  const pdfFileName = `${year}_${firstAuthor}_${shortTopic}_ReadingReport.pdf`;
  const outPdfPath = path.join(EXAM_DIR, pdfFileName);
  const tmpHtmlPath = path.join(EXAM_DIR, `.tmp_report_${Date.now()}.html`);

  const html = buildReportHtml(exam, session);
  fs.writeFileSync(tmpHtmlPath, html, 'utf8');

  const tmpUrl = pathToFileURL(tmpHtmlPath).href;

  await new Promise((resolve, reject) => {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--no-pdf-header-footer',
      `--print-to-pdf=${outPdfPath}`,
      '--virtual-time-budget=3000',
      tmpUrl
    ];
    execFile(browser, args, { timeout: 45_000 }, (err, stdout, stderr) => {
      try { fs.unlinkSync(tmpHtmlPath); } catch { /* ignore */ }
      if (err) {
        return reject(new Error(`Headless PDF export failed: ${err.message} ${stderr || ''}`.trim()));
      }
      if (!fs.existsSync(outPdfPath) || fs.statSync(outPdfPath).size < 1000) {
        return reject(new Error('PDF file was not created or is empty.'));
      }
      resolve();
    });
  });

  // Record export history
  session.pdfExports = session.pdfExports || [];
  session.pdfExports.unshift({
    fileName: pdfFileName,
    filePath: outPdfPath,
    exportedAt: new Date().toISOString()
  });
  session.pdfExports = session.pdfExports.slice(0, 10);
  saveSession(session);

  if (reveal && process.platform === 'win32') {
    try {
      spawn('explorer.exe', [`/select,${outPdfPath}`], { detached: true, stdio: 'ignore' }).unref();
    } catch {
      // ignore if explorer launch fails
    }
  }

  return { fileName: pdfFileName, filePath: outPdfPath, sizeBytes: fs.statSync(outPdfPath).size };
}

function openUrlInBrowser(url) {
  if (process.platform === 'win32') {
    spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

// ----------------------------- HTTP Helpers -----------------------------
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 10 * 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(new Error(`Invalid JSON body: ${e.message}`));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(html);
}

// ----------------------------- Request Router -----------------------------
const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = parsedUrl.pathname;

    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      const html = fs.readFileSync(path.join(ASSETS_DIR, 'app.html'), 'utf8');
      return sendHtml(res, 200, html);
    }

    if (req.method === 'GET' && pathname === '/report') {
      const exam = loadExam();
      const session = loadSession();
      return sendHtml(res, 200, buildReportHtml(exam, session));
    }

    if (req.method === 'GET' && pathname === '/api/health') {
      const cfg = loadApiConfig();
      return sendJson(res, 200, {
        ok: true,
        examPath: EXAM_PATH,
        examDir: EXAM_DIR,
        hasBrowserForPdf: Boolean(findBrowserBinary()),
        apiConfigured: Boolean(cfg.apiKey && cfg.model)
      });
    }

    if (req.method === 'GET' && pathname === '/api/exam') {
      const exam = loadExam();
      const session = loadSession();
      const cfg = loadApiConfig();
      return sendJson(res, 200, {
        exam,
        session,
        examDir: EXAM_DIR,
        apiSummary: {
          provider: cfg.provider,
          baseUrl: cfg.baseUrl,
          model: cfg.model,
          temperature: cfg.temperature,
          hasApiKey: Boolean(cfg.apiKey),
          maskedKey: maskKey(cfg.apiKey)
        }
      });
    }

    if (req.method === 'POST' && pathname === '/api/session') {
      const body = await readJsonBody(req);
      const current = loadSession();
      const merged = { ...current, ...body };
      saveSession(merged);
      return sendJson(res, 200, { ok: true, updatedAt: merged.updatedAt });
    }

    if (req.method === 'GET' && pathname === '/api/config') {
      const cfg = loadApiConfig();
      return sendJson(res, 200, {
        provider: cfg.provider,
        baseUrl: cfg.baseUrl,
        model: cfg.model,
        temperature: cfg.temperature,
        hasApiKey: Boolean(cfg.apiKey),
        maskedKey: maskKey(cfg.apiKey)
      });
    }

    if (req.method === 'POST' && pathname === '/api/config') {
      const body = await readJsonBody(req);
      const saved = saveApiConfig(body);
      return sendJson(res, 200, {
        ok: true,
        provider: saved.provider,
        baseUrl: saved.baseUrl,
        model: saved.model,
        temperature: saved.temperature,
        hasApiKey: Boolean(saved.apiKey),
        maskedKey: maskKey(saved.apiKey)
      });
    }

    if (req.method === 'POST' && pathname === '/api/test-connection') {
      const body = await readJsonBody(req);
      const saved = loadApiConfig();
      const cfg = {
        provider: body.provider || saved.provider,
        baseUrl: body.baseUrl !== undefined ? body.baseUrl : saved.baseUrl,
        model: body.model !== undefined ? body.model : saved.model,
        apiKey: body.apiKey && body.apiKey !== '__KEEP_EXISTING__' ? body.apiKey : saved.apiKey,
        temperature: 0
      };
      const t0 = Date.now();
      const reply = await callLLM({
        config: cfg,
        systemPrompt: 'Reply strictly with: CONNECTION_OK',
        messages: [{ role: 'user', content: 'Ping test.' }],
        maxTokens: 512
      });
      return sendJson(res, 200, {
        ok: true,
        latencyMs: Date.now() - t0,
        reply: reply.slice(0, 120)
      });
    }

    if (req.method === 'POST' && pathname === '/api/grade') {
      const { questionId, answer } = await readJsonBody(req);
      if (!questionId || !String(answer || '').trim()) {
        return sendJson(res, 400, { error: 'Please write your response before requesting AI analysis.' });
      }
      const exam = loadExam();
      const ctx = findQuestionContext(exam, questionId);
      if (!ctx) return sendJson(res, 404, { error: `Question ${questionId} not found.` });

      const cfg = loadApiConfig();
      const { systemPrompt, userPrompt } = buildEssayGradingPrompt(exam, ctx.passage, ctx.question, answer.trim());
      const rawReply = await callLLM({
        config: cfg,
        systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
        jsonMode: true,
        maxTokens: 4096
      });

      const parsed = extractJsonObject(rawReply);
      const gradeObj = parsed ? {
        verdict: parsed.verdict || 'Partially Accurate — Needs Refinement',
        scores: {
          accuracy: Number(parsed.scores?.accuracy ?? 7),
          mechanisticDepth: Number(parsed.scores?.mechanisticDepth ?? 7),
          constructiveInsight: Number(parsed.scores?.constructiveInsight ?? 7)
        },
        strengths: Array.isArray(parsed.strengths) ? parsed.strengths : [],
        precisionCheck: Array.isArray(parsed.precisionCheck) ? parsed.precisionCheck : [],
        improvementElevation: parsed.improvementElevation || '',
        academicEnglishUpgrade: parsed.academicEnglishUpgrade || '',
        gradedAt: new Date().toISOString(),
        model: cfg.model
      } : {
        verdict: 'Evaluated (Unstructured Fallback)',
        scores: { accuracy: 7, mechanisticDepth: 7, constructiveInsight: 7 },
        strengths: [],
        precisionCheck: [],
        improvementElevation: rawReply,
        academicEnglishUpgrade: '',
        gradedAt: new Date().toISOString(),
        model: cfg.model
      };

      const session = loadSession();
      session.essayDrafts[questionId] = answer.trim();
      session.aiGrades[questionId] = gradeObj;
      saveSession(session);

      return sendJson(res, 200, { ok: true, grade: gradeObj });
    }

    if (req.method === 'POST' && pathname === '/api/followup') {
      const { questionId, message } = await readJsonBody(req);
      if (!questionId || !String(message || '').trim()) {
        return sendJson(res, 400, { error: 'Follow-up message cannot be empty.' });
      }
      const exam = loadExam();
      const ctx = findQuestionContext(exam, questionId);
      if (!ctx) return sendJson(res, 404, { error: `Question ${questionId} not found.` });

      const session = loadSession();
      const cfg = loadApiConfig();
      const { systemPrompt, contextIntro } = buildFollowUpPrompt(exam, ctx.passage, ctx.question, session);
      const history = session.followUps[questionId] || [];

      const messages = [
        { role: 'user', content: contextIntro },
        { role: 'assistant', content: 'I have reviewed the passage, question, and your response. What would you like to examine or refine further?' },
        ...history.map((m) => ({ role: m.role, content: m.content })),
        { role: 'user', content: message.trim() }
      ];

      const reply = await callLLM({
        config: cfg,
        systemPrompt,
        messages,
        jsonMode: false,
        maxTokens: 3072
      });

      const nextHistory = [
        ...history,
        { role: 'user', content: message.trim(), ts: new Date().toISOString() },
        { role: 'assistant', content: reply, ts: new Date().toISOString(), model: cfg.model }
      ];
      session.followUps[questionId] = nextHistory;
      saveSession(session);

      return sendJson(res, 200, { ok: true, history: nextHistory });
    }

    if (req.method === 'POST' && pathname === '/api/synthesize') {
      const exam = loadExam();
      const session = loadSession();
      const cfg = loadApiConfig();
      const { systemPrompt, userPrompt } = buildOverallSynthesisPrompt(exam, session);

      const rawReply = await callLLM({
        config: cfg,
        systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
        jsonMode: true,
        maxTokens: 4096
      });

      const parsed = extractJsonObject(rawReply);
      const synthesis = parsed ? {
        executiveTakeaway: parsed.executiveTakeaway || '',
        masterySummary: parsed.masterySummary || '',
        keyCorrections: Array.isArray(parsed.keyCorrections) ? parsed.keyCorrections : [],
        consolidatedImprovementRoadmap: Array.isArray(parsed.consolidatedImprovementRoadmap) ? parsed.consolidatedImprovementRoadmap : [],
        recommendedNextSteps: Array.isArray(parsed.recommendedNextSteps) ? parsed.recommendedNextSteps : [],
        generatedAt: new Date().toISOString(),
        model: cfg.model
      } : {
        executiveTakeaway: rawReply,
        masterySummary: '',
        keyCorrections: [],
        consolidatedImprovementRoadmap: [],
        recommendedNextSteps: [],
        generatedAt: new Date().toISOString(),
        model: cfg.model
      };

      session.overallSynthesis = synthesis;
      saveSession(session);
      return sendJson(res, 200, { ok: true, synthesis });
    }

    if (req.method === 'POST' && pathname === '/api/export-pdf') {
      const body = await readJsonBody(req);
      const exam = loadExam();
      const session = loadSession();
      const result = await exportZoteroPdf(exam, session, { reveal: body.reveal !== false });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (req.method === 'POST' && pathname === '/api/reveal-folder') {
      if (process.platform === 'win32') {
        spawn('explorer.exe', [EXAM_DIR], { detached: true, stdio: 'ignore' }).unref();
      }
      return sendJson(res, 200, { ok: true, examDir: EXAM_DIR });
    }

    sendJson(res, 404, { error: `Not found: ${pathname}` });
  } catch (err) {
    console.error('[paper-ielts-reader] Request error:', err);
    sendJson(res, 500, { error: err.message || 'Internal server error' });
  }
});

function startListening(port, attemptsLeft = 20) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && attemptsLeft > 0) {
      startListening(port + 1, attemptsLeft - 1);
    } else {
      console.error('[paper-ielts-reader] Server failed to start:', err.message);
      process.exit(1);
    }
  });
  server.listen(port, cli.host, () => {
    const url = `http://${cli.host}:${port}/`;
    console.log(`[paper-ielts-reader] Listening on ${url}`);
    console.log(`[paper-ielts-reader] Exam: ${EXAM_PATH}`);
    console.log(`[paper-ielts-reader] PDF export directory: ${EXAM_DIR}`);
    if (cli.open) openUrlInBrowser(url);
  });
}

startListening(cli.port);
