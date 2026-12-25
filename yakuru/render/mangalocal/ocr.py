# -*- coding: utf-8 -*-
# 本檔的 mangaocr_post() 有幾行改自 manga-ocr：https://github.com/kha-white/manga-ocr
#   v0.1.16，commit c333b5d36e88d539d6b040b4c4cf90ad5ecd4f69 的 manga_ocr/ocr.py，函式 post_process；作者 kha-white
#   （上游的原始檔沒有版權檔頭，授權檔的版權行是沒填的範本）
# 那幾行的授權是 Apache License 2.0（http://www.apache.org/licenses/LICENSE-2.0），全文在 THIRD-PARTY.md。
# 已修改（Yakuru 專案改過，和原始檔不同）：正規式先編譯、變數改名；半形轉全形不用 jaconv，改呼叫本檔的 h2z()。
"""Yakuru 漫畫本機翻譯 worker 的讀字層：把每一塊字的裁圖讀成日文原文（去掉振假名），回信心分數。

介面（plans/yakuru-manga-local.md 第 2 節；兩個讀字器可互換、回同樣格式）：
    reader = make_reader(name, model_dir, device)     # name：'manga-ocr' | 'paddle'；device：'cuda' | 'cpu'
    reader.read_batch(crops) -> [{'text': str, 'raw': str, 'conf': float|None, 'hitLimit': bool}, …]
      crops：PIL.Image（RGB），block['box'] 原樣裁、不留白；回傳和輸入等長、同順序。
      text：已去振假名、已做該模型的後處理；raw：模型解碼後、後處理前的字串（只給除錯與記錄）。
      conf：0..1，生成的每個記號（到結束記號為止、含它；生成到上限就是全部）的機率幾何平均＝exp(平均對數機率)。
            classify.py 把它和別的條件併用：擬聲（字級、字數；門檻 0.6、兩個讀字器共用）、沒有字的地方讀出字
            （找字分數；兩個讀字器尺度不同，門檻分開）。單獨用信心會誤擋，所以不單獨拿來擋。
      hitLimit：生成到上限（沒有結束記號）；分類的 runaway 用。
      spaced（只有 PaddleOCR-VL 讀出韓文時才有）：同 text，但空白與換行收成一個空白——韓文靠空白分詞。整張確定是韓文時
            worker 才用它；日漫頁上零星讀成韓文的花紋照舊用 text（plans/yakuru-webtoon.md）。
    make_reader('paddle', …) 載不起來（沒有顯示卡、檔不齊、顯存不夠）一律丟例外，由 worker 退到 manga-ocr。

規則：
  - 匯入本模組只用標準庫；torch／transformers／numpy／PIL 都在建構讀字器或呼叫函式時才匯入
    （純邏輯的測試在沒有 torch 的環境跑）。不連網（HF_HUB_OFFLINE、TRANSFORMERS_OFFLINE）、不寫檔、不印東西。
  - transformers 5.27 載模型預設要 kernels 套件（Hub kernels，會連網抓運算核心）：匯入 transformers 前設
    USE_HUB_KERNELS=NO，from_pretrained 也明確給 use_kernels=False。產品 venv 不裝 kernels。
  - 不依賴 fugashi、unidic-lite、jaconv（unidic-lite 在 PyPI 只有原始碼包，元件安裝流程 --only-binary 裝不了）。
  - 推論一律在 torch.inference_mode() 下；一頁的塊一批送（太多塊時每 MAX_BATCH 塊一批；PaddleOCR-VL 爆顯存時切小重讀）。

manga-ocr（kha-white/manga-ocr-base@aa6573b，Apache-2.0；做法照試驗 tools/manga-ocr-models/run_mangaocr.py，
  逐塊和試驗 run p33-mangaocr-best 相同，見 tools/manga-local-check/ocr_check.py）：
  模型資料夾實際讀的檔：config.json、pytorch_model.bin（from_pretrained）、preprocessor_config.json（核對前處理參數）、
    vocab.txt（id → 字）。不讀 tokenizer_config.json、special_tokens_map.json、model.safetensors。
  權重：VisionEncoderDecoderModel.from_pretrained(use_safetensors=False, weights_only=True)——內部是
    torch.load(weights_only=True)，不執行 pickle 裡的任意程式。不能自己 torch.load 再 load_state_dict：
    transformers 5.27 的 ViT 參數改了名（…attention.attention.query → …attention.q_proj），手動載會缺 key、輸出亂碼；
    from_pretrained 會套名稱轉換。上游這個 revision 沒有 model.safetensors。
  前處理：裁圖 → 灰階（L）→ 轉回 RGB → PIL 雙線性縮成 224×224 → ÷255 → (x−0.5)/0.5
    （自己寫，和 transformers 的 ViTImageProcessorPil 逐像素相同；不用 torchvision 版處理器）。
  生成：beam 4、no_repeat_ngram_size 3、early_stopping、length_penalty 2.0、max_length 300——這些值來自模型的
    config.json（官方套件與試驗都是 generate(max_length=300) 吃 config 的值；試驗 README 寫「貪婪」不對），
    這裡寫明，不靠 config 剛好有。
  解碼：不建 BertJapaneseTokenizer（要 fugashi＋unidic-lite）；直接讀 vocab.txt 把 id 轉回字：
    特殊記號（[PAD] [UNK] [CLS] [SEP] [MASK]）略過、其餘用空白接起來、「 ##」接回（＝BertTokenizer.decode
    skip_special_tokens=True 的行為）→ raw。
  後處理（manga_ocr 0.1.16 的 post_process）：去掉所有空白 → 「…」換「...」→ 連續 2 個以上的「・」「.」換成同樣
    個數的「.」→ 半形轉全形（ASCII、數字、半形片假名；用本檔的 h2z()，輸出和 jaconv.h2z(ascii=True, digit=True) 相同）。
    模型本身不讀振假名，text 直接用後處理結果。
  conf：生成的序列整條餵回 decoder 做一次前向（teacher forcing）取 logits 算機率。不用 generate 的
    output_logits：transformers 5.27 的 VisionEncoderDecoder 成批生成時第 2 列起回傳的 logits 不是該列的。

PaddleOCR-VL 1.5（PaddlePaddle/PaddleOCR-VL-1.5@c58f4eb0，Apache-2.0；做法照試驗 run_paddlevl.py 的選定設定）：
  transformers 5 原生類別（AutoModelForImageTextToText＋AutoProcessor，model_type paddleocr_vl），不用 trust_remote_code、
  只讀本機檔、權重 safetensors。cuda 用 bf16（cpu fp32，只給開發測試；worker 只在 cuda 用）。
  模型資料夾要有的 7 個檔：見 PADDLE_FILES。前處理用 AutoProcessor 選的影像處理器，而且必須是
    PaddleOCRVLImageProcessor（torchvision 縮放，和試驗相同）；沒裝 torchvision 時 transformers 會換成 PIL 版、
    讀出的字會變（見 PADDLE_IMAGE_PROCESSOR），這時丟例外。產品 venv 有 torchvision；accelerate 不需要。
  提示詞「OCR:」、貪婪（do_sample=False、num_beams=1）、max_new_tokens 128；裁圖短邊 < 96 px 時 LANCZOS 等比放大到 96、
    四周加 8 px 白邊（加在裁好的圖上）；處理器再把總像素補到 min_pixels、壓到 max_pixels（模型設定）。成批時 left padding。
  後處理（paddle_clean）：去特殊記號、</s>、U+FFFD、Markdown／LaTeX 殼、HTML ruby、換行與空白；振假名只做
    「漢字（かな）」括號讀音與 <rt> 那條。試驗另有「漢字前面讀成平假名的讀音」字典規則（要 fugashi＋unidic-lite），
    產品不做（＝試驗的 --no-ruby-dict）。生成到上限時尾端同一小段重複 ≥6 次只留 2 次。
  conf：generate(output_logits=True) 回的原始 logits（未經 logits processor）取 softmax。
"""
import gc
import json
import math
import os
import re
import time

