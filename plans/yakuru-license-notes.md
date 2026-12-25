# 第一次公開 Release 前：更正第三方授權說明

狀態：已實作（分支 `dispatch/p1-license-notes`）。本檔是併入獨立審查意見後的定稿；確認框的畫面還沒看。
行號是改之前的（`f653b25`），只供定位。外部來源的查證日期都是 2026-12-26。

## 機制筆記

1. **系統與職責**：專案對外的第三方授權聲明。`THIRD-PARTY.md`（隨 zip 散佈）、設定頁「漫畫本機翻譯」的安裝確認框（`settings.html` 三語字典＋`components-manifest.json` 的 `extraSources`）、README 的可選元件段、`ocr.py` 裡借用程式的出處。
2. **症狀所在**：擦字權重只寫了 MIT，又寫「不是原作者的官方來源」，像第三人轉放；訓練資料名稱少了「-s」；`mangaocr_post()` 沒在授權文件列出處；`THIRD-PARTY.md` 有 5 行寫著「發佈前確認中」；README 英文摘要的安裝方式和中文段不一致。
3. **現況為何如此**：這些字是漫畫本機翻譯接進產品時寫的，當時還沒查完授權。之後查到的事實寫進了知識頁，對外文件沒跟著改。
4. **改什麼、牽動誰**：只改文字與註解，不改程式行為。確認框的「另外會下載」是把清單的 `name`、`license` 原樣印出來，所以清單也是使用者看得到的文字。清單格式驗不過會讓所有元件停用，由「真實清單」測試擋。
5. **怎麼驗**：先改測試看它失敗，再改文字；跑相關測試；確認框畫面另外看。

## 既有知識

跑過 `wiki-search.js 授權 THIRD-PARTY Manga109 Apache`，讀了命中的頁：

- `docs/knowledge/decisions/manga-local-inpaint.md`〈模型授權分三層查〉：程式、權重、訓練資料分開查；說法不一致就並列附連結；沒寫的就記「沒寫」；資料集名稱要一字不差。
- `docs/knowledge/decisions/manga-local-ocr-model.md`〈限制〉：manga-ocr 的訓練資料是 Manga109-s，不是限學術的 Manga109。
- `docs/knowledge/decisions/managed-components-install.md`：來源不是官方的元件，要在確認列標明來源與授權。所以「個人帳號發佈」要留著，只換掉會誤導的那半句。
- `docs/knowledge/workflow/release-installer.md`：升版、打包、驗收的順序。
- 沒有查到以前做過這次更正的計畫。

## 查證到的事實

### 1. 擦字權重 `lama_large_512px.ckpt`

- **模型卡**寫 `license: mit`，正文是「lama_large_512px.ckpt is finetuned [big lama] on 300k manga and anime style data.」。模型庫沒有授權檔。<https://huggingface.co/dreMaz/AnimeMangaInpainting>
- **GitHub 上的說法**：`dmMaze/BallonsTranslator` 的 issue 1295 有人問：「could you please confirm whether you are the model creator or otherwise authorized to speak for `dreMaz/AnimeMangaInpainting`?」。該 repo 擁有者 dmMaze 回：「Yes it's me, and the finetuned lama checkpoint is licensed under Apache 2.0, following the [lama] repo」。<https://github.com/dmMaze/BallonsTranslator/issues/1295#issuecomment-5420765467>
- **「dreMaz 就是 dmMaze」只有這則回覆為證**，Hugging Face 模型頁沒寫。所以文件要寫出是誰說的。
- **「作者」指微調的作者**，不是 LaMa 的作者，寫的時候要分清楚。
- **訓練圖來源查不到**：同一個 issue 問了，回覆沒有答；模型卡也沒寫。
- **底模 LaMa 的權重**：協作者只回「I'm quite sure that repo says apache 2.0」。<https://github.com/advimman/lama/issues/230#issuecomment-1817604197>

### 2. manga-ocr

- **程式**：Apache-2.0 全文，版權行是沒填的範本；沒有 NOTICE；`ocr.py` 沒有版權檔頭。<https://github.com/kha-white/manga-ocr/blob/c333b5d36e88d539d6b040b4c4cf90ad5ecd4f69/LICENSE>
- **模型**：模型卡寫 `license: apache-2.0`、`datasets: manga109s`；沒有另外的授權檔。<https://huggingface.co/kha-white/manga-ocr-base>
- **訓練資料出處**：README〈Acknowledgments〉列「Manga109-s dataset」與「CC-100 dataset」。<https://github.com/kha-white/manga-ocr#acknowledgments>
- **Manga109-s 的條款**：允許把機器學習的結果用於商業，有附帶條件；公開結果（包含模型）時要標明用了它。限學術非商業的是 Manga109。<https://manga109.github.io/manga109-project-website/en/>

