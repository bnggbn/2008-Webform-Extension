# WebForms 擴充功能架構

## 語言區域與位置映射

`webforms-aspx` 接管 ASPX、ASCX 和 MASTER 文件的語言識別。TextMate 提供 token scopes 與基本的內嵌語言編輯行為。補全、Hover、診斷和導航由擴充功能註冊 Provider。

掃描器略過 HTML 註解及 ASP.NET 註解，讀取指示詞和開頭標籤，並辨識客戶端 script、style 及行內屬性。開頭標籤分析會跳過屬性中的 Server Tag，因此其中的引號與大於符號不會結束屬性。投影的座標採 UTF-16，每個來源 code unit 對應一個投影 code unit。客戶端文字保留 CRLF，Server Expression 或 Server Comment 內的換行替換成等長空白，避免破壞包覆它的字串或正規表示式。事件屬性以函式包裝，CSS 行內宣告以規則包裝。Provider 將結果減去包裝前綴，再以原始文件換算行列。語言服務傳回合成區域時捨棄該結果。

Server Tag 投影中的空白、`null` 和 `inherit` 是供解析器使用的佔位符。服務以可見的靜態文字分析，不會執行頁面程式碼。樣式服務回報解析錯誤，避免將無法預測的頁面輸出當作精確的 CSS 語意。JavaScript 的語法診斷包含純客戶端片段，符號查找則由 TypeScript Language Service 負責。

## 導航

JavaScript 服務將一個頁面可靜態連結的內嵌區塊、外部腳本、Master Page 和實際使用的註冊控制項交給 TypeScript。每個腳本保有獨立來源座標，事件屬性保有自己的函式區域。外部腳本反向導航需要引用它的頁面一致指向同一個標記宣告。外部檔案仍同時保有 VS Code 的原生 JavaScript 語言服務。

Markup 到 C# 透過 VS Code 的文件符號 Provider 辨識 `Inherits` 類別與唯一成員。目前支援 Server Control 上的直接事件名稱，以及簡單輸出式中的欄位、屬性和無參數方法呼叫。Code Behind 到標記或 Designer 支援明確的 `this.Member` 存取。WebSite 的 `CodeFile` 由執行階段生成控制項成員，靜態導航只處理可判定的 ID。Web Application 的 `CodeBehind` 則檢查已存在的 Designer 欄位。擴充功能不會啟動 MSBuild 或載入頁面組件。

## 限制

- 動態腳本路徑、條件式輸出、動態控制項註冊、執行階段腳本順序及頁面生成後的 DOM 需由執行環境確定。多頁共用腳本遇到不同宣告時會略過反向跳轉。反向查找目前會遍歷已索引頁面，大型工作區的成本仍待量測。
- HTML 的同頁片段和 label for 可用 F12 與尋找參考，需能靜態辨識唯一 ID。CSS 參考以各投影片段為範圍，外部樣式表的跨檔符號與 HTML ID、CSS selector 之間的導航尚未涵蓋。
- C# 的繼承成員、任意 Server Expression、方法多載、模板控制項與未限定名稱需要更完整的語意。整合測試的 C# 部分以測試 Provider 提供文件符號，實際 Microsoft C# 擴充功能的回傳格式和舊專案載入仍需驗證。
- C# 語言版本診斷目前由少數語法規則提供。將 Roslyn 作為擴充功能的完整語言版本檢查，仍需決定執行階段、參考組件與發佈方式。
- TextMate 依行處理狀態，整合測試覆蓋常見混合案例。跨行標籤、不完整輸入和執行階段產生的 JS/CSS 結構仍可能超出可可靠上色與診斷的範圍。

## 驗證入口

打包工具 `@vscode/vsce@4.1.1` 使用 `minimatch` 篩選 VSIX 檔案。其宣告的 10.x 範圍有安全公告，鎖檔透過該工具專屬的 override 使用 11.0.12。升級 vsce 時，重新檢查其依賴範圍、執行完整與正式依賴稽核，並驗證封裝檔案清單及安裝後行為。

單元測試驗證投影、UTF-16、CRLF、真正的語法錯誤與 JavaScript lexical scope。整合測試使用 VS Code 的 Definition、Hover、Completion 和診斷 API，也以 VS Code 內建 grammar 搭配 TextMate/Oniguruma 驗證各 token 的 scope。CI 將 VSIX 裝入隔離設定檔後執行同一組整合測試。
