# 第三方元件說明

Yakuru 本身以 [MIT 授權](LICENSE)釋出。本頁列出 Yakuru 會用到、但**不屬於本專案**的軟體與模型。

**本專案不散佈下列元件**：它們不在原始碼裡，也不在 Release 的 zip 裡。Yakuru 只提供下載按鈕（設定頁「環境」分頁）或由安裝腳本下載，從各元件的發佈來源取得（不是原作者官方來源的，下表會註明），並核對寫死在本專案裡的 SHA-256（可選元件見 `yakuru/components-manifest.json`）。各元件的授權由各自的權利人訂定，下表只是方便查閱的摘要；確切條件以各元件的授權全文為準，使用前請自行閱讀。

## 安裝腳本可能下載的

| 名稱 | 用途 | 來源 | 授權 | 隨 zip 散佈 |
| --- | --- | --- | --- | --- |
| Node.js（Windows x64 免安裝版） | 執行 Yakuru 的伺服器。只有電腦上沒有夠新的 Node.js 時，`install.ps1` 才下載，版本與雜湊寫死在安裝腳本裡 | <https://nodejs.org/> | MIT（Node.js 內附的第三方元件見其 LICENSE 檔） | 否 |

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
| PyTorch 2.11.0（CUDA 12.8 版，`torch==2.11.0+cu128`） | 漫畫本機翻譯（找字、讀字、擦字的模型執行環境）。從 PyTorch 官方的套件索引下載 | <https://download.pytorch.org/whl/cu128/torch/> | BSD-3-Clause（<https://github.com/pytorch/pytorch/blob/main/LICENSE>） | 否 |
| NVIDIA CUDA／cuDNN 等執行階段（包在上面的 PyTorch CUDA 版 wheel 裡） | PyTorch 使用顯示卡所需的程式庫 | <https://download.pytorch.org/whl/cu128/torch/> | NVIDIA 專有授權（CUDA Toolkit EULA：<https://docs.nvidia.com/cuda/eula/index.html>；cuDNN 等依各自的 NVIDIA 授權） | 否 |
| torchvision 0.26.0（CUDA 12.8 版） | 漫畫本機翻譯（找字模型的影像處理） | <https://github.com/pytorch/vision> | BSD-3-Clause（<https://github.com/pytorch/vision/blob/main/LICENSE>） | 否 |
| Transformers 5.27.1 | 漫畫本機翻譯（載入找字、讀字模型） | <https://github.com/huggingface/transformers> | Apache-2.0 | 否 |
| ogkalu/comic-text-and-bubble-detector | 漫畫本機翻譯的找字模型（對話框與框外的字） | <https://huggingface.co/ogkalu/comic-text-and-bubble-detector> | Apache-2.0 | 否 |
| kha-white/manga-ocr-base | 漫畫本機翻譯的讀字模型 | <https://huggingface.co/kha-white/manga-ocr-base> | Apache-2.0（訓練資料的授權見下方「漫畫本機翻譯的模型」，**發佈前確認中**） | 否 |
| `big-lama.pt`（LaMa 擦字模型的 TorchScript 檔） | 漫畫本機翻譯的擦字模型。**不是原作者的官方來源**：是第三方專案 enesmsahin/simple-lama-inpainting 重新打包的檔，權重源自 advimman/lama | <https://github.com/enesmsahin/simple-lama-inpainting/releases/tag/v0.1.0> | Apache-2.0（LaMa：<https://github.com/advimman/lama/blob/main/LICENSE>） | 否 |
| `lama_large_512px.ckpt`（漫畫版 LaMa 擦字權重） | 漫畫本機翻譯的擦字權重（載進上面那個檔的網路）。**不是原作者的官方來源**：由個人帳號 dreMaz 發佈 | <https://huggingface.co/dreMaz/AnimeMangaInpainting> | 模型卡寫 MIT（**發佈前確認中**，見下方） | 否 |
| PaddleOCR-VL 1.5 | 漫畫讀字加強（可選，要 NVIDIA 顯示卡） | <https://huggingface.co/PaddlePaddle/PaddleOCR-VL-1.5> | Apache-2.0 | 否 |