MAX_BATCH = 32          # 一批最多幾塊（56 頁樣本一頁最多 23 塊＝都是整頁一批；再多分批，免得顯存暴增）

# ================================================================ 共用

def _offline_env():
    """匯入 transformers 之前呼叫：不連網、不用 Hub kernels、不印下載進度。"""
    os.environ.setdefault('HF_HUB_OFFLINE', '1')
    os.environ.setdefault('TRANSFORMERS_OFFLINE', '1')
    os.environ.setdefault('HF_HUB_DISABLE_TELEMETRY', '1')
    os.environ.setdefault('HF_HUB_DISABLE_PROGRESS_BARS', '1')
    os.environ.setdefault('USE_HUB_KERNELS', 'NO')


def _quiet_transformers():
    try:
        from transformers.utils import logging as tlog
        tlog.disable_progress_bar()
        tlog.set_verbosity_error()
    except Exception:
        pass


def _need_files(model_dir, names):
    md = os.path.abspath(model_dir)
    missing = [n for n in names if not os.path.isfile(os.path.join(md, n))]
    if missing:
        raise FileNotFoundError('model files missing: ' + ','.join(missing))
    return md


def _device(device):
    if device not in ('cuda', 'cpu'):
        raise ValueError('device must be cuda or cpu')
    if device == 'cuda':
        import torch
        if not torch.cuda.is_available():
            raise RuntimeError('cuda not available')
    return device


