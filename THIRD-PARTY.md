# 第三方元件說明

imt-lite 本身以 [MIT 授權](LICENSE)釋出。本頁列出 imt-lite 會用到、但**不屬於本專案**的軟體與模型。

**本專案不散佈下列元件**：它們不在原始碼裡，也不在 Release 的 zip 裡。imt-lite 只提供下載按鈕（設定頁「環境」分頁）或由安裝腳本下載，一律從官方來源取得，並核對寫死在本專案裡的 SHA-256（可選元件見 `imt-lite/components-manifest.json`）。各元件的授權由各自的權利人訂定，下表只是方便查閱的摘要；確切條件以各元件的授權全文為準，使用前請自行閱讀。

## 安裝腳本可能下載的

| 名稱 | 用途 | 來源 | 授權 | 隨 zip 散佈 |
| --- | --- | --- | --- | --- |
| Node.js（Windows x64 免安裝版） | 執行 imt-lite 的伺服器。只有電腦上沒有夠新的 Node.js 時，`install.ps1` 才下載，版本與雜湊寫死在安裝腳本裡 | <https://nodejs.org/> | MIT（Node.js 內附的第三方元件見其 LICENSE 檔） | 否 |

## 設定頁「環境」分頁的可選元件

| 名稱 | 用途 | 來源 | 授權 | 隨 zip 散佈 |
| --- | --- | --- | --- | --- |
| Python 3.13.17（NuGet 上的官方 `python` 套件） | 圖片翻譯與語音辨識共用的 Python 環境（解壓即用，不寫登錄檔） | <https://www.nuget.org/packages/python/3.13.17> | Python Software Foundation License（<https://docs.python.org/3/license.html>） | 否 |
| llama.cpp（`llama-server`，建置 b13145，Windows CUDA 12.4 版） | 在本機執行 PLaMo 翻譯模型 | <https://github.com/ggml-org/llama.cpp/releases/tag/b13145> | MIT（<https://github.com/ggml-org/llama.cpp/blob/master/LICENSE>） | 否 |
| NVIDIA CUDA Runtime（cudart）12.4 | llama-server 使用顯示卡所需的執行階段；取自 llama.cpp 同一個 Release 的 `cudart-llama-bin-win-cuda-12.4-x64.zip` | <https://github.com/ggml-org/llama.cpp/releases/tag/b13145> | NVIDIA CUDA Toolkit EULA（<https://docs.nvidia.com/cuda/eula/index.html>） | 否 |
| PLaMo 3 Translate 2B（GGUF，Q4_K_M） | 本機翻譯模型 | <https://huggingface.co/pfnet/plamo-3-translate-2b-GGUF> | PLaMo Community License（見下方說明） | 否 |
| PLaMo 3 Translate 8B（GGUF，Q4_K_M） | 本機翻譯模型（較大的版本） | <https://huggingface.co/pfnet/plamo-3-translate-8b-GGUF> | PLaMo Community License（見下方說明） | 否 |
| Whisper large-v3-turbo（CTranslate2 格式） | 直播字幕的語音辨識模型 | <https://huggingface.co/dropbox-dash/faster-whisper-large-v3-turbo> | MIT | 否 |
| faster-whisper 1.2.1 | 直播字幕的語音辨識 | <https://github.com/SYSTRAN/faster-whisper> | MIT（<https://github.com/SYSTRAN/faster-whisper/blob/master/LICENSE>） | 否 |
| NVIDIA cuBLAS 12.9.2.10（`nvidia-cublas-cu12`） | 語音辨識使用顯示卡所需的程式庫 | <https://pypi.org/project/nvidia-cublas-cu12/12.9.2.10/> | NVIDIA 專有授權（套件中繼資料：LicenseRef-NVIDIA-Proprietary） | 否 |
| NVIDIA cuDNN 9.29.0.40（`nvidia-cudnn-cu12`） | 同上 | <https://pypi.org/project/nvidia-cudnn-cu12/9.29.0.40/> | NVIDIA 專有授權（套件中繼資料：LicenseRef-NVIDIA-Proprietary） | 否 |
| NVIDIA NVRTC 12.9.86（`nvidia-cuda-nvrtc-cu12`） | 同上 | <https://pypi.org/project/nvidia-cuda-nvrtc-cu12/12.9.86/> | NVIDIA 專有授權（套件中繼資料：LicenseRef-NVIDIA-Proprietary） | 否 |
| numpy 2.5.5 | 圖片翻譯（產生譯圖）與語音辨識 | <https://pypi.org/project/numpy/2.5.5/> | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 | 否 |
| opencv-python-headless 5.1.0.95 | 圖片翻譯（產生譯圖） | <https://pypi.org/project/opencv-python-headless/5.1.0.95/> | Apache 2.0（OpenCV）；打包專案為 MIT（<https://github.com/opencv/opencv-python/blob/4.x/LICENSE.txt>）。套件內附 FFmpeg 等第三方程式庫，授權見套件內的 `LICENSE-3RD-PARTY.txt` | 否 |
| pillow 13.0.0 | 圖片翻譯（產生譯圖） | <https://pypi.org/project/pillow/13.0.0/> | MIT-CMU | 否 |

