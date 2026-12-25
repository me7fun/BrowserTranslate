# Yakuru 漫畫本機翻譯的常駐 worker（plans/yakuru-manga-local.md 第 1、2、4 節；Node 端是 manga-local-host.js）。
#
# 為什麼常駐：匯入 torch 與載入找字／讀字模型要十幾秒以上，不能每張圖開一個行程。由 Node 第一次本機請求才啟動、
#   閒置 5 分鐘由 Node 收掉；worker 自己只在 stdin 結束或收到 shutdown 時退出。
#
# 命令列：python -I -B manga_local_worker.py --detector-dir D --ocr-dir D --lama-ckpt F
#           [--vl-dir D] [--reader manga-ocr|paddle] [--device auto|cuda|cpu] --imt-instance=<marker>
#   不認得的參數略過（--imt-instance= 是 instance.js 清殘留時認行程用的記號）。
#
# 協定：stdin 一行一個 JSON 請求（帶 rid），stdout 一行一個 JSON 回應（同一個 rid、只有 ASCII）。一次只處理一個請求。
#   協定用「原本的 stdout 檔案描述元」的複本；fd 1 與 sys.stdout 改指到 stderr（第三方套件與原生程式庫亂印都不會混進協定）。
#   錯誤一律 {rid, ok:false, code, reason}：code＝IMAGE_TOO_LARGE｜IMAGE_UNSUPPORTED｜RENDER_UNAVAILABLE｜RENDER_FAILED；
#   reason 只放固定短標記或例外類別名。不印圖、原文、譯文、例外訊息（stderr 也一樣）。
#   - {cmd:'hello'} → {ok, version:'manga-local-v6', device:'cuda'|'cpu', readers:[…], reader}
#       這時才載入找字與讀字模型（擦字模型延後到第一次需要，但擦字權重檔在不在這時就看：缺檔＝元件壞了，
#       hello 直接回 RENDER_UNAVAILABLE/missing:inpainter，讓使用者早點看到；擦字模型檔在但載不起來＝第一次需要時
#       回 RENDER_UNAVAILABLE/load:inpainter）。
#       裝置：--device auto → 有 CUDA 且空的顯存 ≥ MIN_FREE_CUDA 用 cuda，否則 cpu。
#       讀字器：--reader paddle 而且給了 --vl-dir、是 cuda、空的顯存 ≥ MIN_FREE_VL → 試 PaddleOCR-VL，載不起來退 manga-ocr；回實際用的。
#   - {cmd:'analyze', imageBase64, mediaType, width, height}
#       → {ok, version, why, reader, device, color, blocks:[{id, box, parts, kind, bubble, dir, font, score, neighbors,
#          src, conf, hitLimit, skip}], ms:{detect, ocr, total}[, degraded:true]}
#       每張圖都照樣分塊、讀字、分類（不分是不是漫畫）；圖上找不到字＝blocks 是空的、照樣 ok。
#       why＝找字看到什麼（'bubble-text'｜'bubble'｜'no-bubble'），只給 Node 記 log。
#       color＝有顏色的像素比例（0..1，四捨五入 4 位；manga_detect.colorful_frac 算透明已合成白底的圖），Node 用來分漫畫頁。
#       瘦長圖分段找字、韓文圖由左到右、「第1話」併成一塊、碰到上下緣的塊標 skip:'edge'：plans/yakuru-webtoon.md。
#       選填 comicGate（0～1）：讀字前先看像不像條漫，多回 comic:{area, text}；area 不到 comicGate 就不讀字，回 blocks:[]、gated:true
#         （見 comic_area、comic_text；plans/yakuru-webtoon-join.md〈設計二〉）。
#       選填 pageGate（'single'｜'stacked'，不能和 comicGate 同時帶）：找完字就能確定不是漫畫的不讀字，回 blocks:[]、gated:true；沒擋下的回應不變
#         （見 sure_not_comic；plans/yakuru-image-route-gate.md）。
#       沒翻到、要提示使用者的才多這幾個欄位：edge、unread＝標那個 skip 的塊數；overLimit＝超過 MAX_BLOCKS 截掉的塊數。src 超過 MAX_SRC_CHARS 截斷並標 skip:'runaway'。
#   - {cmd:'render', imageBase64, mediaType, width, height, targetLang, blocks, items:[{id, dst}]}
#       blocks＝Node 驗證過的 analyze 結果（這裡再做一次形狀檢查：框在圖內、id 唯一）；worker 不存狀態、不重找字、不重讀字。
#       → {ok, mediaType, base64, width, height, stats, drawnIds:[id…][, device:'cpu', degraded:true]}
#       drawnIds：真的畫上去的塊（Node 只把這些放進回應的 blocks）。
#       不畫的塊（skip、不在 items、排不下）的字框是擦字的硬禁區（erase.probe 的 keep）：原圖一個像素都不動。
#       透明的圖：擦字遮罩聯集 ∪ 譯文 alpha > 0 的像素換成畫好的（不透明），其餘 RGB 與 alpha 原樣。
#   - {cmd:'join-analyze', above, below[, fonts:{above?, below?}]}、{cmd:'join-render', above, below, targetLang, blocks, items}
#       對話框被切在上下兩張圖中間時，兩張靠縫的一條接起來做；above、below 各是 {imageBase64, mediaType, width, height}。
#       回應的欄位、why 的短標記、補丁的格式：plans/yakuru-webtoon-join.md〈設計一〉第 8、9 節；怎麼接、哪些算跨縫：mangalocal/join.py。
#       只讀跨縫的塊：其餘標 skip:'outside'、src 是空的。跨縫而不翻的塊留著原本的原因（碰到外側邊是 edge）。
#   - {cmd:'shutdown'} → 回 {ok} 後退出。
#   推論中 CUDA 顯存不足：清顯存後這一件改用 CPU 重跑一次（CPU 的找字、讀字、擦字模型各自第一次需要時才建：
#   退 CPU 的 render 只建擦字模型），回應帶 device:'cpu'、degraded:true。下一件照舊先用 cuda。
#   清顯存（release_cuda：gc＋empty_cache）一律在 except 區塊外做——區塊裡 traceback 還抓著建到一半的 cuda 模型。
#
# 影像步驟在 mangalocal/（介面見各模組檔頭）；圖片解碼與編碼重用 manga_render.py 的 open_image／encode（importlib 從檔案路徑載入，
#   上限、EXIF、透明合成白底的規則和 Claude 版漫畫畫法相同）。模組在第一次需要時才匯入（缺檔＝RENDER_UNAVAILABLE）。
# 只用計畫列的套件（numpy、cv2、PIL、torch、transformers）；`python -I -B` 下能跑（不靠 cwd、不靠 site 設定）。

