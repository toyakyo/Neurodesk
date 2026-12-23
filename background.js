import { syncOriginRule } from "./providers.js";

const MENU_ID = "neurodesk-ask";
const APP_URL = chrome.runtime.getURL("app.html");

// 移除對已設定主機（本機與區網）請求的 Origin 標頭，使用者就不需要設定 OLLAMA_ORIGINS。
// 規則是 session 規則，瀏覽器重啟後會消失，所以每次背景程式啟動、設定變更時都重建。
const refreshOriginRule = () => syncOriginRule().catch(console.error);

// 已有 Neurodesk 分頁就切過去，沒有才開新的。
async function openApp() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ["TAB"] });
  const existing = contexts.find((c) => c.documentUrl?.startsWith(APP_URL) && c.tabId >= 0);
  if (existing) {
    await chrome.tabs.update(existing.tabId, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: APP_URL });
  }
}

function createMenu() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: "複製到 NEURODESK 提問",
      contexts: ["selection"]
    });
  });
}

chrome.runtime.onInstalled.addListener(createMenu);
refreshOriginRule();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings) refreshOriginRule();
});

chrome.action.onClicked.addListener(() => openApp().catch(console.error));

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ID) return;
  // 先存內容再切換分頁：新分頁載入時會讀取；已開啟的分頁則由 storage 變更事件接收。
  await chrome.storage.session.set({
    pending: {
      text: info.selectionText || "",
      title: tab?.title || "",
      url: info.pageUrl || tab?.url || "",
      ts: Date.now()
    }
  });
  await openApp();
});
