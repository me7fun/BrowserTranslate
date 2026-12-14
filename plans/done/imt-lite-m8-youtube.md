# imt-lite 直播字幕擴充到 YouTube 直播（腳本 0.12.0）

（Claude 撰寫；沿用 `plans/imt-lite-m8-twitch.md` 的架構與修訂 1–16、`plans/imt-lite-live-lang.md`。）

## 目標

使用者要求「Twitch 做完看能不能也做 YouTube 的實況」。伺服器端（Whisper worker、常駐 Claude、`/translate/live/*` 端點）完全沿用；只在油猴腳本加 YouTube 直播頁的偵測、抓音訊與疊字幕。

## 已實測前提（使用者的 Edge，YouTube 日文新聞直播）

- `video.html5-main-video` 的 `captureStream()` 成功，有 1 條音訊軌（MSE blob 來源，和 Twitch 相同）。
- 直播的 `video.duration` 是**有限值**（DVR 視窗，例如 6462 秒），不是 `Infinity`——Twitch 的「duration 為 Infinity」條件在 YouTube 不成立。
- 直播標記 `.ytp-live-badge` 存在且顯示；`window.ytInitialPlayerResponse.videoDetails.isLive` 為 true（但 YouTube 是單頁應用，換影片後這個變數不一定更新）；`#movie_player` 沒有 `ytp-live` class。
- 頁面上只有 1 個 `<video>`；懸浮球照常出現（腳本有在跑）。這支直播沒有字幕軌。
- 載入器在 YouTube 能否執行下載的新版沒有確認（YouTube 有 Trusted Types；若像 X 一樣被擋，只跑安裝版，重裝即可）。

## 涉及檔案

- `imt-lite/userscript/translate.user.js`：`startLive` 抽出「網站介面」（Twitch／YouTube 各一組：網址判斷、主播放器與 video 選擇、直播判斷、字幕掛點、換頁事件、頻道語言），版本 0.12.0。
- `imt-lite/settings.html`：「直播字幕」分頁說明加上 YouTube（三語）。
- 測試：`test/userscript-live.test.js`（假 DOM 加 YouTube 結構）、版本字串相關測試、`test/settings-*.test.js`（說明文字若有測）。

## 步驟

1. **網站判斷**：`location.hostname` 是 `www.youtube.com`（不含 `m.youtube.com`、`music.youtube.com`）且路徑是 `/watch`、`/live/<id>` 或 `/@<handle>/live` 時啟用 YouTube 介面；其他維持 Twitch 或不啟用（懸浮球面板與快捷鍵的「直播字幕」列照現有規則顯示）。
2. **主播放器與 video**：播放器 `#movie_player`，video `#movie_player video.html5-main-video`；字幕宿主掛在 `#movie_player`（它是定位容器，全螢幕時也是全螢幕元素）。沿用 0.11.3 的「影片與裁切祖先交集」定位。
3. **直播判斷**：`.ytp-live-badge` 存在、可見（computed display 不是 none、沒有 `disabled` 屬性），且 `video.readyState ≥ 2`；不看 duration。播完的直播回放（標記不顯示）不啟用並提示「這不是直播」。
4. **廣告**：`#movie_player` 有 `ad-showing` class 時，照 Twitch 換台的規則處理（停止送音訊，廣告結束後自動重新開始會話）；以真機確認 class 名稱。
5. **換頁**：YouTube 是單頁應用。監聽 `yt-navigate-finish`（document 事件）與 video `emptied`／`loadedmetadata`；換到別支影片或離開直播頁就停止並清理（同 Twitch 換台）。
6. **頻道語言**：YouTube 沒有像 Twitch 的語言標籤，`languages` 一律不帶（行為同 0.11.1 的每段自動偵測）。
7. **設定頁**：「直播字幕」分頁的說明改成「Twitch 與 YouTube 直播頁」，三語同步。
8. **腳本大小**：加完預估超過 524,288 位元組。0.11.4 已把上限放寬到 2 MB，但使用者**重裝後**才生效；未重裝前若伺服器送出超過 512 KB 的版本，舊載入器會退回安裝版（失去 0.10 之後的功能）。所以**本版只在使用者重裝腳本之後才併入 main**；在那之前留在分支。