import base64
import gc
import importlib.util
import json
import os
import re
import sys
import time

VERSION = 'manga-local-v6'
# 一行請求的上限：接縫帶兩張圖，各到圖片 base64 上限（manga_render.MAX_INPUT_BYTES＝24 MB）＋blocks／items 的 JSON，留餘裕
MAX_LINE_BYTES = 64 * 1024 * 1024
MAX_BLOCKS = 200                 # 同 image.js 的 MAX_BLOCKS、manga_detect.MAX_REGIONS
MAX_SRC_CHARS = 1000             # 同 image.js 的 MAX_SRC_CHARS：超過就截斷並標 runaway
MAX_DST_CHARS = 2000             # 同 image.js 的 MAX_DST_CHARS
MAX_PARTS = 64                   # 一塊最多幾個成員字框（一個對話框好幾直行；超過＝資料壞了）
MAX_NEIGHBORS = 16
REDO_MIN = 0.3                   # render 重算擦字範圍後，遮罩剩不到原本的三成＝字幾乎擦不到，這塊不畫
MAX_LONG_WIDTH = 1456            # 長圖的寬、高上限：同 image-render.js 的 MAX_LONG_WIDTH、MAX_LONG_HEIGHT
MAX_LONG_HEIGHT = 13000
GOOD_SCORE = 0.85                # 好對話框：找字分數夠高……
GOOD_WIDTH = 0.8                 #   ……框寬不超過圖寬的八成（更寬的是滿版色塊）
MAX_GRAY_COLOR = 0.05            # 先行判斷（sure_not_comic）：這三個數字和上面兩個都同 image-local.js 的 isComicPage；那邊放寬，這裡要一起放寬
PAGE_GATES = {'single': 2, 'stacked': 1}   # pageGate 的值：彩色頁至少要幾塊直排對話框才可能是漫畫
GB = 1024 ** 3
# 實測（44 頁跑找字＋manga-ocr＋擦字，另加 1280×1280 的最大 crop；擦字網路 lama_net.py）：真正用到的峰值 2.2 GB。不限制時 torch 會
#   保留到 3.5 GB（多的是快取，不夠時自己還）；把這個行程限制在 3 GB 全部跑得完，沒有一個 crop 退 CPU
MIN_FREE_CUDA = 3 * GB
MIN_FREE_VL = 6 * GB             # 換成 PaddleOCR-VL（bf16）：同一批圖真正用到的峰值 3.5 GB、保留 4.9 GB，限制在 6 GB 跑得完；多的留給別的程式
KINDS = ('bubble', 'free')
DIRS = ('v', 'h')
SKIPS = (None, 'empty', 'runaway', 'pageno', 'margin', 'sfx', 'edge', 'unread')
OUTSIDE = 'outside'              # 接縫：不在跨縫範圍裡的塊（只有 join-render 收）
SIDES = ('above', 'below')
REASON_OK = set('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_:.-=')

HERE = os.path.dirname(os.path.abspath(__file__))

# 只給測試用：環境變數 IMT_TEST_MANGA_FORCE_OOM=1 時，cuda 那組第一次要用擦字模型前丟一次 torch.cuda.OutOfMemoryError，
#   走一次「顯存不足退 CPU」（沒有顯存小的顯示卡也能實跑那條路）。產品不設這個變數；整個行程只丟一次。
FORCE_OOM = os.environ.get('IMT_TEST_MANGA_FORCE_OOM') == '1'
_forced_oom = []


def _force_oom():
    _forced_oom.append(True)
    import torch
    raise torch.cuda.OutOfMemoryError('forced for test')

_proto = None          # 協定用的二進位串流（原本 stdout 的 fd 複本）


class WorkerError(Exception):
    def __init__(self, code, reason):
        super().__init__(reason)
        self.code = code
        self.reason = reason


def clean_reason(s):
    s = str(s or '')[:40]
    return s if s and all(c in REASON_OK for c in s) else 'error'


def emit(obj):
    data = (json.dumps(obj, ensure_ascii=True, separators=(',', ':')) + '\n').encode('ascii')
    _proto.write(data)
    _proto.flush()


def protect_stdout():
    """協定改用原本 stdout 的 fd 複本；fd 1 與 sys.stdout 都改指到 stderr。"""
    global _proto
    try:
        sys.stdout.flush()
    except Exception:
        pass
    fd = os.dup(1)
    try:
        os.dup2(2, 1)   # 原生程式庫直接寫 fd 1 的也改到 stderr
    except OSError:
        pass
    _proto = os.fdopen(fd, 'wb', buffering=0)
    sys.stdout = sys.stderr


def parse_args(argv):
    a = {'detector_dir': None, 'ocr_dir': None, 'lama_ckpt': None, 'vl_dir': None,
         'reader': 'manga-ocr', 'device': 'auto'}
    keys = {'--detector-dir': 'detector_dir', '--ocr-dir': 'ocr_dir', '--lama-ckpt': 'lama_ckpt',
            '--vl-dir': 'vl_dir', '--reader': 'reader', '--device': 'device'}
    i = 0
    while i < len(argv):
        k = argv[i]
        if k in keys and i + 1 < len(argv):
            a[keys[k]] = argv[i + 1]
            i += 2
            continue
        i += 1   # 不認得的（--imt-instance=…）略過
    if a['reader'] not in ('manga-ocr', 'paddle'):
        a['reader'] = 'manga-ocr'
    if a['device'] not in ('auto', 'cuda', 'cpu'):
        a['device'] = 'auto'
    return a


# ---------------------------------------------------------------------------
# 模組載入
# ---------------------------------------------------------------------------

_mods = {}


def mod(name):
    """mangalocal.<name>；第一次需要時才匯入。缺檔或匯入失敗＝RENDER_UNAVAILABLE（reason 帶模組名）。"""
    if name not in _mods:
        if HERE not in sys.path:
            sys.path.insert(0, HERE)
        try:
            _mods[name] = importlib.import_module('mangalocal.' + name)
        except Exception:
            raise WorkerError('RENDER_UNAVAILABLE', 'import:' + name)
    return _mods[name]


_mr = []


