import {
  PROVIDERS,
  DYNAMIC_DEFAULT,
  getSettings,
  saveSettings,
  listModels,
  ensureHostPermission,
  normalizeBaseUrl,
  syncOriginRule,
  newOllamaId,
  registerProviders,
  orderedProviderIds
} from "./providers.js";

const $ = (id) => document.getElementById(id);
const msg = $("msg");
let settings;
let selOllama = "ollama"; // Ollama 卡片目前正在編輯的是哪一台
const labelOf = (id) => PROVIDERS[id]?.label ?? id;
const ollamaIds = () => orderedProviderIds().filter((id) => PROVIDERS[id].kind === "ollama");

function say(text, cls = "") {
  msg.textContent = text;
  msg.className = cls;
}

function explainError(e, p) {
  if (e.name === "TimeoutError") {
    return "8 秒內沒有回應。請確認 IP 與埠號正確、對方電腦已開機，且防火牆有放行該埠。";
  }
  if (e instanceof TypeError) {
    return (
      "無法連到該位址。請確認：①網址正確；②對方的 " +
      p.label +
      " 有監聽所有網卡（Ollama 需設定 OLLAMA_HOST=0.0.0.0）；③防火牆放行該埠。"
    );
  }
  return e.message;
}

function field(labelText, input) {
  const label = document.createElement("label");
  label.textContent = labelText;
  return [label, input];
}

function input(type, id, value, placeholder = "") {
  return Object.assign(document.createElement("input"), { type, id, value: value ?? "", placeholder });
}

function button(text, className = "secondary") {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  b.className = className;
  return b;
}

// 把畫面上目前填的內容讀回 settings（切換、新增、刪除前呼叫，才不會丟掉還沒儲存的編輯）
function collectFields() {
  for (const id of Object.keys(settings.providers)) {
    if (PROVIDERS[id]?.kind === "builtin" || PROVIDERS[id]?.kind === "ollama") continue;
    const url = document.getElementById(`url-${id}`);
    if (!url) continue;
    settings.providers[id].baseUrl = normalizeBaseUrl(url.value);
    settings.providers[id].apiKey = document.getElementById(`key-${id}`).value.trim();
  }
  // Ollama 卡片：只有「目前選到的那一台」的欄位在畫面上
  const cur = settings.providers[selOllama];
  if (cur && $("o-url")) {
    cur.baseUrl = normalizeBaseUrl($("o-url").value);
    cur.apiKey = $("o-key").value.trim();
    cur.name = $("o-name").value.trim();
    cur.think = $("o-think").value;
  }
  settings.provider = $("provider").value || settings.provider;
  settings.systemPrompt = $("systemPrompt").value;
  settings.autoSend = $("autoSend").checked;
}

function renderProviderSelect() {
  const sel = $("provider");
  sel.textContent = "";
  for (const id of orderedProviderIds()) sel.add(new Option(PROVIDERS[id].label, id));
  if (!PROVIDERS[settings.provider]) settings.provider = "ollama";
  sel.value = settings.provider;
}

// ---- Ollama 卡片：一張卡片，用下拉選單切換要編輯哪一台 ----
function fillOllamaSelect(sel) {
  sel.textContent = "";
  for (const id of ollamaIds()) {
    sel.add(new Option(PROVIDERS[id].label + (settings.provider === id ? "　✓ 使用中" : ""), id));
  }
  sel.value = selOllama;
}

