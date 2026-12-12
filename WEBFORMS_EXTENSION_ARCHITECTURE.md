# WebForms 擴充功能架構

## 語言區域與位置映射

`webforms-aspx` 接管 ASPX、ASCX 和 MASTER 文件的語言識別。TextMate 提供 token scopes 與基本的內嵌語言編輯行為。補全、Hover、診斷和導航由擴充功能註冊 Provider。

掃描器略過 HTML 註解及 ASP.NET 註解，讀取指示詞和開頭標籤，並辨識客戶端 script、style 及行內屬性。開頭標籤分析會跳過屬性中的 Server Tag，因此其中的引號與大於符號不會結束屬性。投影的座標採 UTF-16，每個來源 code unit 對應一個投影 code unit。客戶端文字保留 CRLF，Server Expression 或 Server Comment 內的換行替換成等長空白，避免破壞包覆它的字串或正規表示式。事件屬性以函式包裝，CSS 行內宣告以規則包裝。Provider 將結果減去包裝前綴，再以原始文件換算行列。語言服務傳回合成區域時捨棄該結果。

Server Tag 投影中的空白、`null` 和 `inherit` 是供解析器使用的佔位符。服務以可見的靜態文字分析，不會執行頁面程式碼。樣式服務回報解析錯誤，避免將無法預測的頁面輸出當作精確的 CSS 語意。JavaScript 的語法診斷包含純客戶端片段，符號查找則由 TypeScript Language Service 負責。

## 導航

JavaScript 服務將一個頁面可靜態連結的內嵌區塊、外部腳本、Master Page 和實際使用的註冊控制項交給 TypeScript。每個腳本保有獨立來源座標，事件屬性保有自己的函式區域。外部腳本反向導航需要引用它的頁面一致指向同一個標記宣告。外部檔案仍同時保有 VS Code 的原生 JavaScript 語言服務。

Markup 到 C# 透過 VS Code 的文件符號 Provider 辨識 `Inherits` 類別與唯一成員。目前支援 Server Control 上的直接事件名稱，以及簡單輸出式中的欄位、屬性和無參數方法呼叫。Code Behind 到標記或 Designer 支援明確的 `this.Member` 存取。WebSite 的 `CodeFile` 由執行階段生成控制項成員，靜態導航只處理可判定的 ID。Web Application 的 `CodeBehind` 則檢查已存在的 Designer 欄位。擴充功能不會啟動 MSBuild 或載入頁面組件。

索引保留每份 Code Behind 或 Designer 的所有標記來源。多個頁面共用同一份 Code Behind 時，從 C# 指向標記的 F12 會等到來源唯一才提供目標。

## 限制

- 動態腳本路徑、控制項註冊、條件式輸出與執行階段腳本順序可能改變頁面的宣告。反向查找遍歷索引中的頁面關聯，只讀取引用該腳本的頁面及其相依檔案。不同頁面繫結到不同宣告時，Provider 會略過反向跳轉及找參考。單一檔案被所有頁面共用時，仍須逐一分析各頁面。
- HTML 的同頁片段和 label for 可用 F12 與尋找參考，需能靜態辨識唯一 ID。CSS 參考以各投影片段為範圍，外部樣式表的跨檔符號與 HTML ID、CSS selector 之間的導航尚未涵蓋。
- Markup 的 C# 橋接以文件符號的 selection range 核對原始識別字，只解析指示詞指定檔案中的直接成員。其他 partial 檔案、繼承成員、多載及需要引數的呼叫會保留未解析。無專案檔的 WebSite 可以提供文件符號，完整的跨檔語意則取決於 C# 語言服務的專案模型。模板控制項及未限定名稱也有動態產生的不確定性。
- C# 語言版本診斷目前由少數語法規則提供。將 Roslyn 作為擴充功能的完整語言版本檢查，仍需決定執行階段、參考組件與發佈方式。
- TextMate 依行處理狀態，整合測試覆蓋常見混合案例。跨行標籤、不完整輸入和執行階段產生的 JS/CSS 結構仍可能超出可可靠上色與診斷的範圍。

## 驗證入口

打包工具 `@vscode/vsce@4.1.1` 使用 `minimatch` 篩選 VSIX 檔案。其宣告的 10.x 範圍有安全公告，鎖檔透過該工具專屬的 override 使用 11.0.12。升級 vsce 時，重新檢查其依賴範圍、執行完整與正式依賴稽核，並驗證封裝檔案清單及安裝後行為。

單元測試驗證投影、UTF-16、CRLF、真正的語法錯誤與 JavaScript lexical scope。整合測試使用 VS Code 的 Definition、Hover、Completion 和診斷 API，也以 VS Code 內建 grammar 搭配 TextMate/Oniguruma 驗證各 token 的 scope。CI 將 VSIX 裝入隔離設定檔後執行同一組整合測試。

Microsoft .NET Runtime 擴充功能 3.2.0 在 ExtensionMode.Test 會提前結束啟用。因此測試只將測試入口設為開發擴充功能；Microsoft C# 與 Runtime 都從隔離設定檔的已安裝擴充功能目錄載入。SDK 與傳統 MSBuild fixture 提供明確的方案，以跨檔 F12 確認 Roslyn 已建立專案繫結。
