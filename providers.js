// 共用：設定存取 + 三種本地 AI 後端（Ollama / LM Studio / Jan）的 API 封裝

export const PROVIDERS = {
  ollama: { label: "Ollama", kind: "ollama", baseUrl: "http://localhost:11434" },
  lmstudio: { label: "LM Studio", kind: "openai", baseUrl: "http://localhost:1234/v1" },
  jan: { label: "Jan", kind: "openai", baseUrl: "http://localhost:1337/v1" },
  nano: { label: "Chrome Nano", kind: "builtin", baseUrl: "" }
};

export const DEFAULT_SETTINGS = {
  provider: "ollama",
  providers: {
    ollama: { baseUrl: PROVIDERS.ollama.baseUrl, model: "", apiKey: "", think: "default" },
    lmstudio: { baseUrl: PROVIDERS.lmstudio.baseUrl, model: "", apiKey: "" },
    jan: { baseUrl: PROVIDERS.jan.baseUrl, model: "", apiKey: "" },
    nano: { baseUrl: "", model: "gemini-nano", apiKey: "" }
  },
  systemPrompt: "你是 Neurodesk，一個在本機執行的 AI 助手。請用使用者提問的語言回答，簡潔準確。",
  autoSend: false,
  // 各模型自己的參數與系統提示詞，key 為 "後端id::模型名"（見 profileKey）
  modelProfiles: {}
};

// ---- 各模型參數 ----
// 欄位留空＝不送出，由後端／模型本身的預設值決定（Ollama 會用 Modelfile 裡的值）。
export const PARAM_DEFS = [
  { key: "num_ctx", label: "上下文長度 num_ctx", int: true, min: 256, hint: "Ollama 專用；越大越吃顯存" },
  { key: "temperature", label: "溫度 temperature", min: 0, max: 5, hint: "越高越發散" },
  { key: "top_p", label: "top_p", min: 0, max: 1 },
  { key: "top_k", label: "top_k", int: true, min: 0 },
  { key: "min_p", label: "min_p", min: 0, max: 1 },
  { key: "repeat_penalty", label: "重複懲罰 repeat_penalty", min: 0, max: 5 },
  { key: "num_predict", label: "最大輸出 num_predict", int: true, min: -2, hint: "-1 不限制" }
];

export const profileKey = (providerId, model) => `${providerId}::${model}`;

export function getProfile(settings, providerId, model) {
  return settings.modelProfiles?.[profileKey(providerId, model)] || {};
}

// 只留下有填且為數字的參數
export function cleanParams(raw = {}) {
  const out = {};
  for (const d of PARAM_DEFS) {
    const v = raw[d.key];
    if (v === "" || v === null || v === undefined) continue;
    const n = Number(v);
    if (Number.isFinite(n)) out[d.key] = d.int ? Math.round(n) : n;
  }
  return out;
}

// 解析 Ollama Modelfile（只取 PARAMETER 與 SYSTEM），讓使用者可以直接貼上現成的 Modelfile
export function parseModelfile(text) {
  const params = {};
  let system = null;
  const known = new Set(PARAM_DEFS.map((d) => d.key));
  const lines = text.replace(/\r/g, "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    let m = line.match(/^PARAMETER\s+(\w+)\s+(\S+)/i);
    if (m && known.has(m[1].toLowerCase())) {
      params[m[1].toLowerCase()] = m[2];
      continue;
    }
    m = line.match(/^SYSTEM\s+([\s\S]*)$/i);
    if (m) {
      let rest = m[1];
      if (rest.startsWith('"""')) {
        rest = rest.slice(3);
        const buf = [];
        while (true) {
          const end = rest.indexOf('"""');
          if (end >= 0) {
            buf.push(rest.slice(0, end));
            break;
          }
          buf.push(rest);
          if (++i >= lines.length) break;
          rest = lines[i];
        }
        system = buf.join("\n").trim();
      } else {
        system = rest.replace(/^"|"$/g, "").trim();
      }
    }
  }
  return { params: cleanParams(params), system };
}

