# -*- coding: utf-8 -*-
"""manga-ocr（kha-white/manga-ocr-base，Apache-2.0）的讀字試跑（P3-3）。

開發用：不進產品路徑。不匯入 manga-ocr 套件，照它 0.1.16 版 manga_ocr/ocr.py 的做法用 transformers 直接載：
  前處理：裁圖 → 灰階（L）→ 轉回 RGB → ViT 影像處理器（224×224 雙線性、÷255、normalize mean/std 0.5）
  推論：VisionEncoderDecoderModel.generate(max_length=300)（貪婪解碼，config 沒設 beam）
  後處理：tokenizer.decode(skip_special_tokens=True) → 去掉所有空白 → 「…」換成「...」
          → 連續 2 個以上的「・」「.」換成同樣個數的「.」→ jaconv.h2z(ascii=True, digit=True)（半形轉全形）
manga-ocr 本身就不讀振假名（訓練資料不含），所以 text 直接用後處理的結果；raw 記 decode 後、後處理前的字串。
conf：生成的每個記號（到結束記號為止、含它）的機率之幾何平均＝exp(平均對數機率)。generate 照舊（字不變），
  另把生成的序列整條餵回 decoder 做一次前向（teacher forcing）取 logits 算機率（見 _confs 為何不用 generate 的 output_logits）。

模型檔：只有 pytorch_model.bin，下載後先用 torch.load(weights_only=True) 轉成 model.safetensors（見 README），
這裡一律 use_safetensors=True 載入。
"""
import math
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ocrkit  # noqa: E402

REPO_ID = 'kha-white/manga-ocr-base'
REVISION = 'aa6573bd10b0d446cbf622e29c3e084914df9741'


def post_process(text):
    """manga_ocr 0.1.16 的 post_process（逐行照抄行為）。"""
    import jaconv
    text = ''.join(text.split())
    text = text.replace('…', '...')
    text = re.sub('[・.]{2,}', lambda x: (x.end() - x.start()) * '.', text)
    text = jaconv.h2z(text, ascii=True, digit=True)
    return text


class MangaOcrRecognizer:
    name = f'manga-ocr ({REPO_ID}@{REVISION[:7]}, transformers)'
    model_subdir = 'p33-manga-ocr'
    packages = ['torch', 'transformers', 'tokenizers', 'safetensors', 'jaconv', 'fugashi', 'unidic-lite', 'psutil']

    def imports(self, args):
        os.environ['HF_HUB_OFFLINE'] = '1'
        os.environ['TRANSFORMERS_OFFLINE'] = '1'
        import torch  # noqa: F401
        import transformers  # noqa: F401
        from transformers import AutoTokenizer, VisionEncoderDecoderModel  # noqa: F401
        import jaconv  # noqa: F401

    def processor_class(self, kind):
        import transformers
        major = int(transformers.__version__.split('.')[0])
        if kind == 'pil' and major >= 5:
            from transformers.models.vit.image_processing_pil_vit import ViTImageProcessorPil
            return ViTImageProcessorPil
        from transformers import ViTImageProcessor
        return ViTImageProcessor

    def load(self, device, args):
        import torch
        from transformers import AutoTokenizer, VisionEncoderDecoderModel
        self.torch = torch
        self.device = device
        md = Path(args.model_dir)
        if not (md / 'model.safetensors').is_file():
            ocrkit.die(f'{md} 沒有 model.safetensors（先照 README 下載並轉檔）')
        self.args = args
        self.proc = self.processor_class(args.processor).from_pretrained(str(md), local_files_only=True)
        # tokenizer_type 照 manga_ocr 0.1.16（transformers ≥ 5.13 不指定會認錯類別）
        self.tok = AutoTokenizer.from_pretrained(str(md), local_files_only=True, tokenizer_type='bert-japanese')
        self.model = VisionEncoderDecoderModel.from_pretrained(str(md), local_files_only=True, use_safetensors=True)
        self.model.to(device).eval()
        self.model_dir = md

    def _pixels(self, crops):
        ims = [c.convert('L').convert('RGB') for c in crops]
        return self.proc(ims, return_tensors='pt').pixel_values.to(self.device)

    def _decode(self, ids, confs):
        out = []
        for row, c in zip(ids, confs):
            raw = self.tok.decode(row, skip_special_tokens=True)
            out.append({'text': post_process(raw), 'raw': raw, 'conf': c})
        return out

    def _confs(self, x, seq):
        """每列的信心＝生成的每個記號（第一個到結束記號為止、含結束記號；之後補的 pad 不算）的機率幾何平均
        ＝exp(平均對數機率)。機率用「把 generate 生成的序列整條餵回 decoder」（teacher forcing）一次前向的 logits 算：
        decoder 是因果的，結束記號之前的位置不受後面補的 pad 影響，和逐步解碼時的機率相同（只差浮點誤差）。
        （不用 generate 的 output_logits／output_scores：transformers 5.27 的 VisionEncoderDecoder 成批生成時，
        第 2 列起回傳的 logits 不是該列的——實測和第 1 列的序列對得上、和自己的序列對不上。）"""
        torch = self.torch
        eos = self.model.generation_config.eos_token_id
        eos = set(eos if isinstance(eos, (list, tuple)) else [eos])
        logits = self.model(pixel_values=x, decoder_input_ids=seq).logits          # B × T × V
        lp = logits[:, :-1].float().log_softmax(-1)
        tok = seq[:, 1:]                                                             # seq[0] 是 decoder_start_token
        got = lp.gather(2, tok.unsqueeze(-1)).squeeze(-1).cpu()                      # B × (T-1)
        out = []
        for i, row in enumerate(tok.cpu().tolist()):
            n = len(row)
            for k, t in enumerate(row):
                if t in eos:
                    n = k + 1
                    break
            out.append(round(math.exp(float(got[i, :n].mean())), 6) if n else None)
        return out

    def read(self, crop, block):
        return self.read_batch([crop], [block])[0]

    def read_batch(self, crops, blocks):
        torch = self.torch
        if not crops:
            return []
        x = self._pixels(crops)
        with torch.inference_mode():
            ids = self.model.generate(x, max_length=300)
            confs = self._confs(x, ids)
        return self._decode(ids.cpu(), confs)

    def run_note(self):
        return f'processor={self.args.processor}（{type(self.proc).__name__}）'

    def info(self):
        md = self.model_dir
        return {
            'repo': REPO_ID, 'revision': REVISION,
            'modelFile': 'model.safetensors',
            'modelBytes': (md / 'model.safetensors').stat().st_size,
            'modelDirBytes': ocrkit.dir_bytes(md),
            'imageProcessor': type(self.proc).__name__,
            'tokenizer': type(self.tok).__name__,
            'generate': 'greedy, max_length=300',
            'confNote': 'conf＝生成的每個記號（到結束記號為止、含它）的機率幾何平均＝exp(平均對數機率)；'
                        '機率用生成的序列整條餵回 decoder 一次前向（teacher forcing）的 logits 算',
            'torchDtype': str(next(self.model.parameters()).dtype),
        }


def extra(ap):
    ap.add_argument('--processor', default='pil', choices=['pil', 'tv'],
                    help='pil（預設）：PIL 縮放（transformers 4.x 的 ViTImageProcessor，模型當年訓練與官方套件舊版用的）；'
                         'tv：transformers 5 的 ViTImageProcessor（torchvision 縮放，manga_ocr 0.1.16 在 transformers 5 下實際用的）')


if __name__ == '__main__':
    ocrkit.main(MangaOcrRecognizer, extra_args=extra, description='manga-ocr 讀字試跑')