def geo_mean_prob(logprobs):
    """對數機率串 → 幾何平均機率（6 位小數）；空的回 None。"""
    if not logprobs:
        return None
    return round(math.exp(sum(logprobs) / len(logprobs)), 6)


def _chunks(seq, n):
    for i in range(0, len(seq), n):
        yield seq[i:i + n]


# ================================================================ 半形轉全形（manga-ocr 後處理）
# 對照和 jaconv 0.5.0 的 h2z(text, kana=True, ascii=True, digit=True) 相同：
#   ASCII 0x21–0x7E → U+FF01–FF5E（含數字）、空白 → U+3000；
#   半形片假名先把「字＋濁點／半濁點」兩個字併成一個全形字，再逐字換（單獨的 ﾞ ﾟ 不換）。

_H_KANA = 'ｧｱｨｲｩｳｪｴｫｵｶｷｸｹｺｻｼｽｾｿﾀﾁｯﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓｬﾔｭﾕｮﾖﾗﾘﾙﾚﾛﾜｦﾝｰ･｢｣｡､'
_Z_KANA = 'ァアィイゥウェエォオカキクケコサシスセソタチッツテトナニヌネノハヒフヘホマミムメモャヤュユョヨラリルレロワヲンー・「」。、'
_H_DAKU = 'ｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾊﾋﾌﾍﾎｳ'
_Z_DAKU = 'ガギグゲゴザジズゼゾダヂヅデドバビブベボヴ'
_H_HANDAKU = 'ﾊﾋﾌﾍﾎ'
_Z_HANDAKU = 'パピプペポ'

_H2Z = {c: chr(c + 0xFEE0) for c in range(0x21, 0x7F)}
_H2Z[0x20] = '\u3000'
_H2Z.update({ord(h): z for h, z in zip(_H_KANA, _Z_KANA)})
_DAKU_PAIRS = ([(h + 'ﾞ', z) for h, z in zip(_H_DAKU, _Z_DAKU)]
               + [(h + 'ﾟ', z) for h, z in zip(_H_HANDAKU, _Z_HANDAKU)])


def h2z(s):
    """半形 ASCII、數字、半形片假名 → 全形（manga-ocr 官方後處理的最後一步）。"""
    for pair, z in _DAKU_PAIRS:
        if pair in s:
            s = s.replace(pair, z)
    return s.translate(_H2Z)


# ================================================================ manga-ocr：解碼與後處理

MO_SPECIAL = ('[PAD]', '[UNK]', '[CLS]', '[SEP]', '[MASK]')   # BertJapaneseTokenizer 的特殊記號（decode 時略過）
MO_FILES = ('config.json', 'preprocessor_config.json', 'vocab.txt', 'pytorch_model.bin')
MO_SIZE = 224                     # preprocessor_config.json：size 224、resample 2（雙線性）、mean/std 0.5
MO_GEN = dict(max_length=300, num_beams=4, no_repeat_ngram_size=3, early_stopping=True, length_penalty=2.0,
              do_sample=False)   # 模型 config.json 的生成設定（官方套件就是用這組）


def load_vocab(path):
    """vocab.txt → 記號清單（第 i 行＝id i；照 BertTokenizer：文字模式讀、去掉行尾換行）。"""
    with open(path, 'r', encoding='utf-8') as f:
        return [line.rstrip('\n') for line in f]


