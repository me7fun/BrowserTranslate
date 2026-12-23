# -*- coding: utf-8 -*-
"""PaddleOCR-VL（PaddlePaddle，Apache-2.0）的讀字試驗腳本（P3-3）。

開發用：不進產品路徑、伺服器不載入、打包不收。

跑法：transformers 5 原生類別（AutoModelForImageTextToText＋AutoProcessor，model_type "paddleocr_vl"），
**不用 trust_remote_code**（模型資料夾裡也沒放遠端的 *.py）、只讀本機檔（local_files_only）、權重是 safetensors。
只做元素級辨識：一張裁圖＋提示詞「OCR:」→ 文字（不跑版面分析）。

辨識器 Recognizer 照 ocrkit 的介面寫，主要入口是 ocrkit.main（讀輸入 run 的框、裁圖、計時、寫結果檔都由骨架做）：

    %PY% -I -B run_paddlevl.py --set <樣本根> --in-run p32-free-best --run p33-paddlevl-best --device cuda      （找字框：--pad 0，主結論）
    %PY% -I -B run_paddlevl.py --set <樣本根> --in-run p33-in-ref --run p33-paddlevl-ref-pad6 --device cuda --pad 6   （參考框：pad 6 最好）
    %PY% -I -B run_paddlevl.py reclean --set <樣本根> --src <run> --run <新 run> [--no-ruby-dict] [--no-ruby-strip]

預設設定（在 --only new 46 頁 371 塊的參考框上比過）：
  版本：PaddleOCR-VL-1.5（1.6 也能跑：--variant 1.6；兩者架構相同，1.5 的 CER 稍低，1.6 較會失控重複）。
  提示詞：官方元素級 OCR 的「OCR:」；貪婪解碼（do_sample=False、num_beams=1，結果可重現）；max_new_tokens 128。
  前處理：裁圖（骨架的 --pad：原圖四周多取幾 px，見下）→ 短邊小於 96 px 時用 LANCZOS 等比放大到 96（--min-side）
          → 四周加 8 px 白邊（--white-pad）。處理器再照模型設定把總像素補到 min_pixels 112896、壓到 max_pixels 1003520
          （patch 14、merge 2）。
  原圖留白（骨架的 --pad）：吃找字的框（收緊後，例如 p32-free-best）時用 --pad 0（骨架預設；主結論用的就是這個）——
          pad 0／4／6 排版字 2.63／2.98／2.96%（56 頁、套兩份參考原文修正後），找字框本來就有留白，再加會把鄰欄振假名框進來。
          pad 6 只在參考框上最好（參考框貼字）。
  整頁一批（骨架 --batch 0，預設）：逐塊送慢約 4 倍。
  後處理（clean_text）：去特殊記號、</s>、U+FFFD、Markdown／LaTeX 殼、HTML ruby、換行與空白；
          振假名兩條規則（strip_ruby：漢字（かな）；strip_ruby_dict：漢字前面讀成平假名的讀音，用 fugashi＋unidic-lite）；
          生成到上限（失控重複）時尾端重複只留 2 次。
  conf：生成的每個記號（第一個到結束記號為止、含結束記號；生成到上限沒有結束記號就是全部）的機率幾何平均
        ＝exp(平均對數機率)；機率是 generate(output_logits=True) 回傳的原始 logits（未經 logits processor）取 softmax。
        只多要回傳值，不改生成（貪婪、同樣的輸入），讀出的字不變。
"""
import argparse
import json
import math
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ocrkit  # noqa: E402

MODELS_SUBDIR = 'p33-paddleocr-vl'   # 底下 vl15\、vl16\ 各一個版本
VARIANTS = {
    # 子資料夾、顯示名、HF repo、鎖定的 revision
    '1.6': ('vl16', 'PaddleOCR-VL-1.6 (0.9B, PaddlePaddle/PaddleOCR-VL-1.6@806a2faf)',
            'PaddlePaddle/PaddleOCR-VL-1.6', '806a2faf97cd343d5b5072a34f38bcb8dc3fe2be'),
    '1.5': ('vl15', 'PaddleOCR-VL-1.5 (0.9B, PaddlePaddle/PaddleOCR-VL-1.5@c58f4eb0)',
            'PaddlePaddle/PaddleOCR-VL-1.5', 'c58f4eb0888f3eef2be7a5e9b093476b27f4af51'),
}
PROMPTS = {'ocr': 'OCR:'}

