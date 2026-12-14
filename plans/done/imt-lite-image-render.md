# imt-lite 圖片翻譯改版：伺服器產生譯圖、腳本換圖（腳本 0.10.2）

> Claude 撰寫（未用 Antigravity 草案：做法已由實驗與原版機制研究定案）。需經 Codex plan-review。

## 目標

使用者判定 0.10.0／0.10.1 的「網頁上逐塊疊框」不合格（字被切、密集圖蓋滿且對不上），並要求多參考現成做法。改成和原版付費路線相同的機制：伺服器產生一張與原圖同尺寸的譯圖（擦掉原文、補背景、照原文框寫入譯文），腳本把原圖換成譯圖、再按一次換回。

- 譯文大小貼近原文；單色底時底板顏色＝原底色、字色＝原字色，看起來像原圖換成中文；照片等花背景用補背景＋白字黑邊。
- 腳本只負責：觸發按鈕、狀態顯示、換圖／還原；不再做逐塊排版。

## 已實測／已查證

- 使用者已同意並安裝：獨立 venv `%LOCALAPPDATA%\imt-lite\whisper-venv`（Python 3.12）內有 `opencv-python-headless 5.1`、`pillow 13`。系統字型 `C:\Windows\Fonts\msjh.ttc`（微軟正黑，繁中）、`YuGothM.ttc`／`yugothic` 系列（日文）可用。
- 原型 `scratchpad/img/render.py`：自製 8 塊圖幾乎看不出改過；Ado 商品圖（949×671、31 塊）每塊在原位、原大小、底色自然；不足：Claude 的框比原文小時留下殘字（標題一部分、少數商品名旁）。
- 原版機制（只看機制、未搬程式）：付費路線由伺服器擦字排版回傳譯圖；免費路線前端以框內主色實心蓋框、次色當字色；兩者都以 `bak_src` 保存原網址後替換 `src`／`srcset`（`<picture><source>` 一併），CSS 背景圖存 `bak_background_image` 再換；載不進來改用 blob 網址；還原從 bak 寫回；世代號丟棄過期結果；同時最多 2 張；狀態框在圖中央（讀取中／翻譯中／生成中，失敗 1.5 秒消失）；換行有避頭點與防孤字。

## 涉及檔案

- 新增 `imt-lite/render/image_render.py`：一次性執行（每次請求 spawn，stdin 讀一行 JSON：`{imageBase64, mediaType, width, height, blocks, targetLang}`，stdout 回一行 JSON：`{ok, mediaType:"image/png"|"image/jpeg", base64, stats}`）。只用 numpy、cv2、PIL；不讀寫磁碟（字型檔除外）、不連網。
- 新增 `imt-lite/image-render.js`：Node 端呼叫器（直譯器固定為 venv 路徑或本機 `config.json` 的 `live.pythonPath`／新設 `render.pythonPath`，**不可經 API 修改**；逾時 20 秒；輸出大小上限；錯誤轉固定代碼 `IMAGE_RENDER_UNAVAILABLE`／`IMAGE_RENDER_FAILED`；log 不印圖與文字）。
- 改 `imt-lite/image.js`：Claude 結果驗證後呼叫 render，結果快取鍵加 `renderVersion`（磁碟快取存譯圖 base64 與 blocks）；回應 `result` 增加 `rendered:{mediaType, base64}`（保留 `width/height/blocks`）。render 失敗時回錯誤（不退回疊框）。
- 改 `imt-lite/prompts/image-v1.md` → 新 `image-v2.md`：box 要包住整塊字（寧可稍大）、直排標 `dir:"v"`；`promptVersion` 改 `image-v2`。
- 改 `imt-lite/userscript/translate.user.js`（0.10.2）：拿掉 `layout()`／逐塊譯文層／字級計算；改為換圖。
- 改 `imt-lite/settings.html`：圖片翻譯分頁說明改成「伺服器產生譯圖」；錯誤代碼說明加兩個新碼。
- 測試：`test/image-render.test.js`（假 python：Node 腳本實作同協定）、`test/image.test.js`／`image-http.test.js` 更新、`test/userscript-image.test.js` 改寫（換圖／還原／X 結構／srcset／picture／狀態／過期丟棄）、靜態測試版本。