// ---- 多台 Ollama ----
// 內建四個後端（STATIC_IDS）之外，使用者可新增任意數量的 Ollama 位址，id 形如 "ollama-xxxx"，
// 存在 settings.providers 中（kind: "ollama"）。getSettings() 會把它們登錄進 PROVIDERS，
// 其他程式碼就能照舊用 PROVIDERS[id].label / .kind 取得資訊。
const STATIC_IDS = Object.keys(PROVIDERS);
export const DYNAMIC_DEFAULT = { baseUrl: "", model: "", apiKey: "", think: "default", kind: "ollama", name: "" };

export function newOllamaId() {
  return `ollama-${Date.now().toString(36)}${Math.floor(Math.random() * 36).toString(36)}`;
}

function hostLabel(url) {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

export function registerProviders(settings) {
  for (const id of Object.keys(PROVIDERS)) {
    if (PROVIDERS[id].dynamic && !settings.providers[id]) delete PROVIDERS[id];
  }
  for (const [id, cfg] of Object.entries(settings.providers)) {
    const isStatic = STATIC_IDS.includes(id);
    if (isStatic && PROVIDERS[id].kind !== "ollama") continue;
    const name = (cfg.name || "").trim();
    const label = name
      ? `Ollama · ${name}`
      : isStatic
        ? "Ollama"
        : `Ollama · ${hostLabel(cfg.baseUrl) || "新位址"}`;
    if (isStatic) PROVIDERS[id].label = label;
    else PROVIDERS[id] = { label, kind: "ollama", baseUrl: cfg.baseUrl, dynamic: true };
  }
}

// 下拉選單用的排序：Ollama（含多台）→ OpenAI 相容（LM Studio、Jan）→ 內建
export function orderedProviderIds() {
  const rank = { ollama: 0, openai: 1, builtin: 2 };
  return Object.keys(PROVIDERS)
    .map((id, i) => ({ id, i }))
    .sort((a, b) => rank[PROVIDERS[a.id].kind] - rank[PROVIDERS[b.id].kind] || a.i - b.i)
    .map((x) => x.id);
}

export async function getSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  const s = settings || {};
  const merged = {
    ...DEFAULT_SETTINGS,
    ...s,
    providers: {},
    modelProfiles: { ...(s.modelProfiles || {}) }
  };
  for (const id of STATIC_IDS) {
    merged.providers[id] = { ...DEFAULT_SETTINGS.providers[id], ...(s.providers?.[id] || {}) };
  }
  for (const [id, cfg] of Object.entries(s.providers || {})) {
    if (!STATIC_IDS.includes(id) && cfg?.kind === "ollama") {
      merged.providers[id] = { ...DYNAMIC_DEFAULT, ...cfg };
    }
  }
  registerProviders(merged);
  if (!PROVIDERS[merged.provider]) merged.provider = DEFAULT_SETTINGS.provider;
  return merged;
}

export function saveSettings(settings) {
  return chrome.storage.local.set({ settings });
}

function base(cfg) {
  return cfg.baseUrl.replace(/\/+$/, "");
}

function headers(cfg, json) {
  const h = {};
  if (json) h["Content-Type"] = "application/json";
  if (cfg.apiKey) h["Authorization"] = `Bearer ${cfg.apiKey}`;
  return h;
}

async function ensureOk(res) {
  if (res.ok) return;
  let detail = "";
  try {
    detail = (await res.text()).slice(0, 300);
  } catch {}
  throw new Error(`HTTP ${res.status} ${res.statusText}${detail ? " — " + detail : ""}`);
}

// 這個模型是否支援「思考模式」。目前只有 Ollama 的 /api/show 會回報能力清單。
export async function supportsThinking(providerId, cfg, model, signal) {
  if (PROVIDERS[providerId].kind !== "ollama" || !model) return false;
  try {
    const res = await fetch(`${base(cfg)}/api/show`, {
      method: "POST",
      headers: headers(cfg, true),
      body: JSON.stringify({ model }),
      signal
    });
    if (!res.ok) return false;
    const data = await res.json();
    return Array.isArray(data.capabilities) && data.capabilities.includes("thinking");
  } catch {
    return false;
  }
}