# ---------------------------------------------------------------- 後處理

KANJI = r'\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff々〆ヶ'
KANA = r'\u3041-\u3096\u309d\u309e\u30a1-\u30fa\u30fc\u30fd\u30fe'
# 漢字（假名）／漢字(假名)／漢字《假名》：模型若把振假名讀成括號附在漢字後
RE_RUBY_PAREN = re.compile(r'([' + KANJI + r']+)[（(《〔]([' + KANA + r']{1,12})[）)》〕]')
RE_SPECIAL = re.compile(r'<\|[^|>]*\|>|</?s>|<unk>|<pad>|\ufffd')  # \ufffd：位元組 token 解不成字（失控時會出現）
RE_HTML = re.compile(r'</?(?:ruby|rt|rp|rb|br|sup|sub|span|div|p|b|i|u)\b[^>]*>', re.I)
RE_RT = re.compile(r'<rt\b[^>]*>.*?</rt>|<rp\b[^>]*>.*?</rp>', re.I | re.S)


def strip_ruby(s):
    """去掉讀成括號附在漢字後的振假名，與 HTML ruby 的 <rt>。回 (字, 去掉了幾處)。"""
    n = 0
    s2, k = RE_RT.subn('', s)
    n += k
    s3, k = RE_RUBY_PAREN.subn(r'\1', s2)
    n += k
    return s3, n


RE_HIRA_KANJI = re.compile(r'([\u3041-\u3096]{2,})([' + KANJI + r'])')


def _hira(s):
    return ''.join(chr(ord(c) - 0x60) if 'ァ' <= c <= 'ヶ' else c for c in s)


def strip_ruby_dict(s, tagger):
    """去掉「讀成漢字前面一串平假名」的振假名（橫書時振假名在上一行，模型常先讀它）。

    規則：平假名串緊接著漢字時，取平假名串的尾段 T（≥2 字），若 T 是後面那段字（從漢字開始）用 MeCab
    （fugashi＋unidic-lite）斷詞後、蓋住整段漢字的讀音開頭，就刪掉 T（取最長的 T）。
    只處理「漢字前面」：漢字後面的平假名大多是送假名或助詞，刪了風險太大。回 (字, 刪了幾處)。
    """
    n = 0
    pos = 0
    while True:
        m = RE_HIRA_KANJI.search(s, pos)
        if not m:
            break
        k0 = m.start(2)
        rest = s[k0:]
        kanji_run = re.match('[' + KANJI + ']+', rest).group(0)
        reading, covered = '', 0
        for w in tagger(rest):
            if covered >= len(kanji_run):
                break
            kana = getattr(w.feature, 'kana', None) or ''
            if not kana or kana == '*':
                reading = ''
                break
            reading += _hira(kana)
            covered += len(w.surface)
        run = m.group(1)
        cut = 0
        if reading:
            for L in range(len(run), 1, -1):
                if reading.startswith(run[-L:]):
                    cut = L
                    break
        if cut:
            s = s[:k0 - cut] + s[k0:]
            n += 1
            pos = k0 - cut + 1
        else:
            pos = k0 + 1
    return s, n


def cut_repeat(s, min_unit=1, max_unit=12, min_times=6):
    """尾端同一小段連續重複 ≥ min_times 次（生成失控）→ 只留 2 次。回 (字, 是否截過)。"""
    for unit in range(min_unit, max_unit + 1):
        m = re.search(r'(.{%d})\1{%d,}$' % (unit, min_times - 1), s, re.S)
        if m:
            return s[:m.start()] + m.group(1) * 2, True
    return s, False