## 步驟

### A. Python 譯圖產生器（`render/image_render.py`）
1. 解碼原圖（PIL），轉 RGB numpy。
2. 每塊：框外擴 `pad = max(3, round(0.15 × 短邊))`（夾在圖內）。取外擴框外一圈 4px 的像素：主色（量化 16 階取最多）為底色 `bg`，平均絕對差 `spread` < 18 判為單色底。框內與 bg 差 > 60 的像素為字形遮罩，取其中位數為字色 `fg`（與 bg 亮度差 < 50 時改黑或白）。
3. 擦除：單色底 → 外擴框整塊填 `bg`；花背景 → 遮罩膨脹 5×5 後 `cv2.inpaint(TELEA, r=4)`。
4. 排版：
   - 橫排：二分搜尋「放得下的最大字級」（上限 0.85 × 框高，下限 10px），換行逐字（中日韓）／逐詞（拉丁），避頭點（。，、！？）」』）等不放行首、允許上一行 110%），防孤字（最後一行只有 1 字時併回上一行）。下限仍放不下 → 框往下（必要時往上）擴展，單色底以 bg 填擴展區、花背景加 60% 深色底板，最多擴到原框高 2.5 倍，再不行就縮到 9px 允許溢出。
   - 直排（`dir:"v"` 且框高 > 1.5 × 框寬、目標語為中日韓）：逐字由上到下、欄由右到左；放不下改橫排。
   - 字色：單色底用 `fg`；花背景白字＋2px 黑邊。字型：zh-TW／zh-CN 用微軟正黑，ja 用 Yu Gothic，其餘用 Segoe UI（找不到就用 PIL 預設並在 stats 記錄）。
5. 輸出：原圖是 JPEG 就輸出 JPEG（品質 92），否則 PNG；尺寸與原圖相同。

### B. 伺服器
1. `image-render.js`：`renderImage({buffer, mediaType, width, height, blocks, targetLang})` → `{mediaType, buffer}`；spawn 直譯器（`windowsHide`、無 shell）、stdin 寫一行、讀一行；逾時 20 秒 killTree；直譯器不存在 → `IMAGE_RENDER_UNAVAILABLE`。
2. `image.js`：Claude 成功後呼叫 render；快取值存 `{width,height,blocks,rendered}`；回應帶 `rendered`。輸出 base64 上限 12 MB。
3. 圖片工作名額與取消照舊（render 階段可取消＝killTree）。

### C. 腳本（0.10.2）
1. 交件／取件、按鈕、找圖、X 結構偵測沿用。
2. 拿到 `rendered` → 轉成 blob URL（`URL.createObjectURL`）；換圖：
   - `<img>`：存 `data-imt-bak-src`、`data-imt-bak-srcset`，設 `src`＝blob URL、移除 `srcset`；`<picture>` 的 `<source srcset>` 一併暫存移除。
   - X 結構（透明 img＋前一個兄弟背景 div）：另存並替換該 div 的 `background-image`。
   - blob URL 被網站安全政策擋（`error` 事件）→ 改用 data URL 再試一次；再失敗顯示錯誤並還原。
3. 還原：從 data 屬性寫回、`URL.revokeObjectURL`；網站自己換掉 `src`（偵測到 `currentSrc` 不是我們的 blob）→ 清掉狀態不再干預。
4. 狀態框：圖片可見框中央的小框（轉圈＋「翻譯中…」），失敗顯示 1.5 秒後消失；放在既有 closed shadow 宿主。
5. 世代號：還原、換頁、換圖後回來的結果直接丟棄。
6. 版本 0.10.2；預期腳本變小（移除排版程式）。

## 測試方式