def manga_render():
    """manga_render.py（同資料夾）：open_image／encode／RenderError 的來源。"""
    if not _mr:
        p = os.path.join(HERE, 'manga_render.py')
        if not os.path.isfile(p):
            raise WorkerError('RENDER_UNAVAILABLE', 'import:manga_render')
        try:
            spec = importlib.util.spec_from_file_location('yakuru_manga_render_local', p)
            m = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(m)
        except Exception:
            raise WorkerError('RENDER_UNAVAILABLE', 'import:manga_render')
        if not getattr(m, '_IMPORT_OK', False):
            raise WorkerError('RENDER_UNAVAILABLE', 'import:numpy-cv2-pil')
        _mr.append(m)
    return _mr[0]


# ---------------------------------------------------------------------------
# 裝置與模型
# ---------------------------------------------------------------------------

def is_oom(e):
    try:
        import torch
        if isinstance(e, getattr(torch.cuda, 'OutOfMemoryError', ())):
            return True
    except Exception:
        pass
    return isinstance(e, RuntimeError) and 'out of memory' in str(e).lower()


def free_cuda():
    """回 (有沒有 CUDA, 空的顯存位元組)；torch 匯入不了丟 RENDER_UNAVAILABLE。"""
    try:
        import torch
    except Exception:
        raise WorkerError('RENDER_UNAVAILABLE', 'import:torch')
    try:
        # CUDA_VISIBLE_DEVICES 設成空字串時 is_available() 仍回 True、device_count() 是 0：兩個都要看
        if not (torch.cuda.is_available() and torch.cuda.device_count() > 0):
            return False, 0
        free, _total = torch.cuda.mem_get_info()
        return True, int(free)
    except Exception:
        return False, 0


def empty_cache():
    try:
        import torch
        if torch.cuda.is_available() and torch.cuda.device_count() > 0:
            torch.cuda.empty_cache()
    except Exception:
        pass


def release_cuda():
    """清顯存：先 gc（例外的 traceback 與建到一半的模型之間常有循環參照，不 gc 釋放不掉）再 empty_cache。
    一定要在 except 區塊外呼叫：區塊裡 traceback 還抓著建到一半的 cuda 模型，那時清不掉。"""
    gc.collect()
    empty_cache()


# 模型的建法（測試可換成假的；只在第一次需要時呼叫）
def make_detector(args, device):
    return mod('detect').Detector(args['detector_dir'], device)


def make_reader(args, name, device):
    return mod('ocr').make_reader(name, args['vl_dir'] if name == 'paddle' else args['ocr_dir'], device)


def make_inpainter(args, device):
    # Inpainter 本身延後載入；這裡直接觸發載入，檔案缺、壞在這裡就知道（不要拖到擦字中途變成 RENDER_FAILED）
    return mod('erase').Inpainter(args['lama_ckpt'], device).load()


class Models:
    """一組裝置上的模型：找字、讀字、擦字各自在第一次需要時才建（eager＝True：找字與讀字在建構時就建，hello 用；
    OOM 退 CPU 的那一組不 eager——退 CPU 的 render 只要擦字模型，不必先載找字與讀字）。"""

    def __init__(self, args, device, want_reader, eager=True):
        self.args = args
        self.device = device
        self.want_reader = want_reader
        self._detector = None
        self._reader = None
        self.reader_name = None
        self._inpainter = None
        if eager:
            self.detector
            self.reader

    @property
    def detector(self):
        if self._detector is None:
            try:
                self._detector = make_detector(self.args, self.device)
            except WorkerError:
                raise
            except Exception as e:
                if is_oom(e):
                    raise
                raise WorkerError('RENDER_UNAVAILABLE', 'load:detector')
        return self._detector

    @property
    def reader(self):
        if self._reader is None:
            failed = False
            if self.want_reader == 'paddle':
                try:
                    self._reader = make_reader(self.args, 'paddle', self.device)
                    self.reader_name = 'paddle'
                except Exception:
                    failed = True        # 區塊裡只記旗標；清顯存在區塊外（traceback 放掉後）
            if failed:
                release_cuda()
            if self._reader is None:
                try:
                    self._reader = make_reader(self.args, 'manga-ocr', self.device)
                    self.reader_name = 'manga-ocr'
                except WorkerError:
                    raise
                except Exception as e:
                    if is_oom(e):
                        raise
                    raise WorkerError('RENDER_UNAVAILABLE', 'load:reader')
        return self._reader

    def inpainter(self):
        if self._inpainter is None:
            try:
                self._inpainter = make_inpainter(self.args, self.device)
            except WorkerError:
                raise
            except Exception as e:
                if is_oom(e):
                    raise           # 交給 State.run 退 CPU
                raise WorkerError('RENDER_UNAVAILABLE', 'load:inpainter')
        return self._inpainter


class State:
    def __init__(self, args):
        self.args = args
        self.main = None      # hello 建的那一組
        self.cpu = None       # OOM 退 CPU 時才建的那一組（之後的 OOM 重用）
        self.readers = []

    def hello(self):
        if self.main is not None:
            return self.hello_reply()
        args = self.args
        has_cuda, free = free_cuda()
        if args['device'] == 'cpu':
            device = 'cpu'
        elif args['device'] == 'cuda':
            device = 'cuda' if has_cuda else 'cpu'
        else:
            device = 'cuda' if has_cuda and free >= MIN_FREE_CUDA else 'cpu'
        want = 'manga-ocr'
        if args['reader'] == 'paddle' and args['vl_dir'] and device == 'cuda' and free >= MIN_FREE_VL:
            want = 'paddle'
        self.readers = ['manga-ocr'] + (['paddle'] if args['vl_dir'] and device == 'cuda' else [])
        # 這時就匯入影像模組：缺檔在 hello 就回 RENDER_UNAVAILABLE，不等到第一張圖才發現
        for name in ('boxes', 'classify', 'erase', 'draw', 'strips', 'join'):
            mod(name)
        manga_render()
        # 擦字模型延後到第一次需要才載，但權重檔在不在 hello 就看：缺檔＝元件壞了，hello 直接回錯
        #   （使用者早點看到「元件不完整」，不會等到某張圖剛好有非單色底的塊才失敗）
        if not (isinstance(args.get('lama_ckpt'), str) and os.path.isfile(args['lama_ckpt'])):
            raise WorkerError('RENDER_UNAVAILABLE', 'missing:inpainter')
        oom = False
        try:
            self.main = Models(args, device, want)
        except Exception as e:
            if device == 'cuda' and is_oom(e):
                oom = True        # 區塊裡只記旗標：traceback 還抓著建到一半的 cuda 模型，這裡清不掉顯存
            else:
                raise
        if oom:
            release_cuda()
            self.main = Models(args, 'cpu', 'manga-ocr')
        return self.hello_reply()

    def hello_reply(self):
        return {'ok': True, 'version': VERSION, 'device': self.main.device, 'readers': list(self.readers),
                'reader': self.main.reader_name}

    def cpu_models(self):
        if self.main.device == 'cpu':
            return self.main
        if self.cpu is None:
            self.cpu = Models(self.args, 'cpu', 'manga-ocr', eager=False)   # 找字、讀字、擦字各自第一次需要才建
        return self.cpu

    def run(self, fn, req):
        """fn(models, req) → 回應；CUDA OOM → 清顯存後改用 CPU 那組重跑一次，回應標 degraded。"""
        if self.main is None:
            raise WorkerError('RENDER_UNAVAILABLE', 'not-ready')
        try:
            return fn(self.main, req)
        except Exception as e:
            if self.main.device != 'cuda' or not is_oom(e):
                raise
        release_cuda()          # except 區塊外：例外與它抓著的張量已放掉
        out = fn(self.cpu_models(), req)
        out['device'] = 'cpu'
        out['degraded'] = True
        return out