def clean_text(raw, ruby=True, repeat=False, tagger=None):
    """模型原始輸出 → 寫進結果檔的字。回 (字, 記錄 dict)。repeat=True（生成到上限）才截尾端重複；
    給 tagger（fugashi.Tagger）時再做 strip_ruby_dict。"""
    log = {}
    s = RE_SPECIAL.sub('', raw)
    # LaTeX 殼：$...$、\text{…}、\(...\)
    s2 = re.sub(r'\\text\{([^{}]*)\}', r'\1', s)
    s2 = re.sub(r'\$+', '', s2)
    s2 = s2.replace('\\(', '').replace('\\)', '').replace('\\[', '').replace('\\]', '')
    if s2 != s:
        log['latex'] = True
    s = s2
    if ruby:
        s, n = strip_ruby(s)
        if n:
            log['ruby'] = n
    s2 = RE_HTML.sub('', s)
    if s2 != s:
        log['html'] = True
    s = s2
    # Markdown：行首 # 與 - *、粗體斜體記號
    s2 = re.sub(r'(?m)^\s*(?:#{1,6}\s+|[-*+]\s+|>\s*)', '', s)
    s2 = re.sub(r'\*\*|__|`', '', s2)
    if s2 != s:
        log['md'] = True
    s = s2
    s = re.sub(r'\s+', '', s)
    if ruby and tagger is not None:
        s, n = strip_ruby_dict(s, tagger)
        if n:
            log['rubyDict'] = n
    if repeat:
        s, cut = cut_repeat(s)
        if cut:
            log['repeat'] = True
    return s, log


def make_tagger():
    import fugashi  # MIT；字典 unidic-lite
    return fugashi.Tagger()


# ---------------------------------------------------------------- 辨識器

DEFAULT_VARIANT = '1.5'


def register_args(ap):
    """辨識器自己的參數（ocrkit 的 extra_args）。原圖四周多取幾 px 用骨架的 --pad（吃找字框用 0；pad 6 只在參考框上最好）。"""
    ap.add_argument('--variant', default=DEFAULT_VARIANT, choices=sorted(VARIANTS), help='模型版本（預設 1.5）')
    ap.add_argument('--prompt', default=PROMPTS['ocr'], help='提示詞（預設官方的「OCR:」）')
    ap.add_argument('--max-new-tokens', type=int, default=128)
    ap.add_argument('--white-pad', type=int, default=8, help='裁圖後四周加幾 px 白邊（預設 8）')
    ap.add_argument('--pad-color', default='white', choices=['white', 'edge'],
                    help='白邊的顏色：white，或 edge＝裁圖四邊像素灰階的中位數（黑底字就補黑）')
    ap.add_argument('--invert-dark', type=int, default=0,
                    help='裁圖平均灰階低於這個值就反相（黑底白字變白底黑字；0＝不做）')
    ap.add_argument('--min-side', type=int, default=96, help='短邊小於這個值就等比放大（預設 96；0＝不放大）')
    ap.add_argument('--max-pixels', type=int, default=0, help='處理器的 longest_edge（總像素上限；0＝模型預設）')
    ap.add_argument('--no-ruby-strip', action='store_true', help='振假名後處理全部不做')
    ap.add_argument('--no-ruby-dict', action='store_true', help='不做 strip_ruby_dict（不需要 fugashi）')
    ap.add_argument('--dtype', default='auto', choices=['auto', 'bf16', 'fp16', 'fp32'],
                    help='auto＝cuda 用 bf16、cpu 用 fp32')
    ap.add_argument('--threads', type=int, default=0, help='CPU 執行緒數（0＝torch 預設）')


def resolve_model_dir(model_dir, variant):
    """--model-dir 是版本資料夾本身（有 config.json）就直接用；否則當上一層、取 <它>\\<vl15|vl16>。"""
    p = Path(model_dir)
    if (p / 'config.json').is_file():
        return p
    return p / VARIANTS[variant][0]


