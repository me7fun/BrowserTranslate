# 第三方元件說明

Yakuru 本身以 [MIT 授權](LICENSE)釋出。本頁列出 Yakuru 會用到、但**不屬於本專案**的軟體與模型，以及本專案裡改自別的專案的程式（見「隨原始碼一起散佈的第三方內容」）。

**本專案不散佈下面三節（安裝腳本、可選元件、線上服務）列的元件**：它們不在原始碼裡，也不在 Release 的 zip 裡。Yakuru 只提供下載按鈕（設定頁「環境」分頁）或由安裝腳本下載，從各元件的發佈來源取得，並核對寫死在本專案裡的 SHA-256（可選元件見 `yakuru/components-manifest.json`）。各元件的授權由各自的權利人訂定，下表只是方便查閱的摘要；確切條件以各元件的授權全文為準，使用前請自行閱讀。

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
| PLaMo 3 Translate 31B（GGUF，Q4_K_M） | 本機翻譯模型（最大的版本） | <https://huggingface.co/pfnet/plamo-3-translate-31b-GGUF> | PLaMo Community License（見下方說明） | 否 |
| Whisper large-v3-turbo（CTranslate2 格式） | 直播字幕的語音辨識模型 | <https://huggingface.co/dropbox-dash/faster-whisper-large-v3-turbo> | MIT | 否 |
| faster-whisper 1.2.1 | 直播字幕的語音辨識 | <https://github.com/SYSTRAN/faster-whisper> | MIT（<https://github.com/SYSTRAN/faster-whisper/blob/master/LICENSE>） | 否 |
| NVIDIA cuBLAS 12.9.2.10（`nvidia-cublas-cu12`） | 語音辨識使用顯示卡所需的程式庫 | <https://pypi.org/project/nvidia-cublas-cu12/12.9.2.10/> | NVIDIA 專有授權（套件中繼資料：LicenseRef-NVIDIA-Proprietary） | 否 |
| NVIDIA cuDNN 9.29.0.40（`nvidia-cudnn-cu12`） | 同上 | <https://pypi.org/project/nvidia-cudnn-cu12/9.29.0.40/> | NVIDIA 專有授權（套件中繼資料：LicenseRef-NVIDIA-Proprietary） | 否 |
| NVIDIA NVRTC 12.9.86（`nvidia-cuda-nvrtc-cu12`） | 同上 | <https://pypi.org/project/nvidia-cuda-nvrtc-cu12/12.9.86/> | NVIDIA 專有授權（套件中繼資料：LicenseRef-NVIDIA-Proprietary） | 否 |
| speech.cpp 0.17.0（Windows x64 Vulkan 版） | 直播字幕選 Haas-ja 時的語音辨識程式（日文） | <https://github.com/nyosegawa/speech.cpp/releases/tag/v0.17.0> | MIT（<https://github.com/nyosegawa/speech.cpp/blob/main/LICENSE>）。以 ggml 為基礎，用的是作者自己的分支（<https://github.com/nyosegawa/ggml>，MIT）；發佈頁沒有另外列出第三方程式庫的授權；原始碼內附 cpp-httplib（MIT）與 miniaudio（公有領域或 MIT-0），授權檔在它的 `vendor/` 資料夾裡 | 否 |
| Haas-ja v1.0（GGUF，Q8_0） | 直播字幕的日文語音辨識模型。由 sakasegawa 轉檔，原模型是 Third Intelligence 的 Haas-ja-v1.0（<https://huggingface.co/third-intelligence/Haas-ja-v1.0>） | <https://huggingface.co/sakasegawa/Haas-ja-v1.0-GGUF> | Apache-2.0（轉檔與原模型的模型卡都這樣寫） | 否 |
| numpy 2.5.5 | 圖片翻譯（產生譯圖）與語音辨識 | <https://pypi.org/project/numpy/2.5.5/> | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 | 否 |
| opencv-python-headless 5.1.0.95 | 圖片翻譯（產生譯圖） | <https://pypi.org/project/opencv-python-headless/5.1.0.95/> | Apache 2.0（OpenCV）；打包專案為 MIT（<https://github.com/opencv/opencv-python/blob/4.x/LICENSE.txt>）。套件內附 FFmpeg 等第三方程式庫，授權見套件內的 `LICENSE-3RD-PARTY.txt` | 否 |
| pillow 13.0.0 | 圖片翻譯（產生譯圖） | <https://pypi.org/project/pillow/13.0.0/> | MIT-CMU | 否 |
| PyTorch 2.11.0（CUDA 12.8 版，`torch==2.11.0+cu128`） | 漫畫本機翻譯（找字、讀字、擦字的模型執行環境）。從 PyTorch 官方的套件索引下載 | <https://download.pytorch.org/whl/cu128/torch/> | BSD-3-Clause（<https://github.com/pytorch/pytorch/blob/main/LICENSE>） | 否 |
| NVIDIA CUDA／cuDNN 等執行階段（包在上面的 PyTorch CUDA 版 wheel 裡） | PyTorch 使用顯示卡所需的程式庫 | <https://download.pytorch.org/whl/cu128/torch/> | NVIDIA 專有授權（CUDA Toolkit EULA：<https://docs.nvidia.com/cuda/eula/index.html>；cuDNN 等依各自的 NVIDIA 授權） | 否 |
| torchvision 0.26.0（CUDA 12.8 版） | 漫畫本機翻譯（找字模型的影像處理） | <https://github.com/pytorch/vision> | BSD-3-Clause（<https://github.com/pytorch/vision/blob/main/LICENSE>） | 否 |
| Transformers 5.27.1 | 漫畫本機翻譯（載入找字、讀字模型） | <https://github.com/huggingface/transformers> | Apache-2.0 | 否 |
| ogkalu/comic-text-and-bubble-detector | 漫畫本機翻譯的找字模型（對話框與框外的字） | <https://huggingface.co/ogkalu/comic-text-and-bubble-detector> | Apache-2.0 | 否 |
| kha-white/manga-ocr-base | 漫畫本機翻譯的讀字模型 | <https://huggingface.co/kha-white/manga-ocr-base> | Apache-2.0（模型卡）。訓練資料用了 Manga109-s，見下方「漫畫本機翻譯的模型」 | 否 |
| `lama_large_512px.ckpt`（漫畫版 LaMa 擦字權重） | 漫畫本機翻譯的擦字權重（網路的程式在本專案裡，改自 LaMa，見下方「擦字網路」）。LaMa 的漫畫微調版，由微調者用個人帳號 dreMaz 發佈（見下方），不是 LaMa 原團隊發佈的 | <https://huggingface.co/dreMaz/AnimeMangaInpainting> | 模型卡寫 MIT；GitHub 的 dmMaze 說是 Apache-2.0（見下方） | 否 |
| PaddleOCR-VL 1.5 | 漫畫讀字加強（可選，要 NVIDIA 顯示卡） | <https://huggingface.co/PaddlePaddle/PaddleOCR-VL-1.5> | Apache-2.0 | 否 |

