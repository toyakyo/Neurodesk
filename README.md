# Neurodesk

本地 AI 助手 Chrome 擴充功能（Manifest V3）。可選擇 Ollama、LM Studio、Jan 作為後端，並提供網頁右鍵選單「複製到 NEURODESK 提問」。

## 安裝
1. 到 [Releases](https://github.com/toyakyo/Neurodesk/releases/latest) 下載 `Neurodesk-版本號.zip` 並解壓縮到固定位置（或直接 clone 本專案）。
2. 開啟 `chrome://extensions`，打開右上角「開發人員模式」。
3. 按「載入未封裝項目」，選擇解壓縮後的資料夾。
4. 點工具列的 Neurodesk 圖示，會開啟（或切換到）Neurodesk 分頁。

## 使用
- 在網頁選取文字 → 右鍵 →「複製到 NEURODESK 提問」，Neurodesk 分頁會開啟（或切換過去），文字以引用格式帶入輸入框，補上問題後按 Enter。
- 分頁上方可切換後端與模型；⚙ 進入設定（網址、API Key、系統提示詞、是否自動送出）。

## 後端準備
| 後端 | 預設網址 | 需要做的事 |
|---|---|---|
| Ollama | `http://localhost:11434` | 啟動 Ollama 並已 `ollama pull` 模型 |
| LM Studio | `http://localhost:1234/v1` | Developer 分頁啟動 Local Server 並載入模型 |
| Jan | `http://localhost:1337/v1` | 啟用 Local API Server；若設了 API Key，於設定頁填入 |

擴充功能會移除對本機請求的 `Origin` 標頭，所以 Ollama 不必再設定 `OLLAMA_ORIGINS`。

## License 授權

Licensed under the [GNU General Public License v3.0](LICENSE) (GPL-3.0). Copyright 2026 Toya Kyo (Go-OnSoft)  
本專案以 [GNU General Public License v3.0](LICENSE)（GPL-3.0）授權。Copyright 2026 Toya Kyo (Go-OnSoft)

Versions up to and including 0.13.1 were released under the Apache License 2.0.  
0.13.1（含）以前的版本以 Apache License 2.0 發布。

## 更新紀錄
見 [CHANGELOG.md](CHANGELOG.md)。每次程式變更都會更新版本號，頁面左下角會顯示目前版本。

## 檔案
- `background.js` — 右鍵選單、開啟分頁、Origin 規則
- `providers.js` — 設定與三種後端的 API（模型列表、串流對話）
- `render.js` — 安全的 Markdown 渲染器
- `app.*` — 聊天介面（整頁）
- `options.*` — 設定頁