class Recognizer:
    name = VARIANTS[DEFAULT_VARIANT][1]
    model_subdir = MODELS_SUBDIR   # 骨架預設 <樣本根的上一層>\manga-local-models\p33-paddleocr-vl；load 再依 --variant 取子資料夾
    packages = ['torch', 'torchvision', 'transformers', 'accelerate', 'tokenizers', 'safetensors', 'fugashi',
                'unidic-lite', 'psutil']

    def __init__(self):
        self.prompt = PROMPTS['ocr']
        self.max_new_tokens = 128
        self.white_pad = 8
        self.min_side = 96
        self.max_pixels = None
        self.pad_color = 'white'
        self.invert_dark = 0
        self.ruby = True
        self.tagger = None
        self.dtype = None

    def imports(self, args):
        os.environ.setdefault('HF_HUB_OFFLINE', '1')
        os.environ.setdefault('TRANSFORMERS_OFFLINE', '1')
        os.environ.setdefault('HF_HUB_DISABLE_TELEMETRY', '1')
        import torch  # noqa: F401
        import transformers  # noqa: F401

    def load(self, device, args):
        import torch
        from transformers import AutoModelForImageTextToText, AutoProcessor
        variant = getattr(args, 'variant', None) or DEFAULT_VARIANT
        _, self.name, self.repo, self.revision = VARIANTS[variant]
        self.variant = variant
        if not getattr(args, 'model_dir', None):
            ocrkit.die('沒有模型資料夾（--model-dir）')
        md = resolve_model_dir(args.model_dir, variant)
        if not (md / 'model.safetensors').is_file():
            ocrkit.die(f'{md} 沒有 model.safetensors（照 README 下載）')
        model_dir = str(md)
        self.model_dir = model_dir
        self.prompt = getattr(args, 'prompt', None) or self.prompt
        self.max_new_tokens = getattr(args, 'max_new_tokens', None) or self.max_new_tokens
        wp = getattr(args, 'white_pad', None)
        self.white_pad = self.white_pad if wp is None else wp
        ms = getattr(args, 'min_side', None)
        self.min_side = self.min_side if ms is None else ms
        self.max_pixels = getattr(args, 'max_pixels', None)
        self.pad_color = getattr(args, 'pad_color', None) or self.pad_color
        self.invert_dark = getattr(args, 'invert_dark', 0) or 0
        self.ruby = not getattr(args, 'no_ruby_strip', False)
        if self.ruby and not getattr(args, 'no_ruby_dict', False):
            self.tagger = make_tagger()
        dt = getattr(args, 'dtype', 'auto') or 'auto'
        if dt == 'auto':
            dt = 'bf16' if device == 'cuda' else 'fp32'
        self.dtype_name = dt
        self.dtype = {'bf16': torch.bfloat16, 'fp16': torch.float16, 'fp32': torch.float32}[dt]
        self.device = device
        threads = getattr(args, 'threads', 0) or 0
        if device == 'cpu' and threads:
            torch.set_num_threads(threads)
        self.processor = AutoProcessor.from_pretrained(model_dir, local_files_only=True, trust_remote_code=False)
        self.processor.tokenizer.padding_side = 'left'
        self.model = AutoModelForImageTextToText.from_pretrained(
            model_dir, dtype=self.dtype, local_files_only=True, trust_remote_code=False,
            use_safetensors=True).to(device).eval()
        size = self.processor.image_processor.size
        self.min_pixels = size['shortest_edge'] if isinstance(size, dict) else size.shortest_edge
        default_max = size['longest_edge'] if isinstance(size, dict) else size.longest_edge
        if not self.max_pixels:
            self.max_pixels = default_max

    def sync(self):
        if getattr(self, 'device', 'cpu') == 'cuda':
            import torch
            torch.cuda.synchronize()

    def info(self):
        md = Path(self.model_dir)
        return {'variant': self.name, 'repo': self.repo, 'revision': self.revision,
                'modelDir': self.model_dir, 'modelFile': 'model.safetensors',
                'modelBytes': (md / 'model.safetensors').stat().st_size, 'modelDirBytes': ocrkit.dir_bytes(md),
                'prompt': self.prompt,
                'maxNewTokens': self.max_new_tokens, 'whitePad': self.white_pad, 'minSide': self.min_side,
                'padColor': self.pad_color, 'invertDark': self.invert_dark,
                'minPixels': self.min_pixels, 'maxPixels': self.max_pixels, 'dtype': self.dtype_name,
                'rubyStrip': self.ruby, 'rubyDict': self.tagger is not None,
                'decoding': 'greedy (do_sample=False, num_beams=1)',
                'confNote': 'conf＝生成的每個記號（到結束記號為止、含它；生成到上限就是全部）的機率幾何平均'
                            '＝exp(平均對數機率)；機率用 generate(output_logits=True) 的原始 logits 取 softmax',
                'attn': getattr(self.model.config, '_attn_implementation', None)}

    def run_note(self):
        return (f'variant={self.variant}；prompt={self.prompt}；maxNewTokens={self.max_new_tokens}；'
                f'minSide={self.min_side}；whitePad={self.white_pad}；dtype={self.dtype_name}；'
                f'ruby={"off" if not self.ruby else ("paren+dict" if self.tagger is not None else "paren")}')

    def prep(self, crop):
        from PIL import Image, ImageOps
        img = crop.convert('RGB')
        if self.invert_dark or self.pad_color == 'edge':
            import numpy as np
            a = np.asarray(img.convert('L'), dtype=np.float32)
            if self.invert_dark and a.mean() < self.invert_dark:
                img = ImageOps.invert(img)
                a = 255 - a
            edge = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
            fill = int(np.median(edge))
        else:
            fill = 255
        if self.min_side and min(img.size) < self.min_side:
            k = self.min_side / min(img.size)
            img = img.resize((max(1, round(img.width * k)), max(1, round(img.height * k))), Image.LANCZOS)
        if self.white_pad:
            img = ImageOps.expand(img, border=self.white_pad, fill=(fill, fill, fill))
        return img

    def _inputs(self, imgs):
        convs = [[{'role': 'user', 'content': [{'type': 'image', 'image': im},
                                                {'type': 'text', 'text': self.prompt}]}] for im in imgs]
        pk = {'images_kwargs': {'size': {'shortest_edge': self.min_pixels, 'longest_edge': self.max_pixels}}}
        if len(convs) > 1:
            pk['padding'] = True
        return self.processor.apply_chat_template(
            convs if len(convs) > 1 else convs[0], add_generation_prompt=True, tokenize=True, return_dict=True,
            return_tensors='pt', processor_kwargs=pk)

    def _generate(self, imgs):
        import torch
        inputs = self._inputs(imgs).to(self.model.device)
        if 'pixel_values' in inputs and inputs['pixel_values'].dtype != self.dtype:
            inputs['pixel_values'] = inputs['pixel_values'].to(self.dtype)
        with torch.inference_mode():
            out = self.model.generate(**inputs, max_new_tokens=self.max_new_tokens, do_sample=False,
                                      num_beams=1, use_cache=True, return_dict_in_generate=True, output_logits=True)
        seqs = out.sequences
        n_in = inputs['input_ids'].shape[-1]
        confs = self._confs(seqs[:, n_in:], out.logits)
        res = []
        for i, row in enumerate(seqs):
            gen = row[n_in:]
            hit_limit = len(gen) >= self.max_new_tokens and int(gen[-1]) not in (
                self.processor.tokenizer.eos_token_id, self.processor.tokenizer.pad_token_id)
            raw = self.processor.decode(gen, skip_special_tokens=False)
            raw = raw.replace('</s>', '').replace('<unk>', '')
            raw = re.sub(r'(?:<pad>)+$', '', raw)
            text, log = clean_text(raw, ruby=self.ruby, repeat=hit_limit, tagger=self.tagger)
            r = {'text': text, 'raw': raw, 'conf': confs[i]}
            if log:
                r['clean'] = log
            if hit_limit:
                r['hitLimit'] = True
            res.append(r)
        return res

    def _confs(self, gen, logits):
        """每列 conf＝生成的記號（第一個到結束記號為止、含它；之後補的 pad 不算；沒有結束記號＝到上限的全部）
        的機率幾何平均＝exp(平均對數機率)。gen：B × T 生成的記號；logits：T 個 B × V（generate 的 output_logits，
        未經 logits processor 的原始值）。"""
        if not logits:
            return [None] * gen.shape[0]
        eos = self.processor.tokenizer.eos_token_id
        lp = [l.float().log_softmax(-1) for l in logits]                 # T 個 B × V
        ids = gen.cpu().tolist()
        out = []
        for i, row in enumerate(ids):
            n = len(row)
            for k, t in enumerate(row):
                if t == eos:
                    n = k + 1
                    break
            n = min(n, len(lp))
            if not n:
                out.append(None)
                continue
            s = sum(float(lp[k][i, row[k]]) for k in range(n))
            out.append(round(math.exp(s / n), 6))
        return out

    def read(self, crop, block):
        return self._generate([self.prep(crop)])[0]

    def read_batch(self, crops, blocks):
        return self._generate([self.prep(c) for c in crops])


