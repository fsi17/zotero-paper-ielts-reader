/* global Zotero, Services, Components, ChromeUtils, PathUtils, IOUtils */
"use strict";

/**
 * Paper IELTS Reader — Native Zotero 7–10 Plugin Controller
 * - Extracts full text directly from Zotero PDFs via Zotero.PDFWorker
 * - Generates universal 4-Passage, 16-Question all-English IELTS exams via any LLM API (Zotero.HTTP.request, zero CORS)
 * - Hosts full-screen dual-pane IELTS Computer-Delivered exam UI inside a native Zotero Tab
 * - Grades essays live with 3-axis Academic English feedback, multi-turn follow-up discussion & full-paper synthesis
 * - Exports crisp A4 Academic English PDF reports via headless Edge/Chrome and natively attaches them to the Zotero item!
 */

Zotero.PaperIELTSReader = {
  id: "paper-ielts-reader@fsi17.github.io",
  version: "1.2.0",
  rootURI: null,
  prefPaneID: null,
  paneID: null,
  PREF_PREFIX: "extensions.paperieltsreader.",
  XHTML: "http://www.w3.org/1999/xhtml",
  MENU_IDS: [
    "paper-ielts-itemmenu-sep",
    "paper-ielts-itemmenu-open",
    "paper-ielts-itemmenu-more",
  ],
  openTabs: new Map(), // itemID -> tabID

  log(msg) {
    Zotero.debug("[Paper IELTS Reader] " + msg);
  },

  pref(key, fallback = "") {
    const val = Zotero.Prefs.get(this.PREF_PREFIX + key, true);
    return val === undefined || val === null ? fallback : val;
  },

  setPref(key, val) {
    Zotero.Prefs.set(this.PREF_PREFIX + key, val, true);
  },

  async startup({ id, version, rootURI }) {
    this.id = id;
    this.version = version;
    this.rootURI = rootURI;
    this.log("Initializing v" + version);

    await this.maybeImportCliConfig();

    // 1. Register native Settings pane
    try {
      this.prefPaneID = await Zotero.PreferencePanes.register({
        pluginID: this.id,
        src: this.rootURI + "content/preferences.xhtml",
        label: "Paper IELTS Reader",
        image: this.rootURI + "content/icons/icon16.svg",
      });
    } catch (e) {
      this.log("PreferencePanes.register failed: " + e);
    }

    // 2. Register Item Pane right-sidebar section (works in both Library & PDF Reader!)
    try {
      this.paneID = Zotero.ItemPaneManager.registerSection({
        paneID: "paper-ielts-reader-section",
        pluginID: this.id,
        header: {
          l10nID: "paper-ielts-pane-header",
          icon: this.rootURI + "content/icons/icon16.svg",
        },
        sidenav: {
          l10nID: "paper-ielts-pane-sidenav",
          icon: this.rootURI + "content/icons/icon20.svg",
        },
        onItemChange: ({ item, setEnabled }) => {
          const resolved = this.resolvePaperContext(item);
          setEnabled(Boolean(resolved));
        },
        onRender: ({ doc, body, item }) => {
          this.renderItemPaneSection(doc, body, item);
        },
      });
    } catch (e) {
      this.log("ItemPaneManager.registerSection failed: " + e);
    }

    // Inject Fluent l10n & direct #zotero-itemmenu entries into already-open windows
    for (const win of Zotero.getMainWindows()) {
      this.onMainWindowLoad(win);
    }
  },

  onMainWindowLoad(win) {
    try {
      if (win && win.MozXULElement) {
        win.MozXULElement.insertFTLIfNeeded("paper-ielts-reader.ftl");
      }
      this.injectItemMenu(win);
    } catch (e) {
      this.log("onMainWindowLoad failed: " + e);
    }
  },

  injectItemMenu(win) {
    const doc = win?.document;
    if (!doc) return;
    const itemMenu = doc.getElementById("zotero-itemmenu");
    if (!itemMenu) return;

    // Clean any stale nodes first (safe across hot reloads/upgrades)
    this.removeItemMenu(win);

    const isZh = String(Zotero.locale || "").toLowerCase().startsWith("zh");
    const iconUrl = "chrome://paper-ielts-reader/content/icons/icon16.svg";

    const sep = doc.createXULElement("menuseparator");
    sep.id = "paper-ielts-itemmenu-sep";

    // Direct 1-click primary menuitem (opens IELTS Reading Tab immediately!)
    const openItem = doc.createXULElement("menuitem");
    openItem.id = "paper-ielts-itemmenu-open";
    openItem.setAttribute("label", isZh ? "打开文献雅思精读 (Paper IELTS)" : "Open Paper IELTS Reading Exam");
    openItem.classList.add("menuitem-iconic");
    openItem.setAttribute("image", iconUrl);
    openItem.style.listStyleImage = `url("${iconUrl}")`;
    openItem.addEventListener("command", () => {
      try {
        const item = this.getSelectedItemFromWindow(win);
        if (!item) {
          Services.prompt.alert(win, "Paper IELTS Reader", isZh ? "请先选中一篇文献或 PDF 附件。" : "Please select a paper item or PDF attachment first.");
          return;
        }
        this.openExamTabForItem(item, { autoGenerate: false });
      } catch (err) {
        Zotero.logError(err);
        Services.prompt.alert(win, "Paper IELTS Reader Error", String(err.stack || err));
      }
    });

    // Pre-populated submenu for Generate & Import (non-empty menupopup works reliably on Windows Gecko)
    const moreMenu = doc.createXULElement("menu");
    moreMenu.id = "paper-ielts-itemmenu-more";
    moreMenu.setAttribute("label", isZh ? "文献雅思精读 · 更多操作" : "Paper IELTS Reader · More");
    moreMenu.classList.add("menu-iconic");
    moreMenu.setAttribute("image", iconUrl);
    moreMenu.style.listStyleImage = `url("${iconUrl}")`;

    const popup = doc.createXULElement("menupopup");

    const genItem = doc.createXULElement("menuitem");
    genItem.setAttribute("label", isZh ? "用 AI 生成全新 4-Passage 雅思精读卷" : "Generate New 4-Passage Exam (AI)");
    genItem.addEventListener("command", () => {
      try {
        const item = this.getSelectedItemFromWindow(win);
        if (!item) return;
        this.openExamTabForItem(item, { autoGenerate: true, forceReload: true });
      } catch (err) {
        Zotero.logError(err);
        Services.prompt.alert(win, "Paper IELTS Reader Error", String(err.stack || err));
      }
    });

    const importItem = doc.createXULElement("menuitem");
    importItem.setAttribute("label", isZh ? "导入外部 exam_data.json…" : "Import exam_data.json…");
    importItem.addEventListener("command", async () => {
      try {
        const item = this.getSelectedItemFromWindow(win);
        if (!item) return;
        const imported = await this.promptImportExamJson(item);
        if (imported) {
          this.openExamTabForItem(item, { autoGenerate: false, forceReload: true });
        }
      } catch (err) {
        Zotero.logError(err);
        Services.prompt.alert(win, "Paper IELTS Reader Error", String(err.stack || err));
      }
    });

    popup.appendChild(genItem);
    popup.appendChild(importItem);
    moreMenu.appendChild(popup);

    itemMenu.appendChild(sep);
    itemMenu.appendChild(openItem);
    itemMenu.appendChild(moreMenu);
  },

  removeItemMenu(win) {
    const doc = win?.document;
    if (!doc) return;
    for (const id of this.MENU_IDS) {
      const el = doc.getElementById(id);
      if (el) el.remove();
    }
  },

  getSelectedItemFromWindow(win) {
    const pane = win?.ZoteroPane || Zotero.getMainWindow()?.ZoteroPane;
    const items = pane?.getSelectedItems?.() || [];
    return items[0] || null;
  },

  onMainWindowUnload(win) {
    try {
      this.removeItemMenu(win);
      const link = win?.document?.querySelector('link[href="paper-ielts-reader.ftl"]');
      if (link) link.remove();
    } catch {
      /* ignore */
    }
  },

  shutdown() {
    try {
      if (this.paneID) Zotero.ItemPaneManager.unregisterSection(this.paneID);
    } catch { /* ignore */ }
    try {
      if (this.prefPaneID) Zotero.PreferencePanes.unregister(this.prefPaneID);
    } catch { /* ignore */ }

    for (const win of Zotero.getMainWindows()) {
      this.onMainWindowUnload(win);
    }
    this.openTabs.clear();
  },

  // If user previously configured the Antigravity CLI skill (~/.paper-ielts-reader/config.json), inherit seamlessly
  async maybeImportCliConfig() {
    try {
      const existingKey = String(this.pref("apiKey", "")).trim();
      if (existingKey) return;
      const homeDir = Services.dirsvc.get("Home", Components.interfaces.nsIFile).path;
      const cliCfgPath = PathUtils.join(homeDir, ".paper-ielts-reader", "config.json");
      if (await IOUtils.exists(cliCfgPath)) {
        const raw = await IOUtils.readUTF8(cliCfgPath);
        const cfg = JSON.parse(raw);
        if (cfg.provider) this.setPref("provider", cfg.provider);
        if (cfg.baseUrl) this.setPref("baseUrl", cfg.baseUrl);
        if (cfg.model) this.setPref("model", cfg.model);
        if (cfg.apiKey) this.setPref("apiKey", cfg.apiKey);
        if (cfg.temperature !== undefined) this.setPref("temperature", String(cfg.temperature));
        this.log("Imported API config from ~/.paper-ielts-reader/config.json");
      }
    } catch (e) {
      this.log("maybeImportCliConfig skipped: " + e);
    }
  },

  // ----------------------------- Item & Storage Resolution -----------------------------
  getSelectedItem(ev, context) {
    try {
      if (context && context.items && context.items.length) return context.items[0];
    } catch { /* ignore */ }
    const win = Zotero.getMainWindow();
    const items = win?.ZoteroPane?.getSelectedItems?.() || [];
    return items[0] || null;
  },

  resolvePaperContext(item) {
    if (!item) return null;
    let parent = item;
    let pdfAtt = null;

    if (item.isAttachment()) {
      if (item.isPDFAttachment()) pdfAtt = item;
      if (item.parentItemID) {
        parent = Zotero.Items.get(item.parentItemID) || item;
      }
    } else if (item.isRegularItem()) {
      const attIDs = item.getAttachments() || [];
      for (const id of attIDs) {
        const att = Zotero.Items.get(id);
        if (att && att.isPDFAttachment()) {
          // Prefer primary source PDF over previously exported ReadingReport PDFs!
          const title = (att.getField("title") || "").toLowerCase();
          if (!title.includes("readingreport") && !title.includes("ielts reading report")) {
            pdfAtt = att;
            break;
          }
          if (!pdfAtt) pdfAtt = att;
        }
      }
    } else {
      return null;
    }

    return { parent, pdfAtt };
  },

  getStorageRoot() {
    return PathUtils.join(Zotero.DataDirectory.dir, "paper-ielts-reader");
  },

  getItemStorageDir(parentItem) {
    return PathUtils.join(this.getStorageRoot(), parentItem.key);
  },

  defaultSessionState() {
    return {
      updatedAt: new Date().toISOString(),
      timerSeconds: 0,
      activePassageIndex: 0,
      objectiveAnswers: {},
      objectiveChecked: {},
      essayDrafts: {},
      aiGrades: {},
      followUps: {},
      overallSynthesis: null,
      highlights: {},
      flagged: [],
      pdfExports: [],
    };
  },

  async loadItemExam(parentItem) {
    const dir = this.getItemStorageDir(parentItem);
    const examPath = PathUtils.join(dir, "exam_data.json");
    if (!(await IOUtils.exists(examPath))) return null;
    try {
      const txt = await IOUtils.readUTF8(examPath);
      return JSON.parse(txt);
    } catch (e) {
      this.log("Failed reading cached exam_data.json: " + e);
      return null;
    }
  },

  async saveItemExam(parentItem, examObj) {
    const dir = this.getItemStorageDir(parentItem);
    await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });
    const examPath = PathUtils.join(dir, "exam_data.json");
    await IOUtils.writeUTF8(examPath, JSON.stringify(examObj, null, 2));
    return examPath;
  },

  async loadItemSession(parentItem) {
    const dir = this.getItemStorageDir(parentItem);
    const sessionPath = PathUtils.join(dir, "session_state.json");
    if (!(await IOUtils.exists(sessionPath))) return this.defaultSessionState();
    try {
      const txt = await IOUtils.readUTF8(sessionPath);
      return { ...this.defaultSessionState(), ...JSON.parse(txt) };
    } catch {
      return this.defaultSessionState();
    }
  },

  async loadItemPdfText(parentItem) {
    const dir = this.getItemStorageDir(parentItem);
    const txtPath = PathUtils.join(dir, "pdf_text.txt");
    if (await IOUtils.exists(txtPath)) {
      try {
        return await IOUtils.readUTF8(txtPath);
      } catch { /* ignore */ }
    }
    // Extract on demand if PDF is attached
    const ctx = this.resolvePaperContext(parentItem);
    if (ctx && ctx.pdfAtt) {
      try {
        const { text } = await this.extractPdfText(ctx.pdfAtt);
        await this.saveItemPdfText(parentItem, text);
        return text;
      } catch { /* ignore */ }
    }
    return "";
  },

  async saveItemPdfText(parentItem, text) {
    const dir = this.getItemStorageDir(parentItem);
    await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });
    await IOUtils.writeUTF8(PathUtils.join(dir, "pdf_text.txt"), String(text || ""));
  },

  async getPdfBytes(itemID) {
    const parent = Zotero.Items.get(Number(itemID));
    const ctx = this.resolvePaperContext(parent);
    if (!ctx || !ctx.pdfAtt) {
      throw new Error("No PDF attachment found for this item.");
    }
    const pdfPath = await ctx.pdfAtt.getFilePathAsync();
    if (!pdfPath || !(await IOUtils.exists(pdfPath))) {
      throw new Error("PDF attachment file is missing on disk.");
    }
    return await IOUtils.read(pdfPath); // Returns Uint8Array
  },

  async saveItemSession(parentItem, sessionObj) {
    const dir = this.getItemStorageDir(parentItem);
    await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });
    sessionObj.updatedAt = new Date().toISOString();
    const sessionPath = PathUtils.join(dir, "session_state.json");
    await IOUtils.writeUTF8(sessionPath, JSON.stringify(sessionObj, null, 2));
    return sessionObj.updatedAt;
  },

  // ----------------------------- Sidebar Section in Zotero Item Pane -----------------------------
  async renderItemPaneSection(doc, body, item) {
    while (body.firstChild) body.firstChild.remove();
    const ctx = this.resolvePaperContext(item);
    if (!ctx) return;

    const { parent, pdfAtt } = ctx;
    const exam = await this.loadItemExam(parent);
    const session = exam ? await this.loadItemSession(parent) : null;

    const el = (tag, style, text) => {
      const node = doc.createElementNS(this.XHTML, tag);
      if (style) node.setAttribute("style", style);
      if (text !== undefined) node.textContent = text;
      return node;
    };

    const wrap = el("div", "padding: 6px 2px; font-size: 12.5px; line-height: 1.5;");

    // Status summary
    if (exam) {
      let objTotal = 0, objOk = 0, essayTotal = 0, essayGraded = 0;
      for (const p of exam.passages || []) {
        for (const q of p.questions || []) {
          if (q.type === "essay") {
            essayTotal++;
            if (session?.aiGrades?.[q.id]) essayGraded++;
          } else {
            objTotal++;
            const ans = session?.objectiveAnswers?.[q.id];
            if (session?.objectiveChecked?.[q.id] && ans) {
              const ok = q.type === "matching"
                ? (q.matchingItems || []).every((m) => ans[m.id] === m.answer)
                : ans === q.correctAnswer;
              if (ok) objOk++;
            }
          }
        }
      }
      const badge = el(
        "div",
        "background: rgba(37,99,235,0.1); border: 1px solid rgba(37,99,235,0.28); border-radius: 7px; padding: 8px 10px; margin-bottom: 10px;",
      );
      badge.appendChild(el("div", "font-weight: 700; margin-bottom: 3px;", `✓ Exam Ready (${(exam.passages || []).length} Passages)`));
      badge.appendChild(el("div", "font-size: 11.5px; opacity: 0.85;", `Objectives: ${objOk}/${objTotal} · AI-Graded Essays: ${essayGraded}/${essayTotal}`));
      wrap.appendChild(badge);
    } else {
      const info = el(
        "div",
        "background: rgba(100,116,139,0.08); border: 1px solid rgba(100,116,139,0.22); border-radius: 7px; padding: 8px 10px; margin-bottom: 10px;",
        pdfAtt
          ? "No IELTS Reading Exam generated for this paper yet. Generate a 4-Passage all-English exam with AI directly from the attached PDF, or import an existing exam_data.json."
          : "No PDF attachment detected on this item yet. You can still import an external exam_data.json.",
      );
      wrap.appendChild(info);
    }

    const btnStyle = (primary) =>
      `display: block; width: 100%; padding: 7px 10px; margin-bottom: 7px; border-radius: 6px; font-size: 12px; font-weight: 600; cursor: pointer; text-align: center; ` +
      (primary
        ? "background: #1d4ed8; color: #fff; border: 1px solid #1d4ed8;"
        : "background: transparent; color: inherit; border: 1px solid rgba(128,128,128,0.35);");

    const openBtn = el("button", btnStyle(true), exam ? "Open IELTS Reading Exam Tab" : "Open & Generate Exam with AI");
    openBtn.addEventListener("click", () => {
      this.openExamTabForItem(parent, { autoGenerate: !exam && Boolean(pdfAtt) });
    });
    wrap.appendChild(openBtn);

    const importBtn = el("button", btnStyle(false), "Import exam_data.json…");
    importBtn.addEventListener("click", async () => {
      const ok = await this.promptImportExamJson(parent);
      if (ok) {
        this.renderItemPaneSection(doc, body, item);
        this.openExamTabForItem(parent, { autoGenerate: false, forceReload: true });
      }
    });
    wrap.appendChild(importBtn);

    if (exam) {
      const exportBtn = el("button", btnStyle(false), "⬇ Attach A4 Report PDF to Item");
      exportBtn.addEventListener("click", async () => {
        exportBtn.disabled = true;
        exportBtn.textContent = "Generating & attaching PDF…";
        try {
          const res = await this.exportReportPdfToZotero(parent.id);
          exportBtn.textContent = res.attached ? "✓ Attached PDF to Zotero!" : "✓ Saved PDF locally";
        } catch (err) {
          exportBtn.textContent = "Export failed (see alert)";
          Services.prompt.alert(Zotero.getMainWindow(), "Paper IELTS Reader", String(err.message || err));
        } finally {
          setTimeout(() => {
            exportBtn.disabled = false;
            exportBtn.textContent = "⬇ Attach A4 Report PDF to Item";
          }, 2600);
        }
      });
      wrap.appendChild(exportBtn);
    }

    body.appendChild(wrap);
  },

  // ----------------------------- Native Full-Screen Zotero Tab -----------------------------
  openExamTabForItem(item, { autoGenerate = false, forceReload = false } = {}) {
    const ctx = this.resolvePaperContext(item);
    if (!ctx) {
      Services.prompt.alert(Zotero.getMainWindow(), "Paper IELTS Reader", "Please select a regular paper item or PDF attachment.");
      return;
    }
    const { parent } = ctx;
    const win = Zotero.getMainWindow();
    if (!win || !win.Zotero_Tabs) return;

    const existingTabID = this.openTabs.get(parent.id);
    if (existingTabID && win.Zotero_Tabs._getTab(existingTabID)?.tab) {
      win.Zotero_Tabs.select(existingTabID);
      if (forceReload) {
        const container = win.document.getElementById(existingTabID);
        const frame = container?.querySelector("browser, iframe");
        if (frame) {
          frame.setAttribute(
            "src",
            `chrome://paper-ielts-reader/content/exam.html?itemID=${parent.id}&autoGen=${autoGenerate ? "1" : "0"}&ts=${Date.now()}`,
          );
        }
      }
      return;
    }

    const rawTitle = parent.getField("title") || "Paper";
    const shortTitle = rawTitle.length > 34 ? rawTitle.slice(0, 34) + "…" : rawTitle;
    const tabId = `paper-ielts-${parent.key}`;

    const { id, container } = win.Zotero_Tabs.add({
      id: tabId,
      type: "paperielts",
      title: `IELTS: ${shortTitle}`,
      data: { itemID: parent.id },
      select: true,
      onClose: () => {
        this.openTabs.delete(parent.id);
      },
    });

    this.openTabs.set(parent.id, id);

    container.setAttribute("flex", "1");
    container.style.display = "flex";
    container.style.flexDirection = "column";
    container.style.width = "100%";
    container.style.height = "100%";
    container.style.minHeight = "0";
    container.style.overflow = "hidden";

    const browser = win.document.createXULElement("browser");
    browser.setAttribute("type", "chrome");
    browser.setAttribute("flex", "1");
    browser.setAttribute("disablehistory", "true");
    browser.style.width = "100%";
    browser.style.height = "100%";
    browser.style.flex = "1 1 auto";
    browser.style.minHeight = "0";
    browser.style.border = "none";
    browser.style.display = "block";
    browser.setAttribute(
      "src",
      `chrome://paper-ielts-reader/content/exam.html?itemID=${parent.id}&autoGen=${autoGenerate ? "1" : "0"}&ts=${Date.now()}`,
    );
    container.appendChild(browser);
  },

  // ----------------------------- FilePicker Import exam_data.json -----------------------------
  async promptImportExamJson(item) {
    const ctx = this.resolvePaperContext(item);
    if (!ctx) return false;
    const win = Zotero.getMainWindow();
    const fp = Components.classes["@mozilla.org/filepicker;1"].createInstance(Components.interfaces.nsIFilePicker);
    fp.init(win.browsingContext || win, "Select exam_data.json to import for this Zotero item", Components.interfaces.nsIFilePicker.modeOpen);
    fp.appendFilter("Paper IELTS Exam JSON (*.json)", "*.json");

    const rv = await new Promise((resolve) => fp.open(resolve));
    if (rv !== Components.interfaces.nsIFilePicker.returnOK || !fp.file) return false;

    const raw = await IOUtils.readUTF8(fp.file.path);
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.passages) || !parsed.passages.length) {
      throw new Error("Invalid exam_data.json: missing 'passages' array.");
    }
    await this.saveItemExam(ctx.parent, parsed);
    return true;
  },

  // ----------------------------- Jump Directly to Zotero PDF Page -----------------------------
  async jumpToPdfPage(itemID, pageNumber) {
    const parent = Zotero.Items.get(Number(itemID));
    const ctx = this.resolvePaperContext(parent);
    if (!ctx || !ctx.pdfAtt) {
      throw new Error("No PDF attachment found for this item.");
    }
    await Zotero.Reader.open(ctx.pdfAtt.id);
    const reader = (Zotero.Reader._readers || []).find((r) => r.itemID === ctx.pdfAtt.id);
    if (reader) {
      if (reader._initPromise) await reader._initPromise;
      const pageIndex = Math.max(0, (parseInt(pageNumber, 10) || 1) - 1);
      try {
        await reader.navigate({ pageIndex });
      } catch {
        try {
          await reader.navigate({ position: { pageIndex } });
        } catch {
          /* focus opened PDF even if page jump differs */
        }
      }
    }
    return true;
  },

  // ----------------------------- API Config Helpers -----------------------------
  getApiConfig() {
    return {
      provider: String(this.pref("provider", "openai-compatible") || "openai-compatible"),
      baseUrl: String(this.pref("baseUrl", "https://dashscope.aliyuncs.com/compatible-mode/v1") || "").trim(),
      model: String(this.pref("model", "qwen3.7-plus") || "").trim(),
      apiKey: String(this.pref("apiKey", "") || "").trim(),
      temperature: Math.max(0, Math.min(1, parseFloat(this.pref("temperature", "0.3")) || 0.3)),
      disableThinking: Boolean(this.pref("disableThinking", true)),
    };
  },

  getApiConfigMasked() {
    const c = this.getApiConfig();
    const mask = (k) => (!k ? "" : k.length <= 8 ? "****" : `${k.slice(0, 4)}...${k.slice(-4)}`);
    return {
      provider: c.provider,
      baseUrl: c.baseUrl,
      model: c.model,
      temperature: c.temperature,
      disableThinking: c.disableThinking,
      apiKey: c.apiKey, // Shown locally inside user's own Zotero settings modal with Show/Hide toggle
      hasApiKey: Boolean(c.apiKey),
      maskedKey: mask(c.apiKey),
    };
  },

  saveApiConfig(incoming) {
    if (incoming.provider) this.setPref("provider", incoming.provider);
    if (incoming.baseUrl !== undefined) this.setPref("baseUrl", String(incoming.baseUrl).trim());
    if (incoming.model !== undefined) this.setPref("model", String(incoming.model).trim());
    if (incoming.apiKey !== undefined && incoming.apiKey !== "__KEEP_EXISTING__") {
      this.setPref("apiKey", String(incoming.apiKey).trim());
    }
    if (incoming.temperature !== undefined) {
      this.setPref("temperature", String(incoming.temperature));
    }
    if (incoming.disableThinking !== undefined) {
      this.setPref("disableThinking", Boolean(incoming.disableThinking));
    }
    return this.getApiConfigMasked();
  },

  // ----------------------------- Privileged Multi-Provider LLM Client (Zero CORS) -----------------------------
  async callLLM({ config, systemPrompt, messages, jsonMode = false, maxTokens = 2000 }) {
    const cfg = config || this.getApiConfig();
    if (!cfg.apiKey && !/^https?:\/\/(127\.0\.0\.1|localhost)/i.test(cfg.baseUrl)) {
      throw new Error('API key is not configured. Click "API Settings" in the top bar or Zotero Settings → Paper IELTS Reader.');
    }
    if (!cfg.model) {
      throw new Error('Model name is empty. Open "API Settings" to specify a model.');
    }

    const provider = (cfg.provider || "openai-compatible").toLowerCase();

    const postJson = async (url, headers, bodyObj) => {
      try {
        const xhr = await Zotero.HTTP.request("POST", url, {
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify(bodyObj),
          responseType: "text",
          timeout: 180000,
        });
        return { ok: true, status: xhr.status, text: xhr.responseText };
      } catch (e) {
        const x = e.xmlhttp || e.xhr;
        if (x) {
          return { ok: false, status: x.status, text: String(x.responseText || x.response || e.message) };
        }
        throw e;
      }
    };

    if (provider === "gemini") {
      const base = (cfg.baseUrl || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
      const endpoint = base.includes(":generateContent")
        ? base
        : `${base}/models/${encodeURIComponent(cfg.model)}:generateContent`;
      const url = endpoint.includes("key=")
        ? endpoint
        : `${endpoint}${endpoint.includes("?") ? "&" : "?"}key=${encodeURIComponent(cfg.apiKey)}`;

      const res = await postJson(url, {}, {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        generationConfig: {
          temperature: cfg.temperature ?? 0.3,
          maxOutputTokens: maxTokens,
          ...(jsonMode ? { responseMimeType: "application/json" } : {}),
        },
      });
      if (!res.ok) throw new Error(`Gemini API HTTP ${res.status}: ${res.text.slice(0, 420)}`);
      const data = JSON.parse(res.text);
      const out = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
      if (!out) throw new Error("Gemini returned empty text.");
      return out;
    }

    if (provider === "anthropic") {
      const base = (cfg.baseUrl || "https://api.anthropic.com/v1").replace(/\/+$/, "");
      const url = base.endsWith("/messages") ? base : `${base}/messages`;
      const res = await postJson(
        url,
        { "x-api-key": cfg.apiKey, "anthropic-version": "2023-06-01" },
        {
          model: cfg.model,
          max_tokens: maxTokens,
          temperature: cfg.temperature ?? 0.3,
          system: systemPrompt,
          messages: messages.map((m) => ({
            role: m.role === "assistant" ? "assistant" : "user",
            content: m.content,
          })),
        },
      );
      if (!res.ok) throw new Error(`Anthropic API HTTP ${res.status}: ${res.text.slice(0, 420)}`);
      const data = JSON.parse(res.text);
      const out = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
      if (!out) throw new Error("Anthropic returned empty text.");
      return out;
    }

    // OpenAI-compatible
    let base = (cfg.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
    let url = base;
    if (!/\/chat\/completions$/i.test(base)) {
      url = (/\/v\d+$/i.test(base) || /\/openai$/i.test(base))
        ? `${base}/chat/completions`
        : `${base}/v1/chat/completions`;
    }

    const headers = {};
    if (cfg.apiKey) headers["Authorization"] = `Bearer ${cfg.apiKey}`;
    const payload = {
      model: cfg.model,
      temperature: cfg.temperature ?? 0.3,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: systemPrompt },
        ...messages.map((m) => ({ role: m.role, content: m.content })),
      ],
    };
    if (jsonMode) payload.response_format = { type: "json_object" };

    // Disable hidden chain-of-thought on DashScope/Qwen/GLM/SiliconFlow when Fast Mode is enabled (5x faster!)
    const isThinkingCapableHost = /dashscope\.aliyuncs\.com|siliconflow\.cn|bigmodel\.cn|open\.bigmodel/i.test(url)
      || /^qwen[34]|^glm-[45]|^deepseek-v4/i.test(cfg.model);
    if (cfg.disableThinking !== false && isThinkingCapableHost) {
      payload.enable_thinking = false;
    }

    let res = await postJson(url, headers, payload);

    // Retry cleanly if provider rejects enable_thinking, json_object, max_tokens ceiling (>8192), or reasoning-model params
    if (!res.ok && (res.status === 400 || res.status === 422)) {
      const errLower = (res.text || "").toLowerCase();
      let retry = false;
      if ("enable_thinking" in payload && /enable_thinking|unknown.*field|extra.*forbidden|unrecognized|not.*support/i.test(errLower)) {
        delete payload.enable_thinking;
        retry = true;
      }
      if (jsonMode && payload.response_format && /response_format|json_object|json mode/i.test(errLower)) {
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
      if (!retry && ("enable_thinking" in payload || (jsonMode && payload.response_format))) {
        delete payload.enable_thinking;
        delete payload.response_format;
        retry = true;
      }
      if (retry) {
        res = await postJson(url, headers, payload);
      }
    }

    if (!res.ok) throw new Error(`API HTTP ${res.status} (${url}): ${res.text.slice(0, 450)}`);
    let data;
    try {
      data = JSON.parse(res.text);
    } catch {
      throw new Error(`API returned non-JSON response (${url}): ${res.text.slice(0, 300)}`);
    }

    if (data.error) {
      const em = typeof data.error === "string" ? data.error : (data.error.message || JSON.stringify(data.error));
      throw new Error(`API error: ${em.slice(0, 400)}`);
    }

    const extracted = this.extractAssistantContent(data);
    if (extracted.text) return extracted.text;

    const reasonInfo = extracted.finishReason ? ` finish_reason=${extracted.finishReason}.` : "";
    if (extracted.reasoning) {
      throw new Error(
        `Model spent its output budget on internal reasoning (${extracted.reasoning.length} chars) and left message.content empty.${reasonInfo} ` +
        `Switch to a standard chat model (e.g., deepseek-chat, gpt-4o-mini, gemini-2.5-flash) or retry.`
      );
    }
    throw new Error(`API returned empty message content.${reasonInfo} Raw preview: ${res.text.slice(0, 260)}`);
  },

  extractAssistantContent(data) {
    if (!data || typeof data !== "object") return { text: "", reasoning: "", finishReason: "" };

    // 1. Standard OpenAI Chat Completions shape
    const choice = Array.isArray(data.choices) ? data.choices[0] : null;
    const finishReason = choice?.finish_reason || data.candidates?.[0]?.finishReason || "";
    const msg = choice?.message || choice?.delta || null;
    const reasoning = String(msg?.reasoning_content || msg?.reasoning || "").trim();

    if (msg) {
      if (typeof msg.content === "string" && msg.content.trim()) {
        return { text: msg.content.trim(), reasoning, finishReason };
      }
      if (Array.isArray(msg.content)) {
        const joined = msg.content
          .map((part) => (typeof part === "string" ? part : (part?.text || part?.content || "")))
          .join("")
          .trim();
        if (joined) return { text: joined, reasoning, finishReason };
      }
    }
    if (typeof choice?.text === "string" && choice.text.trim()) {
      return { text: choice.text.trim(), reasoning, finishReason };
    }

    // 2. OpenAI Responses API shape
    if (typeof data.output_text === "string" && data.output_text.trim()) {
      return { text: data.output_text.trim(), reasoning, finishReason };
    }
    if (Array.isArray(data.output)) {
      const outText = data.output
        .flatMap((o) => (Array.isArray(o.content) ? o.content : []))
        .map((c) => c?.text || "")
        .join("")
        .trim();
      if (outText) return { text: outText, reasoning, finishReason };
    }

    // 3. Gemini REST shape returned via custom proxy
    const gParts = data.candidates?.[0]?.content?.parts;
    if (Array.isArray(gParts)) {
      const gText = gParts.filter((p) => !p.thought).map((p) => p.text || "").join("").trim();
      if (gText) return { text: gText, reasoning, finishReason };
    }

    // 4. Anthropic Messages shape returned via custom proxy
    if (Array.isArray(data.content)) {
      const aText = data.content.filter((b) => b.type === "text").map((b) => b.text || "").join("\n").trim();
      if (aText) return { text: aText, reasoning, finishReason };
    }

    return { text: "", reasoning, finishReason };
  },

  async testConnection(override) {
    const saved = this.getApiConfig();
    const cfg = {
      provider: override.provider || saved.provider,
      baseUrl: override.baseUrl !== undefined ? override.baseUrl : saved.baseUrl,
      model: override.model !== undefined ? override.model : saved.model,
      apiKey: override.apiKey && override.apiKey !== "__KEEP_EXISTING__" ? override.apiKey : saved.apiKey,
      temperature: 0,
      disableThinking: override.disableThinking !== undefined ? Boolean(override.disableThinking) : saved.disableThinking,
    };
    const t0 = Date.now();
    const reply = await this.callLLM({
      config: cfg,
      systemPrompt: "Reply strictly with: CONNECTION_OK",
      messages: [{ role: "user", content: "Ping test." }],
      maxTokens: 256,
    });
    return { ok: true, latencyMs: Date.now() - t0, reply: reply.slice(0, 120) };
  },

  extractJsonObject(text) {
    const trimmed = String(text || "").trim();
    try {
      return JSON.parse(trimmed);
    } catch {
      const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
      if (fence) {
        try { return JSON.parse(fence[1].trim()); } catch { /* continue */ }
      }
      const first = trimmed.indexOf("{");
      const last = trimmed.lastIndexOf("}");
      if (first !== -1 && last > first) {
        try { return JSON.parse(trimmed.slice(first, last + 1)); } catch { /* continue */ }
      }
    }
    return null;
  },

  // ----------------------------- PDF Full-Text Extraction inside Zotero -----------------------------
  async extractPdfText(pdfAtt) {
    let text = "";
    let totalPages = 0;

    try {
      const res = await Zotero.PDFWorker.getFullText(pdfAtt.id, null, true);
      if (res) {
        totalPages = res.totalPages || 0;
        if (Array.isArray(res.pages) && res.pages.length) {
          totalPages = res.pages.length;
          text = res.pages.map((pg, idx) => `\n=== [PDF Page ${idx + 1}] ===\n${typeof pg === "string" ? pg : (pg.text || "")}`).join("\n");
        } else if (res.text) {
          const chunks = res.text.split("\f");
          if (chunks.length > 1) {
            totalPages = totalPages || chunks.length;
            text = chunks.map((c, idx) => `\n=== [PDF Page ${idx + 1}] ===\n${c}`).join("\n");
          } else {
            text = res.text;
          }
        }
      }
    } catch (e) {
      this.log("PDFWorker.getFullText failed, falling back to attachmentText: " + e);
    }

    if (!text || text.trim().length < 400) {
      try {
        const cached = await pdfAtt.attachmentText;
        if (cached && cached.trim().length > text.trim().length) text = cached;
      } catch (e) {
        this.log("attachmentText failed: " + e);
      }
    }

    text = String(text || "").replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    if (text.length < 200) {
      throw new Error("Could not extract readable text from the attached PDF (it may be a scanned image without OCR).");
    }

    // Trim trailing References / Bibliography section (usually last 25-40% of paper) to cut latency & cost dramatically
    const refIdx = text.search(/\n\s*(?:■\s*)?(?:REFERENCES|References|BIBLIOGRAPHY|Bibliography|参考文献)\s*\n/);
    if (refIdx > text.length * 0.45) {
      text = text.slice(0, refIdx).trim() + "\n\n[References section omitted for faster exam generation]";
    }

    const maxChars = parseInt(this.pref("maxPdfChars", "60000"), 10) || 60000;
    if (text.length > maxChars) {
      text = text.slice(0, maxChars) + "\n\n[Truncated at maxPdfChars limit]";
    }
    return { text, totalPages };
  },

  extractBiblioMeta(parentItem, totalPages) {
    const creators = parentItem.getCreators ? parentItem.getCreators() : [];
    const authors = creators
      .map((c) => [c.firstName, c.lastName].filter(Boolean).join(" ") || c.name || "")
      .filter(Boolean)
      .join(", ") || "Unknown Authors";
    const firstAuthor = (creators[0]?.lastName || creators[0]?.name || "Author").trim();
    const rawDate = String(parentItem.getField("date") || "");
    const yearMatch = rawDate.match(/\b(19|20)\d{2}\b/);
    const year = yearMatch ? parseInt(yearMatch[0], 10) : new Date().getFullYear();
    const title = parentItem.getField("title") || "Untitled Paper";
    const journal =
      parentItem.getField("publicationTitle") ||
      parentItem.getField("proceedingsTitle") ||
      parentItem.getField("publisher") ||
      "Scientific Article";
    const doi = parentItem.getField("DOI") || "";
    const shortTopic = title
      .replace(/[^A-Za-z0-9\s]/g, "")
      .split(/\s+/)
      .filter((w) => w.length > 2)
      .slice(0, 4)
      .join("_") || "Paper";

    return {
      id: `${year}_${firstAuthor.replace(/\W+/g, "")}_${shortTopic}`,
      title,
      authors,
      firstAuthor,
      year,
      journal,
      doi,
      shortTopic,
      totalPages: totalPages || 0,
    };
  },

  // ----------------------------- On-Demand 2-Stage AI Exam Generator (Zero Truncation!) -----------------------------
  async generateExamForItem(itemID, onProgress) {
    const parent = Zotero.Items.get(Number(itemID));
    const ctx = this.resolvePaperContext(parent);
    if (!ctx || !ctx.pdfAtt) {
      throw new Error("This Zotero item has no PDF attachment to generate an exam from.");
    }

    onProgress?.("Stage 1/2 — Extracting full text & page markers from Zotero PDF…");
    const { text, totalPages } = await this.extractPdfText(ctx.pdfAtt);
    await this.saveItemPdfText(ctx.parent, text);
    const biblio = this.extractBiblioMeta(ctx.parent, totalPages);

    const schemaRules = [
      "PDF-FIRST ALL-ESSAY EXAM DESIGN RULES (THE READER VIEWS THE REAL ORIGINAL PDF ON THE LEFT — DO NOT REWRITE PASSAGE TEXT!):",
      "1. Output 100% crisp Academic English ONLY. Never invent numbers, p-values, equations, figures, or claims absent from the PDF text.",
      "2. Set `paragraphs: []` and `visuals: []` on every passage (the original PDF is displayed directly on the left pane with all authentic figures, tables, and equations!). Provide `pdfPages` (e.g. 'PDF pp. 1–3'), `startPage` (integer first page of this section), and a crisp 1–2 sentence `introNote` guiding what to focus on in the PDF.",
      "3. ALL QUESTIONS MUST BE DEEP OPEN-ENDED ESSAYS (`type: 'essay'`). Do NOT generate multiple-choice, True/False, or matching questions.",
      "4. Each passage MUST have EXACTLY 3 essay questions covering these three complementary thinking lenses:",
      "   - Essay 1 (`essayKind: 'feynman'`): Feynman Mechanism / Logic Reconstruction — ask the reader to explain a core mechanism, design choice, equation, or quantitative finding in their own words.",
      "   - Essay 2 (`essayKind: 'boundary'`): Evidence Boundary & Precision — ask the reader to critically articulate how far the paper's data/assumptions actually reach (what is directly proved vs. statistically qualified, simplified, or left open).",
      "   - Essay 3 (`essayKind: 'improvement'`): Constructive Improvement — ask the reader to analyze a core trade-off or simplifying assumption and propose concrete, physically/methodologically grounded improvements (constructive engineering mindset, NEVER hostile nitpicking).",
      "5. ZERO-FRICTION PDF ANCHORING (CRITICAL): Every question MUST include:",
      "   - `pdfPage`: exact integer page number (1-indexed) from the `=== [PDF Page N] ===` markers where the evidence lives.",
      "   - `targetLabel`: short pinpointed location, e.g. 'p. 3 · Results (Fig. 2)' or 'p. 7 · Discussion'.",
      "   - `pdfLocation`: e.g. 'PDF p. 3 · Results · Fig. 2'.",
      "   - `anchorQuote`: a SHORT, CONTINUOUS 5–9 word phrase copied VERBATIM from that exact PDF page (NO ellipses '...', NO line-break hyphens, NO brackets) so the embedded PDF viewer highlights it directly on the page!",
      "6. Every essay MUST include `skillTag`, `structuralHints` (2–3 concise guiding prompts), and `gradingRubric: { corePoints: [3-4 paper-grounded points], constructiveAngles: [2-3 constructive improvement levers], commonPitfalls: [1-2 misreading traps], referenceSynthesis: '4-5 sentence model Academic English synthesis' }`.",
    ].join("\n");

    onProgress?.(`Stage 1/2 — Extracted ${text.length.toLocaleString()} chars (${totalPages || "?"} pages). Generating 12 PDF-anchored Academic English essays in parallel via ${this.getApiConfig().model}…`);

    const sys1 = [
      "You are an expert cross-domain scientific reading mentor designing PART 1 (Meta + Passages 1 & 2, Essays Q1–Q6) of an all-English, all-essay active literature comprehension exam paired directly with the original PDF.",
      "SCOPE FOR PART 1 ONLY: Passage 1 covers Abstract, Introduction, Research Gap, Core Bet & Experimental/Methodological Design/Controls (Q1–Q3). Passage 2 covers the FIRST half of Results, Primary Quantitative Tables/Figures, Baseline Comparisons & Statistical Rigor (Q4–Q6).",
      schemaRules,
      "Return ONLY a single valid JSON object with keys: `paperType` ('experimental'|'computational'|'theoretical'|'review'), `abstractOneLiner` (string), `keyTakeaways` (4 crisp strings), `passages` (array of 2 passage objects: number 1 [Q1–Q3] and number 2 [Q4–Q6]).",
    ].join("\n\n");

    const sys2 = [
      "You are an expert cross-domain scientific reading mentor designing PART 2 (Passages 3 & 4, Essays Q7–Q12) of an all-English, all-essay active literature comprehension exam paired directly with the original PDF.",
      "SCOPE FOR PART 2 ONLY (do NOT duplicate Intro/Basic Setup from Part 1): Passage 3 covers Core Performance Landscape, Equations/Scaling, Dynamics/Ablations & Parameter-Space Results (Q7–Q9). Passage 4 covers Discussion, Underlying Physical/Theoretical Mechanisms, Counter-Intuitive Results, Limitations & Capstone Constructive Improvement Roadmap (Q10–Q12).",
      schemaRules,
      "Return ONLY a single valid JSON object with key `passages` (array of 2 passage objects: number 3 [id:'p3', questions Q7–Q9] and number 4 [id:'p4', questions Q10–Q12]).",
    ].join("\n\n");

    const sharedPaperPrompt = `PAPER METADATA: ${biblio.title} (${biblio.authors}, ${biblio.journal}, ${biblio.year})\n\nFULL PAPER TEXT:\n${text}`;

    let doneHalves = 0;
    const bump = (label) => {
      doneHalves++;
      onProgress?.(`Stage 2/2 — Completed ${doneHalves}/2 parallel halves (${label})…`);
    };

    const [raw1, raw2] = await Promise.all([
      this.callLLM({
        systemPrompt: sys1,
        messages: [{ role: "user", content: sharedPaperPrompt }],
        jsonMode: true,
        maxTokens: 4500,
      }).then((r) => { bump("Passages 1–2"); return r; }),
      this.callLLM({
        systemPrompt: sys2,
        messages: [{ role: "user", content: sharedPaperPrompt }],
        jsonMode: true,
        maxTokens: 4500,
      }).then((r) => { bump("Passages 3–4"); return r; }),
    ]);

    const part1 = this.extractJsonObject(raw1);
    if (!part1 || !Array.isArray(part1.passages) || part1.passages.length < 2) {
      throw new Error("Part 1 AI output could not be parsed into Passages 1–2. Try again or use a standard chat model like qwen3.7-plus.");
    }
    const part2 = this.extractJsonObject(raw2);
    if (!part2 || !Array.isArray(part2.passages) || part2.passages.length < 2) {
      throw new Error("Part 2 AI output could not be parsed into Passages 3–4. Try again or use a standard chat model like qwen3.7-plus.");
    }

    // Normalize passage & question numbers cleanly
    const allPassages = [...part1.passages.slice(0, 2), ...part2.passages.slice(0, 2)];
    let qCounter = 1;
    allPassages.forEach((p, pIdx) => {
      p.id = `p${pIdx + 1}`;
      p.number = pIdx + 1;
      p.paragraphs = Array.isArray(p.paragraphs) ? p.paragraphs : [];
      p.visuals = Array.isArray(p.visuals) ? p.visuals : [];
      p.questions = (p.questions || []).map((q) => {
        const num = qCounter++;
        const parsedPage = parseInt(q.pdfPage, 10) || this.parseFirstPageNumber(q.pdfLocation) || parseInt(p.startPage, 10) || 1;
        return { ...q, id: `Q${num}`, number: num, type: "essay", essayKind: q.essayKind || "feynman", pdfPage: parsedPage };
      });
      if (!p.startPage) {
        p.startPage = p.questions[0]?.pdfPage || this.parseFirstPageNumber(p.pdfPages) || 1;
      }
    });

    const examObj = {
      meta: {
        ...biblio,
        paperType: part1.paperType || "experimental",
        examMode: "pdf-first",
        estimatedMinutes: 35,
        abstractOneLiner: part1.abstractOneLiner || "",
        keyTakeaways: Array.isArray(part1.keyTakeaways) ? part1.keyTakeaways : [],
      },
      passages: allPassages,
    };

    await this.saveItemExam(ctx.parent, examObj);
    await this.saveItemSession(ctx.parent, this.defaultSessionState());
    return examObj;
  },

  parseFirstPageNumber(str) {
    const m = String(str || "").match(/pp?\.?\s*(\d+)/i);
    return m ? parseInt(m[1], 10) : null;
  },

  extractRelevantPdfPages(fullPdfText, targetPage, maxChars = 22000) {
    if (!fullPdfText) return "";
    const parts = fullPdfText.split(/===\s*\[PDF Page (\d+)\]\s*===/i);
    if (parts.length < 3) {
      return fullPdfText.slice(0, maxChars);
    }
    const pageMap = new Map();
    for (let i = 1; i < parts.length; i += 2) {
      const pg = parseInt(parts[i], 10);
      const body = (parts[i + 1] || "").trim();
      if (Number.isFinite(pg) && body) pageMap.set(pg, body);
    }
    const want = new Set([1]); // Always include page 1 (Abstract/Title) for global context
    const tp = parseInt(targetPage, 10);
    if (Number.isFinite(tp) && tp >= 1) {
      want.add(Math.max(1, tp - 1));
      want.add(tp);
      want.add(tp + 1);
    } else {
      for (const k of [...pageMap.keys()].slice(0, 4)) want.add(k);
    }
    const ordered = [...want].sort((a, b) => a - b).filter((pg) => pageMap.has(pg));
    const joined = ordered.map((pg) => `=== [PDF Page ${pg}] ===\n${pageMap.get(pg)}`).join("\n\n");
    return joined.slice(0, maxChars);
  },

  async buildEvidenceContext(parentItem, passage, question) {
    const passageText = this.buildPassageContextText(passage);
    if (passageText && passageText.length > 200) {
      return passageText;
    }
    const fullPdf = await this.loadItemPdfText(parentItem);
    const tp = parseInt(question?.pdfPage, 10) || this.parseFirstPageNumber(question?.pdfLocation) || parseInt(passage?.startPage, 10) || 1;
    const excerpt = this.extractRelevantPdfPages(fullPdf, tp);
    return excerpt || "(Original PDF text unavailable; evaluate strictly against the rubric.)";
  },

  // ----------------------------- Grading, Follow-up & Synthesis (100% Academic English) -----------------------------
  stripHtml(html = "") {
    return String(html)
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<svg[\s\S]*?<\/svg>/gi, " [Diagram] ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, " ")
      .trim();
  },

  buildPassageContextText(passage) {
    const paras = (passage.paragraphs || [])
      .map((p) => `[Para ${p.label} | ${p.pdfLocation}] ${p.heading ? p.heading + ": " : ""}${this.stripHtml(p.html)}`)
      .join("\n\n");
    const visuals = (passage.visuals || [])
      .map((v) => `[Visual ${v.id}: ${v.title} | ${v.pdfLocation}] ${v.caption || ""} ${this.stripHtml(v.html).slice(0, 900)}`)
      .join("\n");
    return `${paras}${visuals ? "\n\nKEY FIGURES / TABLES IN THIS PASSAGE:\n" + visuals : ""}`;
  },

  findQuestionContext(exam, questionId) {
    for (const passage of exam.passages || []) {
      const q = (passage.questions || []).find((x) => x.id === questionId);
      if (q) return { passage, question: q };
    }
    return null;
  },

  async gradeEssay(itemID, questionId, answer) {
    const parent = Zotero.Items.get(Number(itemID));
    const exam = await this.loadItemExam(parent);
    if (!exam) throw new Error("Exam not found.");
    const ctx = this.findQuestionContext(exam, questionId);
    if (!ctx) throw new Error(`Question ${questionId} not found.`);

    const { passage, question } = ctx;
    const rubric = question.gradingRubric || {};
    const essayKindLabel = question.essayKind === "improvement"
      ? "Constructive Improvement Essay"
      : question.essayKind === "boundary"
        ? "Evidence Boundary & Precision Essay"
        : "Feynman Mechanism Essay";
    const cfg = this.getApiConfig();

    const systemPrompt = [
      "You are a rigorous yet constructive senior scientific advisor and IELTS Academic Writing coach.",
      "ALL output MUST be in crisp, idiomatic, publication-grade Academic English.",
      "Evaluate the reader's written response strictly against the supplied paper passage and rubric.",
      "CRITICAL RULES:",
      "1. Ground every factual claim strictly in the provided passage; never invent data, p-values, or mechanisms absent from the paper.",
      "2. Adopt a constructive, collegial tone: explain mechanisms deeply (Feynman clarity) and develop constructive improvement directions—NEVER engage in hostile nitpicking.",
      "3. If the reader writes partially in Chinese or rough English, evaluate their underlying scientific reasoning fairly without penalizing language, and craft a polished 2–4 sentence Academic English reformulation of THEIR OWN argument in `academicEnglishUpgrade`.",
      "4. Credit physically/methodologically valid novel user improvement ideas even if outside the rubric.",
      "5. Return ONLY a valid JSON object matching this exact schema:",
      "{",
      '  "verdict": "Strong Mastery" | "Partially Accurate — Needs Refinement" | "Core Misconception Detected",',
      '  "scores": { "accuracy": 0-10, "mechanisticDepth": 0-10, "constructiveInsight": 0-10 },',
      '  "strengths": ["2-3 concise strings"],',
      '  "precisionCheck": ["2-3 concise strings with exact Para/Fig/PDF anchors"],',
      '  "improvementElevation": "1 focused Academic English paragraph expanding or stress-testing the reader\'s improvement direction",',
      '  "academicEnglishUpgrade": "2-4 sentence polished Academic English version of the reader\'s own argument"',
      "}",
    ].join("\n");

    const evidenceContext = await this.buildEvidenceContext(parent, passage, question);

    const userPrompt = [
      `PAPER: ${exam.meta.title} (${exam.meta.authors}, ${exam.meta.journal} ${exam.meta.year})`,
      `PASSAGE ${passage.number}: ${passage.title} (${passage.pdfPages})`,
      "",
      "--- VERBATIM ORIGINAL PAPER CONTEXT ---",
      evidenceContext,
      "",
      "--- QUESTION ---",
      `${question.id} (${essayKindLabel} | ${question.targetLabel} | ${question.pdfLocation})`,
      `Prompt: ${question.prompt}`,
      "",
      "--- GROUND-TRUTH RUBRIC ---",
      `Core Paper Facts:\n- ${(rubric.corePoints || []).join("\n- ")}`,
      `Constructive Angles:\n- ${(rubric.constructiveAngles || []).join("\n- ")}`,
      `Common Pitfalls:\n- ${(rubric.commonPitfalls || []).join("\n- ")}`,
      `Reference Synthesis:\n${rubric.referenceSynthesis || ""}`,
      "",
      "--- READER'S RESPONSE ---",
      answer.trim(),
    ].join("\n");

    const raw = await this.callLLM({
      config: cfg,
      systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
      jsonMode: true,
      maxTokens: 4096,
    });

    const parsed = this.extractJsonObject(raw);
    const grade = parsed ? {
      verdict: parsed.verdict || "Partially Accurate — Needs Refinement",
      scores: {
        accuracy: Number(parsed.scores?.accuracy ?? 7),
        mechanisticDepth: Number(parsed.scores?.mechanisticDepth ?? 7),
        constructiveInsight: Number(parsed.scores?.constructiveInsight ?? 7),
      },
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths : [],
      precisionCheck: Array.isArray(parsed.precisionCheck) ? parsed.precisionCheck : [],
      improvementElevation: parsed.improvementElevation || "",
      academicEnglishUpgrade: parsed.academicEnglishUpgrade || "",
      gradedAt: new Date().toISOString(),
      model: cfg.model,
    } : {
      verdict: "Evaluated (Unstructured Fallback)",
      scores: { accuracy: 7, mechanisticDepth: 7, constructiveInsight: 7 },
      strengths: [],
      precisionCheck: [],
      improvementElevation: raw,
      academicEnglishUpgrade: "",
      gradedAt: new Date().toISOString(),
      model: cfg.model,
    };

    const session = await this.loadItemSession(parent);
    session.essayDrafts[questionId] = answer.trim();
    session.aiGrades[questionId] = grade;
    await this.saveItemSession(parent, session);
    return grade;
  },

  async sendFollowUp(itemID, questionId, message) {
    const parent = Zotero.Items.get(Number(itemID));
    const exam = await this.loadItemExam(parent);
    if (!exam) throw new Error("Exam not found.");
    const ctx = this.findQuestionContext(exam, questionId);
    if (!ctx) throw new Error(`Question ${questionId} not found.`);

    const session = await this.loadItemSession(parent);
    const cfg = this.getApiConfig();
    const { passage, question } = ctx;

    const userAnswer = question.type === "essay"
      ? (session.essayDrafts?.[questionId] || "(No essay written yet)")
      : JSON.stringify(session.objectiveAnswers?.[questionId] ?? "(Not answered yet)");

    const systemPrompt = [
      "You are a sharp, encouraging senior scientific mentor conducting an all-English academic seminar discussion on a paper.",
      "ALL replies MUST be in clear, precise Academic English.",
      "Stay strictly grounded in the provided passage and explicitly cite paragraph letters (Para [B]), Figures/Tables, and PDF pages.",
      "When the reader proposes an improvement or follow-up hypothesis, analyze feasibility, trade-offs, and concrete controls.",
      "Keep replies focused and well-structured (120–260 words unless asked for more).",
    ].join("\n");

    const evidenceContext = await this.buildEvidenceContext(parent, passage, question);
    const contextIntro = [
      `PAPER: ${exam.meta.title} (${exam.meta.journal} ${exam.meta.year})`,
      `PASSAGE ${passage.number}: ${passage.title} (${passage.pdfPages})`,
      "",
      evidenceContext,
      "",
      `QUESTION ${question.id} (${question.targetLabel} | ${question.pdfLocation}): ${question.prompt}`,
      question.explanation ? `OBJECTIVE EXPLANATION: ${question.explanation}` : "",
      question.gradingRubric?.referenceSynthesis ? `RUBRIC SYNTHESIS: ${question.gradingRubric.referenceSynthesis}` : "",
      `READER'S ANSWER: ${userAnswer}`,
      session.aiGrades?.[questionId] ? `PREVIOUS AI EVALUATION: ${JSON.stringify(session.aiGrades[questionId])}` : "",
    ].join("\n");

    const history = session.followUps[questionId] || [];
    const reply = await this.callLLM({
      config: cfg,
      systemPrompt,
      messages: [
        { role: "user", content: contextIntro },
        { role: "assistant", content: "I have reviewed the passage, question, and your response. What would you like to examine or refine further?" },
        ...history.map((m) => ({ role: m.role, content: m.content })),
        { role: "user", content: message.trim() },
      ],
      jsonMode: false,
      maxTokens: 3072,
    });

    const nextHistory = [
      ...history,
      { role: "user", content: message.trim(), ts: new Date().toISOString() },
      { role: "assistant", content: reply, ts: new Date().toISOString(), model: cfg.model },
    ];
    session.followUps[questionId] = nextHistory;
    await this.saveItemSession(parent, session);
    return nextHistory;
  },

  async synthesizeOverall(itemID) {
    const parent = Zotero.Items.get(Number(itemID));
    const exam = await this.loadItemExam(parent);
    if (!exam) throw new Error("Exam not found.");
    const session = await this.loadItemSession(parent);
    const cfg = this.getApiConfig();

    const systemPrompt = [
      "You are compiling the Page-1 Executive Summary of a publication-grade A4 Academic English Reading & Improvement Report PDF to be attached directly inside Zotero.",
      "ALL output MUST be in crisp, authoritative Academic English.",
      "Return ONLY a valid JSON object matching:",
      "{",
      '  "executiveTakeaway": "3-4 sentence high-density synthesis of what the paper proved, its mechanistic core, and primary evidence boundaries.",',
      '  "masterySummary": "2-3 sentences evaluating comprehension strengths and 1-2 nuances worth revisiting.",',
      '  "keyCorrections": ["2-4 sharp bullets capturing factual nuances or caveats clarified during reading"],',
      '  "consolidatedImprovementRoadmap": [{ "title": "...", "rationale": "...", "actionableDesign": "..." }],',
      '  "recommendedNextSteps": ["2-3 concrete follow-up measurements, simulations, or readings"]',
      "}",
    ].join("\n");

    let objCorrect = 0, objTotal = 0;
    const digest = [];
    for (const p of exam.passages || []) {
      digest.push(`\n=== PASSAGE ${p.number}: ${p.title} (${p.pdfPages}) ===`);
      for (const q of p.questions || []) {
        if (q.type === "essay") {
          const draft = (session.essayDrafts?.[q.id] || "").trim();
          const grade = session.aiGrades?.[q.id];
          digest.push(
            `${q.id} [${q.essayKind} | ${q.targetLabel}]: ${q.prompt}\n` +
            `  Reader: ${draft || "(Unanswered)"}\n` +
            `  AI Grade: ${grade ? `${grade.verdict} (${grade.scores?.accuracy}/${grade.scores?.mechanisticDepth}/${grade.scores?.constructiveInsight})` : "Not graded"}\n` +
            (grade?.improvementElevation ? `  Elevation: ${grade.improvementElevation}` : ""),
          );
        } else {
          objTotal++;
          const ans = session.objectiveAnswers?.[q.id];
          const ok = q.type === "matching"
            ? (q.matchingItems || []).every((m) => ans && ans[m.id] === m.answer)
            : ans === q.correctAnswer;
          if (ok) objCorrect++;
          digest.push(`${q.id} [${q.type}]: ${ok ? "CORRECT" : (ans ? "INCORRECT" : "UNANSWERED")}`);
        }
      }
    }

    const raw = await this.callLLM({
      config: cfg,
      systemPrompt,
      messages: [
        {
          role: "user",
          content: `PAPER: ${exam.meta.title} (${exam.meta.authors}, ${exam.meta.journal} ${exam.meta.year})\nOBJECTIVE SCORE: ${objCorrect}/${objTotal}\n\nSESSION:\n${digest.join("\n")}`,
        },
      ],
      jsonMode: true,
      maxTokens: 4096,
    });

    const parsed = this.extractJsonObject(raw);
    const synthesis = parsed ? {
      executiveTakeaway: parsed.executiveTakeaway || "",
      masterySummary: parsed.masterySummary || "",
      keyCorrections: Array.isArray(parsed.keyCorrections) ? parsed.keyCorrections : [],
      consolidatedImprovementRoadmap: Array.isArray(parsed.consolidatedImprovementRoadmap) ? parsed.consolidatedImprovementRoadmap : [],
      recommendedNextSteps: Array.isArray(parsed.recommendedNextSteps) ? parsed.recommendedNextSteps : [],
      generatedAt: new Date().toISOString(),
      model: cfg.model,
    } : {
      executiveTakeaway: raw,
      masterySummary: "",
      keyCorrections: [],
      consolidatedImprovementRoadmap: [],
      recommendedNextSteps: [],
      generatedAt: new Date().toISOString(),
      model: cfg.model,
    };

    session.overallSynthesis = synthesis;
    await this.saveItemSession(parent, session);
    return synthesis;
  },

  // ----------------------------- Native Zotero A4 PDF Attachment Export -----------------------------
  async findHeadlessBrowser() {
    const custom = String(this.pref("customBrowserPath", "") || "").trim();
    const candidates = [
      ...(custom ? [custom] : []),
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/usr/bin/google-chrome",
      "/usr/bin/chromium",
      "/usr/bin/microsoft-edge",
    ];
    for (const bin of candidates) {
      try {
        if (await IOUtils.exists(bin)) return bin;
      } catch { /* continue */ }
    }
    return null;
  },

  sanitizeFilename(str) {
    return String(str || "Paper")
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "")
      .replace(/\s+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 80);
  },

  async buildReportHtml(exam, session) {
    const template = await Zotero.File.getContentsAsync("chrome://paper-ielts-reader/content/report_template.html");
    const safeJson = (obj) => JSON.stringify(obj).replace(/<\//g, "<\\/");
    return template
      .replace("__EXAM_DATA_JSON__", safeJson(exam))
      .replace("__SESSION_STATE_JSON__", safeJson(session));
  },

  async exportReportPdfToZotero(itemID) {
    const parent = Zotero.Items.get(Number(itemID));
    if (!parent) throw new Error("Zotero item not found.");
    const exam = await this.loadItemExam(parent);
    if (!exam) throw new Error("No exam data found for this item.");
    const session = await this.loadItemSession(parent);

    const browser = await this.findHeadlessBrowser();
    if (!browser) {
      throw new Error("Microsoft Edge / Google Chrome executable not found. Configure 'Browser Path for PDF' in Zotero Settings → Paper IELTS Reader.");
    }

    const dir = this.getItemStorageDir(parent);
    await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });

    const m = exam.meta || {};
    const firstAuthor = this.sanitizeFilename((m.firstAuthor || "Author").split(/\s+/).pop());
    const shortTopic = this.sanitizeFilename(m.shortTopic || m.id || "Paper");
    const year = m.year || new Date().getFullYear();
    const pdfFileName = `${year}_${firstAuthor}_${shortTopic}_ReadingReport.pdf`;
    const outPdfPath = PathUtils.join(dir, pdfFileName);
    const tmpHtmlPath = PathUtils.join(dir, `.tmp_report_${Date.now()}.html`);

    const html = await this.buildReportHtml(exam, session);
    await IOUtils.writeUTF8(tmpHtmlPath, html);

    const tmpFile = Zotero.File.pathToFile(tmpHtmlPath);
    const tmpUrl = Services.io.newFileURI(tmpFile).spec;

    try {
      await Zotero.Utilities.Internal.exec(browser, [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--no-pdf-header-footer",
        `--print-to-pdf=${outPdfPath}`,
        "--virtual-time-budget=3000",
        tmpUrl,
      ]);
    } finally {
      try { await IOUtils.remove(tmpHtmlPath); } catch { /* ignore */ }
    }

    if (!(await IOUtils.exists(outPdfPath))) {
      throw new Error("Headless browser finished without producing the PDF file.");
    }
    const stat = await IOUtils.stat(outPdfPath);
    if (!stat || stat.size < 1000) {
      throw new Error("Generated PDF is empty.");
    }

    let attached = false;
    let attachmentItemID = null;
    const autoAttach = this.pref("autoAttachPdf", true);
    if (autoAttach && parent.isRegularItem()) {
      const pdfTitle = `IELTS Reading Report — ${shortTopic.replace(/_/g, " ")} (${new Date().toISOString().slice(0, 10)})`;
      const attItem = await Zotero.Attachments.importFromFile({
        file: outPdfPath,
        parentItemID: parent.id,
        title: pdfTitle,
      });
      attached = true;
      attachmentItemID = attItem?.id || null;
    }

    session.pdfExports = session.pdfExports || [];
    session.pdfExports.unshift({
      fileName: pdfFileName,
      filePath: outPdfPath,
      attached,
      attachmentItemID,
      exportedAt: new Date().toISOString(),
    });
    session.pdfExports = session.pdfExports.slice(0, 10);
    await this.saveItemSession(parent, session);

    return {
      ok: true,
      fileName: pdfFileName,
      filePath: outPdfPath,
      sizeBytes: stat.size,
      attached,
      attachmentItemID,
    };
  },

  async saveSummaryNoteToZotero(itemID) {
    const parent = Zotero.Items.get(Number(itemID));
    if (!parent || !parent.isRegularItem()) {
      throw new Error("Cannot attach a child note to this item type.");
    }
    const exam = await this.loadItemExam(parent);
    if (!exam) throw new Error("No exam data found.");
    const session = await this.loadItemSession(parent);
    const syn = session.overallSynthesis;
    const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const essayBullets = (exam.passages || []).flatMap((p) =>
      (p.questions || [])
        .filter((q) => q.type === "essay" && (session.essayDrafts?.[q.id] || "").trim())
        .map((q) => {
          const g = session.aiGrades?.[q.id];
          return `<li><strong>${esc(q.id)} (${esc(q.pdfLocation)} · ${q.essayKind === "improvement" ? "Improvement" : "Mechanism"}):</strong><br/>` +
            `<em>My View:</em> ${esc(session.essayDrafts[q.id])}` +
            (g?.academicEnglishUpgrade ? `<br/><em>Polished English:</em> ${esc(g.academicEnglishUpgrade)}` : "") +
            `</li>`;
        }),
    );

    const html = [
      `<h1>Paper IELTS Reading &amp; Improvement Summary</h1>`,
      `<p><strong>${esc(exam.meta.title)}</strong> (${esc(exam.meta.year)})</p>`,
      `<h2>Executive Takeaway</h2>`,
      `<p>${esc(syn?.executiveTakeaway || exam.meta.abstractOneLiner || "")}</p>`,
      syn?.consolidatedImprovementRoadmap?.length
        ? `<h2>Constructive Improvement Roadmap</h2><ul>${syn.consolidatedImprovementRoadmap.map((r) => `<li><strong>${esc(r.title)}:</strong> ${esc(r.actionableDesign)}</li>`).join("")}</ul>`
        : "",
      essayBullets.length ? `<h2>Recorded Essay Insights</h2><ul>${essayBullets.join("")}</ul>` : "",
    ].join("\n");

    const note = new Zotero.Item("note");
    note.libraryID = parent.libraryID;
    note.parentID = parent.id;
    note.setNote(html);
    await note.saveTx();
    return { ok: true, noteID: note.id };
  },

  // ----------------------------- Bridge API for exam.html -----------------------------
  async saveSessionById(itemID, sessionObj) {
    const parent = Zotero.Items.get(Number(itemID));
    if (!parent) throw new Error("Zotero item not found.");
    return this.saveItemSession(parent, sessionObj);
  },

  async importExamById(itemID) {
    const parent = Zotero.Items.get(Number(itemID));
    if (!parent) throw new Error("Zotero item not found.");
    return this.promptImportExamJson(parent);
  },

  async getExamBundle(itemID) {
    const parent = Zotero.Items.get(Number(itemID));
    const ctx = this.resolvePaperContext(parent);
    if (!ctx) throw new Error("Zotero item not found.");
    const exam = await this.loadItemExam(ctx.parent);
    const session = await this.loadItemSession(ctx.parent);
    return {
      itemID: ctx.parent.id,
      itemKey: ctx.parent.key,
      itemTitle: ctx.parent.getField("title") || "Untitled Paper",
      hasPdf: Boolean(ctx.pdfAtt),
      pdfTitle: ctx.pdfAtt ? (ctx.pdfAtt.getField("title") || "PDF") : "",
      exam,
      session,
      storageDir: this.getItemStorageDir(ctx.parent),
      apiSummary: this.getApiConfigMasked(),
    };
  },
};