### PLaMo Community License

PLaMo 3 Translate 模型由 Preferred Networks（PFN）發佈，採用 PLaMo Community License：<https://plamo.preferredai.jp/info/plamo-community-license-en>。

授權頁的摘要（2026 年 12 月查閱）：個人與非商業使用免費；商業使用須先向 PFN 登記，並有營收上限（10 億日圓）。以上只是摘要，可能不完整，也可能隨授權更新而改變；確切條件以授權全文為準，使用前請自行閱讀。imt-lite 不散佈這個模型，只提供從官方頁面下載的按鈕。

### 語音辨識套件的其他相依套件

裝「語音辨識」時，pip 會照 `imt-lite/components/requirements-asr.txt`（鎖定版本與雜湊）一併從 PyPI 安裝下列套件。授權取自各套件發佈的中繼資料：

| 套件 | 版本 | 授權 |
| --- | --- | --- |
| ctranslate2 | 4.9.2 | MIT |
| onnxruntime | 1.32.0 | MIT |
| av（PyAV；內附 FFmpeg 等程式庫，授權見套件內的授權檔） | 19.0.2 | BSD-3-Clause |
| tokenizers | 0.23.3 | Apache-2.0 |
| huggingface-hub | 2.6.0 | Apache-2.0 |
| hf-xet | 1.8.2 | Apache-2.0 |
| flatbuffers | 25.12.19 | Apache-2.0 |
| protobuf | 7.36.2 | BSD-3-Clause |
| packaging | 26.4 | Apache-2.0 OR BSD-2-Clause |
| anyio | 4.16.0 | MIT |
| click | 8.5.1 | BSD-3-Clause |
| colorama | 0.4.6 | BSD |
| filelock | 4.3.3 | MIT |
| fsspec | 2026.9.0 | BSD-3-Clause |
| h11 | 0.16.0 | MIT |
| httpcore2 | 2.18.1 | BSD-3-Clause |
| httpx2 | 2.18.1 | BSD-3-Clause |
| idna | 3.21 | BSD-3-Clause |
| pyyaml | 6.0.4 | MIT |
| tqdm | 4.70.1 | MPL-2.0 AND MIT |
| truststore | 0.10.5 | MIT |
| typing-extensions | 4.16.0 | PSF-2.0 |

（numpy 與三個 NVIDIA 程式庫也在這份清單裡，見上表。）

## 需要你自己安裝的軟體與使用的線上服務

下列軟體與服務 imt-lite 不散佈、也不代為下載，各有自己的授權或使用條款：

- **Tampermonkey**（瀏覽器擴充功能）：從 Edge 或 Chrome 的擴充功能商店安裝。
- **Claude Code**（Anthropic 的命令列工具）：用 Claude 翻譯時需要；請照 Anthropic 的說明安裝與登入。文字會送到 Anthropic，適用 Anthropic 的條款。
- **Google 翻譯**：網頁翻譯選了「Google 翻譯」時，網頁段落會送到 Google 的翻譯端點（非官方用法）。

## 隨原始碼一起散佈的第三方內容

