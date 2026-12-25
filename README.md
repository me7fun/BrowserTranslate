# Yakuru

**English summary.** Yakuru is a Windows tool that translates web pages, selected text, text you type into input boxes, Prime Video subtitles, images, and Twitch / YouTube live streams inside Microsoft Edge or Google Chrome. It consists of a small Node.js server that runs on your own computer and a Tampermonkey user script. Translation runs through Claude Code on your computer (your own Claude account), Google Translate (for the writing assistant only plain translation; for images it gets only the text read from them; through unofficial endpoints), or a local PLaMo translation model on an NVIDIA graphics card. Images are handled by Claude by default; if you choose Google Translate or PLaMo, your own computer reads the text and redraws the image, and only the text goes to that engine. If image translation is set to Claude but Claude Code isn't installed or signed in, Yakuru temporarily uses Google Translate in the same way (when the "Local manga translation" component is installed): only the text read from the image is sent to Google, never the image itself, and a note on the image says so. Image translation with these two engines is experimental, and its translations may be inaccurate. If you don't have Claude, you can switch to GPT (through Codex) or Gemini (through Antigravity) for everything except images and live captions. To install, download `yakuru-setup-<version>.exe` and `SHA256SUMS.txt` from [Releases](https://github.com/me7fun/BrowserTranslate/releases), check that the file's SHA-256 matches the one in `SHA256SUMS.txt` (recommended), run it, and follow "Get started" on the settings page that opens. The installer is not digitally signed, so Windows SmartScreen shows a warning the first time you run it: click "More info", then "Run anyway". Or download the zip, extract all of it, and double-click `install.cmd`. The rest of this document is in Traditional Chinese. Licensed under MIT.

---

Yakuru 是一套在 Windows 上用的瀏覽器翻譯工具：在 Edge 或 Chrome 裡翻譯網頁、反白的文字、輸入框裡打的字、Prime Video 的字幕、圖片，以及 Twitch／YouTube 的直播。它由兩部分組成：

- **本機伺服器**：一支在你自己電腦上執行的 Node.js 程式，右下角有圖示，可以看狀態、啟動、停止。翻譯都由它處理。
- **瀏覽器腳本**：裝在 Tampermonkey 裡的使用者腳本，負責在網頁上顯示按鈕與譯文，只和你電腦上的伺服器溝通。

翻譯引擎有三種，可以依功能分別選：Claude（透過你電腦上的 Claude Code）、Google 翻譯（寫作輔助只有「翻譯」）、本機翻譯模型 PLaMo（要 NVIDIA 顯示卡；寫作輔助不能用）。圖片翻譯預設用 Claude；改選 Google 翻譯或 PLaMo 時由你的電腦讀字、畫譯圖，讀出來的文字交給 Google 翻譯或 PLaMo 翻。Google 翻譯免費但要連網，PLaMo 翻譯時不用連網。選 Claude 而 Claude Code 沒裝或沒登入時，裝了「漫畫本機翻譯」就暫時改用 Google 翻譯（同樣只送文字、不送圖片）。圖片用這兩種引擎還在試用中，翻譯可能不準。沒有 Claude 的人可以改用 GPT 或 Gemini（圖片與直播字幕除外），見[怎麼選](#怎麼選)。

本專案不是 Anthropic、Google 或 Preferred Networks 的產品，和它們沒有關係。

## 目錄

- [需要什麼](#需要什麼)
- [安裝](#安裝)
- [功能與引擎](#功能與引擎)
  - [怎麼選](#怎麼選)
- [文字會送到哪裡](#文字會送到哪裡)
- [可選元件](#可選元件)
- [已知限制](#已知限制)
- [更新與移除](#更新與移除)
- [設定與資料放在哪裡](#設定與資料放在哪裡)
- [從原始碼執行（開發者）](#從原始碼執行開發者)
- [授權](#授權)

## 需要什麼

| 項目 | 是否必要 | 說明 |
| --- | --- | --- |
| Windows（64 位元） | 必要 | 只支援 Windows。在 Windows 11 上開發與測試；Windows 10 沒有驗過。安裝、更新、移除都不需要系統管理員權限。 |
| Microsoft Edge 或 Google Chrome，加上 Tampermonkey 擴充功能 | 必要 | Tampermonkey 從瀏覽器的擴充功能商店免費安裝；設定頁的「開始使用」有連結。 |
| Node.js 24 以上 | 必要（可自動處理） | 電腦上沒有 Node.js 24 以上的版本時，安裝腳本會從 nodejs.org 下載官方的免安裝版（v24.24.0）並核對雜湊，放在 Yakuru 自己的資料夾裡，不改 `PATH`、不安裝到系統。 |
| Claude Code | 可選 | 各功能預設用 Claude，透過 Claude Code（Anthropic 的命令列工具）執行，用的是你自己的 Claude 帳號與額度。寫作輔助的潤飾、照要點寫要 Claude Code、GPT 或 Gemini；圖片翻譯預設也用它；裝了「漫畫本機翻譯」時可以不用（改選 Google 翻譯或 PLaMo；沒裝、沒登入 Claude Code 時也會暫時改用 Google 翻譯）。 |
| Codex 或 Antigravity CLI | 可選 | 沒有 Claude、想改用 GPT 或 Gemini 時才要，用你自己的帳號登入（`codex login`、`agy login`）。 |
| NVIDIA 顯示卡 | 可選 | 本機翻譯模型 PLaMo 需要；直播字幕的語音辨識、圖片翻譯的「漫畫本機翻譯」有它會快很多。 |

## 安裝

1. 到 [Releases](https://github.com/me7fun/BrowserTranslate/releases) 下載最新版的 `yakuru-setup-<版本>.exe` 與 `SHA256SUMS.txt`。
2. （建議）核對下載的檔案沒有損壞或被換掉：在 PowerShell 執行
   ```powershell
   Get-FileHash .\yakuru-setup-<版本>.exe -Algorithm SHA256
   ```
   顯示的值要和 `SHA256SUMS.txt` 裡同一個檔名那一行相同。
3. 按兩下 `yakuru-setup-<版本>.exe`。這個安裝程式**沒有數位簽章**，從網路下載後第一次執行時，Windows 會跳出藍色的「Windows 已保護您的電腦」（SmartScreen）：按「其他資訊」，再按「仍要執行」。不需要系統管理員權限，不會跳出「是否允許變更」的確認。
4. 安裝精靈只有一步：按「安裝」。接著會停在「正在安裝」，第一次安裝要等伺服器啟動（電腦上沒有 Node.js 24 以上時還要先下載，約 38 MB），最久一兩分鐘。最後一頁會寫結果：「安裝完成，設定頁已經打開。」就是好了；有需要你看的訊息（例如伺服器 60 秒內沒有回應、開始功能表或「設定 → 應用程式」的登記沒做好）會列在同一頁；沒裝上時會寫原因。
   程式會裝到 `%LOCALAPPDATA%\Yakuru\app\`。開始功能表會多一個「Yakuru」資料夾，裡面有「Yakuru」（之後用它開啟圖示）和「移除 Yakuru」兩個捷徑；Yakuru 也會列在 Windows 的「設定 → 應用程式 → 已安裝的應用程式」裡（只寫目前使用者的登錄，不需要系統管理員權限）。裝好之後，下載的 setup.exe 可以刪掉。
5. 裝好後右下角會出現 Yakuru 圖示，瀏覽器會打開設定頁；之後要再開設定頁，在圖示上按右鍵選「開設定頁」，或連按兩下圖示。照設定頁的「開始使用」四步做完：
   1. 安裝 Tampermonkey；
   2. 在瀏覽器的擴充功能頁替 Tampermonkey 打開「允許使用者指令碼」；
   3. 按「安裝／更新腳本」，在 Tampermonkey 的確認頁按「安裝」；
   4. 選翻譯引擎（設定頁會顯示有沒有找到 Claude Code；沒有的話帶你到「模型」「環境」分頁）。

**已經安裝過時**：再執行一次新版的 setup.exe 就是更新。最後一頁會寫「新版已經交給右下角的 Yakuru 圖示，接下來由它更新；完成或失敗都會在右下角通知。」——這時還沒換好，之後和[從圖示更新](#更新與移除)一樣由圖示停止伺服器、換成新版、確認正常，不正常就回到原本的版本，結果顯示在圖示的通知。

**用指令安裝（靜默）**：`yakuru-setup-<版本>.exe /VERYSILENT` 不顯示任何畫面，結果看結束代碼：`0`＝裝好（或已經裝過、新版已經交給圖示；有需要注意的訊息也是 0），`20`＝沒有裝上，`21`＝沒有拿到安裝結果（例如 PowerShell 沒有執行起來）；其他非 0 的值是安裝程式本身的錯誤（例如按了取消是 `2`）。

**替代做法：用 zip 安裝**（要加參數、或不想執行 setup.exe 時）：

1. 下載 `yakuru-<版本>.zip`（一樣可以用 `SHA256SUMS.txt` 核對），在 zip 上按右鍵 →「全部解壓縮」。
2. 打開解壓縮出來的資料夾，按兩下 `install.cmd`。Windows 預設不顯示副檔名，所以資料夾裡會看到兩個叫「install」的檔：要按的是「類型」為 Windows 命令指令碼（批次檔）的那一個，另一個是它會去執行的 PowerShell 指令碼 `install.ps1`（setup.exe 裡面執行的也是這一份）。安裝過程會顯示在跳出來的視窗裡。順利裝好、而且沒有需要注意的訊息時，視窗會倒數 5 秒後自己關掉（想馬上關就按任意鍵）；有問題或有需要你看的訊息時，視窗會停住，讓你看完說明再按任意鍵關掉。裝好的結果和用 setup.exe 一樣；裝好之後，解壓縮出來的資料夾和下載的 zip 都可以刪掉。安裝只能在 Release 的 zip 解開後的資料夾裡做：直接在 zip 裡面按兩下 `install.cmd` 不會安裝，只會提醒你先把 zip 全部解壓縮。用 git clone 的請看[從原始碼執行](#從原始碼執行開發者)。

安裝腳本可以加的參數。要加參數時不能用按兩下，請在解壓縮出來的資料夾裡開一個終端機（Windows 11：在資料夾空白處按右鍵 →「在終端機中開啟」），執行 `powershell -ExecutionPolicy Bypass -File install.ps1`，後面接參數：

| 參數 | 作用 |
| --- | --- |
| `-ImportFrom <資料夾>` | 從舊的 yakuru 資料夾（例如 git clone 下來的 `yakuru\`）把 `config.json`（設定）與 `cache\`（翻譯快取）複製到 `%LOCALAPPDATA%\Yakuru\data\`。那裡已經有 `config.json` 時不覆蓋；快取裡已經有的檔也不覆蓋。指定的資料夾不存在、或裡面兩樣都沒有時，安裝腳本什麼都不做就結束。 |
| `-NoStart` | 裝好後不啟動圖示、不開設定頁。已經安裝過（更新）時只通知已經開著的圖示套用；圖示沒開，就等下次開啟圖示時套用。 |
| `-Autostart` | 順便開啟「開機自動啟動」（預設不開，之後也可以在圖示選單的「開機自動啟動」切換）。 |
| `-NodeZip <檔案>` | 電腦不能上網、又沒有 Node.js 24 以上時：用事先下載好的 `node-v24.24.0-win-x64.zip`（nodejs.org 的官方檔），一樣核對寫死的雜湊，不符就不安裝。 |

例如：`powershell -ExecutionPolicy Bypass -File install.ps1 -Autostart`。在同一個終端機裡也可以寫成 `.\install.cmd -Autostart`，效果一樣（順利而且沒有需要注意的訊息時會倒數 5 秒後結束，有問題或有需要你看的訊息時會停住等你按任意鍵）。

**用 zip 更新**：在新版 zip 解壓縮出來的資料夾按兩下 `install.cmd`（或照上面的做法執行 `install.ps1`）就是更新。它把新版放好後交給右下角的圖示套用（圖示沒開會先開起來），之後和[從圖示更新](#更新與移除)一樣：停止伺服器、換成新版、確認正常，不正常就回到原本的版本，結果顯示在圖示的通知。從還沒有開始功能表資料夾的舊版更新上來時（用 zip 或從圖示更新都一樣），更新成功後，舊的「Yakuru」捷徑會自動換成上面說的資料夾，並列進「設定 → 應用程式」；加了 `-NoStart` 而圖示沒開著時，要等下次開啟圖示、新版套用成功後才會換。如果目前裝的版本太舊、不支援這樣更新，安裝腳本什麼都不改，會請你先執行 `uninstall.ps1` 移除（按兩下同一個資料夾裡的 `uninstall.cmd` 就是執行它，見[更新與移除](#更新與移除)；設定與可選元件可以保留），再按兩下一次新版的 `install.cmd`。上一次的更新還沒處理完時，它會請你先開啟 Yakuru 圖示讓它收尾，再執行一次。

**關於下載檔的真實性**：Release 的 setup.exe 與 zip 都沒有程式碼簽章（所以 setup.exe 會跳 SmartScreen，見上面第 3 步）。檔案完整性靠同一個 Release 上的 `SHA256SUMS.txt`，來源的真實性靠 GitHub 的 HTTPS 與這個儲存庫的擁有權——請只從本儲存庫的 Releases 頁下載。

## 功能與引擎

| 功能 | 怎麼用 | Claude（預設模型） | Google 翻譯 | 本機 PLaMo | 另外需要 |
| --- | --- | --- | --- | --- | --- |
| 網頁翻譯 | 網頁旁的懸浮球，或 Alt+A | 可（Haiku） | 可 | 可 | — |
| 反白翻譯 | 在網頁上選取文字 | 可（Haiku） | 可（沒有字典式讀音與詞義） | 可（不提供字典式的讀音與詞義） | — |
| 輸入框翻譯 | 在輸入框打好字後按 Alt+I，原地換成譯文 | 可（Haiku） | 可 | 可 | — |
| 寫作輔助 | Alt+W 叫出面板：潤飾、照要點寫或回覆、翻譯並潤飾 | 可（Sonnet） | 只有「翻譯」 | — | — |
| 影片字幕 | 在 Prime Video 播放時自動翻譯字幕 | 可（Sonnet） | 可（不用人名對照表） | 可（人名對照表仍由目前選的 AI 產生） | — |
| YouTube 聊天室翻譯 | 看 YouTube 直播或重播時，旁邊聊天室的留言自動翻譯；可在懸浮球面板開關，雙語或只顯示譯文跟著「閱讀方式」 | — | 可選（預設） | 可選 | — |
| 圖片翻譯 | 滑鼠移到圖片上按「譯」，換成寫上譯文的圖 | 可（Opus） | 可（只送讀出來的文字） | 可（翻讀出來的文字） | Python 環境＋圖片套件；選 Google 翻譯或 PLaMo、要漫畫連對話框外的字也翻、或想在 Claude Code 不能用時照樣能翻，另外要「漫畫本機翻譯」 |
| 直播字幕 | 在 Twitch 或 YouTube 直播頁手動開啟（Alt+L）；YouTube 一般影片、Twitch 的錄影與精華片段也能開（面板上叫「影片語音字幕」） | 可（Haiku） | 可 | 可（設定頁的翻譯模型選「PLaMo 3（本機）」） | Python 環境＋語音辨識 |

- 每個功能用哪個引擎、哪個 Claude 模型（Opus／Sonnet／Haiku），在設定頁「模型」分頁改（直播字幕也能在「直播字幕」分頁的「翻譯模型」改，兩邊是同一個設定）；圖片翻譯用哪個引擎，在「模型」或「圖片翻譯」分頁都能選，兩邊是同一個設定。輸入框翻譯、寫作輔助、直播字幕的快捷鍵可以在各自的分頁換掉或關掉。
- 影片字幕（Prime Video）的字幕框可以用滑鼠按住拖到播放器內任何位置；直播字幕（含 YouTube 一般影片的語音字幕）的字幕框還能拖到播放器外（例如影片正下方），全螢幕時自動移到控制列上方。每個網站各自記住；連按兩下字幕框回到預設位置。
- 直播字幕的字級與「最多顯示幾句」在設定頁「直播字幕」分頁調，下次開啟直播字幕時生效。
- 「本機 PLaMo」要先在「環境」分頁安裝 llama-server 與 PLaMo 模型，而且要有 NVIDIA 顯示卡。它每句不到 1 秒、不用 Claude 額度，但俚語與專有名詞比 Claude 差。
- 沒有 Claude Code、GPT、Gemini，也沒有 NVIDIA 顯示卡時，網頁、反白、輸入框、影片字幕、直播字幕與寫作輔助的「翻譯」可以選 Google 翻譯來用，圖片翻譯裝了「漫畫本機翻譯」就會用 Google 翻譯（選 Claude 時是自動暫時改用）；寫作輔助的潤飾、照要點寫不能用（直播字幕的語音辨識、圖片翻譯的「漫畫本機翻譯」沒有顯示卡會很慢）。
- 網頁翻譯用 Claude、GPT、Gemini 時，很短的字（例如商品頁上單獨的平假名器官名「い」「はい」）會參考這一頁的分頁標題判斷意思；Google 翻譯與本機 PLaMo 不會。

### 怎麼選

在設定頁「模型」分頁選 AI 與模型。

| AI | 模型 | 大約幾秒（網頁／字幕／反白） | 譯文 | 適合 | 要先準備 |
| --- | --- | --- | --- | --- | --- |
| Claude | Sonnet | 3.0／2.7／1.8 | 較準 | 影片、文章 | Claude Code |
| Claude | Haiku | 6.7／2.8／1.7 | 人名偶爾錯 | 反白 | Claude Code |
| Claude | Opus | 4.4／3.9／2.8 | 較準 | 想更講究時 | Claude Code |
| GPT | 5.6 Luna | 8.3／5.8／4.1 | 人名偶爾錯 | 文章 | Codex |
| GPT | 6 Astra | 8.3／6.6／4.4 | 較準 | 文章 | Codex |
| Gemini | Helium | 6.4／5.6／5.3 | 較準 | 文章 | Antigravity CLI |
| Gemini | Carbon | 8.7／8.5／8.0 | 較準 | 文章 | Antigravity CLI |
| Gemini | Neon | 13.5／13.1／10.1 | 較準 | 不趕時間 | Antigravity CLI |
| Google 翻譯 | — | — | — | 不想裝東西 | 不用 |
| PLaMo | 2B、8B、31B | — | 俚語易錯 | 不想送出內容 | NVIDIA 顯示卡 |

測試日期 2026-12-23，Opus 是 2026-12-24；樣本少，速度會隨電腦和網路不同。

直播字幕的語音辨識，用同 40 句日文測（RTX 5070 Ti 筆電，速度會隨電腦不同；音檔頭尾多聽到的字不算錯）：

| 語音辨識 | 錯字率 | 每句中位數 |
|---|---|---|
| Haas-ja（只有日文；2026-12 較早測的） | 7.4% | 0.03 秒 |
| Whisper large-v3-turbo | 10% | 0.3 秒 |
| Whisper large-v3 | 13% | 0.8 秒 |
| Whisper medium | 16% | 0.7 秒 |
| Whisper small | 21% | 0.3 秒 |

樣本只有 40 句，large-v3-turbo 和 large-v3 的差距在誤差內。

## 文字會送到哪裡

- **瀏覽器腳本 → 你電腦上的伺服器**：腳本只連 `127.0.0.1`。伺服器只在本機位址上聽，其他電腦連不到；呼叫翻譯要帶設定檔裡自動產生的通行碼。
- **Claude**：要翻的文字由伺服器交給這台電腦上的 Claude Code（`claude` 指令），由 Claude Code 送到 Anthropic 處理，算在你登入 Claude Code 的帳號與額度上。Yakuru 啟動 Claude Code 時關掉工具與 MCP、不保存對話（查作品譯名那一次只多開網路搜尋）。網頁翻譯時，很短的段落會連同這一頁的分頁標題一起送（只用來判斷主題，不翻譯它）。
- **GPT、Gemini**：只有在設定頁選了並確認後才用。要翻的文字由這台電腦上的 Codex 送到 OpenAI，或由 Antigravity 送到 Google；送到 Google 的可能被用來改進產品，這台電腦上的對話紀錄用完會自動刪（沒刪成的下次啟動再刪），但會留下編號和時間。網頁翻譯時，很短的段落同樣會連這一頁的分頁標題一起送。
- **用 AI 時一起送的（Claude、GPT、Gemini）**：反白文字所在的段落；影片字幕的影片標題、前幾句與人名對照表（產生對照表時送說話者名稱與影片標題）；寫作輔助的語氣與參考內容（輸入框只送文字本身）。「翻譯前先查作品的人名與專有名詞」開著時（預設開），網頁與反白的分頁標題、字幕的影片標題會交給 Claude（選 GPT 時交給 GPT）認作品，認出來才上網搜作品名；選 Gemini 時只用以前查過的譯名。
- **Google 翻譯**：只有三種情況會用：某個功能在設定頁選了「Google 翻譯」；YouTube 聊天室翻譯（預設就開著、用 Google，看直播或重播時會把看得到的留言送出去，不送發言者的名字；可在「基本設定」關掉或改用本機 PLaMo）；或網頁翻譯選的 AI（Claude、GPT、Gemini）、圖片翻譯選的 Claude 沒裝或沒登入時暫時改用（畫面上會提示；恢復後自動換回；圖片翻譯要裝「漫畫本機翻譯」才會改用）。逾時、額度用完或其他錯誤時不會改用。反白、輸入框、影片字幕、直播字幕與寫作輔助不會因為所選的 AI 不能用而被自動送到 Google；圖片翻譯不管是選了 Google 還是暫時改用，送的都只有從圖片讀出來的文字，圖片本身、圖片網址與網頁標題都不送；寫作輔助只有選了 Google 而且按「翻譯」時才送（只送草稿本身，不送語氣與參考內容）。要翻的文字由伺服器送到 Google 的翻譯端點（先送 Google 網頁翻譯元件使用的端點，失敗再退回免費端點），不帶你的 Google 登入資訊，也不送分頁標題。開了「總是自動翻譯」的網站也會送過去；輸入框（可能是私訊）、寫作草稿與直播辨識出的文字在選了 Google 時也會送過去。輸入框翻譯與寫作輔助送 Google 時，伺服器照樣不存快取、不記翻譯紀錄。
- **只在本機**：本機翻譯模型 PLaMo（由 llama-server 在你電腦上執行）、直播字幕的語音辨識（播放器的聲音只交給本機伺服器，由 Whisper 或 Haas-ja（只有日文）轉成文字，不錄音、不存檔）、圖片翻譯用「漫畫本機翻譯」元件時的讀字與畫圖。語音轉出的文字接著交給你選的引擎（Claude、PLaMo 或 Google 翻譯）翻譯。
- **圖片翻譯**：只有按了「譯」的那一張圖會處理；裝了「漫畫本機翻譯」時，上下緊貼的圖也可能一起處理。伺服器照圖片網址直接向原網站下載（不帶你的登入資訊），預設交給 Claude 辨識與翻譯，再在本機用 Python 產生譯圖；黑白漫畫會先在本機找出對話框，把標了編號的圖交給 Claude，再照框寫上譯文；裝了「漫畫本機翻譯」時，漫畫與部分條漫改在本機讀字，只把文字交給 Claude；其他圖片與本機步驟失敗時，仍把圖片交給 Claude。Claude Code 沒裝或沒登入、又裝了「漫畫本機翻譯」時，會暫時照選 Google 翻譯的方式做，圖片上會提示。選 Google 翻譯或 PLaMo 時圖片不離開你的電腦：找字、讀字、擦掉原文、畫上譯文都在本機做，不用 Claude；讀出來的文字交給你選的引擎翻，選 Google 翻譯時文字會送到 Google，選 PLaMo 時文字也留在本機。
- **存在你電腦上的**：設定檔（含通行碼）、翻譯快取（輸入框翻譯、寫作輔助與 YouTube 聊天室翻譯不寫快取、不記翻譯紀錄；快取可在設定頁「伺服器」分頁清除；網頁翻譯快取裡，用 Claude、GPT、Gemini 翻的短段落那幾筆會記下所在頁面的標題，設定頁的快取分頁看得到）、伺服器的執行紀錄。

## 可選元件

圖片翻譯、直播字幕與本機翻譯要用到的程式和模型不在 zip 裡，要用時在設定頁「環境」分頁按「安裝」。按下去會先顯示大小、來源與授權，確認後才下載，來源是各元件的發佈頁（「漫畫本機翻譯」的擦字權重由微調的作者用個人帳號發佈），下載的檔案一律核對寫死在 `yakuru/components-manifest.json` 裡的 SHA-256；裝在 `%LOCALAPPDATA%\Yakuru\` 底下，可以再按「移除」。各元件的授權見 [THIRD-PARTY.md](THIRD-PARTY.md)。

| 元件 | 用途 | 下載大小 | 裝好後約占 | 來源 |
| --- | --- | --- | --- | --- |
| Python 環境（Python 3.13.17） | 圖片翻譯與語音辨識共用 | 約 15 MB | 約 60 MB | NuGet 上的官方 `python` 套件（解壓即用，不寫登錄檔） |
| 圖片套件（numpy、opencv-python-headless、pillow） | 圖片翻譯產生譯圖 | 約 68 MB | 約 210 MB | PyPI |
| 語音辨識（faster-whisper＋Whisper large-v3-turbo 模型＋NVIDIA 程式庫） | 直播字幕 | 約 3.0 GB | 約 4.0 GB | PyPI、Hugging Face |
| 日文語音辨識 Haas-ja（speech.cpp 與模型） | 直播字幕的日文語音辨識（只有日文），顯示卡走 Vulkan | 約 690 MB | 約 760 MB | speech.cpp 的 GitHub Releases、Hugging Face（sakasegawa） |
| 漫畫本機翻譯（PyTorch 的 CUDA 版＋Transformers＋找字、讀字、擦字的模型） | 圖片翻譯：選 Google 翻譯或 PLaMo 時的所有圖片、選 Claude 時的漫畫與部分條漫、Claude Code 沒裝或沒登入而暫時改用 Google 翻譯時的圖片 | 約 3.6 GB | 約 5.7 GB | PyTorch 官方套件索引、PyPI、Hugging Face（擦字權重由微調的作者用個人帳號 dreMaz 發佈） |
| 漫畫讀字加強（PaddleOCR-VL 1.5） | 「漫畫本機翻譯」換用另一個讀字模型，框外的字與橫排字讀得較好（顯示卡記憶體約 8 GB 以上） | 約 1.9 GB | 約 1.9 GB | Hugging Face（PaddlePaddle） |
| llama-server（llama.cpp b13145，CUDA 12.4 版） | 執行本機翻譯模型 | 約 770 MB | 約 1.5 GB | llama.cpp 的 GitHub Releases |
| PLaMo 3 Translate 2B | 本機翻譯模型（顯示卡記憶體約 2.5 GB 以上） | 約 1.8 GB | 約 1.8 GB | Hugging Face（pfnet） |
| PLaMo 3 Translate 8B | 較大的本機翻譯模型（顯示卡記憶體約 6 GB 以上） | 約 5.3 GB | 約 5.3 GB | Hugging Face（pfnet） |
| PLaMo 3 Translate 31B | 更大的本機翻譯模型（顯示卡記憶體約 21 GB 以上） | 約 19.5 GB | 約 19.5 GB | Hugging Face（pfnet） |

圖片套件與語音辨識要先裝 Python 環境；漫畫本機翻譯要先裝 Python 環境與圖片套件；漫畫讀字加強要先裝漫畫本機翻譯；PLaMo 模型要先裝 llama-server。llama-server、PLaMo 與漫畫讀字加強只能在有 NVIDIA 顯示卡的電腦上安裝。PLaMo 模型採用 PLaMo Community License，使用前請先讀過授權條款（連結見 THIRD-PARTY.md）。本機翻譯功能使用這個模型（Built with PLaMo）。

## 已知限制

- **只支援 Windows。**
- **X 等網站只跑安裝的腳本版本**：伺服器更新後，大多數網站上的腳本會自動換成伺服器附的那一版腳本；但 X 等不允許執行下載程式碼的網站，以及設定頁本身，只會用 Tampermonkey 裡安裝的那一版，要到設定頁按「重新安裝腳本」才會換。設定頁在版本落後時會提醒。
- **Google 翻譯用的是非官方端點**：不是 Google 提供給一般程式使用的正式介面，可能被限流，也可能哪天就不能用。需要透過代理伺服器上網的環境連不到。各功能都能選 Google（寫作輔助只有「翻譯」；圖片翻譯要裝「漫畫本機翻譯」；反白沒有字典式讀音與詞義；影片字幕不用人名對照表）。
- **沒有 Claude Code、GPT、Gemini，也沒有 NVIDIA 顯示卡時，只能用 Google 翻譯**：網頁、反白、輸入框、影片字幕、直播字幕、寫作輔助的「翻譯」與圖片翻譯（要裝「漫畫本機翻譯」）可以用。
- **寫作輔助的潤飾、照要點寫要 Claude Code、GPT 或 Gemini**；圖片翻譯沒裝「漫畫本機翻譯」時一定要 Claude Code。圖片翻譯另外要 Python 環境與圖片套件，選 Google 翻譯或 PLaMo、或 Claude Code 不能用而暫時改用 Google 翻譯時，再加上「漫畫本機翻譯」。
- **圖片翻譯的「漫畫本機翻譯」讀字以日文為主**，其他語言可能讀錯；韓文要另外裝「漫畫讀字加強（PaddleOCR-VL）」（要 NVIDIA 顯示卡）才讀得了。日文條漫可用；韓文還不穩，手寫字、美術字常不翻。
- **選 Claude 時，部分條漫仍會把圖片交給 Claude**：高 4096 像素以內的橫排條漫，只有上下相連、字多半在對話框裡的韓文切片在本機讀字；彩色條漫裡只有對話框外直排字的切片也由 Claude 讀圖；同一話裡少數切片仍由 Claude 讀圖，字體與譯名可能前後不一，跨到那幾張的對話框可能不會接起來翻。沒裝「漫畫讀字加強」或沒有 NVIDIA 顯示卡時，橫排條漫與長圖都由 Claude 讀圖。
- **選 Claude 時，上下相連、字多半在圓框或方框裡的韓文商品圖，有些片段會改在本機處理**，排版可能比較差。
- **條漫的對話框跨到上下兩張圖時，可能先看到半句譯文**，幾秒後接好再一起換掉。
- **放射線形狀的對話框，外框可能被擦斷幾段。**
- **花式標題或和圖案連在一起的大字，可能只翻一半，而且沒有提示。**
- **招牌、海報上的少數大字擦不乾淨時，會留原文並提示。**
- **本機翻譯模型（PLaMo）要 NVIDIA 顯示卡**，品質比 Claude 差。
- **網頁翻譯只有用 Claude、GPT、Gemini 時參考分頁標題**：Google 翻譯、PLaMo 照舊單看那幾個字，平假名寫的同音短詞（い、はい）可能翻錯。嵌入框架裡的字不參考標題；標題本身和內容不相關的頁面（只有站名、或網站換頁後沒更新標題）幫助有限。
- **直播字幕只支援 Twitch 與 YouTube 的直播頁、YouTube 一般影片，以及 Twitch 的錄影與精華片段**（不含 shorts、嵌入的播放器），而且要手動開啟；一般影片只辨識實際播放到的聲音，聽過的段落在關掉分頁或換片之前回看不重新辨識。Twitch 精華片段第一次開字幕時會先下載這個片段（約幾秒、一般片段幾 MB 到數十 MB），影片會短暫停頓一次，才抓得到聲音；Twitch 錄影的廣告偵測不到，廣告的聲音也可能被辨識成字幕。沒有 NVIDIA 顯示卡時語音辨識會改用 CPU，很慢。講話中會先顯示還沒講完的那句（「邊講邊出字」，預設開），顯示卡負擔會變重；不需要可以在設定頁「直播字幕」分頁關掉。
- **影片字幕目前只支援 Prime Video。**
- **點一下字幕框不會暫停影片**（字幕框要能拖曳，所以會接住滑鼠）；字幕框剛好蓋在播放器的按鈕或進度條上時，蓋住的那一小塊點不到，把字幕拖開即可。Prime Video 的播放器若在字幕上面另有一層，字幕會拖不動（點擊照舊交給播放器）。拖曳只支援滑鼠，觸控與觸控筆不行。
- **直播字幕拖到播放器外時**：滑鼠移到字幕上，YouTube 會把它當成離開播放器而收起控制列；影片整個捲出視窗時字幕跟著藏起來，捲回來再出現。
- **需要登入才看得到的圖片可能翻不了**：伺服器下載圖片時不帶你的登入資訊。
- **用 Claude 會用掉你的 Claude 額度**：「總是自動翻譯」「立即翻譯到底」「翻譯前讓模型先思考」會用得更多。
- **下載的 setup.exe 與 zip 沒有程式碼簽章**：setup.exe 第一次執行會跳 SmartScreen（見[安裝](#安裝)）。

## 更新與移除

**更新**：在右下角的 Yakuru 圖示上按右鍵選「檢查更新」；檢查的結果會跳出通知，也會顯示在圖示的右鍵選單上（Windows 開著勿擾時通知不會跳出來）。有新版時選單會多出「更新到 x.y.z」，按下去會先問一次。確定後，圖示會下載新版的 zip、用 `SHA256SUMS.txt` 核對（不符就不更新），備份設定檔，再停止伺服器（進行中的翻譯會中斷）、換成新版並確認伺服器正常。新版的伺服器起不來，就自動停掉新版、回到原本的版本（原本的版本也要正常啟動才算回復）。結果顯示在圖示的通知。更新成功後保留前一版，更舊的版本會清掉。Yakuru 只在你按「檢查更新」時才去查，不會在背景自己檢查或更新。

- 設定頁「伺服器」分頁的「檢查更新」只負責查有沒有新版。要更新，還是要在圖示先選「檢查更新」，再選出現的「更新到 x.y.z」。
- 也可以下載新版的 setup.exe 再執行一次（見[安裝](#安裝)的「已經安裝過時」），或下載新版的 zip、解壓縮後按兩下裡面的 `install.cmd`。
- 用 git clone 執行的，圖示與設定頁只會提示有新版，請用 `git pull` 更新。

**程式版本與腳本版本**：Yakuru 的程式（伺服器、設定頁、圖示）和瀏覽器腳本各有自己的版本號碼，兩個號碼不一定相同。「更新到 x.y.z」、zip 檔名和「設定 → 應用程式」裡顯示的都是程式版本。腳本只有內容改過時才會換新的版本號碼，所以程式更新之後，腳本可能還是原本的版本。圖示的右鍵選單和設定頁「伺服器」分頁會把程式版本和腳本版本分開顯示。更新成功後（從圖示更新、執行新版的 setup.exe 或按兩下新版 zip 裡的 `install.cmd` 都一樣），只有新版附的腳本版本和原本的不同時，瀏覽器才會自動打開設定頁的「開始使用」，讓你直接按「安裝／更新腳本」；腳本沒有變就不會打開。沒有自動打開時，在圖示上按右鍵選「開設定頁」，到「開始使用」也可以按同一個按鈕。

更新失敗、而且沒能自動回到原本的版本時，有兩種情況：

- **原本的版本讀不進現在的設定**：選單會顯示「更新沒有完成：x.y.z 讀不進現在的設定，伺服器沒有啟動」。選「還原更新前的設定並啟動 x.y.z」，確認後會換回更新前備份的設定並啟動；更新之後改的設定會不見（現在的設定另存為 `config.after-update-<時間>.json`）。
- **沒能回復**（通知標題是「Yakuru 更新失敗，而且沒能回復」）：在圖示上按右鍵選「看紀錄」查看原因；或結束圖示，再從開始功能表的 Yakuru 資料夾開啟「Yakuru」，它會再回復一次。

腳本會跟著伺服器自動換新版（X 等網站與設定頁例外，見上面的限制）。要關掉這個行為：設定頁上沒有這個開關，請先在圖示選「停止」，把設定檔 `config.json` 裡的 `"userscriptAutoUpdate"` 改成 `false` 存檔，再選「啟動」。設定檔的位置見[下一節](#設定與資料放在哪裡)。

**移除**：下面三種做法選一種，前兩種最簡單：

1. 打開 Windows 的「設定 → 應用程式 → 已安裝的應用程式」，找到 Yakuru，選「解除安裝」。
2. 在開始功能表打開「Yakuru」資料夾，按「移除 Yakuru」。
3. 按兩下解壓縮出來的資料夾裡的 `uninstall.cmd`（見下面的「其他做法」）。

用第 1、2 種時會跳出一個 Yakuru 的視窗（不會開命令視窗）：「確定要移除 Yakuru 嗎？」，下面有兩個選項，預設都不勾：

- 「一併刪除模型與 Python 環境等可選元件」（約 5.5 GB，之後要用得重新下載）；實際大小看你裝了哪些，上面[可選元件](#可選元件)表裡的全部裝起來約 41 GB；
- 「一併刪除設定與翻譯快取」。

按「移除」後同一個視窗會顯示「正在移除…」，做完會顯示「Yakuru 已經移除。」；有需要你看的訊息（例如開始功能表裡有一個不是這個安裝的同名捷徑、所以沒刪）或沒刪掉的東西會列在同一個視窗。Yakuru 正在更新或安裝時會請你稍後再試，什麼都不刪。按「取消」或關掉視窗就不移除。如果視窗說安裝資料不完整、沒辦法在這裡移除，請照它的說明，重新下載 zip、全部解壓縮後按兩下裡面的 `uninstall.cmd`。

**最後一步：刪掉瀏覽器裡的腳本**。移除成功後，瀏覽器會自動打開一頁「Yakuru 已經移除——還剩最後一步」，照著做：點瀏覽器右上角的 Tampermonkey 圖示 →「管理面板」→ 找到 Yakuru 那一列，按最右邊的垃圾桶（之後可以到「垃圾桶」分頁永久刪除，不做也沒關係）。不刪的話，腳本會留在瀏覽器裡但連不到伺服器，不會有作用。

**其他做法**：打開解壓縮出來的資料夾，按兩下 `uninstall.cmd`（和安裝時一樣，要按「類型」為 Windows 命令指令碼的那一個）。這個做法用的是命令視窗：不會先問「確定要移除嗎」，一執行就開始移除，兩個「要不要一起刪」用鍵盤回答（見下面）；移除成功後一樣會打開「最後一步」那一頁。順利移除、而且沒有需要注意的訊息時，視窗會倒數 5 秒後自己關掉；有問題或有需要你看的訊息時會停住，讓你看完說明。

解壓縮的資料夾已經刪掉的話，改用程式資料夾裡的那一份：在檔案總管的網址列貼上 `%LOCALAPPDATA%\Yakuru\app\versions` 按 Enter，打開裡面以版本號命名的資料夾，按兩下裡面的 `uninstall.cmd`。移除時這個資料夾會連同 `uninstall.cmd` 一起刪掉，這是正常的。

也可以用 PowerShell 指令移除（要加下面的參數時用這個做法）：在解壓縮出來的資料夾開 PowerShell，執行

```powershell
powershell -ExecutionPolicy Bypass -File uninstall.ps1
```

解壓縮的資料夾已經刪掉的話，在別的資料夾（例如桌面）開 PowerShell，改執行程式資料夾裡的那一份：`powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\Yakuru\app\versions\<版本>\uninstall.ps1"`（`<版本>` 換成那裡實際的資料夾名稱）。用這個做法時不要在那個資料夾裡面開 PowerShell，否則那個資料夾刪不掉。

不論用哪一種做法，移除時都會停止這個安裝的圖示與伺服器（連同本機模型、語音辨識的程式）、移除開機自動啟動、開始功能表的 Yakuru 資料夾（舊版留下的單一捷徑也一起）與「設定 → 應用程式」裡的登記、刪除程式（`%LOCALAPPDATA%\Yakuru\app\`，含安裝腳本下載的 Node.js）與伺服器的執行紀錄。用命令視窗的做法時，接著各問一次（電腦上有那些檔才問；移除視窗的兩個選項就是這兩題），輸入 `y` 才刪、直接按 Enter 保留：

1. 可選元件（Python 環境、圖片套件、語音辨識、llama-server、模型）要不要刪；
2. 設定與翻譯快取（`%LOCALAPPDATA%\Yakuru\data\`）要不要刪。

不想被問可以加參數（加在上面 PowerShell 指令的最後面）：`-Components keep` 或 `-Components remove`、`-Data keep` 或 `-Data remove`。不能互動的環境（例如輸入被導向）沒給參數時一律保留。

用 git clone 執行的 Yakuru 不受影響：它的圖示、伺服器、設定與紀錄都不會動。但可選元件是兩者共用的，還在用 git clone 版就選保留。瀏覽器裡的腳本要在 Tampermonkey 的管理面板自行刪除（見上面的「最後一步」）。

## 設定與資料放在哪裡

| 內容 | 用 zip 安裝時 | 從原始碼執行時 |
| --- | --- | --- |
| 程式 | `%LOCALAPPDATA%\Yakuru\app\`（每個版本一個資料夾 `versions\<版本>\`；安裝腳本下載的 Node.js 在 `node\`） | 你 clone 下來的 `yakuru\` 資料夾 |
| 設定檔 `config.json`（含通行碼，不要給別人）、翻譯快取 `cache\` | `%LOCALAPPDATA%\Yakuru\data\` | `yakuru\` 資料夾裡 |
| 更新前的設定備份 `config.backup-<原本的版本>-<時間>.json`（同樣含通行碼） | `%LOCALAPPDATA%\Yakuru\data\` | 沒有（`git pull` 不備份） |
| 可選元件 | `%LOCALAPPDATA%\Yakuru\` 底下 | 同左 |
| 伺服器的執行紀錄 | `%LOCALAPPDATA%\Yakuru\logs\server-release.log`（圖示選「看紀錄」可以打開） | 用圖示啟動時在同一個資料夾，檔名是 `server-<一串英數字>.log`；直接執行 `node server.js` 時印在主控台 |

設定備份每次更新前存一份，更新成功後只留最近 5 份。圖示選單的「還原更新前的設定並啟動 x.y.z」用的就是它；如果通知說找不到備份，請先結束圖示，把 `config.json` 換成能用的設定（例如較早的備份），刪掉 `%LOCALAPPDATA%\Yakuru\app\update.json`，再從開始功能表的 Yakuru 資料夾重新開啟「Yakuru」。

設定檔第一次啟動時自動建立。大部分設定在設定頁改即可；少數進階設定（例如 `userscriptAutoUpdate`、Python 與本機模型的路徑）只能直接改 `config.json`，改之前先停止伺服器，改完再啟動。手動指定的路徑請寫完整的絕對路徑。

## 從原始碼執行（開發者）

需要 Windows 與 Node.js 24（開發與測試都用 v24；更舊的版本沒有驗過）。伺服器只用 Node 內建模組，不用 `npm install`。

```powershell
git clone https://github.com/me7fun/BrowserTranslate.git
cd BrowserTranslate\yakuru
node server.js
```

然後用瀏覽器開 <http://127.0.0.1:8787/settings>（連接埠可以在設定頁改）。也可以用系統匣圖示啟動：`wscript.exe tray\imt-tray.vbs`（會找 `PATH` 上的 `node.exe`）。

- 從原始碼執行時，設定檔與翻譯快取放在 `yakuru\` 資料夾裡（已列在 `.gitignore`）。要模擬公開版的資料位置，可以把環境變數 `IMT_DATA_DIR` 設成一個絕對路徑。
- `node server.js --check-config` 只檢查設定檔讀不讀得進去就結束，不啟動伺服器、不改檔。
- 測試：在 `yakuru\` 執行 `npm test`。
- 更新：`git pull`。
- 版本號碼有兩個：程式版本在 `yakuru/package.json` 的 `version`，腳本版本在 `yakuru/userscript/translate.user.js` 的 `@version`（同一個檔裡的 `const VERSION` 要改成一樣）。腳本內容有改才遞增腳本版本；要發佈新的 zip 才遞增程式版本，腳本沒改就不動腳本版本。程式版本請直接改檔案，不要用 `npm version`（它會自動 commit 並打 tag）。

目錄：`yakuru/` 是伺服器、設定頁（`settings.html`）、瀏覽器腳本（`userscript/`）、系統匣圖示（`tray/`）與測試；`plans/` 是各功能的實作計畫；`docs/knowledge/` 是開發筆記。

## 授權

本專案以 [MIT 授權](LICENSE)釋出。可選元件與其他第三方軟體各有自己的授權，見 [THIRD-PARTY.md](THIRD-PARTY.md)。