# ---------------------------------------------------------------------------
# 請求驗證與圖片
# ---------------------------------------------------------------------------

def is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def decode_image(req):
    """回 (格式, 原圖 RGB, alpha 或 None, 處理用的 RGB（透明已合成白底）, W, H)。"""
    W, H = req.get('width'), req.get('height')
    if not (is_int(W) and is_int(H) and W > 0 and H > 0):
        raise WorkerError('RENDER_FAILED', 'dims')
    mr = manga_render()
    max_height = MAX_LONG_HEIGHT if W <= MAX_LONG_WIDTH else mr.MAX_SIDE
    if W > mr.MAX_SIDE or H > max_height or W * H > mr.MAX_PIXELS:
        raise WorkerError('IMAGE_TOO_LARGE', 'dims')
    data = req.get('imageBase64')
    if not isinstance(data, str) or not data:
        raise WorkerError('RENDER_FAILED', 'image')
    if len(data) > mr.MAX_INPUT_BYTES:
        raise WorkerError('IMAGE_TOO_LARGE', 'bytes')
    try:
        raw = base64.b64decode(data, validate=True)
    except Exception:
        raise WorkerError('RENDER_FAILED', 'base64')
    try:
        fmt, rgb, alpha, work = mr.open_image(raw, W, H, max_height)
    except mr.RenderError as e:
        raise WorkerError(e.code, e.reason)
    return fmt, rgb, alpha, work, W, H


def check_box(b, W, H):
    if not (isinstance(b, list) and len(b) == 4 and all(is_int(v) for v in b)):
        raise WorkerError('RENDER_FAILED', 'box')
    x1, y1, x2, y2 = b
    if not (0 <= x1 < x2 <= W and 0 <= y1 < y2 <= H):
        raise WorkerError('RENDER_FAILED', 'box')
    return [x1, y1, x2, y2]


def check_blocks(blocks, W, H, skips=SKIPS):
    """Node 送回的 analyze 結果：形狀檢查並整理成 block（只留介面裡的欄位）。"""
    if not isinstance(blocks, list) or len(blocks) > MAX_BLOCKS:
        raise WorkerError('RENDER_FAILED', 'blocks')
    out, seen = [], set()
    for b in blocks:
        if not isinstance(b, dict):
            raise WorkerError('RENDER_FAILED', 'block')
        i = b.get('id')
        if not is_int(i) or i < 1 or i in seen:
            raise WorkerError('RENDER_FAILED', 'id')
        seen.add(i)
        parts = b.get('parts')
        if not isinstance(parts, list) or not parts or len(parts) > MAX_PARTS:
            raise WorkerError('RENDER_FAILED', 'parts')
        bubble = b.get('bubble')
        if b.get('kind') not in KINDS or b.get('dir') not in DIRS or b.get('skip') not in skips:
            raise WorkerError('RENDER_FAILED', 'enum')
        font = b.get('font')
        if not is_int(font) or font < 1 or font > max(W, H):
            raise WorkerError('RENDER_FAILED', 'font')
        nb = b.get('neighbors')
        if not isinstance(nb, list) or len(nb) > MAX_NEIGHBORS or not all(is_int(v) for v in nb):
            raise WorkerError('RENDER_FAILED', 'neighbors')
        src = b.get('src')
        if not isinstance(src, str) or len(src) > MAX_SRC_CHARS:
            raise WorkerError('RENDER_FAILED', 'src')
        score, conf = b.get('score'), b.get('conf')
        if not isinstance(score, (int, float)) or isinstance(score, bool) or not isinstance(conf, (int, float)) or isinstance(conf, bool):
            raise WorkerError('RENDER_FAILED', 'score')
        out.append({
            'id': i, 'box': check_box(b.get('box'), W, H), 'parts': [check_box(p, W, H) for p in parts],
            'kind': b['kind'], 'bubble': None if bubble is None else check_box(bubble, W, H), 'dir': b['dir'],
            'font': font, 'score': float(score), 'neighbors': list(nb), 'src': src, 'conf': float(conf),
            'hitLimit': b.get('hitLimit') is True, 'skip': b.get('skip'),
        })
    return out


def check_items(items, ids):
    if not isinstance(items, list) or len(items) > MAX_BLOCKS:
        raise WorkerError('RENDER_FAILED', 'items')
    out, seen = [], set()
    for it in items:
        if not isinstance(it, dict):
            raise WorkerError('RENDER_FAILED', 'item')
        i = it.get('id')
        if not is_int(i) or i not in ids or i in seen:
            raise WorkerError('RENDER_FAILED', 'id')
        seen.add(i)
        dst = it.get('dst')
        if not isinstance(dst, str) or not dst.strip() or len(dst) > MAX_DST_CHARS:
            raise WorkerError('RENDER_FAILED', 'text')
        out.append({'id': i, 'dst': dst})
    return out


def ms_since(t):
    return int(round((time.perf_counter() - t) * 1000))


def num(v, lo, hi, default):
    try:
        f = float(v)
    except Exception:
        return default
    if f != f:
        return default
    return max(lo, min(hi, f))


# ---------------------------------------------------------------------------
# analyze／render
# ---------------------------------------------------------------------------