// 目前載入在 Ollama 記憶體中的模型，以及各自的到期時間（/api/ps 的 expires_at）。
export async function loadedModels(providerId, cfg, signal) {
  if (PROVIDERS[providerId].kind !== "ollama") return [];
  const res = await fetch(`${base(cfg)}/api/ps`, { headers: headers(cfg), signal });
  await ensureOk(res);
  const data = await res.json();
  return (data.models || []).map((m) => ({
    name: m.name || m.model,
    expiresAt: Date.parse(m.expires_at) || 0
  }));
}

// 請 Ollama 立刻把指定模型從記憶體卸載（等同 `ollama stop`）。其他後端自行管理，不處理。
export async function unloadModel(providerId, cfg, model) {
  if (PROVIDERS[providerId].kind !== "ollama" || !model) return;
  try {
    await fetch(`${base(cfg)}/api/generate`, {
      method: "POST",
      headers: headers(cfg, true),
      body: JSON.stringify({ model, keep_alive: 0 })
    });
  } catch {
    // 服務沒開就不用卸載
  }
}

async function builtinAvailability() {
  if (typeof LanguageModel === "undefined") {
    throw new Error(
      "此 Chrome 不支援內建 Prompt API。請使用 Chrome 138 以上，並在 chrome://flags 啟用\n" +
        "「Prompt API for Gemini Nano」與「Enables optimization guide on device」後重新啟動。"
    );
  }
  const a = await LanguageModel.availability();
  if (a === "unavailable") {
    throw new Error(
      "Gemini Nano 在此裝置不可用（需要足夠磁碟空間與支援的硬體）。\n" +
        "可到 chrome://on-device-internals 查看狀態。"
    );
  }
  return a; // "available" | "downloadable" | "downloading"
}

export async function listModels(providerId, cfg, signal) {
  const kind = PROVIDERS[providerId].kind;
  if (kind === "builtin") {
    await builtinAvailability();
    return ["gemini-nano"];
  }
  if (kind === "ollama") {
    const res = await fetch(`${base(cfg)}/api/tags`, { headers: headers(cfg), signal });
    await ensureOk(res);
    const data = await res.json();
    return (data.models || []).map((m) => m.name);
  }
  const res = await fetch(`${base(cfg)}/models`, { headers: headers(cfg), signal });
  await ensureOk(res);
  const data = await res.json();
  return (data.data || []).map((m) => m.id);
}

// 非同步產生器：逐段 yield { content } 或 { thinking }（思考型模型會先吐出思考過程）
export async function* streamChat(providerId, cfg, messages, signal, hooks = {}) {
  const kind = PROVIDERS[providerId].kind;
  if (kind === "builtin") {
    yield* streamBuiltin(messages, signal, hooks);
    return;
  }
  const url = kind === "ollama" ? `${base(cfg)}/api/chat` : `${base(cfg)}/chat/completions`;
  const post = (body) =>
    fetch(url, { method: "POST", headers: headers(cfg, true), body: JSON.stringify(body), signal });

  const body = { model: cfg.model, messages, stream: true };
  const p = cleanParams(cfg.params);
  if (kind === "ollama") {
    if (Object.keys(p).length) body.options = p;
  } else {
    // OpenAI 相容後端（LM Studio、Jan）：不認得的欄位會被忽略
    const { num_ctx, num_predict, ...rest } = p;
    Object.assign(body, rest);
    if (num_predict !== undefined && num_predict > 0) body.max_tokens = num_predict;
  }
  const thinkOff = kind === "ollama" && cfg.think === "off";
  if (thinkOff) body.think = false;
  let res = await post(body);
  if (!res.ok && thinkOff) {
    // 不支援思考的模型可能拒絕 think 參數，去掉後重試
    const text = await res.text().catch(() => "");
    if (/think/i.test(text)) {
      delete body.think;
      res = await post(body);
    } else {
      throw new Error(`HTTP ${res.status} ${res.statusText} — ${text.slice(0, 300)}`);
    }
  }
  await ensureOk(res);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const c = parseLine(kind, line);
      if (c.thinking) yield { thinking: c.thinking };
      if (c.content) yield { content: c.content };
      if (c.done) return;
    }
  }
  const tail = buf.trim();
  if (tail) {
    const c = parseLine(kind, tail);
    if (c.thinking) yield { thinking: c.thinking };
    if (c.content) yield { content: c.content };
  }
}