### PLaMo Community License

PLaMo 3 Translate 模型由 Preferred Networks（PFN）發佈，採用 PLaMo Community License：<https://plamo.preferredai.jp/info/plamo-community-license-en>。

Yakuru 的本機翻譯功能使用這個模型（Built with PLaMo）。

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

模型檔一律釘在固定版本下載（Hugging Face 的網址釘 commit），並核對 SHA-256。下面兩項另外說明（2026 年 12 月查閱）：

- **kha-white/manga-ocr-base**：模型卡寫 Apache-2.0。訓練資料用了 **Manga109-s** 資料集（<https://manga109.github.io/manga109-project-website/en/>）。Manga109-s 的條款在附帶條件下允許把機器學習的結果用於商業，並要求公開結果（包含模型）時標明用了這個資料集。以上只是摘要，以原文為準。Yakuru 不散佈這個模型，也不散佈資料集。
- **`lama_large_512px.ckpt`**：LaMa 的漫畫微調版，由個人帳號 dreMaz 發佈，不是 LaMa 原團隊發佈的。GitHub 的 dmMaze（BallonsTranslator 的作者）在下面的 issue 回覆說是本人。授權有兩種寫法，兩種都列：
  - 模型卡寫 MIT：<https://huggingface.co/dreMaz/AnimeMangaInpainting>
  - dmMaze 在同一則回覆說是 Apache-2.0：<https://github.com/dmMaze/BallonsTranslator/issues/1295#issuecomment-5420765467>
  - 沒有另外的授權檔。模型卡說用約 30 萬張漫畫與動畫風格的圖訓練，沒有寫圖的來源。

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
- **Google 翻譯**：功能選了「Google 翻譯」時，以及網頁翻譯、圖片翻譯選 Claude 而 Claude Code 沒裝或沒登入、暫時改用時，要翻的文字會送到 Google 的翻譯端點（非官方用法）；圖片翻譯只送讀出來的文字，不送圖片。

## 隨原始碼一起散佈的第三方內容