def mangaocr_decode(ids, vocab, skip_ids):
    """生成的 id → raw（＝BertTokenizer.decode(skip_special_tokens=True)：特殊記號略過、空白接起來、「 ##」接回）。
    超出字表的 id 當 [UNK] 字串（同 BertTokenizer.convert_ids_to_tokens）。"""
    toks = []
    for i in ids:
        i = int(i)
        if i in skip_ids:
            continue
        toks.append(vocab[i] if 0 <= i < len(vocab) else '[UNK]')
    return ' '.join(toks).replace(' ##', '').strip()


_RE_DOTS = re.compile('[・.]{2,}')


def mangaocr_post(raw):
    """改自 manga_ocr 0.1.16 的 post_process（Apache-2.0，出處見檔頭）：去空白 → … 換 ... → 連續 ・／. 換成同樣個數的 . → 半形轉全形。"""
    s = ''.join(raw.split())
    s = s.replace('…', '...')
    s = _RE_DOTS.sub(lambda m: (m.end() - m.start()) * '.', s)
    return h2z(s)


def mangaocr_pixels(crops):
    """裁圖 → N×3×224×224 float32 numpy（灰階再轉回 RGB、PIL 雙線性、÷255、(x−0.5)/0.5）。"""
    import numpy as np
    from PIL import Image
    out = np.empty((len(crops), 3, MO_SIZE, MO_SIZE), dtype=np.float32)
    for k, c in enumerate(crops):
        im = c.convert('L').convert('RGB').resize((MO_SIZE, MO_SIZE), Image.BILINEAR)
        a = (np.asarray(im, dtype=np.float64) * (1 / 255)).astype(np.float32)
        a = (a - np.float32(0.5)) / np.float32(0.5)
        out[k] = a.transpose(2, 0, 1)
    return out


# ================================================================ PaddleOCR-VL：前處理與後處理

PADDLE_FILES = ('config.json', 'generation_config.json', 'preprocessor_config.json', 'chat_template.jinja',
                'tokenizer.json', 'tokenizer_config.json', 'model.safetensors')
PADDLE_PROMPT = 'OCR:'           # 官方元素級辨識的提示詞
PADDLE_MAX_NEW = 128
PADDLE_MIN_SIDE = 96             # 短邊小於這個就等比放大（試驗在參考框上選的）
PADDLE_WHITE = 8                 # 四周白邊 px
# 爆顯存就把那一批切小再讀：一般長圖一批 32 塊大字，顯存只有 6 GB 時會爆；不重讀的話整張會退到讀不了韓文的讀字器。
# 成批時每塊都補到和最大的一樣長，所以大小看「塊數 × 最大那塊的像素」。一次讀字最多重試 2 次，而且只在開始後這麼多秒內重試：
# 整個指令的期限是 60 秒（manga-local-host.js），找字與重讀也要時間（plans/yakuru-webtoon-join.md〈設計三〉）
PADDLE_BATCH_PIXELS = 6000000    # 切小後的上限：6 GB 顯示卡（worker 啟用 PaddleOCR-VL 的門檻 MIN_FREE_VL）載完模型後跑得完的大小
PADDLE_RETRIES = 2
PADDLE_RETRY_WITHIN = 20
# 影像處理器要和試驗相同的 torchvision 版：沒裝 torchvision 時 AutoProcessor 會悄悄換成 PIL 版
# （PaddleOCRVLImageProcessorPil），56 頁 537 塊有 15 塊讀出的字不同（P3-5 包 C 實測）→ 直接丟例外，讓 worker 退 manga-ocr。
PADDLE_IMAGE_PROCESSOR = 'PaddleOCRVLImageProcessor'

KANJI = r'\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff々〆ヶ'
KANA = r'\u3041-\u3096\u309d\u309e\u30a1-\u30fa\u30fc\u30fd\u30fe'
RE_RUBY_PAREN = re.compile(r'([' + KANJI + r']+)[（(《〔]([' + KANA + r']{1,12})[）)》〕]')
RE_SPECIAL = re.compile(r'<\|[^|>]*\|>|</?s>|<unk>|<pad>|\ufffd')   # \ufffd：位元組記號解不成字（失控時出現）
RE_HTML = re.compile(r'</?(?:ruby|rt|rp|rb|br|sup|sub|span|div|p|b|i|u)\b[^>]*>', re.I)
RE_RT = re.compile(r'<rt\b[^>]*>.*?</rt>|<rp\b[^>]*>.*?</rp>', re.I | re.S)