### PLaMo Community License

PLaMo 3 Translate 模型由 Preferred Networks（PFN）發佈，採用 PLaMo Community License：<https://plamo.preferredai.jp/info/plamo-community-license-en>。

授權頁的摘要（2026 年 12 月查閱）：個人與非商業使用免費；商業使用須先向 PFN 登記，並有營收上限（10 億日圓）。以上只是摘要，可能不完整，也可能隨授權更新而改變；確切條件以授權全文為準，使用前請自行閱讀。Yakuru 不散佈這個模型，只提供從官方頁面下載的按鈕。

### 語音辨識套件的其他相依套件

裝「語音辨識」時，pip 會照 `yakuru/components/requirements-asr.txt`（鎖定版本與雜湊）一併從 PyPI 安裝下列套件。授權取自各套件發佈的中繼資料：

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

### 漫畫本機翻譯的模型

模型檔一律釘在固定版本下載（Hugging Face 的網址釘 commit、GitHub 的釘 Release），並核對 SHA-256。其中兩項的來源與授權還沒確認完，**發佈前確認中**：

- **kha-white/manga-ocr-base**：模型本身是 Apache-2.0；它的訓練資料用了 Manga109，Manga109 的使用條件對這個模型的散佈與使用有沒有影響，發佈前確認中。
- **`lama_large_512px.ckpt`**：由個人帳號 dreMaz 在 Hugging Face 發佈，授權只見於模型卡（MIT），沒有獨立的授權檔，也不是 LaMa 原作者發佈的；發佈前確認中。

另外，`big-lama.pt` 不是 LaMa 原作者（advimman/lama）發佈的檔，而是第三方專案 enesmsahin/simple-lama-inpainting 把原版權重轉成 TorchScript 後放在它的 Release 裡；授權照原版 LaMa 的 Apache-2.0。設定頁安裝這個元件的確認框也會寫明這兩個檔不是官方來源。

### 漫畫本機翻譯套件的其他相依套件

裝「漫畫本機翻譯」時，pip 會照 `yakuru/components/requirements-manga.txt`（鎖定版本與雜湊）一併安裝下列套件（`torch` 與 `torchvision` 從 PyTorch 官方索引 <https://download.pytorch.org/whl/cu128>，其餘從 PyPI）。授權取自各套件發佈的中繼資料：

| 套件 | 版本 | 授權 |
| --- | --- | --- |
| safetensors | 0.8.0 | Apache-2.0 |
| regex | 2026.12.10 | Apache-2.0 AND CNRI-Python |
| kernels | 0.19.3 | Apache-2.0 |
| tomlkit | 0.15.3 | MIT |
| typer | 0.29.4 | MIT |
| pydantic | 2.14.4 | MIT |
| pydantic-core | 2.50.5 | MIT |
| annotated-types | 0.8.0 | MIT |
| annotated-doc | 0.0.7 | MIT |
| typing-inspection | 0.4.5 | MIT |
| shellingham | 1.5.4 | ISC |
| rich | 15.0.0 | MIT |
| markdown-it-py | 4.4.0 | MIT |
| mdurl | 0.1.2 | MIT |
| pygments | 2.21.0 | BSD-2-Clause |
| sympy | 1.14.0 | BSD-3-Clause |
| mpmath | 1.3.0 | BSD-3-Clause |
| networkx | 3.7 | BSD-3-Clause |
| jinja2 | 3.1.6 | BSD-3-Clause |
| markupsafe | 3.0.3 | BSD-3-Clause |
| setuptools | 78.1.0 | MIT |

（numpy、pillow，以及 tokenizers、huggingface-hub、hf-xet 等語音辨識也用到的套件同一版本，見上面兩張表。）

## 需要你自己安裝的軟體與使用的線上服務