- `npm test` 全過。
- Python 產生器：主對話用真 venv 跑 3 張圖（自製測試圖、Ado 商品圖、維基招牌大圖）目視檢查並截圖。
- 自動測試用假 python（Node 腳本）驗協定、逾時、錯誤碼、快取鍵含 renderVersion、取消。
- 實機驗收（使用者 Edge，截圖目視）：維基招牌照片（檔案頁大圖）、字夠大的商品／海報圖、X 推文圖（使用者需重裝才有新版——X 只跑安裝版；改用可自動更新的頁面插入同一張圖驗）、還原零殘留、換頁後不殘留。

## 不做什麼

- 漫畫模式（整頁自動）、右鍵選單、深度學習的文字偵測或修補模型（之後可評估）。
- 疊框的退回路徑（render 不可用就回錯誤）。

## 風險

- Claude 框偏小造成殘字：外擴 pad＋字形遮罩擦除；仍會有殘留時再評估「以字形遮罩連通區域擴張」。
- 花背景的 inpaint 品質有限（TELEA）；字少時可接受，必要時改加半透明深色底板。
- 網站以 React 重繪 `<img>` 會覆蓋我們換的 `src`：偵測後清狀態，不硬改。

## 審查後修訂（Codex plan-review 1 次，6 點全採納；與上文衝突時以這段為準）

1. **換圖生命週期**：逐項記錄 `src`、`srcset`、`sizes`、每個 `<source srcset/sizes>`、X 背景 div 的 `style.backgroundImage` 的原值、原本是否存在、以及腳本寫入的值。清理時只復原「目前值仍等於腳本寫入值」的項目，網站已改的新值保留。成功替換、回退、取消、節點移除、還原時統一 `revokeObjectURL`。測試：網站只改其中一個來源屬性。
2. **先驗證再換**：任何換圖前，先用獨立 `new Image()` 載入候選 URL（blob 優先、失敗再 data），`decode()` 成功（逾時 5 秒）才套用；兩種都失敗就保留原圖並顯示「這個網站不允許顯示譯圖」。X 背景路徑同樣先驗證。
3. **資源上限**：Node 端在送 render 前用既有 `parseImageHeader` 取得寬高；`寬×高 > 12,000,000` 或單邊 > 4096 回 `IMAGE_TOO_LARGE`（render 名額 1，與 Claude 名額分開）。Python 端再用 PIL 讀標頭（`Image.open` 不解碼）檢查同一上限才 `load()`。stdout 串流讀取時即時套用 16 MB 上限，超過就 killTree 回 `IMAGE_RENDER_FAILED`。測試超限後子行程結束、名額釋放。
4. **格式**：保留 alpha（RGBA 圖只在擦除區與文字區寫入不透明像素，其餘 alpha 不動，輸出 PNG）。JPEG 的 EXIF 方向 ≠ 1、或動圖（GIF／WebP 多影格）→ 回 `IMAGE_UNSUPPORTED`（Node 端可先判，Python 端再確認），不硬做。
5. **先規劃再畫**：全部從未修改的原圖取樣；先算出每塊的擦除區與文字區，再統一擦除、最後統一寫字（不讓後一塊擦掉前一塊的譯文）。擴框只能進入「不與其他塊擦除區重疊且在圖內」的空間；放不下時縮字到 9px，仍放不下就截斷並在結尾加「…」（譯文全文仍在回應的 blocks 裡）。花背景的遮罩只取框內像素，不擴張到框外，避免擦到商品輪廓。
6. **真 renderer 測試**：自動測試保留假 python（協定、逾時、錯誤碼、取消、快取鍵）；另加一組「有 venv 才跑、否則 skip」的測試，用固定素材（自製透明 PNG、自製帶 EXIF 旋轉的 JPEG、相鄰框、超長譯文、框貼圖邊）驗尺寸、alpha 保留、錯誤回應。主對話另做目視截圖驗收（密集圖、長譯文）。

## 計畫審查紀錄
- Claude 撰寫 → Codex plan-review 1 次（needs-attention，6 點）→ 全部採納（上段 1–6）。