- 漫畫本機翻譯的擦字網路 `yakuru/render/mangalocal/lama_net.py` 改自 LaMa 的官方程式（Apache-2.0），在 Release 的 zip 裡；來源、版權、改了什麼與授權全文見下方「擦字網路」。
- 漫畫本機翻譯的讀字程式 `yakuru/render/mangalocal/ocr.py` 裡，`mangaocr_post()` 的幾行改自 manga-ocr（Apache-2.0），在 Release 的 zip 裡；來源、改了什麼與授權見下方「讀字後處理」。
- 除了上面兩個檔、下面那張 MIT 授權的測試圖片與產品圖示裡的「訳」字（見下一條），沒有找到內嵌的第三方程式碼、字型或圖示（以授權與著作權標示、字型與圖片檔類型搜尋過整個儲存庫）。設定頁的其他小圖示是頁面裡手寫的 SVG；圖片翻譯產生譯圖時用的是 Windows 內建的字型（從 `C:\Windows\Fonts` 讀取），不隨本專案散佈。
- 產品圖示 `yakuru/assets/`（`yakuru.ico` 與 `icon-*.png`，本專案自製；設定頁的標誌與分頁小圖示也是其中的 `icon-64.png`，直接寫在 `yakuru/settings.html` 裡）由 `yakuru/tools/make-icon.ps1` 用程式畫出。圖示裡的「訳」字是用 HG創英角ポップ体（株式会社リコー）畫成的點陣，**只放圖、不放字型檔**；字型由 Microsoft Office 附帶，本專案不散佈。授權說明見下方。`yakuru.ico` 與系統匣用的 `icon-16.png`～`icon-32.png` 在 Release 的 zip 裡。
- 測試用圖片 `yakuru/test/fixtures/render-dense-cards.png`（第三方，MIT）取自東京都新型コロナウイルス感染症対策サイト的儲存庫（以 MIT 授權釋出）：原檔是 <https://github.com/Tokyo-Metro-Gov/covid19/blob/17bd438569c57d35565c3cebe47ba566a7bf6e4f/static/ogp/number-of-confirmed-cases.png>（959×500），著作權人 Tokyo Metropolitan Government and other contributors，授權 MIT（<https://github.com/Tokyo-Metro-Gov/covid19/blob/development/LICENSE.txt>，全文見下方）。本專案的修改：裁切左上角 312×286 的範圍（原圖座標 x 0–312、y 6–292），去掉全不透明的 alpha 色版與內嵌的色彩設定檔，存成 RGB PNG。只供自動測試使用、不在 Release 的 zip 裡。
- 測試用圖片 `yakuru/test/fixtures/render-dense-cards-borders.png`（本專案自製）是合成圖：由 `yakuru/tools/gen-fixture-dense-cards.py` 用程式畫出四張統計小卡，地名虛構、文字與數字自編，不取自任何網頁或照片；圖裡的字是用 Windows 11 內建的 Noto Sans JP（SIL Open Font License）畫成的點陣，不含字型檔本身。只供自動測試使用、不在 Release 的 zip 裡。
- 測試用圖片 `yakuru/test/fixtures/` 下的 `render-bold-line.png`、`render-outlined.png`、`render-alpha-badge.png`、`render-thin-lines.png`、`render-cut-skip.png`、`render-along-gap.png`、`render-along-short.png`、`render-along-neighbor.png`、`render-box-drift.png`、`render-drift-guards.png`、`render-busy-color.png`、`render-busy-edges.png`、`render-busy-medal.png`（本專案自製）是合成圖：由 `yakuru/tools/gen-fixture-render-cases.py` 用程式畫出（粗黑小字、描邊標誌字、徽章、時間軸刻度、按鈕框線、小圖示、活動說明的條列、格線表格、注音、漸層與紋理底上的彩色字等版面），文字、數字、版面全是自編，不取自任何網頁或照片；圖裡的字是用 Windows 11 內建的 Noto Sans JP（SIL Open Font License）畫成的點陣，不含字型檔本身。只供自動測試使用、不在 Release 的 zip 裡。
- 其他測試圖片由本專案製作，或來源尚未逐一確認，同樣只供測試、不在 zip 裡。

### 擦字網路 `lama_net.py`（改自 LaMa，Apache-2.0）

- 來源：<https://github.com/advimman/lama>，commit `786f5936b27fb3dacd2b1ad799e4de968ea697e7` 的 `saicinpainting/training/modules/ffc.py`，設定值取自同一個 commit 的 `configs/training/big-lama.yaml`。Copyright [2021] Samsung Research，Apache License 2.0。
- 那個檔的檔頭註明它源自 Fast Fourier Convolution（<https://github.com/pkumivision/FFC> 的 `model_zoo/ffc.py`）。Copyright 2022 Lu Chi，同樣是 Apache License 2.0。
- 兩個上游都沒有 NOTICE 檔。
- **本專案已修改**：只留推論用得到的類別與選項，設定固定成 big-lama 的值，新增外層（清洞、接遮罩、洞外換回原圖）與載入權重的函式，註解改成繁體中文。逐項列在該檔的檔頭。
- 只有程式碼，不含 LaMa 的權重；漫畫版權重是另外下載的（見上面的表）。

授權全文（兩個上游的授權檔只差版權那一行，下面是 LaMa 的）：

```
                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright [2021] Samsung Research

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
```

### 讀字後處理 `ocr.py` 的 `mangaocr_post()`（改自 manga-ocr，Apache-2.0）

- 來源：<https://github.com/kha-white/manga-ocr>，v0.1.16，commit `c333b5d36e88d539d6b040b4c4cf90ad5ecd4f69` 的 `manga_ocr/ocr.py`，函式 `post_process`。作者 kha-white，Apache License 2.0。
- 上游的原始檔沒有版權檔頭，授權檔的版權行是沒填的範本，也沒有 NOTICE 檔。
- **本專案已修改**：正規式先編譯、變數改名；半形轉全形不用 jaconv 套件，改呼叫同一個檔裡的 `h2z()`（輸出和 jaconv 0.5.0 對照過）。
- 只有這幾行程式，不含模型；模型是另外下載的（見上面的表）。
- 授權全文和上面「擦字網路」那份相同（只差版權那一行）。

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