def why_of(det):
    """回應的 why：找字看到對話框沒有。只給 log，不影響流程。"""
    if any(isinstance(d, dict) and d.get('cls') == 'text_bubble' for d in (det.get('page') or [])):
        return 'bubble-text'
    return 'bubble' if det.get('bubbles') else 'no-bubble'


def crop(rgb, box):
    from PIL import Image
    x1, y1, x2, y2 = box
    return Image.fromarray(rgb[y1:y2, x1:x2]).convert('RGB')


def read_crop(work, b):
    """送讀字的裁圖：標音先塗成底色，免得被讀進正文。只換這張圖，擦字仍要用原圖（標音也得擦掉）。"""
    x1, y1, x2, y2 = b['box']
    ruby = mod('ruby')
    try:
        masked = ruby.mask_ruby(work[y1:y2, x1:x2].copy(), b['dir'], b['font'])[0]
        return crop(masked, [0, 0, x2 - x1, y2 - y1])
    except Exception:      # 塗標音只是加分：壞了照原圖讀，不讓整頁失敗
        return crop(work, b['box'])


def find_text(detector, work):
    """不切的圖就是整張找一次。"""
    strips = mod('strips')
    parts = strips.plan(work)
    return detector.detect(work) if parts is None else strips.detect(detector, work, parts)


def is_cut_off(work, b):
    """字被圖的上下緣切到、沒辦法翻，要提示的塊。頁碼、小註、擬聲本來就不翻，不提示；對話框裡的字被切到常讀不出字，也算。
    切線落在字與長音中間的，從讀出的字看（starts_mid_word）。"""
    blank = b['skip'] in ('empty', 'runaway') and b['kind'] == 'bubble'
    if not (b['skip'] in (None, 'unread') or blank):
        return False
    boxes, classify, font = mod('boxes'), mod('classify'), real_font(b)
    if classify.starts_mid_word(b['src']) and boxes.lost_first_char(b, font):
        return True
    return boxes.touches_page_edge(work, b, font, classify.ends_with_dots(b['src']))


def real_font(b):
    """用讀到的字數修正量錯的字級。"""
    return mod('boxes').font_by_text(b['font'], b['parts'], mod('classify').text_em(b['src']), b['src'])


def fix_korean_dir(work, blocks):
    """韓文幾乎都是橫排：框寬大於高卻被量成直排的（底色不均時會量錯），改回橫排並照行高重量字級。"""
    for b in blocks:
        x1, y1, x2, y2 = b['box']
        if b['dir'] == 'v' and x2 - x1 > y2 - y1 and mod('classify').has_hangul(b['src']):
            b['dir'], b['font'] = 'h', mod('boxes').font_in_dir(work, b['parts'], 'h')


def read_blocks(models, work, blocks, strip, over_limit=0, talk_font=None):
    """分好的塊 → 讀字、分類、標出貼邊的。回 (塊, 有沒有把幾塊併成一塊, 要不要由左到右)；順序還沒照語言重排（reorder）。"""
    H, W = work.shape[:2]
    reads = models.reader.read_batch([read_crop(work, b) for b in blocks]) if blocks else []
    if len(reads) != len(blocks):
        raise WorkerError('RENDER_FAILED', 'ocr-count')
    truncated = set()
    korean = mod('classify').is_korean_page([{'src': r.get('text'), 'hitLimit': r.get('hitLimit')} for r in reads if isinstance(r, dict)])
    for b, r in zip(blocks, reads):
        text = r.get('spaced' if korean and r.get('spaced') else 'text') if isinstance(r, dict) else None
        text = text if isinstance(text, str) else ''
        if len(text) > MAX_SRC_CHARS:
            text = text[:MAX_SRC_CHARS]
            truncated.add(b['id'])
        b['src'] = text
        b['conf'] = num(r.get('conf') if isinstance(r, dict) else 0, 0.0, 1.0, 0.0)
        b['hitLimit'] = bool(isinstance(r, dict) and r.get('hitLimit'))
    if korean:
        fix_korean_dir(work, blocks)
    # 有截掉的就不併：Node 用「剛好 MAX_BLOCKS 塊」核對截掉的數
    rows = blocks if over_limit else mod('boxes').join_number_rows(blocks, MAX_SRC_CHARS)
    joined, blocks = len(rows) < len(blocks), rows
    mod('classify').classify(blocks, W, H, models.reader_name, strip=strip, korean=korean, talk_font=talk_font)
    for b in blocks:
        if b['id'] in truncated:
            b['skip'] = 'runaway'
        if is_cut_off(work, b):
            b['skip'] = 'edge'
        if b['skip'] is None:      # 要翻的塊：字級量錯的用讀到的字數修正（擦字、貼字用；分類已經做完）
            b['font'] = real_font(b)
    # 語言要讀完才知道，所以先照日漫的順序編號，由左到右的圖由呼叫的人重排（之後只看新的 id）
    return blocks, joined, bool(korean or (strip and 2 * sum(b['dir'] == 'h' for b in blocks) > len(blocks)))


def blocks_out(blocks, W, H):
    """塊 → 回應的格式。"""
    out = []
    ids = {int(b['id']) for b in blocks}
    for b in blocks:
        bid = int(b['id'])
        # 字級夾在 1..max(W,H)、相連的對話框只留存在的別塊（Node 端照介面嚴格驗證，這裡先收乾淨，免得一塊的小瑕疵讓整頁失敗）
        nb = []
        for v in (b.get('neighbors') or []):
            v = int(v)
            if v != bid and v in ids and v not in nb:
                nb.append(v)
        out.append({
            'id': bid, 'box': [int(v) for v in b['box']], 'parts': [[int(v) for v in p] for p in b['parts']][:MAX_PARTS],
            'kind': b['kind'], 'bubble': None if b.get('bubble') is None else [int(v) for v in b['bubble']],
            'dir': b['dir'], 'font': max(1, min(int(b['font']), max(W, H))), 'score': round(num(b.get('score'), 0.0, 1.0, 0.0), 4),
            'neighbors': nb[:MAX_NEIGHBORS], 'src': b['src'],
            'conf': round(b['conf'], 4), 'hitLimit': b['hitLimit'], 'skip': b.get('skip'),
        })
    return out


def in_good_bubble(b, W):
    return bool(b['bubble']) and b['score'] >= GOOD_SCORE and b['bubble'][2] - b['bubble'][0] <= GOOD_WIDTH * W