// Chrome 內建 Gemini Nano（Prompt API）。最後一則訊息當作本次提問，其餘當作 initialPrompts。
async function* streamBuiltin(messages, signal, hooks) {
  const state = await builtinAvailability();
  const last = messages[messages.length - 1];
  const initialPrompts = messages.slice(0, -1);
  const session = await LanguageModel.create({
    initialPrompts: initialPrompts.length ? initialPrompts : undefined,
    signal,
    monitor(m) {
      // 模型已在本機時，Chrome 仍會送出 loaded=1 的事件（只是載入記憶體），不算下載
      if (state === "available") return;
      m.addEventListener("downloadprogress", (e) => {
        hooks.onStatus?.(`正在下載 Gemini Nano… ${Math.round(e.loaded * 100)}%`);
      });
    }
  });
  hooks.onStatus?.("");
  try {
    for await (const chunk of session.promptStreaming(last.content, { signal })) {
      yield { content: chunk };
    }
  } finally {
    session.destroy();
  }
}

// 回傳 { content?, thinking?, done? }
function parseLine(kind, line) {
  try {
    if (kind === "ollama") {
      const j = JSON.parse(line);
      if (j.error) throw new Error(j.error);
      return { content: j.message?.content, thinking: j.message?.thinking, done: !!j.done };
    }
    if (!line.startsWith("data:")) return {};
    const payload = line.slice(5).trim();
    if (payload === "[DONE]") return { done: true };
    const j = JSON.parse(payload);
    if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
    const d = j.choices?.[0]?.delta || {};
    return { content: d.content, thinking: d.reasoning_content ?? d.reasoning };
  } catch (e) {
    if (e instanceof SyntaxError) return {};
    throw e;
  }
}

// 補上缺少的 http://、去掉結尾斜線（使用者常只輸入 192.168.1.100:11434）
export function normalizeBaseUrl(raw) {
  let u = (raw || "").trim();
  if (!u) return u;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = `http://${u}`;
  return u.replace(/\/+$/, "");
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

// Ollama 預設拒絕帶 chrome-extension:// Origin 的請求（403），而區網主機通常沒有設定 OLLAMA_ORIGINS。
// 對「由本擴充功能發出、目標是已設定主機」的請求移除 Origin 標頭。
// 已設定主機＝各後端目前儲存的網址，加上 extraUrls（設定頁測試連線時尚未儲存的網址）。
export async function syncOriginRule(extraUrls = []) {
  const settings = await getSettings();
  const hosts = new Set(["localhost", "127.0.0.1"]);
  for (const cfg of Object.values(settings.providers)) {
    const h = hostOf(cfg.baseUrl);
    if (h) hosts.add(h);
  }
  for (const u of extraUrls) {
    const h = hostOf(u);
    if (h) hosts.add(h);
  }
  const old = await chrome.declarativeNetRequest.getSessionRules();
  const addRules = [...hosts].map((h, i) => ({
    id: i + 1,
    priority: 1,
    action: { type: "modifyHeaders", requestHeaders: [{ header: "origin", operation: "remove" }] },
    condition: {
      initiatorDomains: [chrome.runtime.id],
      urlFilter: `||${h}^`,
      resourceTypes: ["xmlhttprequest"]
    }
  }));
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: old.map((r) => r.id),
    addRules
  });
}

// 若主機不是本機，向使用者要求該來源的存取權限
export async function ensureHostPermission(url) {
  if (!url) return true; // 內建模型沒有網址
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new Error("網址格式不正確");
  }
  if (u.hostname === "localhost" || u.hostname === "127.0.0.1") return true;
  return chrome.permissions.request({ origins: [`${u.protocol}//${u.hostname}/*`] });
}
