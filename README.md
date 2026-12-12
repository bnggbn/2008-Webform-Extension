# WebForms Helper for VS2008

在 VS Code 維護 ASP.NET WebForms 專案。適用於 .NET Framework 3.5、C# 3.0 時代的 WebSite 和 Web Application。基本編輯功能需要 VS Code 1.90 以上。

## 導航與編輯

| 位置 | 支援的操作 |
| --- | --- |
| ASPX、ASCX、MASTER 的內嵌 JavaScript 與 HTML 事件屬性 | F12、尋找參考、Hover、IntelliSense |
| 靜態連結的外部 JavaScript | 頁面可跳到外部宣告。外部檔案在各引用頁面都指向同一個內嵌宣告時，可反向導航 |
| MasterPageFile、Register Src、已註冊的 User Control 標籤、CodeFile、CodeBehind、靜態 script src 與 stylesheet href | F12 開啟對應檔案 |
| Server Control 事件、直接存取成員或呼叫無參數方法的 Server Expression | 安裝可提供 C# 文件符號的語言服務後，F12 可跳到 Code Behind 中唯一的直接宣告 |
| Code Behind 的 this.ControlId | 在 C# 語言服務可辨識類別時，F12 可跳到 Web Application Designer 欄位，或 WebSite 標記中唯一且無範本歧義的控制項 ID |
| HTML 與內嵌 CSS | Hover、IntelliSense。HTML 的同頁連結與 label for 可跳到靜態 ID。同一 CSS 區塊內，語言服務支援的符號也可使用 F12 與尋找參考 |

在 VS Code 開啟包含頁面、Master Page 和 User Control 的工作區。以工作區資料夾作為 `~/` 與網站根路徑的解析起點。命令面板中的 **WebForms: Go to Code Behind**、**Go to Markup** 和 **Go to Designer** 也可在相關檔案之間切換。

擴充功能提供混合語法上色、JS/CSS 語法診斷、部分未關閉 Server Tag 診斷，以及 WebForms 檔案關聯提示。預設的 C# 相容性設定會提示字串插值、`nameof` 和 null 條件運算子。完整 C# 版本檢查仍由專案編譯器負責。維護 .NET Framework 專案時可選擇讓 Microsoft C# 擴充功能載入專案。 [Microsoft C# Dev Kit FAQ](https://code.visualstudio.com/docs/csharp/cs-dev-kit-faq)

檢視 [架構與限制](WEBFORMS_EXTENSION_ARCHITECTURE.md) 了解動態輸出、跨頁符號與 C# 導航的適用範圍。

## 建置與測試

開發使用 Node.js 26 LTS 的最新安全修補版。CI 在 Node 24 與 26 安裝鎖定依賴、建置、測試及打包。使用者安裝 VSIX 後，由 VS Code 內建的 Node.js 執行擴充功能。最低支援 VS Code 1.90.0，其桌面 Extension Host 使用 Node 20.9.0。擴充功能使用 CommonJS 與 ES2020，VS Code API 型別固定於 1.90.0。Node 型別使用相容於 TypeScript 5.9 的 20.x 宣告，實際可用 API 以最低版 Extension Host 測試為準。

Windows PowerShell 使用以下指令。Linux 與 macOS 使用 `npm`。整合測試預設下載穩定版 VS Code，可設定 `WEBFORMS_VSCODE_VERSION=1.90.0` 測試最低版本，或透過 `WEBFORMS_VSCODE_EXECUTABLE` 指定執行檔。Linux 的無桌面環境使用 `xvfb-run -a` 執行整合測試。

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run test:integration
npm.cmd run package -- --out extension.vsix
npm.cmd audit
npm.cmd audit --omit=dev
```

設定 `WEBFORMS_VSIX` 為套件路徑時，整合測試會將 VSIX 安裝到暫存設定檔，並測試已安裝的版本。
設定 `WEBFORMS_CSHARP_EXTENSION_PATHS` 時，測試會啟用指定的本機 Microsoft C# 與 .NET Runtime 擴充功能。Windows 路徑以分號分隔，Linux 和 macOS 以冒號分隔。一般 CI 測試使用文件符號測試 Provider。

真實 C# 測試會將兩個擴充功能複製到隔離環境。預設建立 SDK 專案與方案；設定 `WEBFORMS_LOOSE_WEBSITE=1` 可測試無專案檔的 WebSite，或設定 `WEBFORMS_LEGACY_APPLICATION=1` 測試明列來源檔的 .NET Framework 3.5 專案。兩種專案測試也會檢查 Roslyn 能否在 C# 檔案之間解析繼承及 partial class。

量測大型工作區時，設定 `WEBFORMS_BENCH_PAGES=500` 後執行相同整合測試指令。測試建立暫存頁面、Master、User Control、外部 JS 與 Code Behind，並輸出實際 Provider 查詢時間及 Extension Host 的 heap 用量。
