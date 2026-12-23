import {
  PROVIDERS,
  getSettings,
  saveSettings,
  listModels,
  streamChat,
  unloadModel,
  supportsThinking,
  orderedProviderIds,
  loadedModels,
  PARAM_DEFS,
  profileKey,
  getProfile,
  cleanParams,
  parseModelfile
} from "./providers.js";
import { renderMarkdown } from "./render.js";

// 告訴模型輸出會顯示在哪裡、支援什麼格式（與使用者的系統提示詞分開，永遠附加）
const DISPLAY_HINT =
  "【顯示環境】你的回覆會顯示在瀏覽器分頁的聊天視窗（寬度約 900px）。" +
  "支援：段落、**粗體**、`行內程式碼`、「- 」項目清單、「1. 」編號清單、簡單的 Markdown 表格（建議不超過 8 欄）與 ``` 程式碼區塊。" +
  "不支援 LaTeX、圖片與 HTML。" +
  "凡是表格型資料（例如乘法表、比較表、清單對照），一律使用 Markdown 表格（含 |---| 分隔線），" +
  "不要逐行列舉，也不要把表格放進 ``` 程式碼區塊。" +
  "只有程式碼或字元圖才使用 ``` 程式碼區塊。回答請簡潔。";

const $ = (id) => document.getElementById(id);
const els = {
  provider: $("provider"),
  model: $("model"),
  refresh: $("refresh"),
  clear: $("clear"),
  think: $("think"),
  params: $("params"),
  keep: $("keepalive"),
  kaLabel: $("kaLabel"),
  kaTime: $("kaTime"),
  kaFill: $("kaFill"),
  settings: $("settings"),
  status: $("status"),
  messages: $("messages"),
  source: $("source"),
  input: $("input"),
  hint: $("hint"),
  send: $("send"),
  stop: $("stop")
};

let settings;
let history = []; // { role, content }
let abortCtrl = null;
let source = null; // 目前輸入框附帶的網頁來源

// ---------- 畫面 ----------

function setStatus(text) {
  els.status.hidden = !text;
  els.status.textContent = text || "";
}