下列軟體與服務 Yakuru 不散佈、也不代為下載，各有自己的授權或使用條款：

- **Tampermonkey**（瀏覽器擴充功能）：從 Edge 或 Chrome 的擴充功能商店安裝。
- **Claude Code**（Anthropic 的命令列工具）：用 Claude 翻譯時需要；請照 Anthropic 的說明安裝與登入。文字會送到 Anthropic，適用 Anthropic 的條款。
- **Google 翻譯**：網頁翻譯選了「Google 翻譯」時，網頁段落會送到 Google 的翻譯端點（非官方用法）。

## 隨原始碼一起散佈的第三方內容

- 除了下面那張 MIT 授權的測試圖片與產品圖示裡的「訳」字（見下一條），沒有找到內嵌的第三方程式碼、字型或圖示（以授權與著作權標示、字型與圖片檔類型搜尋過整個儲存庫）。設定頁的其他小圖示是頁面裡手寫的 SVG；圖片翻譯產生譯圖時用的是 Windows 內建的字型（從 `C:\Windows\Fonts` 讀取），不隨本專案散佈。
- 產品圖示 `yakuru/assets/`（`yakuru.ico` 與 `icon-*.png`，本專案自製；設定頁的標誌與分頁小圖示也是其中的 `icon-64.png`，直接寫在 `yakuru/settings.html` 裡）由 `yakuru/tools/make-icon.ps1` 用程式畫出。圖示裡的「訳」字是用 HG創英角ポップ体（株式会社リコー）畫成的點陣，**只放圖、不放字型檔**；字型由 Microsoft Office 附帶，本專案不散佈。授權說明見下方。`yakuru.ico` 與系統匣用的 `icon-16.png`～`icon-32.png` 在 Release 的 zip 裡。
- 測試用圖片 `yakuru/test/fixtures/render-dense-cards.png`（第三方，MIT）取自東京都新型コロナウイルス感染症対策サイト的儲存庫（以 MIT 授權釋出）：原檔是 <https://github.com/Tokyo-Metro-Gov/covid19/blob/17bd438569c57d35565c3cebe47ba566a7bf6e4f/static/ogp/number-of-confirmed-cases.png>（959×500），著作權人 Tokyo Metropolitan Government and other contributors，授權 MIT（<https://github.com/Tokyo-Metro-Gov/covid19/blob/development/LICENSE.txt>，全文見下方）。本專案的修改：裁切左上角 312×286 的範圍（原圖座標 x 0–312、y 6–292），去掉全不透明的 alpha 色版與內嵌的色彩設定檔，存成 RGB PNG。只供自動測試使用、不在 Release 的 zip 裡。
- 測試用圖片 `yakuru/test/fixtures/render-dense-cards-borders.png`（本專案自製）是合成圖：由 `yakuru/tools/gen-fixture-dense-cards.py` 用程式畫出四張統計小卡，地名虛構、文字與數字自編，不取自任何網頁或照片；圖裡的字是用 Windows 11 內建的 Noto Sans JP（SIL Open Font License）畫成的點陣，不含字型檔本身。只供自動測試使用、不在 Release 的 zip 裡。
- 測試用圖片 `yakuru/test/fixtures/` 下的 `render-bold-line.png`、`render-outlined.png`、`render-alpha-badge.png`、`render-thin-lines.png`、`render-cut-skip.png`、`render-along-gap.png`、`render-along-short.png`、`render-along-neighbor.png`、`render-box-drift.png`、`render-drift-guards.png`（本專案自製）是合成圖：由 `yakuru/tools/gen-fixture-render-cases.py` 用程式畫出（粗黑小字、描邊標誌字、徽章、時間軸刻度、按鈕框線、小圖示、活動說明的條列、格線表格、注音等版面），文字、數字、版面全是自編，不取自任何網頁或照片；圖裡的字是用 Windows 11 內建的 Noto Sans JP（SIL Open Font License）畫成的點陣，不含字型檔本身。只供自動測試使用、不在 Release 的 zip 裡。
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