- 除了下面那張 MIT 授權的測試圖片與產品圖示裡的「訳」字（見下一條），沒有找到內嵌的第三方程式碼、字型或圖示（以授權與著作權標示、字型與圖片檔類型搜尋過整個儲存庫）。設定頁的其他小圖示是頁面裡手寫的 SVG；圖片翻譯產生譯圖時用的是 Windows 內建的字型（從 `C:\Windows\Fonts` 讀取），不隨本專案散佈。
- 產品圖示 `imt-lite/assets/`（`yakuru.ico` 與 `icon-*.png`，本專案自製；設定頁的標誌與分頁小圖示也是其中的 `icon-64.png`，直接寫在 `imt-lite/settings.html` 裡）由 `imt-lite/tools/make-icon.ps1` 用程式畫出。圖示裡的「訳」字是用 HG創英角ポップ体（株式会社リコー）畫成的點陣，**只放圖、不放字型檔**；字型由 Microsoft Office 附帶，本專案不散佈。授權說明見下方。`yakuru.ico` 與系統匣用的 `icon-16.png`～`icon-32.png` 在 Release 的 zip 裡。
- 測試用圖片 `imt-lite/test/fixtures/render-dense-cards.png`（第三方，MIT）取自東京都新型コロナウイルス感染症対策サイト的儲存庫（以 MIT 授權釋出）：原檔是 <https://github.com/Tokyo-Metro-Gov/covid19/blob/17bd438569c57d35565c3cebe47ba566a7bf6e4f/static/ogp/number-of-confirmed-cases.png>（959×500），著作權人 Tokyo Metropolitan Government and other contributors，授權 MIT（<https://github.com/Tokyo-Metro-Gov/covid19/blob/development/LICENSE.txt>，全文見下方）。本專案的修改：裁切左上角 312×286 的範圍（原圖座標 x 0–312、y 6–292），去掉全不透明的 alpha 色版與內嵌的色彩設定檔，存成 RGB PNG。只供自動測試使用、不在 Release 的 zip 裡。
- 測試用圖片 `imt-lite/test/fixtures/render-dense-cards-borders.png`（本專案自製）是合成圖：由 `imt-lite/tools/gen-fixture-dense-cards.py` 用程式畫出四張統計小卡，地名虛構、文字與數字自編，不取自任何網頁或照片；圖裡的字是用 Windows 11 內建的 Noto Sans JP（SIL Open Font License）畫成的點陣，不含字型檔本身。只供自動測試使用、不在 Release 的 zip 裡。
- 測試用圖片 `imt-lite/test/fixtures/` 下的 `render-bold-line.png`、`render-outlined.png`、`render-alpha-badge.png`、`render-thin-lines.png`、`render-cut-skip.png`、`render-along-gap.png`、`render-along-short.png`、`render-along-neighbor.png`、`render-box-drift.png`、`render-drift-guards.png`（本專案自製）是合成圖：由 `imt-lite/tools/gen-fixture-render-cases.py` 用程式畫出（粗黑小字、描邊標誌字、徽章、時間軸刻度、按鈕框線、小圖示、活動說明的條列、格線表格、注音等版面），文字、數字、版面全是自編，不取自任何網頁或照片；圖裡的字是用 Windows 11 內建的 Noto Sans JP（SIL Open Font License）畫成的點陣，不含字型檔本身。只供自動測試使用、不在 Release 的 zip 裡。
- 其他測試圖片由本專案製作，或來源尚未逐一確認，同樣只供測試、不在 zip 裡。

### 圖示的「訳」字（HG創英角ポップ体）

HG創英角ポップ体是株式会社リコー的字型，授權說明：<https://rpc.ricoh.com/products/font/license>。

授權頁的摘要：用字型做出來的成品本身不收費時，不需要另外購買商用授權；成品要收費時需要商用授權（每台電腦、每個書體 18,700 日圓）。本軟體目前免費，所以不需要商用授權；**本軟體若日後收費，需要另外購買商用授權**。以上只是摘要，可能不完整，也可能隨授權更新而改變；確切條件以授權頁為準。

### 東京都新型コロナウイルス感染症対策サイト的 MIT 授權全文（`render-dense-cards.png`）

```
MIT License

Copyright (c) 2020 Tokyo Metropolitan Government and other contributors.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