# ---------------------------------------------------------------- reclean：不跑模型、重做後處理

def reclean(argv):
    ap = argparse.ArgumentParser(prog='run_paddlevl.py reclean',
                                 description='不跑模型：讀 runs\\<--src> 每塊的 raw 重做後處理，寫到 runs\\<--run>（比後處理規則用）')
    ap.add_argument('--set', required=True, help='樣本根目錄')
    ap.add_argument('--src', required=True, help='來源 run（本腳本寫的，每塊有 raw）')
    ap.add_argument('--run', required=True, help='輸出 run（p33- 開頭，不能和 --src 相同）')
    ap.add_argument('--no-ruby-strip', action='store_true', help='振假名後處理全部不做')
    ap.add_argument('--no-ruby-dict', action='store_true', help='不做 strip_ruby_dict')
    a = ap.parse_args(argv)
    if not re.match(r'^p33-[A-Za-z0-9._-]+$', a.run):
        ocrkit.die('--run 要以 p33- 開頭、只用英數字與 . _ -', 2)
    root = Path(a.set)
    src = root / 'runs' / a.src
    dst = root / 'runs' / a.run
    if not src.is_dir() or a.src == a.run:
        ocrkit.die('--src 不存在或和 --run 相同', 2)
    dst.mkdir(parents=True, exist_ok=True)
    tagger = make_tagger() if (not a.no_ruby_dict and not a.no_ruby_strip) else None
    note = f'reclean from {a.src}: rubyStrip={not a.no_ruby_strip}, rubyDict={tagger is not None}'
    changed = []
    for f in sorted(src.glob('*.json')):
        d = json.loads(f.read_text(encoding='utf-8'))
        if f.name == 'run.json':
            d['note'] = (d.get('note') or '') + f'；{note}'
        elif f.name.startswith('_'):
            d['reclean'] = note        # _info.json 等：原樣照抄，加一行說明
        else:
            for b in d['blocks']:
                text, log = clean_text(b.get('raw') or '', ruby=not a.no_ruby_strip,
                                       repeat=bool(b.get('hitLimit')), tagger=tagger)
                if text != b.get('text'):
                    changed.append(f"{d['page']}#{b['id']}: {b.get('text')} -> {text}")
                b['text'] = text
                b.pop('clean', None)
                if log:
                    b['clean'] = log
            d['run'] = a.run
        (dst / f.name).write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding='utf-8')
    print('\n'.join(changed) or '（沒有變動）')
    return 0


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == 'reclean':
        sys.exit(reclean(sys.argv[2:]))
    ocrkit.main(Recognizer, extra_args=register_args,
                description='PaddleOCR-VL 讀字試跑（ocrkit 共用 CLI；預設＝選定設定；吃找字框用 --pad 0（預設），pad 6 只在參考框上最好）'
                            '。另有子指令：reclean（不跑模型、重做後處理）')