function buildOllamaCard(wrap) {
  if (!settings.providers[selOllama]) selOllama = "ollama";
  const p = PROVIDERS[selOllama];
  const cfg = settings.providers[selOllama];

  const fs = document.createElement("fieldset");
  const lg = document.createElement("legend");
  lg.textContent = "Ollama";
  fs.append(lg);

  // 選擇列：下拉選單 + 新增 + 刪除
  const pick = document.createElement("div");
  pick.className = "row";
  const sel = document.createElement("select");
  sel.id = "ollamaSel";
  sel.style.flex = "1";
  fillOllamaSelect(sel);
  sel.addEventListener("change", () => {
    collectFields();
    selOllama = sel.value;
    renderAll();
  });
  const add = button("＋ 新增");
  add.addEventListener("click", () => {
    collectFields();
    const id = newOllamaId();
    settings.providers[id] = { ...DYNAMIC_DEFAULT };
    registerProviders(settings);
    selOllama = id;
    renderAll();
    $("o-name")?.focus();
    say("已新增一台 Ollama，填好後按「儲存」。");
  });
  const del = button("刪除", "secondary danger");
  del.style.marginLeft = "0";
  del.disabled = selOllama === "ollama"; // 預設那台不可刪
  del.title = del.disabled ? "預設的 Ollama 不能刪除" : "";
  del.addEventListener("click", () => {
    if (!confirm(`刪除「${p.label}」？（按「儲存」後才會生效）`)) return;
    collectFields();
    delete settings.providers[selOllama];
    registerProviders(settings);
    if (settings.provider === selOllama) settings.provider = "ollama";
    selOllama = "ollama";
    renderAll();
    say("已從畫面移除，按「儲存」後才會生效。");
  });
  pick.append(sel, add, del);
  fs.append(pick);

  // 這台是不是主畫面正在使用的？
  const useRow = document.createElement("div");
  useRow.className = "row";
  const useInfo = document.createElement("span");
  useInfo.className = "note";
  if (settings.provider === selOllama) {
    useInfo.textContent = "✓ 主畫面目前使用這一台";
    useRow.append(useInfo);
  } else {
    useInfo.textContent = `主畫面目前使用的是「${labelOf(settings.provider)}」`;
    const use = button("改用這一台");
    use.addEventListener("click", () => {
      collectFields();
      settings.provider = selOllama;
      renderAll();
      say("已設為目前使用，按「儲存」後生效。");
    });
    useRow.append(useInfo, use);
  }
  fs.append(useRow);

  // 欄位
  const name = input("text", "o-name", cfg.name, "例如：書房主機");
  name.addEventListener("change", () => {
    // 改名後立刻更新所有下拉選單的顯示
    collectFields();
    registerProviders(settings);
    renderProviderSelect();
    fillOllamaSelect($("ollamaSel"));
  });
  const url = input("text", "o-url", cfg.baseUrl, "例如：http://192.168.1.100:11434");
  const key = input("password", "o-key", cfg.apiKey, "選填");
  const think = document.createElement("select");
  think.id = "o-think";
  think.add(new Option("依模型預設（思考型模型會先思考，較慢）", "default"));
  think.add(new Option("關閉思考（回答較快；不支援的模型會自動忽略）", "off"));
  think.value = cfg.think || "default";
  fs.append(
    ...field("名稱（顯示在選單，選填，例如：Ubuntu 159）", name),
    ...field("API 網址", url),
    ...field("API Key", key),
    ...field("思考模式（qwen3.5、gemma4 等思考型模型）", think)
  );

  fs.append(testRow(selOllama, p, url, key));
  wrap.append(fs);
}

// 「測試連線」按鈕與結果（結果顯示在按鈕旁，不放在頁面最下方）
function testRow(id, p, url, key) {
  const row = document.createElement("div");
  row.className = "row";
  const test = button("測試連線");
  const result = document.createElement("span");
  result.className = "test-result";
  const sayHere = (text, cls = "") => {
    result.textContent = text;
    result.className = `test-result ${cls}`;
  };
  test.addEventListener("click", async () => {
    sayHere("測試中…（最多等 8 秒）");
    try {
      const baseUrl = normalizeBaseUrl(url.value);
      if (!baseUrl) throw new Error("請先輸入 API 網址");
      url.value = baseUrl; // 顯示補完後的網址（例如補上 http://）
      // permissions.request 必須緊接在點擊之後呼叫，所以放在第一個 await
      if (!(await ensureHostPermission(baseUrl))) {
        throw new Error("未授權存取該網址（瀏覽器的權限視窗按了「拒絕」或被關閉）");
      }
      await syncOriginRule([baseUrl]); // 讓這個主機的請求不帶 Origin，避免 Ollama 回 403
      const models = await listModels(id, { baseUrl, apiKey: key.value.trim() }, AbortSignal.timeout(8000));
      const names = models.slice(0, 6).join("、") + (models.length > 6 ? "…" : "");
      sayHere(`連線成功，找到 ${models.length} 個模型${models.length ? `：${names}` : ""}`, "ok");
    } catch (e) {
      sayHere(`連線失敗：${explainError(e, p)}`, "bad");
    }
  });
  row.append(test, result);
  return row;
}