### 3. `mangaocr_post()`

- 上游 v0.1.16（commit `c333b5d36e88d539d6b040b4c4cf90ad5ecd4f69`）`manga_ocr/ocr.py` 的 `post_process`：去空白、換刪節號、合併連續的點這三步和我們的幾乎相同（差在變數名與先編譯正規式）；第四步上游呼叫 `jaconv.h2z`，我們呼叫檔內的 `h2z()`。
- **Apache-2.0 第 4 條**：附授權全文；改過的檔要有明顯的修改聲明；保留上游的版權與出處聲明；上游有 NOTICE 才要附。這裡沒有版權行可留，也沒有 NOTICE。
- manga-ocr 的 LICENSE 和 LaMa 的那份只差版權那一行，所以共用 `THIRD-PARTY.md` 現有的全文。
- **`h2z()` 的字表**：半形片假名那一串等於 jaconv 0.5.0（MIT）`conv_table.py` 的 `HALF_KANA_SEION` 拿掉「ヮヰヱヵヶヽヾ」、其餘順序相同。看不出是抄的還是自己列的，所以不寫「自己寫的」，只寫輸出對照過。

## 逐檔的改法

### A. `THIRD-PARTY.md`

- 第 5 行：刪掉「（不是原作者官方來源的，下表會註明）」。不改寫成「下表列出每一項的來源」，因為表裡少了 `haas-ja`、`plamo-31b` 與 speech.cpp。（三項已補，見 G 節。）
- 第 35、36 行：拿掉「發佈前確認中」；讀字模型寫 Manga109-s；擦字權重寫「由微調者用個人帳號 dreMaz 發佈，不是 LaMa 原團隊發佈的」，授權欄兩種說法並列。
- 第 80～83 行：兩項模型照查到的事實重寫，擦字權重的兩種授權各附連結，並寫明是 dmMaze 在 issue 回覆的。
- 第 125、126 行：散佈的第三方內容加上 `mangaocr_post()`，「那個檔」改「兩個檔」。
- 第 345 行後：新增〈讀字後處理〉一節。不再貼一份 Apache 全文。

### B. `yakuru/settings.html`

`comp.cfNoteMangaLocal` 三語（第 3118、4270、5422 行）換掉擦字權重那一句：

- 中：擦字權重 lama_large_512px.ckpt 是 LaMa 的漫畫微調版，由微調的作者用個人帳號發佈
- 英：The erasing weights lama_large_512px.ckpt are a manga fine-tune of LaMa, published by the fine-tune's author from a personal account.
- 日：消去モデル lama_large_512px.ckpt は LaMa を漫画向けに微調整したもので、微調整した作者が個人アカウントで公開しています。

第 6037、9829 行的註解跟著改。

### C. `yakuru/components-manifest.json`（`manga-local` 的 `extraSources`）

三種語言的確認框都原樣顯示這些英文。`name`、`license` 各限 80 字，最多 10 筆。

- 讀字模型的 `name` 加「(trained on Manga109-s)」。
- 擦字權重的 `name` 改成「lama_large_512px.ckpt: personal upload (dreMaz/AnimeMangaInpainting)」，`license` 維持「MIT (model card)」。
- 後面加一筆「lama_large_512px.ckpt: license stated by dmMaze on GitHub」，授權 Apache-2.0，連到那則回覆。每筆只能放一個授權連結，所以用兩筆並列，不用改程式。

元件的 `version`、檔名、大小、雜湊都不動，已安裝的使用者不會被要求重裝。

### D. `yakuru/render/mangalocal/ocr.py`

檔頭加出處、授權與修改聲明；`mangaocr_post()` 的 docstring 指到檔頭。程式不動。不寫「其餘部分是 Yakuru 的程式」，因為其他函式的出處沒查。

### E. `README.md`

- 第 3 行英文摘要的安裝方式改成和中文段一致（setup.exe、核對 SHA-256、沒有簽章會跳 SmartScreen、zip 用 `install.cmd`）。
- 第 146、153 行：拿掉「都是官方的」與「不是原作者的官方來源」，改寫成由微調的作者用個人帳號發佈。

### F. `yakuru/package.json`

程式版本 0.16.30 → 0.16.31，單獨提交。腳本沒改，腳本版本不動。

### G. `THIRD-PARTY.md` 補三項可選元件（後來補的，「要使用者看的點」第 6 點已處理）

