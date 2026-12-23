# Writes the Markdown body of a GitHub release: how to install, requirements, the CHANGELOG entries
# since the previous release, and the SHA-256 of each asset. Used by .github/workflows/release.yml.
param(
    [Parameter(Mandatory)][string]$Version,
    [string]$Previous = '',
    [Parameter(Mandatory)][string[]]$Assets,
    [Parameter(Mandatory)][string]$OutFile
)
$ErrorActionPreference = 'Stop'

$changes = [System.Collections.Generic.List[string]]::new()
$take = $false
foreach ($line in Get-Content (Join-Path $PSScriptRoot '..\CHANGELOG.md') -Encoding utf8) {
    if ($line -match '^## (\d+\.\d+\.\d+)') {
        $entry = [version]$Matches[1]
        # Without a previous release only this version's entry is used.
        $take = $entry -le [version]$Version -and ($(if ($Previous) { $entry -gt [version]$Previous } else { $entry -eq [version]$Version }))
        if ($take) { $changes.Add("#### $($Matches[1])") }
        continue
    }
    if ($take -and $line.Trim()) { $changes.Add($line) }
}
if ($changes.Count -eq 0) { throw "CHANGELOG.md has no entry for $Version" }

$body = [System.Collections.Generic.List[string]]::new()
$body.Add("本地 AI 助手 Chrome 擴充功能：串接 Ollama、LM Studio、Jan 或 Chrome 內建的 Gemini Nano，網頁選取文字後按右鍵即可提問。")
$body.Add("")
$body.Add("### 安裝方式")
$body.Add("1. 下載 ``Neurodesk-$Version.zip``，解壓縮到固定位置（安裝後不要刪除或搬移該資料夾）。")
$body.Add("2. 在 Chrome 開啟 ``chrome://extensions``，打開右上角「開發人員模式」。")
$body.Add("3. 按「載入未封裝項目」，選擇解壓縮後的資料夾。")
$body.Add("")
$body.Add("更新時：用新版檔案覆蓋原資料夾，再到 ``chrome://extensions`` 按重新整理，設定會保留。")
$body.Add("")
$body.Add("### 需要先準備")
$body.Add("- Chrome 116 以上。")
$body.Add("- 至少一個 AI 後端：[Ollama](https://ollama.com/download)、[LM Studio](https://lmstudio.ai/)、[Jan](https://jan.ai/)，或 Chrome 138 以上內建的 Gemini Nano（需支援的硬體與足夠磁碟空間）。")
$body.Add("")
$body.Add("遇到問題歡迎到 [Issues](https://github.com/toyakyo/Neurodesk/issues) 回報。")
$body.Add("")
$body.Add("### 更新內容")
$body.AddRange($changes)
$body.Add("")
$body.Add("### SHA-256")
foreach ($asset in $Assets) {
    $body.Add("``$(Split-Path $asset -Leaf)``")
    $body.Add("``$((Get-FileHash $asset -Algorithm SHA256).Hash)``")
    $body.Add("")
}
Set-Content -Path $OutFile -Value $body -Encoding utf8