def share(blocks, W, size):
    """好對話框裡的塊佔全部塊的比例，用 size(塊) 加總；沒有塊是 0。"""
    total = sum(size(b) for b in blocks)
    return sum(size(b) for b in blocks if in_good_bubble(b, W)) / total if total else 0.0


def comic_area(blocks, W):
    """讀字前看像不像條漫：好對話框的字框面積佔全部字框。"""
    return share(blocks, W, lambda b: mod('boxes').area(b['box']))


def comic_text(blocks, W):
    """讀字後：好對話框的字數（不含標點）佔全圖讀到的字；讀不出來、失控的塊不算。"""
    return share([b for b in blocks if b['skip'] not in ('empty', 'runaway')], W, lambda b: len(re.findall(r'\w', b['src'])))


def check_gate(gate):
    if gate is not None and (isinstance(gate, bool) or not isinstance(gate, (int, float)) or not 0 <= gate <= 1):
        raise WorkerError('RENDER_FAILED', 'comic-gate')
    return gate


def check_page_gate(req):
    gate = req.get('pageGate')
    if gate is not None and (gate not in tuple(PAGE_GATES) or req.get('comicGate') is not None):
        raise WorkerError('RENDER_FAILED', 'page-gate')
    return gate


def sure_not_comic(blocks, color, W, reader, gate):
    """讀字前：能不能確定讀完字後 image-local.js 的 isComicPage 會說不是漫畫。判斷以那邊為準，這裡只擋一定不是的，寧可少擋。
    讀完字後直排只會變少（韓文改回橫排），塊數只會因為併「第1話」變少，對話框、分數、顏色不變。color 是回應裡四捨五入過的值。"""
    vertical = [b for b in blocks if b['dir'] == 'v']
    bubbles = sum(b['kind'] == 'bubble' for b in vertical)
    free = sum(b['kind'] == 'free' for b in blocks)
    # 併一次少 2 塊，併好的還能再併下一組：一列框外塊最多併到剩 1 塊
    least = len(blocks) - (2 * ((free - 1) // 2) if free else 0)
    not_page = not vertical or (color >= MAX_GRAY_COLOR and bubbles < PAGE_GATES[gate]) or 2 * len(vertical) < least
    if gate == 'single' or not not_page:
        return not_page
    # 韓文切片只有 PaddleOCR-VL 判得出來，而且至少要有一塊好對話框。分數用回應裡的四位小數比
    return reader != 'paddle' or not any(in_good_bubble(dict(b, score=round(b['score'], 4)), W) for b in blocks)


def analyze(models, req):
    t0 = time.perf_counter()
    page_gate = check_page_gate(req)
    gate = check_gate(req.get('comicGate'))
    _fmt, _rgb, _alpha, work, W, H = decode_image(req)
    t1 = time.perf_counter()
    det, strip = find_text(models.detector, work), mod('strips').strip_height(W, H)
    blocks = mod('boxes').build_blocks(work, det)
    over_limit = max(0, len(blocks) - MAX_BLOCKS)
    blocks = blocks[:MAX_BLOCKS]
    area = None if gate is None else comic_area(blocks, W)
    gated = area is not None and area < gate
    t_det = ms_since(t1)
    color = round(manga_render().detector().colorful_frac(work), 4)
    if page_gate is not None:
        gated = sure_not_comic(blocks, color, W, models.reader_name or models.want_reader, page_gate)
    if gated:
        blocks, over_limit = [], 0
    t2 = time.perf_counter()
    blocks, joined, ltr = read_blocks(models, work, blocks, strip, over_limit)
    t_ocr = 0 if gated else ms_since(t2)
    if ltr or joined:
        blocks = mod('boxes').reorder(blocks, W, H, ltr)
    comic = {} if gate is None else {'comic': {'area': round(area, 4), 'text': None if gated else round(comic_text(blocks, W), 4)}}
    if gated:
        comic['gated'] = True
    unseen = {**{k: sum(b['skip'] == k for b in blocks) for k in ('edge', 'unread')}, 'overLimit': over_limit}
    return {
        **{k: n for k, n in unseen.items() if n}, **comic,
        # 沒有塊時不碰讀字器：退 CPU 那組的讀字器可能還沒載入、reader_name 是 None，改回它會用的那個（Node 只收已知的名字）
        'ok': True, 'version': VERSION, 'why': why_of(det), 'reader': models.reader_name or models.want_reader, 'device': models.device,
        'color': color,
        'blocks': blocks_out(blocks, W, H), 'ms': {'detect': t_det, 'ocr': t_ocr, 'total': ms_since(t0)},
    }


def draw_blocks(models, work, blocks, items, lang):
    """在整張圖上擦字、貼字。回 (畫好的圖, 要畫的塊的排版, 各塊的 probe, 畫上去的塊的 id, stats)。"""
    by_id = {b['id']: b for b in blocks}
    erase, draw = mod('erase'), mod('draw')
    import numpy as np
    t1 = time.perf_counter()
    # 這次不畫的塊（skip、不在 items：沒翻成或譯文等於原文；之後再加排不下的）的字框是擦字的硬禁區：
    #   和要畫的塊的字框重疊的地方也不擦（erase.probe 的 keep；不畫的塊原圖一個像素都不動）
    keep_ids = {b['id'] for b in blocks if b.get('skip')} | (set(by_id) - {it['id'] for it in items})

    def probe_of(b):
        others = [p for o in blocks if o['id'] != b['id'] for p in o['parts']]
        keep = [p for o in blocks if o['id'] != b['id'] and o['id'] in keep_ids for p in o['parts']]
        return erase.probe(work, b, others, keep=keep)
    probes = {}
    for it in items:
        b = by_id[it['id']]
        probes[b['id']] = probe_of(b)
    plans, st_plan = draw.plan(work, blocks, items, lang, probes)
    planned = [p for p in plans if isinstance(p, dict) and p.get('id') in probes]
    # 排版在擦字之前，排不下的塊這時才知道：併進硬禁區，字框和它們相交的要畫的塊重算 probe。
    #   只換擦字用的 probe，排法不重算：排版還會看 probe 的 solid、底色、字色、遮罩、missed、joined、inner，用的都是重算前的那份
    #   重算後擦不掉（missed）、或遮罩剩不到原本的 REDO_MIN（字幾乎都在禁區裡）的塊也不畫，不然譯文會疊在沒擦的原文上；
    #   它自己也變成禁區，所以要重複到沒有新的為止
    missed_ids = {it['id'] for it in items} - {p['id'] for p in planned} - keep_ids
    first_px = {}
    while missed_ids:
        keep_ids |= missed_ids
        mparts = [p for i in missed_ids for p in by_id[i]['parts']]
        missed_ids = set()
        for p in planned:
            b = by_id[p['id']]
            if any(q[0] < m[2] and m[0] < q[2] and q[1] < m[3] and m[1] < q[3] for q in b['parts'] for m in mparts):
                was = first_px.setdefault(b['id'], int(probes[b['id']]['mask'].sum()))
                probes[b['id']] = q = probe_of(b)
                if q.get('missed') or int(q['mask'].sum()) < REDO_MIN * was:
                    missed_ids.add(b['id'])
        planned = [p for p in planned if p['id'] not in missed_ids]
        # 和 draw.plan 自己遇到 missed 的塊時同一種算法
        st_plan['planned'] -= len(missed_ids)
        st_plan['unrenderable'] += len(missed_ids)
    t_plan = ms_since(t1)
    t2 = time.perf_counter()
    # 擦字模型只在有非單色底的塊時才載入
    need_model = any(not probes[p['id']].get('solid') for p in planned)
    if need_model and FORCE_OOM and models.device == 'cuda' and not _forced_oom:
        _force_oom()
    inp = models.inpainter() if need_model else None
    erase_probes = [probes[p['id']] for p in planned]
    out, st_erase = erase.erase(work, erase_probes, inp)
    t_erase = ms_since(t2)
    t3 = time.perf_counter()
    out, st_paint, info = draw.paint(out, planned)
    t_paint = ms_since(t3)
    drawn = []
    status = {}
    for row in info or []:
        if isinstance(row, dict) and is_int(row.get('id')):
            status[row['id']] = row.get('status')
    for p in planned:
        s = status.get(p['id'], 'drawn')
        if s in ('drawn', 'ok', None):
            drawn.append(p['id'])
    stats = {}
    # plan 與 paint 回同一組鍵、各自只填自己那一步（另一步的鍵是 0）：逐鍵相加（同 draw.merge_stats）
    for d in (st_plan, st_paint):
        if isinstance(d, dict):
            for k, v in d.items():
                if isinstance(k, str) and is_int(v) and v >= 0:
                    stats[k] = stats.get(k, 0) + v
    if isinstance(st_erase, dict):
        for k in ('filled', 'inpainted', 'fallback'):
            v = st_erase.get(k)
            if is_int(v) and v >= 0:
                stats[k] = v
        ms = st_erase.get('ms') if isinstance(st_erase.get('ms'), dict) else {}
        for k, name in (('fill', 'msFill'), ('lama', 'msLama')):
            if is_int(ms.get(k)) and ms.get(k) >= 0:
                stats[name] = ms[k]
    stats['items'] = len(items)
    stats['drawn'] = len(drawn)
    stats['missed'] = len(items) - len(drawn)
    stats['msPlan'] = t_plan
    stats['msErase'] = t_erase
    stats['msPaint'] = t_paint
    return np.ascontiguousarray(out, dtype=np.uint8), planned, probes, drawn, stats


def target_lang(req):
    return req.get('targetLang') if isinstance(req.get('targetLang'), str) else ''


def render(models, req):
    t0 = time.perf_counter()
    fmt, rgb, alpha, work, W, H = decode_image(req)
    blocks = check_blocks(req.get('blocks'), W, H)
    items = check_items(req.get('items'), {b['id'] for b in blocks})
    out, planned, probes, drawn, stats = draw_blocks(models, work, blocks, items, target_lang(req))
    if alpha is not None:
        # 透明的圖：「這次擦的遮罩聯集 ∪ 譯文（含描邊）alpha > 0」換成畫好的（不透明），其餘 RGB 與 alpha 原樣
        #   （同 manga_render.render 的 touched）。不能用像素差：擦掉的原字補成白底、和合成白底的 work 一樣，
        #   會只剩原字形狀那些像素變不透明（白色剪影），擦除範圍其餘仍透明
        touched = mod('erase').page_mask(work.shape, [probes[p['id']] for p in planned])
        for p in planned:
            x1, y1, x2, y2 = p['win']
            a = p['alpha'] > 0
            if p.get('oalpha') is not None:
                a = a | (p['oalpha'] > 0)
            touched[y1:y2, x1:x2] |= a
        res = rgb.copy()
        res[touched] = out[touched]
        out_a = alpha.copy()
        out_a[touched] = 255
        out = res
    else:
        out_a = None
    mr = manga_render()
    try:
        media, b64 = mr.encode(fmt, out, out_a)
    except mr.RenderError as e:
        raise WorkerError(e.code, e.reason)
    stats['msTotal'] = ms_since(t0)
    return {'ok': True, 'mediaType': media, 'base64': b64, 'width': W, 'height': H, 'stats': stats, 'drawnIds': drawn}


# ---------------------------------------------------------------------------
# 接縫（mangalocal/join.py）
# ---------------------------------------------------------------------------

def decode_sides(req):
    works = []
    for name in SIDES:
        if not isinstance(req.get(name), dict):
            raise WorkerError('RENDER_FAILED', name)
        works.append(decode_image(req[name])[3])
    return mod('join').Seam(*works)


def check_fonts(fonts, seam):
    """兩張單張台詞字級的中位數 → 接起來那張的字級（兩張都有取平均）；沒給回 None。"""
    if fonts is None:
        return None
    sizes = []
    if not isinstance(fonts, dict):
        raise WorkerError('RENDER_FAILED', 'fonts')
    for name, scale in zip(SIDES, (1.0, seam.above.shape[1] / seam.below.shape[1])):
        v = fonts.get(name)
        if v is None:
            continue
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 < v <= MAX_LONG_HEIGHT:
            raise WorkerError('RENDER_FAILED', 'fonts')
        sizes.append(v * scale)
    return sum(sizes) / len(sizes) if sizes else None


def join_analyze(models, req):
    t0 = time.perf_counter()
    seam = decode_sides(req)
    talk_font = check_fonts(req.get('fonts'), seam)
    join, boxes, canvas = mod('join'), mod('boxes'), seam.canvas
    H, W = canvas.shape[:2]
    ms = {'detect': 0, 'ocr': 0}

    def reply(why, blocks=()):
        return {'ok': True, 'version': VERSION, 'joined': why is None, 'why': why, 'reader': models.reader_name or models.want_reader,
                'device': models.device, 'canvas': {'width': W, 'height': H, 'seam': seam.seam},
                'blocks': blocks_out(blocks, W, H), 'ms': {**ms, 'total': ms_since(t0)}}
    rows = join.rows_match(canvas[seam.seam - 1], canvas[seam.seam])
    if rows == 'no':
        return reply('rows')
    if rows == 'flat':       # 縫的上下兩列都整列同色：看不出是不是同一張，但也沒有東西橫過縫
        return reply('no-cross')
    t1 = time.perf_counter()
    blocks = boxes.build_blocks(canvas, find_text(models.detector, canvas))
    # 框外的字沒有單張的字級可以比，分不出擬聲，不接
    cross = join.crossing(canvas, seam.seam, blocks, free=talk_font is not None)[:MAX_BLOCKS]
    rest = [b for b in blocks if not any(b is c for c in cross)]
    if any(not b['bubble'] for b in cross):      # 框外的字才要看單張怎麼分塊
        cross, freed = join.keep_alone(canvas, seam.seam, cross, seam.singles(lambda img: find_text(models.detector, img)))
        rest += [dict(b, id=len(blocks) + k) for k, b in enumerate(freed, 1)]
    ms['detect'] = ms_since(t1)
    if not cross:
        return reply('no-cross')
    t2 = time.perf_counter()
    # 條只有兩個寬那麼高，算不算條漫要看原圖
    tall = any(mod('strips').strip_height(im.shape[1], im.shape[0]) for im in (seam.above, seam.below))
    cross, _joined, ltr = read_blocks(models, canvas, cross, mod('strips').part_height(W) if tall else None, talk_font=talk_font)
    for b in cross:
        if b['skip'] is None and join.touches_outer(b, H):
            b['skip'] = 'edge'
    ms['ocr'] = ms_since(t2)
    if all(b['skip'] for b in cross):
        return reply('outer' if any(b['skip'] == 'edge' for b in cross) else 'skipped')
    rest = [dict(b, src='', conf=0.0, hitLimit=False, skip=OUTSIDE) for b in rest]
    return reply(None, boxes.reorder((cross + rest)[:MAX_BLOCKS], W, H, ltr))


def join_render(models, req):
    t0 = time.perf_counter()
    import numpy as np
    seam = decode_sides(req)
    join, canvas = mod('join'), seam.canvas
    H, W = canvas.shape[:2]
    blocks = check_blocks(req.get('blocks'), W, H, (*SKIPS, OUTSIDE))
    items = check_items(req.get('items'), {b['id'] for b in blocks})
    out, _planned, probes, drawn, stats = draw_blocks(models, canvas, blocks, items, target_lang(req))
    changed = (out != canvas).any(axis=2)
    mask = join.cover(canvas, [b for b in blocks if b['id'] in drawn], [b for b in blocks if b['id'] not in drawn], probes, changed)
    patches, originals = {}, {}
    for name, got in seam.patches(out, mask, changed).items():
        for side, k in ((patches, 1), (originals, 2)):
            side[name] = got and {'box': got[0], 'base64': encode_patch(np.ascontiguousarray(got[k]))}
    stats['msTotal'] = ms_since(t0)
    return {'ok': True, 'patches': patches, 'originals': originals, 'drawnIds': drawn, 'stats': stats, 'device': models.device}


def encode_patch(rgba):
    mr = manga_render()
    try:
        return mr.encode('PNG', rgba[..., :3], rgba[..., 3])[1]
    except mr.RenderError as e:
        raise WorkerError(e.code, e.reason)


# ---------------------------------------------------------------------------
# 主迴圈
# ---------------------------------------------------------------------------

def handle(state, req):
    cmd = req.get('cmd')
    if cmd == 'hello':
        return state.hello()
    if cmd == 'analyze':
        return state.run(analyze, req)
    if cmd == 'render':
        return state.run(render, req)
    if cmd == 'join-analyze':
        return state.run(join_analyze, req)
    if cmd == 'join-render':
        return state.run(join_render, req)
    raise WorkerError('RENDER_FAILED', 'cmd')


def read_line(stream):
    line = stream.readline(MAX_LINE_BYTES + 1)
    if not line:
        return None
    if len(line) > MAX_LINE_BYTES and not line.endswith(b'\n'):
        # 太長：丟掉到換行為止
        while True:
            more = stream.readline(MAX_LINE_BYTES)
            if not more or more.endswith(b'\n'):
                break
        return b''
    return line


def main():
    stdin = sys.stdin.buffer
    protect_stdout()
    os.environ.setdefault('USE_HUB_KERNELS', 'NO')     # transformers 5.x 預設要 kernels 套件（產品 venv 沒裝）
    os.environ['HF_HUB_OFFLINE'] = '1'
    os.environ['TRANSFORMERS_OFFLINE'] = '1'
    os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'
    state = State(parse_args(sys.argv[1:]))
    while True:
        line = read_line(stdin)
        if line is None:
            return
        if not line.strip():
            if line == b'':
                emit({'rid': None, 'ok': False, 'code': 'RENDER_FAILED', 'reason': 'too-long'})
            continue
        rid = None
        try:
            req = json.loads(line.decode('utf-8'))
            if not isinstance(req, dict):
                raise ValueError('not-object')
            rid = req.get('rid')
            if not (is_int(rid) or isinstance(rid, str) and len(rid) <= 64):
                rid = None
            if req.get('cmd') == 'shutdown':
                emit({'rid': rid, 'ok': True})
                return
            res = handle(state, req)
        except WorkerError as e:
            res = {'ok': False, 'code': e.code, 'reason': clean_reason(e.reason)}
        except MemoryError:
            res = {'ok': False, 'code': 'RENDER_FAILED', 'reason': 'memory'}
        except (ValueError, UnicodeDecodeError) as e:
            res = {'ok': False, 'code': 'RENDER_FAILED', 'reason': 'json' if rid is None else 'exc:' + type(e).__name__[:30]}
        except Exception as e:   # 不印例外訊息（可能含內容）；只回類別名
            code = getattr(e, 'code', None)
            if code in ('IMAGE_TOO_LARGE', 'IMAGE_UNSUPPORTED', 'RENDER_UNAVAILABLE', 'RENDER_FAILED'):
                res = {'ok': False, 'code': code, 'reason': clean_reason(getattr(e, 'reason', 'error'))}
            else:
                res = {'ok': False, 'code': 'RENDER_FAILED', 'reason': 'exc:' + type(e).__name__[:30]}
        res['rid'] = rid
        emit(res)


if __name__ == '__main__':
    main()