function buildProviderBlocks() {
  const wrap = $("providers");
  wrap.textContent = "";
  let ollamaDone = false;
  for (const id of orderedProviderIds()) {
    const p = PROVIDERS[id];

    if (p.kind === "ollama") {
      if (!ollamaDone) buildOllamaCard(wrap); // 所有 Ollama 共用一張卡片
      ollamaDone = true;
      continue;
    }

    const cfg = settings.providers[id];
    const fs = document.createElement("fieldset");
    const lg = document.createElement("legend");
    lg.textContent = p.label;
    fs.append(lg);

    if (p.kind === "builtin") {
      const note = document.createElement("p");
      note.className = "note";
      note.textContent =
        "使用 Chrome 內建的 Gemini Nano，完全離線、不需設定。需要 Chrome 138+，並在 chrome://flags 啟用 " +
        "「Prompt API for Gemini Nano」；第一次使用會自動下載模型。";
      const test = button("檢查可用性");
      test.addEventListener("click", async () => {
        try {
          await listModels(id, {});
          say(`${p.label} 可用（${await LanguageModel.availability()}）。`, "ok");
        } catch (e) {
          say(e.message, "bad");
        }
      });
      fs.append(note, test);
      wrap.append(fs);
      continue;
    }

    const url = input("text", `url-${id}`, cfg.baseUrl);
    const key = input("password", `key-${id}`, cfg.apiKey, "選填");
    fs.append(...field("API 網址", url), ...field("API Key", key), testRow(id, p, url, key));
    wrap.append(fs);
  }
}

function renderAll() {
  renderProviderSelect();
  buildProviderBlocks();
}

async function init() {
  $("ver").textContent = `v${chrome.runtime.getManifest().version}`;
  settings = await getSettings();
  selOllama = PROVIDERS[settings.provider]?.kind === "ollama" ? settings.provider : "ollama";
  $("systemPrompt").value = settings.systemPrompt;
  $("autoSend").checked = settings.autoSend;
  renderAll();
}

// 上方「預設 AI 後端」下拉改變時，Ollama 卡片的「使用中」標記要同步
$("provider").addEventListener("change", () => {
  settings.provider = $("provider").value;
  if (PROVIDERS[settings.provider]?.kind === "ollama") {
    collectFields();
    selOllama = settings.provider;
  }
  buildProviderBlocks();
});

$("save").addEventListener("click", async () => {
  try {
    collectFields();

    // 位址不可空白（新增後沒填的請刪除）
    for (const [id, cfg] of Object.entries(settings.providers)) {
      if (PROVIDERS[id]?.kind === "builtin") continue;
      let problem = "";
      if (!cfg.baseUrl) problem = "API 網址是空的。請填入位址，或刪除這一台。";
      else {
        try {
          new URL(cfg.baseUrl);
        } catch {
          problem = `API 網址格式不正確（${cfg.baseUrl}）。`;
        }
      }
      if (problem) {
        if (PROVIDERS[id]?.kind === "ollama") {
          selOllama = id; // 切到有問題的那一台，方便直接修正
          buildProviderBlocks();
        }
        throw new Error(`${labelOf(id)}：${problem}`);
      }
    }

    // 一次要完所有非本機來源的權限（permissions.request 只能在使用者點擊後的第一個 await 呼叫，
    // 所以先做完同步的整理再呼叫一次）
    const origins = [
      ...new Set(
        Object.entries(settings.providers)
          .filter(([id]) => PROVIDERS[id]?.kind !== "builtin")
          .map(([, cfg]) => {
            try {
              const x = new URL(cfg.baseUrl);
              return x.hostname === "localhost" || x.hostname === "127.0.0.1" ? null : `${x.protocol}//${x.hostname}/*`;
            } catch {
              return null;
            }
          })
          .filter(Boolean)
      )
    ];
    if (origins.length && !(await chrome.permissions.request({ origins }))) {
      throw new Error("未授權存取區網主機，設定未儲存。");
    }

    registerProviders(settings);
    await saveSettings(settings);
    await syncOriginRule();
    renderAll();
    say("已儲存。", "ok");
  } catch (e) {
    console.error(e);
    // 附上出錯位置，回報問題時比較好查
    const where = (e.stack || "").split("\n").find((l) => l.includes("options.js") || l.includes("providers.js"));
    say(where && !(e.message || "").includes("：") ? `${e.message}\n${where.trim()}` : e.message, "bad");
  }
});

init();