## 測試方式

- 假 DOM（YouTube 結構）：網址判斷（watch、live、@handle/live、shorts 不啟用、music 不啟用）；直播判斷（標記顯示／隱藏／disabled、readyState 不足）；廣告 class 出現與消失時停止與重開；`yt-navigate-finish` 換影片時清理；宿主掛在 `#movie_player`、字幕在交集內；`languages` 不帶。
- Twitch 既有測試全過（介面抽出不得改變 Twitch 行為）。
- 整套 `npm test` 全過。
- 真機（使用者重裝後，在其 Edge 截圖）：YouTube 日文直播一般、劇院、全螢幕三種模式的雙語字幕；廣告插播前後；換到另一支影片時字幕消失、伺服器 session-end；Twitch 回歸（一般模式一句）。

## 不做什麼

- 不做 YouTube 一般影片（非直播）的字幕——那類影片多半有字幕軌，屬另一個功能。
- 不用 YouTube 自己的即時字幕軌當來源（很多直播沒有）。
- 不改伺服器端、不改 Whisper／Claude 設定。
- 不支援 m.youtube.com、YouTube Music、嵌入在其他網站的 YouTube 播放器。

## 審查後修訂（與上文衝突時以這段為準）

1. **大小與交付**：main 已是 0.11.4（伺服器 `USERSCRIPT_MAX_BYTES` 與載入器 `LOADER_MAX_CODE_BYTES` 都是 2 MB；審查時 worktree 尚未跟上）。實作前 worktree 先快轉到 main。完成後量成品位元組數。併入 main 的條件改成可驗證的：使用者的 Edge 上已安裝版本 ≥ 0.11.4（設定頁或載入器診斷可讀到安裝版版本）。另寫一個測試確認：舊載入器（上限 512 KB）遇到超過上限的伺服器版會退回安裝版、不報錯。
2. **影片身分**：會話綁定 YouTube 影片 ID（`/watch?v=`、`/live/<id>`；`/@handle/live` 以播放器實際載入的影片 ID 為準——優先 `#movie_player` 的 `getVideoData().video_id`，拿不到再看網址）。在設定回應後、開始擷取、每次送音訊、渲染前都比對影片 ID，不同就作廢會話（同 Twitch 的頻道身分檢查）。控制器在 YouTube 網域一律初始化（不因目前路徑不是直播頁而回 null），依路由與播放器狀態更新「直播字幕」是否可用；從首頁點進直播也能開。
3. **廣告獨立暫停狀態**：`#movie_player.ad-showing` 出現時進入「廣告暫停」：擷取回呼與 pump 送件前都檢查，丟棄佇列與累積到一半的音訊，停止原會話並忽略它晚到的回應；使用者開關維持「開」。廣告結束後確認同一支影片 ID、使用者仍開著、主音軌就緒，才建新會話。測試：廣告中啟動、廣告中關閉、廣告中換片、播放器被替換。
4. **直播判斷拆三件**：直播身分（`.ytp-live-badge` 可見——用 `checkVisibility()` 或祖先也不隱藏；`disabled` 的意義以真機確認後寫回本計畫）＋媒體就緒（readyState ≥ 2 且有音軌；最多等 10 秒，逾時提示）＋直播結束（`video.ended`、標記消失持續 3 秒、或影片 ID 改變 → 停止）。測試：載入中、直播邊緣、往回拖（DVR 回看）、控制列隱藏、直播轉回放。
5. **確認實際執行的版本**：真機驗收時用載入器診斷（`[imt-lite:diag]` 的版本或 loader 紀錄）確認 YouTube 上跑的是下載版還是安裝版，結果寫回本計畫；若被擋，交付方式寫成「YouTube 需重裝」。

## 計畫審查紀錄
- Claude 撰寫 → Codex plan-review 1 次（needs-attention，5 點）→ 全部採納（修訂 1–5；第 1 點的「伺服器仍 512 KB」是審查時 worktree 落後，main 已放寬，改採可驗證的併入條件）。

## 風險

- YouTube 的 DOM class 名稱可能改版；選擇器集中成常數，壞了只改一處。
- 載入器在 YouTube 可能被 Trusted Types 擋（只跑安裝版）；重裝即可。