def strip_ruby(s):
    """去掉讀成括號附在漢字後的振假名（漢字（かな）、漢字(かな)、漢字《かな》、漢字〔かな〕）與 HTML ruby 的
    <rt>／<rp>。回 (字, 去掉了幾處)。"""
    s, n1 = RE_RT.subn('', s)
    s, n2 = RE_RUBY_PAREN.subn(r'\1', s)
    return s, n1 + n2


def cut_repeat(s, min_unit=1, max_unit=12, min_times=6):
    """尾端同一小段（1–12 字）連續重複 ≥6 次（生成失控）→ 只留 2 次。回 (字, 是否截過)。短的單位先試。"""
    for unit in range(min_unit, max_unit + 1):
        m = re.search(r'(.{%d})\1{%d,}$' % (unit, min_times - 1), s, re.S)
        if m:
            return s[:m.start()] + m.group(1) * 2, True
    return s, False


def paddle_raw(decoded):
    """decode(skip_special_tokens=False) 的字串 → raw：拿掉 </s>、<unk>、尾端補的 <pad>。"""
    s = decoded.replace('</s>', '').replace('<unk>', '')
    return re.sub(r'(?:<pad>)+$', '', s)


HANGUL = re.compile(r'[\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\uac00-\ud7ff\uffa0-\uffdc]')


def paddle_clean(raw, hit_limit=False, keep_spaces=False):
    """PaddleOCR-VL 的 raw → text。回 (字, 記錄 dict)。hit_limit（生成到上限）才截尾端重複。
    順序照試驗 clean_text：特殊記號 → LaTeX 殼 → 括號振假名／rt → HTML 標籤 → Markdown → 所有空白 → 重複。
    keep_spaces：空白不刪、收成一個。"""
    log = {}
    s = RE_SPECIAL.sub('', raw)
    s2 = re.sub(r'\\text\{([^{}]*)\}', r'\1', s)
    s2 = re.sub(r'\$+', '', s2)
    s2 = s2.replace('\\(', '').replace('\\)', '').replace('\\[', '').replace('\\]', '')
    if s2 != s:
        log['latex'] = True
    s = s2
    s, n = strip_ruby(s)
    if n:
        log['ruby'] = n
    s2 = RE_HTML.sub('', s)
    if s2 != s:
        log['html'] = True
    s = s2
    s2 = re.sub(r'(?m)^\s*(?:#{1,6}\s+|[-*+]\s+|>\s*)', '', s)
    s2 = re.sub(r'\*\*|__|`', '', s2)
    if s2 != s:
        log['md'] = True
    s = s2
    s = re.sub(r'\s+', ' ', s).strip() if keep_spaces else re.sub(r'\s+', '', s)
    if hit_limit:
        s, cut = cut_repeat(s)
        if cut:
            log['repeat'] = True
    return s, log


def paddle_result(raw, conf, hit_limit):
    res = {'text': paddle_clean(raw, hit_limit)[0], 'raw': raw, 'conf': conf, 'hitLimit': bool(hit_limit)}
    if HANGUL.search(res['text']):
        res['spaced'] = paddle_clean(raw, hit_limit, keep_spaces=True)[0]
    return res


def paddle_prep(crop):
    """裁圖 → 送模型的圖：RGB；短邊 < 96 時 LANCZOS 等比放大到 96；四周加 8 px 白邊。"""
    from PIL import Image, ImageOps
    img = crop.convert('RGB')
    if min(img.size) < PADDLE_MIN_SIDE:
        k = PADDLE_MIN_SIDE / min(img.size)
        img = img.resize((max(1, round(img.width * k)), max(1, round(img.height * k))), Image.LANCZOS)
    return ImageOps.expand(img, border=PADDLE_WHITE, fill=(255, 255, 255))


def paddle_take(sizes, pixels):
    """從頭起最多取幾塊，「塊數 × 最大那塊的像素」不超過上限；至少一塊。"""
    for n in range(2, len(sizes) + 1):
        if n * max(sizes[:n]) > pixels:
            return n - 1
    return len(sizes)


def is_oom(e):
    return type(e).__name__ == 'OutOfMemoryError' or (isinstance(e, RuntimeError) and 'out of memory' in str(e).lower())


_now = time.monotonic            # 測試會換掉


# ================================================================ 讀字器