// 安全渲染：只處理 ``` 程式碼區塊，其餘一律當純文字（不使用 innerHTML）
function renderContent(el, text) {
  if (el.classList.contains("md")) return renderMarkdown(el, text);
  el.textContent = "";
  const re = /```[^\n`]*\n?([\s\S]*?)(?:```|$)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) el.append(text.slice(last, m.index));
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    code.textContent = m[1].replace(/\n$/, "");
    pre.append(code);
    el.append(pre);
    last = re.lastIndex;
    if (m[0] === "") re.lastIndex++;
  }
  if (last < text.length) el.append(text.slice(last));
}

function addBubble(role, text) {
  els.messages.querySelector(".empty")?.remove();
  const div = document.createElement("div");
  div.className = `msg ${role}${role === "assistant" ? " md" : ""}`;
  renderContent(div, text);
  els.messages.append(div);
  els.messages.scrollTop = els.messages.scrollHeight;
  return div;
}

function showEmpty() {
  els.messages.textContent = "";
  const p = document.createElement("div");
  p.className = "empty";
  p.textContent = "選取網頁文字 → 右鍵 →「複製到 NEURODESK 提問」\n或直接在下方輸入問題。";
  p.style.whiteSpace = "pre-line";
  els.messages.append(p);
}

function setBusy(busy) {
  els.send.hidden = busy;
  els.stop.hidden = !busy;
  els.input.disabled = busy;
  if (!busy) els.input.focus();
}

function setSource(s) {
  source = s;
  if (s) {
    els.source.hidden = false;
    els.source.textContent = `來源：${s.title || s.url}`;
    els.source.title = s.url;
  } else {
    els.source.hidden = true;
  }
}

// ---------- 供應商 / 模型 ----------

function fillProviders() {
  els.provider.textContent = "";
  for (const id of orderedProviderIds()) {
    els.provider.add(new Option(PROVIDERS[id].label, id));
  }
  els.provider.value = settings.provider;
}

// 目前選的模型若支援思考，就顯示開關；思考過程本身不顯示，只顯示「思考中…」
const thinkCache = new Map(); // "provider|model" -> boolean
async function refreshThinkUI() {
  const id = settings.provider;
  const cfg = settings.providers[id];
  els.think.hidden = true;
  if (PROVIDERS[id].kind !== "ollama" || !cfg.model) return;
  const key = `${id}|${cfg.model}`;
  if (!thinkCache.has(key)) thinkCache.set(key, await supportsThinking(id, cfg, cfg.model));
  // 等待期間若已切換模型就不更新
  if (settings.provider !== id || settings.providers[id].model !== cfg.model) return;
  if (!thinkCache.get(key)) return;
  const off = cfg.think === "off";
  els.think.hidden = false;
  els.think.textContent = off ? "💭 思考：關" : "💭 思考：開";
  els.think.title = off
    ? "此模型支援思考模式，目前已關閉：直接回答，速度較快。點一下開啟。"
    : "此模型支援思考模式，目前開啟：會先思考再回答，較慢但可能較準確。點一下關閉。";
}

async function loadModels() {
  const id = settings.provider;
  const cfg = settings.providers[id];
  els.model.textContent = "";
  els.model.add(new Option("載入中…", ""));
  setStatus("");
  try {
    const models = await listModels(id, cfg);
    els.model.textContent = "";
    if (!models.length) {
      els.model.add(new Option("（無可用模型）", ""));
      setStatus(`${PROVIDERS[id].label} 已連線，但沒有可用的模型。請先在 ${PROVIDERS[id].label} 載入／下載模型。`);
      return;
    }
    for (const m of models) els.model.add(new Option(m, m));
    if (!models.includes(cfg.model)) {
      cfg.model = models[0];
      await saveSettings(settings);
    }
    els.model.value = cfg.model;
    refreshProfileUI();
    refreshThinkUI();
  } catch (e) {
    els.think.hidden = true;
    els.model.textContent = "";
    els.model.add(new Option(cfg.model || "（未連線）", cfg.model || ""));
    setStatus(
      PROVIDERS[id].kind === "builtin"
        ? `${PROVIDERS[id].label} 無法使用：${e.message}`
        : `無法連線到 ${PROVIDERS[id].label}（${cfg.baseUrl}）：${e.message}\n` +
            `請確認服務已啟動，且網址設定正確。` +
            (PROVIDERS[id].kind === "ollama"
              ? `\n若 Ollama 裝在 WSL：發行版沒有任何 wsl 視窗或程序連著時會自行關閉，請保持一個 wsl 程序在背景（例如 wsl --exec sleep infinity）。`
              : "")
    );
  }
}

// 思考過程：預設收合成一行，只更新字數；點開才看內容（不會一直刷畫面）
function makeThinkBlock() {
  const root = document.createElement("details");
  root.className = "think";
  const summary = document.createElement("summary");
  const body = document.createElement("div");
  body.className = "think-body";
  root.append(summary, body);
  let latest = "";
  root.addEventListener("toggle", () => {
    if (root.open) body.textContent = latest;
  });
  return {
    root,
    update(text, done) {
      latest = text;
      summary.textContent = done
        ? `💭 思考過程（${text.length} 字，點開查看）`
        : `💭 思考中…（${text.length} 字）`;
      if (root.open) body.textContent = text; // 只有展開時才更新內容
    }
  };
}

// 回覆下方的「原文」「複製」：原文可用來判斷是模型輸出的問題，還是渲染的問題
function addReplyTools(meta, bubble, raw) {
  const mk = (label, onClick) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.addEventListener("click", () => onClick(b));
    return b;
  };
  let showRaw = false;
  const rawBtn = mk("原文", (b) => {
    showRaw = !showRaw;
    bubble.classList.toggle("md", !showRaw);
    renderContent(bubble, raw);
    if (showRaw) bubble.textContent = raw;
    b.textContent = showRaw ? "排版" : "原文";
  });
  const copyBtn = mk("複製", async (b) => {
    await navigator.clipboard.writeText(raw);
    b.textContent = "已複製";
    setTimeout(() => (b.textContent = "複製"), 1200);
  });
  meta.append(" ", rawBtn, copyBtn);
}

// ---------- Ollama 模型常駐倒數 ----------
// Ollama 在每次回答「完成後」才開始計時 keep_alive（預設 5 分鐘），計時到就把模型從記憶體卸載。
// 所以：回答進行中顯示「暫停」，回答完成後從 5:00 開始倒數；換模型時歸零（舊模型已被卸載），
// 下次發問才重新開始。另外定期向 Ollama 的 /api/ps 對時，以它回報的 expires_at 為準。
const KEEP_ALIVE_MS = 5 * 60 * 1000;
const keep = { expiresAt: null, total: KEEP_ALIVE_MS, busy: false };
const fmtMMSS = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

function keepRender() {
  if (!settings) return;
  const id = settings.provider;
  const isOllama = PROVIDERS[id]?.kind === "ollama";
  els.keep.hidden = !isOllama;
  if (!isOllama) return;
  const model = settings.providers[id].model;
  const remain = keep.expiresAt ? keep.expiresAt - Date.now() : 0;
  let state;
  let label;
  let time;
  let ratio;
  if (keep.busy) {
    state = "busy";
    label = `${model} 回答中（倒數暫停，回答完成後開始）`;
    time = fmtMMSS(KEEP_ALIVE_MS);
    ratio = 1;
  } else if (remain > 0) {
    state = remain < 60000 ? "low" : "ok";
    label = `${model} 常駐記憶體中，倒數結束後自動卸載`;
    time = remain > 3600000 ? "常駐" : fmtMMSS(remain);
    ratio = Math.min(1, remain / keep.total);
  } else {
    keep.expiresAt = null;
    state = "idle";
    label = model ? `${model} 未載入（下次發問時才載入，之後常駐 5 分鐘）` : "尚未選擇模型";
    time = "00:00";
    ratio = 0;
  }
  els.keep.className = state;
  els.kaLabel.textContent = label;
  els.kaTime.textContent = time;
  els.kaFill.style.width = `${ratio * 100}%`;
}

function keepReset() {
  keep.expiresAt = null;
  keep.busy = false;
  keepRender();
}

// 以 Ollama 回報的實際狀態校正（別台電腦或指令也可能載入／卸載模型）
async function keepSync() {
  if (!settings || keep.busy) return;
  const id = settings.provider;
  if (PROVIDERS[id]?.kind !== "ollama") return;
  const cfg = settings.providers[id];
  if (!cfg.model) return;
  try {
    const list = await loadedModels(id, cfg, AbortSignal.timeout(5000));
    if (keep.busy || settings.provider !== id || settings.providers[id].model !== cfg.model) return;
    const m = list.find((x) => x.name === cfg.model);
    if (!m) {
      keep.expiresAt = null;
    } else if (m.expiresAt > Date.now()) {
      keep.expiresAt = m.expiresAt;
      keep.total = Math.max(KEEP_ALIVE_MS, m.expiresAt - Date.now());
    }
  } catch {
    // 連不上就維持本機計時
  }
  keepRender();
}

// ---------- 各模型參數與系統提示詞 ----------

const pf = {
  dlg: $("profileDlg"),
  target: $("pfTarget"),
  system: $("pfSystem"),
  hint: $("pfHint"),
  grid: $("pfGrid"),
  imp: $("pfImport")
};
const pfInputs = {};
for (const d of PARAM_DEFS) {
  const label = document.createElement("label");
  label.append(d.label);
  const input = document.createElement("input");
  input.type = "number";
  input.step = d.int ? "1" : "any";
  if (d.min !== undefined) input.min = d.min;
  if (d.max !== undefined) input.max = d.max;
  input.placeholder = "預設";
  label.append(input);
  if (d.hint) {
    const s = document.createElement("small");
    s.textContent = d.hint;
    label.append(s);
  }
  pf.grid.append(label);
  pfInputs[d.key] = input;
}

function currentProfile() {
  const id = settings.provider;
  return getProfile(settings, id, settings.providers[id].model);
}

// 有自訂內容時把 🎛 按鈕標成強調色
function refreshProfileUI() {
  const p = currentProfile();
  const custom = !!(p.systemPrompt?.trim() || Object.keys(cleanParams(p.params)).length);
  els.params.classList.toggle("custom", custom);
  els.params.title = custom ? "這個模型有自訂的參數／系統提示詞（點擊修改）" : "這個模型的參數與系統提示詞";
}

function fillProfileForm(p) {
  pf.system.value = p.systemPrompt || "";
  pf.hint.checked = p.displayHint !== false;
  for (const d of PARAM_DEFS) pfInputs[d.key].value = p.params?.[d.key] ?? "";
}

function openProfile() {
  const id = settings.provider;
  const model = settings.providers[id].model;
  if (!model) {
    setStatus("尚未選擇模型，無法設定參數。");
    return;
  }
  pf.target.textContent = `${PROVIDERS[id].label} / ${model}`;
  fillProfileForm(getProfile(settings, id, model));
  pf.imp.value = "";
  pf.dlg.showModal();
}

async function saveProfile() {
  const id = settings.provider;
  const model = settings.providers[id].model;
  const raw = {};
  for (const d of PARAM_DEFS) raw[d.key] = pfInputs[d.key].value;
  const profile = {
    systemPrompt: pf.system.value.trim(),
    displayHint: pf.hint.checked,
    params: cleanParams(raw)
  };
  const empty = !profile.systemPrompt && profile.displayHint && !Object.keys(profile.params).length;
  const key = profileKey(id, model);
  if (empty) delete settings.modelProfiles[key];
  else settings.modelProfiles[key] = profile;
  await saveSettings(settings);
  refreshProfileUI();
}

els.params.addEventListener("click", openProfile);
$("pfCancel").addEventListener("click", () => pf.dlg.close());
$("profileForm").addEventListener("submit", () => saveProfile());
$("pfReset").addEventListener("click", () => fillProfileForm({}));
$("pfImportBtn").addEventListener("click", () => {
  const { params, system } = parseModelfile(pf.imp.value);
  for (const [k, v] of Object.entries(params)) pfInputs[k].value = v;
  if (system) pf.system.value = system;
  pf.imp.value = "";
});

// ---------- 對話 ----------

async function send(text, { fromContext = false } = {}) {
  text = text.trim();
  if (!text || abortCtrl) return;
  const id = settings.provider;
  if (!settings.providers[id].model) {
    setStatus("尚未選擇模型。請確認後端已啟動並按 ↻ 重新載入。");
    return;
  }
  const profile = getProfile(settings, id, settings.providers[id].model);
  const cfg = { ...settings.providers[id], params: profile.params };

  let content = text;
  if (source && !fromContext) content = `${text}\n\n（來源：${source.title} ${source.url}）`;
  history.push({ role: "user", content });
  addBubble("user", text);
  els.input.value = "";
  setSource(null);

  const bubble = addBubble("assistant", "…");
  const meta = document.createElement("div");
  meta.className = "meta";
  bubble.after(meta);
  const t0 = performance.now();
  let tFirst = null; // 第一個輸出（含思考）
  let tAnswer = null; // 第一個正式回答
  let thinkChars = 0;
  let thinkText = "";
  let thinkEl = null;
  let retried = false; // 是否已因「只思考沒回答」自動重試
  const secs = (ms) => (ms / 1000).toFixed(1);
  const tag = `${PROVIDERS[id].label} / ${cfg.model}`; // 這則回覆是哪個後端、哪個模型產生的
  const tick = setInterval(() => {
    meta.textContent = `${tag} · ⏱ ${secs(performance.now() - t0)} 秒${retried ? "（自動重試中…）" : thinkChars && tAnswer === null ? "（思考中…）" : "…"}`;
  }, 100);
  let reply = "";
  abortCtrl = new AbortController();
  setBusy(true);
  setStatus("");
  const startModel = cfg.model; // 回答期間若換了模型，結束時就不要替新模型設定倒數
  if (PROVIDERS[id].kind === "ollama") {
    keep.busy = true; // 觸發載入／生成：倒數暫停，完成後從 5:00 開始
    keepRender();
  }

  const messages = [];
  // 這個模型有自己的系統提示詞就用它，否則用設定頁的全域提示詞
  const sys = profile.systemPrompt?.trim() || settings.systemPrompt;
  const parts = [sys, profile.displayHint === false ? "" : DISPLAY_HINT].filter(Boolean);
  if (parts.length) messages.push({ role: "system", content: parts.join("\n\n") });
  messages.push(...history);

  try {
    const hooks = { onStatus: (t) => setStatus(t) };
    const runOnce = async (runCfg) => {
      for await (const chunk of streamChat(id, runCfg, messages, abortCtrl.signal, hooks)) {
        if (tFirst === null) tFirst = performance.now() - t0;
        if (chunk.thinking) {
          if (!thinkEl) {
            thinkEl = makeThinkBlock();
            bubble.before(thinkEl.root);
            bubble.hidden = true; // 開始回答前只留一行「思考中」
          }
          thinkText += chunk.thinking;
          thinkChars = thinkText.length;
          thinkEl.update(thinkText, false);
        }
        if (chunk.content) {
          if (tAnswer === null) {
            tAnswer = performance.now() - t0;
            bubble.hidden = false;
            thinkEl?.update(thinkText, true);
          }
          reply += chunk.content;
          renderContent(bubble, reply);
        }
        els.messages.scrollTop = els.messages.scrollHeight;
      }
    };

    await runOnce(cfg);

    // 只思考、沒有最終回答：自動關閉思考重試一次（只限一次）
    if (!reply && thinkChars && !abortCtrl.signal.aborted && PROVIDERS[id].kind === "ollama" && cfg.think !== "off") {
      retried = true;
      thinkEl?.update(thinkText, true);
      bubble.hidden = false;
      renderContent(bubble, "↻ 模型只思考、沒有給出回答，正在關閉思考並自動重試一次…");
      tAnswer = null;
      await runOnce({ ...cfg, think: "off" });
    }

    bubble.hidden = false;
    if (!reply) {
      renderContent(
        bubble,
        retried
          ? "（已自動關閉思考重試一次，模型仍沒有給出回答。請換一個較大的模型，或把問題寫得更具體後再試。）"
          : thinkChars
            ? "（模型只思考，沒有給出最終回答。可點上方「💭 思考」關閉後再試）"
            : "（沒有收到回覆）"
      );
    }
  } catch (e) {
    if (e.name === "AbortError") {
      if (!reply) bubble.remove();
    } else {
      bubble.hidden = false;
      const hint =
        e instanceof TypeError
          ? "\n與後端的連線中斷，後端可能已崩潰或記憶體（顯存）不足。請查看後端日誌，或改用較小的模型。"
          : "";
      const text = `錯誤：${e.message}${hint}`;
      if (reply) {
        // 已收到的內容照常顯示，錯誤另外標示，不把整則回覆染紅
        const err = document.createElement("div");
        err.className = "msg error";
        err.textContent = text;
        meta.before(err);
      } else {
        bubble.classList.add("error");
        renderContent(bubble, text);
      }
    }
  } finally {
    clearInterval(tick);
    if (PROVIDERS[id].kind === "ollama") {
      keep.busy = false;
      // 有收到任何輸出代表模型已載入，Ollama 從現在起計 5 分鐘
      if (tFirst !== null && settings.provider === id && settings.providers[id].model === startModel) {
        keep.expiresAt = Date.now() + KEEP_ALIVE_MS;
        keep.total = KEEP_ALIVE_MS;
      }
      keepRender();
      setTimeout(keepSync, 1500); // 隨後向 Ollama 對時
    }
    bubble.hidden = false;
    thinkEl?.update(thinkText, true);
    const total = performance.now() - t0;
    const stopped = abortCtrl?.signal.aborted ? "（已停止）" : "";
    meta.textContent =
      `${tag} · ⏱ 總計 ${secs(total)} 秒` +
      (tFirst !== null ? `（首字 ${secs(tFirst)} 秒` : "") +
      (thinkChars && tAnswer !== null ? `，開始回答 ${secs(tAnswer)} 秒（含思考）` : "") +
      (tFirst !== null ? "）" : "") +
      (retried ? "（已自動關閉思考重試）" : "") +
      stopped;
    if (reply) addReplyTools(meta, bubble, reply);
    if (reply) history.push({ role: "assistant", content: reply });
    abortCtrl = null;
    setBusy(false);
  }
}

// ---------- 右鍵「複製到 NEURODESK 提問」 ----------

async function consumePending() {
  const { pending } = await chrome.storage.session.get("pending");
  if (!pending) return;
  await chrome.storage.session.remove("pending");
  if (abortCtrl) return;

  const quote = pending.text
    .split("\n")
    .map((l) => "> " + l)
    .join("\n");
  setSource({ title: pending.title, url: pending.url });

  if (settings.autoSend) {
    await send(`請解釋或摘要以下內容：\n\n${quote}`);
  } else {
    els.input.value = `${quote}\n\n`;
    els.input.focus();
    els.input.setSelectionRange(els.input.value.length, els.input.value.length);
  }
}

// ---------- 事件 ----------

els.send.addEventListener("click", () => send(els.input.value));
els.stop.addEventListener("click", () => abortCtrl?.abort());
els.input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send(els.input.value);
  }
});
els.clear.addEventListener("click", () => {
  abortCtrl?.abort();
  history = [];
  showEmpty();
  setSource(null);
});
els.settings.addEventListener("click", () => chrome.runtime.openOptionsPage());
els.refresh.addEventListener("click", loadModels);
els.provider.addEventListener("change", async () => {
  const prev = settings.provider;
  abortCtrl?.abort();
  unloadModel(prev, settings.providers[prev], settings.providers[prev].model); // 離開 Ollama 時釋放記憶體
  settings.provider = els.provider.value;
  keepReset(); // 換後端：倒數歸零
  await saveSettings(settings);
  await loadModels();
  keepSync();
});
els.model.addEventListener("change", async () => {
  const p = settings.provider;
  const prevModel = settings.providers[p].model;
  if (prevModel !== els.model.value) {
    abortCtrl?.abort(); // 先中止進行中的回覆，否則卸載後會被它重新載入
    unloadModel(p, settings.providers[p], prevModel); // 換模型前先 stop 舊模型
  }
  settings.providers[p].model = els.model.value;
  if (prevModel !== els.model.value) keepReset(); // 換模型：倒數歸零，下次發問才重新開始
  await saveSettings(settings);
  refreshProfileUI();
  refreshThinkUI();
  keepSync();
});
els.think.addEventListener("click", async () => {
  const cfg = settings.providers[settings.provider];
  cfg.think = cfg.think === "off" ? "default" : "off";
  await saveSettings(settings);
  refreshThinkUI();
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === "session" && changes.pending?.newValue) consumePending();
  if (area === "local" && changes.settings) {
    const prev = settings;
    settings = await getSettings();
    const p = settings.provider;
    fillProviders(); // 設定頁可能新增／刪除／改名了 Ollama 位址
    if (
      prev.provider !== p ||
      prev.providers[p]?.baseUrl !== settings.providers[p].baseUrl ||
      prev.providers[p]?.apiKey !== settings.providers[p].apiKey
    ) {
      els.provider.value = p;
      loadModels();
    } else {
      refreshProfileUI();
      refreshThinkUI();
    }
  }
});

// ---------- 啟動 ----------

(async function init() {
  settings = await getSettings();
  els.hint.textContent = `v${chrome.runtime.getManifest().version} · 本機執行`;
  fillProviders();
  showEmpty();
  els.input.focus();
  setInterval(keepRender, 1000); // 每秒更新倒數
  setInterval(keepSync, 20000); // 每 20 秒向 Ollama 對時
  await loadModels();
  keepSync();
  await consumePending();
})();