- PLaMo 3 Translate 31B：模型卡連到和 2B、8B 同一份 PLaMo Community License。<https://huggingface.co/pfnet/plamo-3-translate-31b-GGUF>
- speech.cpp 0.17.0：MIT，Copyright (c) 2026 Sakasegawa；用的 ggml 分支也是 MIT。發佈頁沒有列第三方程式庫的授權。<https://github.com/nyosegawa/speech.cpp/blob/v0.17.0/LICENSE>、<https://github.com/nyosegawa/ggml/blob/speech.cpp/LICENSE>
- speech.cpp 原始碼的 `vendor/` 內附 cpp-httplib（MIT，<https://raw.githubusercontent.com/nyosegawa/speech.cpp/v0.17.0/vendor/cpp-httplib/LICENSE>）與 miniaudio（公有領域或 MIT-0，<https://raw.githubusercontent.com/nyosegawa/speech.cpp/v0.17.0/vendor/miniaudio/LICENSE>）。
- Haas-ja v1.0 GGUF：sakasegawa 的轉檔與 Third Intelligence 的原模型，模型卡都寫 Apache-2.0。<https://huggingface.co/sakasegawa/Haas-ja-v1.0-GGUF>、<https://huggingface.co/third-intelligence/Haas-ja-v1.0>
- `make-release.test.js` 加一個測試：manifest 裡可安裝元件的來源網址都要列在 `THIRD-PARTY.md`。

## 測試

- `settings-i18n.test.js`：三語比對新句子，並擋舊說法回來。
- `components.test.js`「真實清單」：擦字權重兩筆分別驗 MIT 與 Apache-2.0；讀字模型要有 Manga109-s。
- `make-release.test.js` 新增一個：切出〈讀字後處理〉那一節與 `ocr.py` 檔頭再比對來源、commit、修改聲明（整份比對會被 LaMa 那節的「已修改」蒙混過去）；`THIRD-PARTY.md` 不能再有「發佈前確認中」或沒接「-s」的資料集名。

## 驗收

### 程式驗

- repo 根目錄 `npx eslint .`；`yakuru` 資料夾跑 `settings-i18n`、`components`、`components-route`、`make-release`、`manga-local-ocr`。
- `manga-local-ocr` 沒有 Python 環境時會整批跳過，要確認沒有被跳過。
- `ocr.py` 的 diff 只有註解與 docstring。
- 打包後拆 zip，確認裡面的 `THIRD-PARTY.md` 是新的。

### 還要另外做的

- **看確認框畫面**（三種語言）：這次只做程式驗證。不要在使用者的瀏覽器開測試埠的 `/settings`，會讓所有分頁的腳本改連測試埠（`docs/knowledge/pitfalls/userscript-pairs-with-last-opened-settings-page.md`）。要開測試伺服器時一定要設 `IMT_RUN_DIR` 指到暫存夾，不然會和正式伺服器共用執行資料夾。
- **舊元件＋新程式**：裝好 0.16.31 後，在正式埠確認「漫畫本機翻譯」仍顯示已安裝。
- README 與 `THIRD-PARTY.md` 推上去後，在 GitHub 頁面看一次排版。

## 要使用者看的點

以下不是法律意見。

1. **兩種授權並列，沒有判斷哪個算數。** 兩種都是寬鬆授權，Yakuru 也不散佈權重。
2. **擦字權重的訓練圖來源查不到。** 照實寫「沒有寫圖的來源」。
3. **Manga109-s 的標明義務是不是落在 Yakuru，沒把握。** 條文講的是公開結果（包含模型）時，Yakuru 只提供下載按鈕；標了沒有壞處，所以都標。
4. **三行程式算不算需要標示的程度，沒把握。** 照需要標示處理；上游沒填版權行，所以只寫作者帳號。
5. **要不要把 jaconv 的 MIT 授權全文列進 `THIRD-PARTY.md`。** a（目前）先不列；b 保守起見列上。
6. **`THIRD-PARTY.md` 的表格少了 `haas-ja`、`plamo-31b` 與 speech.cpp。** 不在這次範圍；要補的話 Haas 要列 speech.cpp（MIT）與 GGUF 轉檔（Apache-2.0）並標明轉檔者。（已補，見 G 節。）
7. **第一個公開版從 0.16.30 改成 0.16.31**，公告草稿的檔名、版本號、下載檔名要跟著改。
8. **「作者」這個稱呼**會出現在三種語言的畫面上，靠的是 issue 裡一句「Yes it's me」。`THIRD-PARTY.md` 寫明是誰說的並附連結。

## 沒查的

- manga-ocr 字表和一個 CC BY-SA 日文模型相同，這件事只照知識頁，沒重查，也沒寫進對外文件。
- 找字模型 ogkalu 只看了模型卡；PaddleOCR-VL 與 `ocr.py` 其他函式的出處沒查。

## 不做什麼

- 不改確認框的程式；不改 `plans/` 舊計畫裡當時的寫法。
- 不直接改知識頁，做完後另外提案。