class Reader:
    """讀字器介面。name：'manga-ocr' | 'paddle'；device：實際用的裝置。"""
    name = ''
    device = 'cpu'

    def read_batch(self, crops):
        raise NotImplementedError


class MangaOcrReader(Reader):
    name = 'manga-ocr'

    def __init__(self, model_dir, device):
        md = _need_files(model_dir, MO_FILES)
        with open(os.path.join(md, 'preprocessor_config.json'), 'r', encoding='utf-8') as f:
            pp = json.load(f)
        size = pp.get('size')
        size = size.get('height') if isinstance(size, dict) else size
        if (size != MO_SIZE or pp.get('resample', 2) != 2 or list(pp.get('image_mean', [0.5] * 3)) != [0.5] * 3
                or list(pp.get('image_std', [0.5] * 3)) != [0.5] * 3):
            raise ValueError('unexpected preprocessor_config')
        self.vocab = load_vocab(os.path.join(md, 'vocab.txt'))
        self.skip_ids = {self.vocab.index(t) for t in MO_SPECIAL if t in self.vocab}
        _offline_env()
        import torch
        from transformers import VisionEncoderDecoderModel
        _quiet_transformers()
        self.torch = torch
        self.device = _device(device)
        model = VisionEncoderDecoderModel.from_pretrained(
            md, local_files_only=True, use_safetensors=False, weights_only=True, use_kernels=False)
        if int(model.config.decoder.vocab_size) != len(self.vocab):
            raise ValueError('vocab size mismatch')
        self.model = model.to(self.device).eval()
        gc = self.model.generation_config
        eos = gc.eos_token_id if gc.eos_token_id is not None else self.model.config.eos_token_id
        self.eos = set(eos if isinstance(eos, (list, tuple)) else [eos])

    def _confs(self, x, seq):
        """每列 conf：生成的序列整條餵回 decoder（因果，結束記號前的位置不受後面補的 pad 影響）取每個記號的機率。"""
        logits = self.model(pixel_values=x, decoder_input_ids=seq).logits          # B × T × V
        lp = logits[:, :-1].float().log_softmax(-1)
        tok = seq[:, 1:]                                                             # seq[:,0] 是 decoder_start
        got = lp.gather(2, tok.unsqueeze(-1)).squeeze(-1).cpu()
        out, hit = [], []
        for i, row in enumerate(tok.cpu().tolist()):
            n, ended = len(row), False
            for k, t in enumerate(row):
                if t in self.eos:
                    n, ended = k + 1, True
                    break
            out.append(round(math.exp(float(got[i, :n].mean())), 6) if n else None)
            hit.append(not ended)
        return out, hit

    def read_batch(self, crops):
        torch = self.torch
        res = []
        for part in _chunks(list(crops), MAX_BATCH):
            x = torch.from_numpy(mangaocr_pixels(part)).to(self.device)
            with torch.inference_mode():
                ids = self.model.generate(x, **MO_GEN)
                confs, hit = self._confs(x, ids)
            for row, c, h in zip(ids.cpu().tolist(), confs, hit):
                raw = mangaocr_decode(row, self.vocab, self.skip_ids)
                res.append({'text': mangaocr_post(raw), 'raw': raw, 'conf': c, 'hitLimit': bool(h)})
        return res


class PaddleVLReader(Reader):
    name = 'paddle'

    def __init__(self, model_dir, device):
        md = _need_files(model_dir, PADDLE_FILES)
        with open(os.path.join(md, 'config.json'), 'r', encoding='utf-8') as f:
            if json.load(f).get('model_type') != 'paddleocr_vl':
                raise ValueError('not a paddleocr_vl model')
        _offline_env()
        import torch
        from transformers import AutoModelForImageTextToText, AutoProcessor
        _quiet_transformers()
        self.torch = torch
        self.device = _device(device)
        self.dtype = torch.bfloat16 if self.device == 'cuda' else torch.float32
        self.processor = AutoProcessor.from_pretrained(md, local_files_only=True, trust_remote_code=False)
        if type(self.processor.image_processor).__name__ != PADDLE_IMAGE_PROCESSOR:
            raise RuntimeError('paddle image processor is not the torchvision one')
        self.processor.tokenizer.padding_side = 'left'
        model = AutoModelForImageTextToText.from_pretrained(
            md, dtype=self.dtype, local_files_only=True, trust_remote_code=False, use_safetensors=True,
            use_kernels=False)
        self.model = model.to(self.device).eval()
        size = self.processor.image_processor.size
        self.min_pixels = size['shortest_edge'] if isinstance(size, dict) else size.shortest_edge
        self.max_pixels = size['longest_edge'] if isinstance(size, dict) else size.longest_edge
        tk = self.processor.tokenizer
        self.eos = tk.eos_token_id
        self.pad = tk.pad_token_id

    def _inputs(self, imgs):
        convs = [[{'role': 'user', 'content': [{'type': 'image', 'image': im},
                                                {'type': 'text', 'text': PADDLE_PROMPT}]}] for im in imgs]
        pk = {'images_kwargs': {'size': {'shortest_edge': self.min_pixels, 'longest_edge': self.max_pixels}}}
        if len(convs) > 1:
            pk['padding'] = True
        return self.processor.apply_chat_template(
            convs if len(convs) > 1 else convs[0], add_generation_prompt=True, tokenize=True, return_dict=True,
            return_tensors='pt', processor_kwargs=pk)

    def _confs(self, gen_rows, logits):
        if not logits:
            return [None] * len(gen_rows)
        lp = [l.float().log_softmax(-1) for l in logits]          # T 個 B × V
        out = []
        for i, row in enumerate(gen_rows):
            n = len(row)
            for k, t in enumerate(row):
                if t == self.eos:
                    n = k + 1
                    break
            n = min(n, len(lp))
            out.append(geo_mean_prob([float(lp[k][i, row[k]]) for k in range(n)]) if n else None)
        return out

    def _generate(self, imgs):
        torch = self.torch
        inputs = self._inputs(imgs).to(self.model.device)
        if 'pixel_values' in inputs and inputs['pixel_values'].dtype != self.dtype:
            inputs['pixel_values'] = inputs['pixel_values'].to(self.dtype)
        with torch.inference_mode():
            out = self.model.generate(**inputs, max_new_tokens=PADDLE_MAX_NEW, do_sample=False, num_beams=1,
                                      use_cache=True, return_dict_in_generate=True, output_logits=True)
        n_in = inputs['input_ids'].shape[-1]
        gen = out.sequences[:, n_in:]
        rows = gen.cpu().tolist()
        confs = self._confs(rows, out.logits)
        res = []
        for i, row in enumerate(rows):
            hit = len(row) >= PADDLE_MAX_NEW and row[-1] not in (self.eos, self.pad)
            raw = paddle_raw(self.processor.decode(gen[i], skip_special_tokens=False))
            res.append(paddle_result(raw, confs[i], hit))
        return res

    def _release(self):
        gc.collect()
        if self.device == 'cuda':
            self.torch.cuda.empty_cache()

    def _pixels(self, img):
        return min(max(img.width * img.height, self.min_pixels), self.max_pixels)      # 處理器會補到、壓到這個範圍

    def read_batch(self, crops):
        """每 MAX_BATCH 塊一批。爆顯存就把那一批切小重試，還是不行才丟出去。"""
        out, start, retries, most = [], _now(), 0, math.inf      # most：爆過之後，這次讀字剩下的批都不超過它
        for part in _chunks(list(crops), MAX_BATCH):
            imgs = [paddle_prep(c) for c in part]
            sizes = [self._pixels(im) for im in imgs]
            while imgs:
                n = paddle_take(sizes, most)
                try:
                    out += self._generate(imgs[:n])
                    imgs, sizes = imgs[n:], sizes[n:]
                    continue
                except Exception as e:
                    if not is_oom(e) or n == 1 or retries >= PADDLE_RETRIES or _now() - start > PADDLE_RETRY_WITHIN:
                        raise
                retries += 1
                most = min(PADDLE_BATCH_PIXELS, n * max(sizes[:n]) / 2)
                self._release()          # except 區塊外：區塊裡 traceback 還抓著顯存
        return out


def make_reader(name, model_dir, device):
    """name：'manga-ocr' | 'paddle'；model_dir：該讀字器自己的模型資料夾；device：'cuda' | 'cpu'。載不起來丟例外。"""
    if name == 'manga-ocr':
        return MangaOcrReader(model_dir, device)
    if name == 'paddle':
        return PaddleVLReader(model_dir, device)
    raise ValueError('unknown reader')
