# Yakuru 漫畫頁偵測：判斷一張圖是不是黑白漫畫頁；是的話找出要給語言模型讀的台詞／旁白框，並畫一張紅框編號的標號圖。
#
# 協定（獨立執行，每次請求啟動一次；plans/yakuru-manga-two-stage.md「行程協定」）：
#   stdin 一行 JSON {imageBase64, mediaType, width, height}
#   stdout 一行 JSON（只有 ASCII）：
#     成功 {ok:true, version, manga, why, regions:[{id, box:[x1,y1,x2,y2], dir:'v'|'h', kind, font}],
#           marked:{mediaType, base64}|null, ms}
#       manga:false 時 regions 是空的、marked 是 null；why 說明理由（見 route()）。
#       regions 只放要給語言模型看的框（台詞、旁白、判不準的大字）；確定是擬聲的大字不放。
#       id 從 1 連號、照閱讀順序（右頁先、由上而下、由右而左）；同一張圖每次結果相同。
#       kind：'bubble'＝在封閉的白底對話框裡；'free'＝不在封閉框裡（旁白、框線斷開的泡）。font＝字的大小（px）。
#     失敗 {ok:false, code, reason}。code：IMAGE_TOO_LARGE｜IMAGE_UNSUPPORTED｜DETECT_UNAVAILABLE｜DETECT_FAILED。
# 當模組用（之後的畫圖腳本用 importlib 從檔案路徑載入）：detect(rgb) → dict，含每個區塊的泡內遮罩（見 detect()）。
#   匯入時不執行 main、不印任何東西；缺套件時 detect() 丟 ImportError。
# 規則：只用 numpy、cv2、PIL；不連網、不寫檔（只讀系統字型）；stdout／stderr 不印圖與例外訊息
#      （reason 只放固定短標記或例外類別名）。
#
# 偵測做法（原型 two-stage/detect_v2.py，在 28 張真實漫畫頁上調過）：
#   墨水元件（灰階 < 140）裡「四周是白底」的當成字的候選 → 主字級（第 75 百分位）→ 同一塊白底裡相鄰的元件併成一群
#   → 每群量排字方向、欄寬、字數、密度、周圍雜墨水 → 不像一段字的丟掉。每條判斷在判斷什麼狀態寫在各處註解裡；
#   和原型 v1 的差別（A–K）：
#   A. 尺寸門檻跟「單頁」大小成比例（sqrt(單頁寬×高)）；跨頁（寬 ≥ 1.3 倍高）先找中縫切兩頁各自偵測。
#   B. 多字級：從主字級每次放大 1.8 倍再跑一輪，直到超過單頁邊長的 10%；後面幾輪和已收的重疊就不要（小字優先）。
#   C. 大字的分類：封閉對話框裡＝大字台詞；空白處排得整齊（每欄中心線直、字一樣大）＝旁白／標題；否則＝擬聲（sfx）。
#   E. 很短的直書（兩個字以內）：周圍乾淨、字夠實、欄寬不比主字級小時 1.5 字就算一段。
#   F. 「周圍有別的墨水」只算對話框內部；框線、尾巴貼著字不算。
#   H. 直書／橫書：兩種假設各算「每條欄（行）有幾個字長」，長的那個是排字方向（日漫偏直書）。
#   I. 一半以上的成員是空心圈 → 不是字。
#   J. 補洞前先補一圈 0 再灌水（範圍角落落在白底裡時整個範圍被塗滿的 bug）。
#   K. 同一個泡裡小字輪抓半段、大字輪抓整段 → 換成大字輪的框。
#   L.（detect-v2）細泡框線被灰階門檻切下的短碎片不當成字（見 wall_pieces()）。
#   M.（detect-v3）斜的、彎的框線碎片也算（粗細改用和方向無關的量）；碎片不算周圍的雜墨水；加退路：把碎片當成字
#      再找一次（detect-v2 之前的做法），兩邊的結果照 detect_page() 的第 0–6 條取捨：新做法漏掉、只找到半段、判成擬聲、
#      泡形把框拉進隔壁的字、多收了泡外雜線或隔壁瓣的、大字輪拼出的框而舊做法小字輪就找得到的，用退路的；只靠碎片
#      不算雜墨水才過關的橫書群要退路佐證。

import base64
import io
import json
import os
import sys
import time

try:
    import numpy as np
    import cv2
    from PIL import Image, ImageDraw, ImageFont
    _IMPORT_OK = True
except Exception:  # 直譯器裡缺套件：main() 回 DETECT_UNAVAILABLE；匯入這個模組本身不出錯、不印東西
    _IMPORT_OK = False

DETECT_VERSION = 'detect-v3'

MAX_INPUT_BYTES = 24 * 1024 * 1024
MAX_PIXELS = 12000000
MAX_SIDE = 4096
SUPPORTED_FORMATS = {'PNG', 'JPEG', 'GIF', 'WEBP'}   # 同 image_render.py（伺服器收的格式；動圖另外擋）
MAX_REGIONS = 200       # 同 image.js 的 MAX_BLOCKS；超過的（極少見）照閱讀順序截掉
MARK_MAX_BYTES = 3 * 1024 * 1024   # 標號圖 JPEG 的上限（送語言模型的圖片有大小上限）
MARK_PAD = 3            # 紅框和字區之間留 3px（線再往外畫一個線寬）
MARK_RED = (230, 0, 0)

INK_T = 140             # 灰階 < 140＝墨水
WHITE_T = 200           # 灰階 > 200＝白底
STEP = 1.8              # 字級每輪放大倍數（和欄寬視窗 0.55–1.6 銜接：0.55×1.8≈1）
COLOR_CHROMA = 15       # Lab 色度大於此值＝有顏色的像素
COLOR_FRAC = 0.02       # 有顏色的像素佔 2% 以上＝彩色圖
MIN_SIDE = 400          # 短邊不到 400px＝不是漫畫頁（見 route()）
MAX_TEXT_INK = 0.15     # 字區裡的墨水佔全部墨水的上限
MAX_BLOCK_CHARS = 120   # 一段字的字數上限
MIN_PORTRAIT = 1.2      # 單頁：高至少是寬的 1.2 倍
WALL_SIDE = 6           # 框線碎片兩側的白底至少各有 6 個字的面積（見 wall_pieces）
WALL_LEN = 2.0          # 斜的、彎的框線碎片最長 2 個字：主字級那一輪會被當成字的元件最長 1.9 字；更長的斜線、彎線
                        #   （頭髮、衣服線條、整段框線）不判，維持舊做法（見 wall_pieces）
WALL_CROSS = 0.25       # 兩側白底接觸點的重心沿碎片走向錯開超過長度的 1/4＝橫跨框線的筆畫（約錯開 1/2）、不是沿著框線
                        #   的碎片（約 0）；取兩者中間（見 wall_pieces）
FALLBACK_MORE = 1.5     # 退路的框比新做法多出一半以上的字（墨水面積）＝新做法只找到半段（見 detect_page）
LOST_CHARS = 2          # 第 5 條換成退路的緊框會讓幾個字沒有框（退路別塊也沒框到）就不換：字大小的成員至少 2 個、墨水
                        #   合計至少 2 個字（以退路那一塊每字平均墨水算）＝自己就夠成一群字（group_pass 每群至少 2 個字大小
                        #   的成員）。多尺寸掃描（多套縮放、第 5 條動的 65 處）：該換的換掉後沒有框的成員最多 3 個、墨水合計最多
                        #   1.90 字（離門檻 2 個字很近，沒有多少餘裕）；不該換的（退路漏掉同一句的一整欄、被例外擋下）至少 5
                        #   個成員、墨水合計至少 5.61 字

FONT_DIR = os.path.join(os.environ.get('WINDIR') or r'C:\Windows', 'Fonts')


class DetectError(Exception):
    def __init__(self, code, reason):
        super().__init__(reason)
        self.code = code
        self.reason = reason


# ---------------------------------------------------------------------------
# 小工具
# ---------------------------------------------------------------------------

def runs_of(flags, min_gap=0):
    idx = np.flatnonzero(np.diff(np.concatenate([[0], flags.astype(np.int8), [0]])))
    out = [[int(idx[k]), int(idx[k + 1])] for k in range(0, len(idx), 2)]
    if min_gap > 0 and out:
        merged = [out[0]]
        for a, b in out[1:]:
            if a - merged[-1][1] < min_gap:
                merged[-1][1] = b
            else:
                merged.append([a, b])
        out = merged
    return out


def find_gutter(ink):
    # 跨頁的中縫：中間 ±10% 寬裡，墨水比例最低的一欄（平滑 9px）；那欄幾乎空白（< 1.5%）才切
    H, W = ink.shape
    col = ink.mean(axis=0)
    col = np.convolve(col, np.ones(9) / 9, mode='same')
    a, b = int(0.4 * W), int(0.6 * W)
    k = a + int(np.argmin(col[a:b]))
    return k if col[k] < 0.015 else None


def colorful_frac(rgb):
    # 有顏色的像素比例（縮成 1/4 算）：黑白漫畫的網點、灰階＝0；彩色封面 4–12%；帶一點色的標題頁 0.2%
    small = cv2.resize(rgb, (max(1, rgb.shape[1] // 4), max(1, rgb.shape[0] // 4)), interpolation=cv2.INTER_AREA)
    lab = cv2.cvtColor(small, cv2.COLOR_RGB2LAB).astype(np.float32)
    return float((np.hypot(lab[:, :, 1] - 128, lab[:, :, 2] - 128) > COLOR_CHROMA).mean())


def to_rgb_array(img):
    # detect() 的輸入：H×W×3 uint8 RGB 陣列、H×W 灰階陣列，或 PIL 圖（任何模式；透明的部分當成白底）
    #   帶透明資訊的圖不分模式都先合成到白底：有 alpha 的模式、調色盤透明，以及 RGB／灰階 PNG 的 tRNS（指定某個顏色
    #   是透明）——tRNS 的圖直接轉 RGB 會把本來看不到的那個顏色露出來（例如洋紅底），污染彩色判斷與字的偵測。
    #   之後的畫圖腳本也經這個函式開圖，兩邊看到的像素一致。
    if isinstance(img, Image.Image):
        if img.mode in ('RGBA', 'LA', 'PA') or 'transparency' in img.info:
            im = img.convert('RGBA')
            bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
            bg.alpha_composite(im)
            img = bg
        return np.ascontiguousarray(np.array(img.convert('RGB')))
    a = np.asarray(img)
    if a.dtype != np.uint8:
        raise ValueError('dtype')
    if a.ndim == 2:
        return np.ascontiguousarray(np.dstack([a, a, a]))
    if a.ndim == 3 and a.shape[2] == 3:
        return np.ascontiguousarray(a)
    if a.ndim == 3 and a.shape[2] == 4:
        al = a[:, :, 3:4].astype(np.float32) / 255.0
        return np.ascontiguousarray((a[:, :, :3] * al + 255 * (1 - al)).round().astype(np.uint8))
    raise ValueError('shape')


# ---------------------------------------------------------------------------
# 偵測（單頁）
# ---------------------------------------------------------------------------

def detect_page(rgb, gray):
    H, W = gray.shape
    ink = (gray < INK_T).astype(np.uint8)
    white = gray > WHITE_T
    side = float(np.sqrt(W * H))
    n, lab, st, cen = cv2.connectedComponentsWithStats(ink, connectivity=8)
    # 每個墨水元件：大小、四周白底比例
    lo_all, hi_all = 2, 0.2 * side
    comps = []
    for i in range(1, n):
        x, y, w, h, a = (int(v) for v in st[i])
        m = max(w, h)
        if m < lo_all or m > hi_all or a < 3:
            continue
        pad = max(2, int(m * 0.5))
        x1, y1, x2, y2 = max(0, x - pad), max(0, y - pad), min(W, x + w + pad), min(H, y + h + pad)
        win = white[y1:y2, x1:x2]
        own = lab[y1:y2, x1:x2] == i
        bg = ~own
        wr = float(win[bg].mean()) if bg.any() else 0.0
        comps.append((i, x, y, w, h, a, m, wr))
    # 主字級：四周白底、大小在單頁邊長 0.6%–4.5% 的元件，取第 75 百分位
    lo, hi = max(6.0, 0.006 * side), 0.045 * side
    sizes = [c[6] for c in comps if lo <= c[6] <= hi and c[7] >= 0.6]
    char = float(np.percentile(sizes, 75)) if sizes else 0.02 * side
    char = max(8.0, char)
    wall = wall_pieces(lab, white, comps, char, W, H)

    scales = [char]
    while scales[-1] * STEP <= 0.1 * side:
        scales.append(scales[-1] * STEP)

    def run(fallback, fb=()):
        accepted = []
        for k, c in enumerate(scales):
            bl = group_pass(gray, ink, white, lab, comps, c, k, W, H, char, wall, fallback)
            for b in bl:
                if b['_wdep'] and b['dir'] == 'h' and not any(o['kind'] != 'sfx' for o, _, _, _ in clashes_of(b, fb)):
                    continue       # M：只因為碎片不算雜墨水才過關的橫書群、退路又不認這段（見下面退路的第 0 條）
                clashes = clashes_of(b, accepted)
                if clashes:
                    # K：大字輪的框把唯一撞到的那塊整個包住（九成以上）、而且大 1.3 倍以上 → 換成大字輪的框；否則小字優先
                    o, inter, ba, aa = clashes[0]
                    if len(clashes) == 1 and inter >= 0.9 * ba and aa >= 1.3 * ba:
                        accepted.remove(o)
                    else:
                        continue
                if k > 0:
                    classify_big(b)
                accepted.append(b)
        return accepted

    # M（detect-v3）退路：把框線碎片當成字（detect-v2 之前的做法）再找一次，只看含碎片的那幾塊白底。安全方向：
    #   牆的判斷錯了（把真筆畫當成牆、或拿掉碎片後泡內雜墨水的比例、白底塊的形狀變了）時寧可退回舊做法，不讓原本
    #   找得到的台詞被丟掉，也不新增舊做法沒有、會擦到人物或隔壁字的框。新做法（fallback＝False）的每一塊和退路的
    #   每一塊怎麼取捨，照下面的順序判（前一條成立就不看後面的）：
    #   0. 新做法的某一群只因為碎片不算雜墨水才過關（_wdep：碎片算回雜墨水就會被丟）、排成橫書，而退路在那裡一塊
    #      台詞都沒有 → 不收（在 run() 裡判，先跑退路就是為了這條）。例：泡的框線斷開、泡內白底連到旁邊人物臉上的
    #      白底，直書的「足は!?」和臉的線條被併成一群（橫向攤開所以判成橫書），碎片不算雜墨水剛好過關，框蓋到臉。
    #      只管橫書：日漫台詞是直書，直書的仍照收——多尺寸掃描裡只靠碎片才過關、退路又找不到的真台詞（「よろしく」
    #      「つまりここから…」「ハア…」等，detect-v3 才找得到的）全是直書，要退路佐證就會丟掉。
    #      已知不處理（往危險方向）：直書的、只靠碎片才過關的雜線群（瓶子、眼睛）照收，和 detect-v3 相同。
    #      已知不處理（往安全方向）：橫書的真台詞框線斷開、只靠碎片才過關、舊做法也找不到時不收，和 detect-v2 相同。
    #   1. 退路的框和新做法每一塊都不重疊 → 照收（新做法漏掉的）。
    #   2. 重疊的那幾塊（成員）全都在退路這一塊裡、而且退路這一塊的字（碎片不算）多出一半以上 → 新做法只找到半段
    #      （例：拿掉碎片後整段因雜墨水被丟、只剩大字輪抓到的前三個字），換成退路的框。
    #   3. 重疊的全是擬聲（不送去翻）、字級都比退路這一塊大 → 新做法主字級那一輪把這段丟了、大字輪撿到後判成擬聲；
    #      照每一輪「小字優先」換成退路的框（舊做法就是這個結果）。
    #   4. 只重疊一塊、成員和退路這一塊相同（退路只多了碎片、字一樣多），新做法是封閉泡、退路不是，而且新做法的框
    #      被泡內遮罩往外補時框進了別一群字的一半以上（_grew，見 group_pass）、退路的框沒有 → 這個「泡」是碎片沒把
    #      白底連起來才有的（例：衣服的細摺線被當成牆，旁白所在的衣服白底變成「泡」，框往上長進隔壁沒收的「翠様」，
    #      擦字把「様」擦掉），照舊做法當成不在封閉框裡。只換「框進別一群字」的：新做法照泡形補進句尾的「…!!」、
    #      擦字照泡形（detect-v2 修好的）不換。
    #   5. 只重疊一塊、同一個字級、退路這一塊不是擬聲、成員全都在新做法那一塊裡而且比較少 → 新做法多收的是舊做法
    #      不認的元件（泡外的雜線、隔壁瓣的半句、隔壁泡的整段），用退路比較緊的框。
    #      例外：換了會讓 LOST_CHARS 個以上字大小的成員沒有框（退路的別一塊也沒框到它們）時不換、用新做法的框——
    #      那是退路自己漏掉的同一句的一整欄（例：橢圓泡裡三欄直書，退路只找到左邊兩欄，換了最右邊「その女性は」那欄
    #      就留在圖上沒翻）。多收的是隔壁泡的整段時，退路另有一塊框到那一段（換完照第 1 條收），照換。
    #      已知不處理（往安全方向）：多收的是隔壁瓣的一個字、退路又沒找到那一瓣時，那個字不翻（和舊做法相同）。
    #   6. 只重疊一塊、那塊的字級比退路這一塊大、退路這一塊不是擬聲，而且那塊的成員全都被退路比它小一級以上的
    #      （非擬聲）框收了、那幾塊除了它不撞別塊 → 換成退路的框（其餘幾塊換完照第 1 條收）。舊做法主字級那一輪就
    #      找得到這段（例：一欄一框），照「小字優先」不會收大字輪那塊；新做法拿掉碎片後主字級那一輪把它丟了，大字輪
    #      只撿到幾個大一點的筆畫拼成一框（例：「いや…」「無理だろ」兩欄被併成一框、框底只到「理」，「だろ」留在圖上
    #      沒翻）。換完就是舊做法在這裡的結果。
    #   其他重疊（同一段字，退路只多了碎片）→ 用新做法的。
    #   換掉新做法的框之後，前面因為和它重疊而沒收的退路框可能已經不重疊了（例：新做法把相鄰兩個泡的字併成一塊，
    #   第 5 條換成右泡的緊框後，左泡的退路框就該照第 1 條收）——重看到沒有變動為止。
    fb = run(True) if wall else []
    accepted = run(False, fb)
    pending = list(fb)
    changed = True
    while changed:
        changed = False
        for b in list(pending):
            if merge_fallback(b, accepted, fb):
                pending.remove(b)
                changed = True
    for b in accepted:
        del b['_ids'], b['_ink'], b['_wdep'], b['_grew'], b['_big']
    return {'width': W, 'height': H, 'charPx': round(char, 1), 'blocks': reading_order(accepted)}


def merge_fallback(b, accepted, fb):
    # 退路的一塊 b 和目前收下的 accepted 怎麼取捨（第 1–6 條見 detect_page 的 M）；收了 b 回 True（accepted 就地改）。
    #   退路自己的各塊互不重疊（run() 裡已經取捨過），所以被換掉的只會是新做法的框，重看幾次一定停。
    #   fb＝退路的全部框（第 5、6 條看新做法那一塊的成員有沒有被退路的別一塊框到）。
    # 已知不處理：
    #   - （往危險方向）新做法大字輪收了一群舊做法沒收、成員不是字的大塊墨水：fuz1-p1 縮成 469×720（cv2 area、PIL
    #     bilinear）時，人物身上的深色衣褲被當成 34px 的大字、判成旁白，框蓋住兩個人物，擦字會擦掉人物（cv2 area 那個
    #     還照 K 換掉了舊做法也有、同樣落在人物身上的一個小框）。舊做法沒收，只是因為退路那群多了一段碎片、框長大撞到旁邊的台詞框，被
    #     「小字優先」擋下；新做法找得到、也該收的真台詞（bw1 縮成 1040×515 的放大字「ばく〜か」、sjp-C 縮成 548×796
    #     的「我來介紹一下」整句）在退路裡也是同一種情況，只看框和成員分不出來——試過「退路的同一群被小字優先擋下就
    #     不收」，這兩句就漏翻或被切，所以不改。同一頁縮成 469×720 用 PIL bicubic 時，舊做法自己也框出同一塊。
    #   - 第 0 條在新做法把一段直書橫切成上下兩框時，只靠碎片才過關、退路又沒佐證的那半（排成橫的）不收，那段只剩
    #     另一半（例：一句直書只剩上半有框；detect-v3 本來就切成兩半，舊做法那一頁不走漫畫路線）。
    #   - 第 5 條的例外（往危險方向）：多收的是隔壁瓣或隔壁泡的兩個字以上、退路又沒找到那一段時，照新做法框成一塊
    #     （和 detect-v3 相同；多尺寸掃描裡遇到過：雙瓣泡的左右兩瓣被併成一框、退路沒找到另一瓣時；整句都有翻、
    #     畫面乾淨，列為已知不處理）。
    cl = [o for o, _, _, _ in clashes_of(b, accepted)]
    swap = False
    if not cl:
        swap = True                                                       # 1
    elif all(o['_ids'] <= b['_ids'] for o in cl) and b['_ink'] >= FALLBACK_MORE * sum(o['_ink'] for o in cl):
        swap = True                                                       # 2
    elif b['kind'] != 'sfx' and all(o['kind'] == 'sfx' and o['scale'] > b['scale'] for o in cl):
        swap = True                                                       # 3
    elif len(cl) == 1:
        o = cl[0]
        if (o['_ids'] <= b['_ids'] and o['_ink'] == b['_ink'] and o['kind'] == 'bubble' and b['kind'] == 'free'
                and o['_grew'] and not b['_grew']):
            swap = True                                                   # 4
        elif b['_ids'] < o['_ids'] and b['scale'] == o['scale'] and b['kind'] != 'sfx':
            # 例外：換了會丟掉的字大小成員（退路的別一塊也沒框到）夠成一欄字——LOST_CHARS 個以上、墨水合計也有
            #   LOST_CHARS 個字（以退路這一塊每個字的平均墨水算；擋掉泡裡兩粒雜點這種「個數夠、墨水不夠」的）
            lost = [i for i in o['_big'] if i not in b['_ids'] and not any(f is not b and i in f['_ids'] for f in fb)]
            per = sum(b['_big'].values()) / float(max(1, len(b['_big'])))
            if len(lost) < LOST_CHARS or sum(o['_big'][i] for i in lost) < LOST_CHARS * per:
                swap = True                                               # 5
        if not swap and o['scale'] > b['scale'] and b['kind'] != 'sfx':
            # 退路比它小一級以上、收了它的成員的那幾塊（換完要能照第 1 條收：除了它（和自己）不撞別塊）
            cover = [f for f in fb if f['scale'] < o['scale'] and f['kind'] != 'sfx' and f['_ids'] & o['_ids']]
            got = set()
            for f in cover:
                got |= f['_ids']
            if o['_ids'] <= got and all(c is o or c is f for f in cover for c, _, _, _ in clashes_of(f, accepted)):
                swap = True                                               # 6
    if swap:
        for o in cl:
            accepted.remove(o)
        accepted.append(b)
    return swap


def clashes_of(b, accepted):
    # b 的框和 accepted 裡哪幾塊重疊（交集超過兩塊中較小那塊的四分之一）：[(那塊, 交集面積, 那塊面積, b 的面積)]
    A = b['box']
    aa = max(1, (A[2] - A[0]) * (A[3] - A[1]))
    out = []
    for o in accepted:
        B = o['box']
        iw = min(A[2], B[2]) - max(A[0], B[0])
        ih = min(A[3], B[3]) - max(A[1], B[1])
        if iw > 0 and ih > 0:
            ba = max(1, (B[2] - B[0]) * (B[3] - B[1]))
            if iw * ih > 0.25 * min(aa, ba):
                out.append((o, iw * ih, ba, aa))
    return out


def reading_order(blocks):
    # 閱讀順序：由上而下分帶（和最上面那塊的上半重疊的算同一帶），帶內由右而左。排序鍵含完整座標，同一張圖順序固定
    rest = sorted(blocks, key=lambda b: (b['box'][1], -b['box'][2], b['box'][0], b['box'][3]))
    ordered = []
    while rest:
        top = rest[0]
        lim = top['box'][1] + 0.5 * (top['box'][3] - top['box'][1])
        band = [b for b in rest if b['box'][1] < lim]
        band.sort(key=lambda b: (-b['box'][2], b['box'][1], b['box'][0], b['box'][3]))
        ordered.extend(band)
        rest = [b for b in rest if b['box'][1] >= lim]
    return ordered


def classify_big(b):
    # 比主字級大 1.8 倍以上的字：封閉對話框裡＝大字台詞；空白處排得整齊＝旁白／標題；否則＝擬聲
    b['big'] = True
    if b['kind'] == 'bubble':
        return
    if b['regular'] <= 0.12 and b['sizecv'] <= 0.35:
        return
    b['kind'] = 'sfx'


def wall_pieces(lab, white, comps, char, W, H):
    # L：細泡框線被切下的碎片。框線是反鋸齒的淡灰細線，灰階 < 140 的部分會斷成一段一段（擷取尺寸差 1px、取樣位置
    #    一變就斷在不同地方）；斷下來的短碎片看起來像小筆畫，被當成字的話：白底圖裡字算可通過 → 泡牆被打穿、泡內白底
    #    連到泡外（泡變成 free），碎片又被併進泡裡那段字 → 整段因周圍雜墨水被丟掉。
    #    判法：細的元件四周一圈同時碰到兩塊以上的大白底（各 ≥ WALL_SIDE 個字的面積）＝它就是隔開兩塊白底的牆。
    #    真筆畫（ー、一、…、！、濁點）只碰到泡內那一塊大白底；字裡的小白洞遠不到這個面積。
    #    「細」：外接框短邊 ≤ max(2, 0.2 字)（detect-v2，直的、橫的碎片）；或（detect-v3，斜的、彎的碎片——外接框不細）
    #    最長 WALL_LEN 個字、筆畫粗細（距離轉換最大值 ×2−1，和方向無關）≤ 同一個門檻，而且兩側白底的接觸點沿碎片走向
    #    錯開不到長度的 WALL_CROSS：框線碎片一側貼泡內、一側貼泡外，兩邊的接觸點都沿著整段，重心落在同一處；
    #    橫跨框線的擬聲筆畫是一端在泡內、一端在泡外，兩邊重心錯開約半個長度。
    # 安全方向：寧可少標牆、退回 detect-v2 之前的做法，也不讓原本找得到的台詞被丟掉——有疑義就不標；標錯了還有
    #    detect_page() 的退路（把碎片當成字再找一次）。
    # 已知不處理：泡內白底不到 WALL_SIDE 個字面積的小泡（兩個字的小泡）框線斷開時，碎片不算牆、照舊當成字，
    #    框會拉寬到框線、變成 free（和 detect-v2 之前相同；測試「已知限制：兩個字的小泡」定住這個行為）。
    #    門檻放低會讓字裡、字與字之間的白縫也被當成大白底，真筆畫開始被標成牆，所以不放低。
    _, wlab, wst, _ = cv2.connectedComponentsWithStats(white.astype(np.uint8), connectivity=4)
    thin = max(2.0, 0.2 * char)
    out = set()
    for (i, x, y, w, h, a, m, wr) in comps:
        slanted = min(w, h) > thin
        if slanted:
            # 面積超過 (寬＋高)×門檻 就不可能是這麼細的線（省下大部分元件的距離轉換）
            if m > WALL_LEN * char or a > (w + h) * thin:
                continue
            sub = np.zeros((h + 2, w + 2), np.uint8)
            sub[1:-1, 1:-1] = lab[y:y + h, x:x + w] == i
            # 距離轉換最大值 d：寬 1–2px 的線 d≈1、3–4px 的 d≈2 → 2d−1 是最粗處的寬度（偶數寬少算 1px）
            if 2.0 * float(cv2.distanceTransform(sub, cv2.DIST_L2, 5).max()) - 1.0 > thin:
                continue
        x1, y1, x2, y2 = max(0, x - 1), max(0, y - 1), min(W, x + w + 1), min(H, y + h + 1)
        own = lab[y1:y2, x1:x2] == i
        ring = (cv2.dilate(own.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0) & ~own
        rl = wlab[y1:y2, x1:x2]
        regs, cnt = np.unique(rl[ring], return_counts=True)
        sel = (regs > 0) & (wst[regs, 4] >= WALL_SIDE * char * char)
        if int(sel.sum()) < 2:
            continue
        if not slanted:
            out.add(i)
            continue
        ra, rb = regs[sel][np.argsort(-cnt[sel])[:2]]
        oy, ox = np.nonzero(own)
        pts = np.stack([ox, oy], 1).astype(np.float64)
        cov = np.cov(pts.T) if len(pts) >= 2 else np.eye(2)
        u = np.linalg.eigh(cov)[1][:, -1]
        proj = pts @ u
        span = float(proj.max() - proj.min()) + 1.0
        ay, ax = np.nonzero(ring & (rl == ra))
        by, bx = np.nonzero(ring & (rl == rb))
        d = abs(float(np.mean(ax) - np.mean(bx)) * u[0] + float(np.mean(ay) - np.mean(by)) * u[1])
        if d > WALL_CROSS * span:
            continue
        out.add(i)
    return out


def group_pass(gray, ink, white, lab, comps, char, k, W, H, base, wall, fallback=False):
    # fallback＝False：框線碎片（wall）不當成字、也不算雜墨水。
    # fallback＝True（M 的退路，見 detect_page）：照 detect-v2 之前，碎片和別的元件一樣可以當成字，周圍的墨水照算；
    #   只處理含碎片的白底塊裡的字（其他白底塊和 fallback＝False 時相同、或 fallback＝False 時更寬鬆，不用重做）。
    keep = {}
    for (i, x, y, w, h, a, m, wr) in comps:
        if m > char * 1.9:
            continue           # 這一級裝不下的大字（下一級再看）
        if i in wall and not fallback:
            continue           # L：框線斷下來的碎片（見 wall_pieces）
        if k > 0 and m < char * 0.45:
            continue           # 小字（前一級已看過）
        if wr < 0.55:
            continue           # 不在白底上（頭髮、網點、畫面）
        if m < char * 0.12 and a < 4:
            continue
        if max(w, h) > char * 1.3 and min(w, h) < char * 0.12:
            continue           # 細長線條（框線、頭髮）
        keep[i] = (x, y, w, h, a, m)
    if not keep:
        return []
    if fallback and not any(i in wall for i in keep):
        return []              # 這一級沒有碎片當得成字：和 fallback＝False 時相同
    # 大字輪：比這一級小、在白底上的元件（大字旁的注音、小字）算「字」，不算周圍的雜墨水
    nlab = int(lab.max()) + 1
    smallok = np.zeros(nlab, bool)
    wallok = np.zeros(nlab, bool)   # M：框線碎片不算雜墨水（它是框的一部分；退路照舊算）
    if not fallback and wall:
        wallok[list(wall)] = True
    if k > 0:
        for (i, x, y, w, h, a, m, wr) in comps:
            if m < char * 0.45 and wr >= 0.55:
                smallok[i] = True

    tm = np.zeros((H, W), np.uint8)
    for i in keep:
        x, y, w, h, a, m = keep[i]
        tm[y:y + h, x:x + w] |= (lab[y:y + h, x:x + w] == i).astype(np.uint8)
    member_mask = tm.astype(bool)
    tmd = cv2.dilate(tm, np.ones((3, 3), np.uint8)) > 0
    wm = (white | member_mask | tmd).astype(np.uint8)
    rn, rlab, rst, _ = cv2.connectedComponentsWithStats(wm, connectivity=4)

    comp_region = {}
    for i, (x, y, w, h, a, m) in keep.items():
        x1, y1, x2, y2 = max(0, x - 2), max(0, y - 2), min(W, x + w + 2), min(H, y + h + 2)
        r = rlab[y1:y2, x1:x2]
        vals = r[r > 0]
        if len(vals) == 0:
            continue
        comp_region[i] = int(np.bincount(vals).argmax())
    if fallback:
        hit = set()
        for i in keep:
            if i in wall:
                x, y, w, h, a, m = keep[i]
                r = rlab[y:y + h, x:x + w][lab[y:y + h, x:x + w] == i]
                hit.update(int(v) for v in np.unique(r) if v > 0)
        comp_region = {i: g for i, g in comp_region.items() if g in hit}

    ids = list(comp_region.keys())
    parent = {i: i for i in ids}

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    gap = char * 0.7
    boxes = {i: keep[i][:4] for i in ids}
    by_region = {}
    for i in ids:
        by_region.setdefault(comp_region[i], []).append(i)
    for reg, members in by_region.items():
        arr = np.array([boxes[i] for i in members], np.int64)
        x1s, y1s, x2s, y2s = arr[:, 0], arr[:, 1], arr[:, 0] + arr[:, 2], arr[:, 1] + arr[:, 3]
        for ai in range(len(members)):
            dx = np.maximum(0, np.maximum(x1s[ai], x1s) - np.minimum(x2s[ai], x2s))
            dy = np.maximum(0, np.maximum(y1s[ai], y1s) - np.minimum(y2s[ai], y2s))
            for bi in np.flatnonzero((dx < gap) & (dy < gap)):
                if bi <= ai:
                    continue
                ra, rb = find(members[ai]), find(members[bi])
                if ra != rb:
                    parent[ra] = rb
    groups = {}
    for i in ids:
        groups.setdefault(find(i), []).append(i)

    fcache = {}

    def feats(members):
        key = tuple(sorted(members))
        if key in fcache:
            return fcache[key]
        xs1 = min(boxes[i][0] for i in members)
        ys1 = min(boxes[i][1] for i in members)
        xs2 = max(boxes[i][0] + boxes[i][2] for i in members)
        ys2 = max(boxes[i][1] + boxes[i][3] for i in members)
        bw, bh = xs2 - xs1, ys2 - ys1
        gm = np.zeros((bh, bw), bool)
        for i in members:
            x, y, w, h = boxes[i]
            gm[y - ys1:y - ys1 + h, x - xs1:x - xs1 + w] |= lab[y:y + h, x:x + w] == i
        colruns = runs_of(gm.any(axis=0), min_gap=int(char * 0.15))
        rowruns = runs_of(gm.any(axis=1), min_gap=int(char * 0.15))
        cw = [b - a for a, b in colruns]
        rh = [b - a for a, b in rowruns]
        # H. 直書還是橫書：兩種假設各算「每條欄（行）有幾個字長」，字排成的線是細長的——比較長的那個就是排字方向。
        #    日漫預設直書：直書分數只要有橫書的 0.75 倍就算直書。
        wide_cols = runs_of(gm.any(axis=0), min_gap=int(char * 0.25))
        wide_rows = runs_of(gm.any(axis=1), min_gap=int(char * 0.25))

        def run_len(rs, vert):
            out = []
            for a, b in rs:
                sl = gm[:, a:b].any(axis=1) if vert else gm[a:b, :].any(axis=0)
                nz = np.flatnonzero(sl)
                if len(nz):
                    out.append((nz[-1] - nz[0] + 1) / max(1.0, b - a))
            return float(np.median(out)) if out else 0.0
        sv, sh = run_len(wide_cols, True), run_len(wide_rows, False)
        vertical = sv >= 0.75 * sh
        runs, ws = (colruns, cw) if vertical else (rowruns, rh)
        main = [q for q, cc in enumerate(ws) if cc >= 0.6 * max(ws)]
        cpx = float(np.median([ws[q] for q in main]))
        lens = []
        # 排得整不整齊：每條主欄切成一字一格，算每格墨水的橫向（直書）中心；中心偏移的標準差 ÷ 字寬
        devs = []
        csz = []
        for q in main:
            a, b = runs[q]
            sub = gm[:, a:b] if vertical else gm[a:b, :].T
            sl = sub.any(axis=1)
            nz = np.flatnonzero(sl)
            lens.append(int(nz[-1] - nz[0] + 1) if len(nz) else 0)
            step = max(2, int(round(cpx)))
            cs = []
            for t0 in range(int(nz[0]) if len(nz) else 0, int(nz[-1]) + 1 if len(nz) else 0, step):
                cell = sub[t0:t0 + step]
                xs = np.flatnonzero(cell.any(axis=0))
                if len(xs) >= 2:
                    cs.append((xs[0] + xs[-1]) / 2.0)
                    csz.append(xs[-1] - xs[0] + 1)
            if len(cs) >= 2:
                devs.append(float(np.std(cs)) / max(1.0, cpx))
        regular = float(max(devs)) if devs else 1.0
        sizecv = float(np.std(csz) / max(1.0, np.mean(csz))) if len(csz) >= 2 else 1.0
        f = {'box': [int(xs1), int(ys1), int(xs2), int(ys2)], 'vertical': vertical, 'cpx': cpx,
             'lines': len(main), 'ruby': len(ws) - len(main), 'density': float(gm.mean()),
             'chars': sum(lens) / max(1.0, cpx), 'regular': regular, 'sizecv': sizecv}
        fcache[key] = f
        return f

    glist = list(groups.values())
    pre = []
    for g in glist:
        fg = feats(g)
        if fg['cpx'] > 1.6 * char and max(keep[i][5] for i in g) >= char * 0.5:
            continue           # 欄寬比這一級的字大很多：下一級再看
        pre.append(g)
    glist = pre
    merged = True
    while merged:
        merged = False
        for a in range(len(glist)):
            for b in range(a + 1, len(glist)):
                if comp_region[glist[a][0]] != comp_region[glist[b][0]]:
                    continue
                fa, fb = feats(glist[a]), feats(glist[b])
                A, B = fa['box'], fb['box']
                c = max(fa['cpx'], fb['cpx'])
                reg = comp_region[glist[a][0]]
                in_bubble = rst[reg][4] < 0.06 * W * H
                if fa['vertical'] or fb['vertical']:
                    # 直書的相鄰兩欄：上下重疊三成以上、欄距不到 1.5 字（泡裡放寬到 3 字、頂端對齊）；中間隔著別的墨水不併
                    ov = min(A[3], B[3]) - max(A[1], B[1])
                    gapx = max(A[0], B[0]) - min(A[2], B[2])
                    ok = ov >= 0.3 * min(A[3] - A[1], B[3] - B[1]) and (
                        gapx < 1.5 * c or (in_bubble and gapx < 3.0 * c and abs(A[1] - B[1]) <= c))
                    if ok and gapx > 2:
                        gx1, gx2 = min(A[2], B[2]), max(A[0], B[0])
                        gy1, gy2 = max(A[1], B[1]), min(A[3], B[3])
                        sep = ink[gy1:gy2, gx1:gx2].astype(bool) & ~member_mask[gy1:gy2, gx1:gx2]
                        if sep.size and float(sep.any(axis=1).mean()) > 0.3:
                            ok = False
                else:
                    ov = min(A[2], B[2]) - max(A[0], B[0])
                    gapy = max(A[1], B[1]) - min(A[3], B[3])
                    ok = ov >= 0.3 * min(A[2] - A[0], B[2] - B[0]) and gapy < 1.5 * c
                if ok:
                    glist[a] = glist[a] + glist[b]
                    del glist[b]
                    merged = True
                    break
            if merged:
                break

    hcache = {}

    def shape_of(i):
        # 元件的形狀：中間空洞佔外框幾成（圈圈、框線＝大洞）、墨水佔外框幾成（碎屑、斑點＝實心）
        if i in hcache:
            return hcache[i]
        x, y, w, h, a, m = keep[i]
        cm = np.zeros((h + 2, w + 2), np.uint8)
        cm[1:-1, 1:-1] = (lab[y:y + h, x:x + w] == i)
        ff = cm.copy()
        fm = np.zeros((h + 4, w + 4), np.uint8)
        cv2.floodFill(ff, fm, (0, 0), 2)
        hole = float((ff == 0).sum()) / max(1, w * h)
        hcache[i] = (hole, a / float(w * h))
        return hcache[i]

    blocks = []
    page_area = W * H
    judged = []            # 判過的每一群的字（大的成員），給下面「框長進別一群的字」用
    for members in glist:
        big = [i for i in members if keep[i][5] >= char * 0.5]
        if len(big) < 2:
            continue
        judged.append(big)
        shapes = [shape_of(i) for i in big]
        ringfrac = sum(1 for s in shapes if s[0] >= 0.2) / len(big)
        f = feats(members)
        xs1, ys1, xs2, ys2 = f['box']
        reg = comp_region[members[0]]
        rx, ry, rw, rh_, ra = (int(v) for v in rst[reg])
        touches = rx == 0 or ry == 0 or rx + rw >= W or ry + rh_ >= H
        # 封閉對話框：字所在的白底塊不到整頁 6%、也沒碰到圖邊
        kind = 'bubble' if (ra < 0.06 * page_area and not touches) else 'free'
        pe = int(round(0.4 * f['cpx']))
        ex1, ey1, ex2, ey2 = max(0, xs1 - pe), max(0, ys1 - pe), min(W, xs2 + pe), min(H, ys2 + pe)
        own = np.zeros((ey2 - ey1, ex2 - ex1), bool)
        for i in members:
            x, y, w, h = boxes[i]
            sx1, sy1, sx2, sy2 = max(x, ex1), max(y, ey1), min(x + w, ex2), min(y + h, ey2)
            own[sy1 - ey1:sy2 - ey1, sx1 - ex1:sx2 - ex1] |= lab[sy1:sy2, sx1:sx2] == i
        sl = lab[ey1:ey2, ex1:ex2]
        other_w = ink[ey1:ey2, ex1:ex2].astype(bool) & ~own & ~smallok[sl]
        other = other_w & ~wallok[sl]
        n_own = max(1, int(own.sum()))
        alien_all = float(other.sum()) / n_own
        alien_all_w = float(other_w.sum()) / n_own   # 碎片算回雜墨水（M 的佐證用，見 detect_page）
        alien, alien_w = alien_all, alien_all_w
        if kind == 'bubble':
            # F：對話框裡只算內部（白底塊閉運算＋補洞後、再內縮 2px）的墨水；框線、尾巴不算
            m = (rlab[ey1:ey2, ex1:ex2] == reg).astype(np.uint8) | own.astype(np.uint8)
            kk = max(3, int(round(0.5 * f['cpx'])) | 1)
            m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (kk, kk)))
            m = cv2.erode(m, np.ones((5, 5), np.uint8)).astype(bool)
            alien = float((other & m).sum()) / n_own
            alien_w = float((other_w & m).sum()) / n_own

        def reject(alien, alien_all):
            # E：短句放寬只給「字不比台詞小」的直書（成排的扣子、小圓點比台詞字小；橫排的短碎片多半是碎屑、星星）
            short_ok = f['vertical'] and alien < 0.05 and f['density'] >= 0.12 and f['cpx'] >= 0.85 * char
            min_chars = 1.5 if short_ok else (2.0 if f['vertical'] else 3.0)
            if ringfrac >= 0.4:
                return 'ring'           # I：一半以上的「字」是中間有大洞的圈圈（椅背的孔、冰塊、框線）
            if alien > 0.35 or alien_all > 0.6:
                return 'alien'          # 內部有別的墨水，或外擴範圍裡別的墨水比字還多（衣服上的扣子、花紋）
            if f['density'] < 0.04 or f['density'] > 0.55:
                return 'density'        # 太稀（零星碎點）或太實（色塊）
            if not (0.55 * char <= f['cpx'] <= 1.6 * char):
                return 'linewidth'      # 欄寬不是這一級的字
            if f['chars'] < min_chars:
                return 'short'
            if not f['vertical'] and f['chars'] < 5 and f['cpx'] < 0.75 * base:
                return 'short-h'        # 不到 5 個字、又比台詞字小的橫排＝閉著的眼睛、星星
            return None
        why = reject(alien, alien_all)
        if why:
            continue
        # M：碎片算回雜墨水就不過關＝只靠「碎片不算雜墨水」才收的群；橫書的要退路佐證（見 detect_page 的第 0 條）
        wdep = bool(wallok.any()) and reject(alien_w, alien_all_w) is not None
        blocks.append({
            'box': [int(xs1), int(ys1), int(xs2), int(ys2)], 'dir': 'v' if f['vertical'] else 'h',
            'charPx': round(f['cpx'], 1), 'lines': f['lines'], 'ruby': f['ruby'],
            'kind': kind, 'regionId': int(reg) + k * 10 ** 6 + (5 * 10 ** 7 if fallback else 0),   # 退路的白底塊另編號
            'region': [rx, ry, rx + rw, ry + rh_] if kind == 'bubble' else None,
            'members': len(members), 'density': round(f['density'], 3), 'scale': k,
            'regular': round(f['regular'], 3), 'sizecv': round(f['sizecv'], 3), 'chars': round(f['chars'], 1),
            'regionArea': ra, '_reg': int(reg),
            '_ids': frozenset(members), '_ink': sum(keep[i][4] for i in members if i not in wall), '_wdep': wdep,
            '_big': {i: keep[i][4] for i in big},     # 字大小的成員 → 墨水面積（第 5 條的例外用）
        })

    refine(blocks, ink, rlab, W, H)
    for b in blocks:
        del b['_reg']
        # M：refine() 把框往外補之後，框裡有沒有別一群（判過、不論收不收）的字一半以上被框進來——擦字會連那個字一起擦
        X1, Y1, X2, Y2 = b['box']
        b['_grew'] = False
        for g in judged:
            if b['_ids'].isdisjoint(g):
                for i in g:
                    if i in b['_ids']:
                        continue
                    x, y, w, h = boxes[i]
                    iw, ih = min(X2, x + w) - max(X1, x), min(Y2, y + h) - max(Y1, y)
                    if iw > 0 and ih > 0 and iw * ih >= 0.5 * w * h:
                        b['_grew'] = True
                        break
            if b['_grew']:
                break
    return blocks


def refine(blocks, ink, rlab, W, H):
    # 每塊的泡內遮罩、文字緊框、可排字長方形
    byreg = {}
    for b in blocks:
        if b['kind'] == 'bubble':
            byreg.setdefault(b['_reg'], []).append(b)
    for b in blocks:
        c = b['charPx']
        x1, y1, x2, y2 = b['box']
        full = np.zeros((H, W), bool)
        if b['kind'] == 'bubble':
            rx1, ry1, rx2, ry2 = b['region']
            pad = int(c)
            cx1, cy1, cx2, cy2 = max(0, rx1 - pad), max(0, ry1 - pad), min(W, rx2 + pad), min(H, ry2 + pad)
            m = (rlab[cy1:cy2, cx1:cx2] == b['_reg']).astype(np.uint8)
            kk = max(3, int(round(1.3 * c)) | 1)
            m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (kk, kk)))
            # J：補洞前先在四周補一圈 0 再從角落灌水（範圍左上角落在白底塊裡時，整個範圍不會被當成「洞」）
            h_, w_ = m.shape
            ff = np.zeros((h_ + 2, w_ + 2), np.uint8)
            ff[1:-1, 1:-1] = m
            fm = np.zeros((h_ + 4, w_ + 4), np.uint8)
            cv2.floodFill(ff, fm, (0, 0), 2)
            m = ((m == 1) | (ff[1:-1, 1:-1] == 0)).astype(np.uint8)
            sib = byreg[b['_reg']]
            if len(sib) > 1:
                # 同一個白底塊裡有好幾段（雙瓣泡）：每點分給最近的那段
                yy, xx = np.mgrid[cy1:cy2, cx1:cx2]

                def dist(o):
                    X1, Y1, X2, Y2 = o['box']
                    dx = np.maximum(0, np.maximum(X1 - xx, xx - X2))
                    dy = np.maximum(0, np.maximum(Y1 - yy, yy - Y2))
                    return np.hypot(dx, dy)
                mine = dist(b)
                for o in sib:
                    if o is not b:
                        m &= (mine <= dist(o)).astype(np.uint8)
            full[cy1:cy2, cx1:cx2] = m.astype(bool)
        else:
            p = int(round(0.3 * c))
            full[max(0, y1 - p):min(H, y2 + p), max(0, x1 - p):min(W, x2 + p)] = True
        qa, qc = int(c), int(round(0.3 * c))
        qx, qy = (qc, qa) if b['dir'] == 'v' else (qa, qc)
        near = np.zeros((H, W), bool)
        near[max(0, y1 - qy):min(H, y2 + qy), max(0, x1 - qx):min(W, x2 + qx)] = True
        t = ink.astype(bool) & full & near
        if b['kind'] == 'bubble':
            t &= cv2.erode(full.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
        ys, xs = np.nonzero(t)
        if len(xs):
            # 字區往外補：緊框外、泡內還有成片的字形（注音、被切掉的筆畫）就把框長過去
            nb = [int(min(x1, xs.min())), int(min(y1, ys.min())), int(max(x2, xs.max() + 1)), int(max(y2, ys.max() + 1))]
            for side in range(4):
                if nb[side] == b['box'][side]:
                    continue
                sx1, sy1, sx2, sy2 = b['box']
                if side == 0: sx1, sx2 = nb[0], b['box'][0]
                if side == 1: sy1, sy2 = nb[1], b['box'][1]
                if side == 2: sx1, sx2 = b['box'][2], nb[2]
                if side == 3: sy1, sy2 = b['box'][3], nb[3]
                strip = t[sy1:sy2, sx1:sx2]
                if strip.any():
                    yy_, xx_ = np.nonzero(strip)
                    strip = strip[yy_.min():yy_.max() + 1, xx_.min():xx_.max() + 1]
                if strip.size == 0 or float(strip.mean()) < 0.12 or max(strip.shape) < 0.4 * c:
                    nb[side] = b['box'][side]
            b['box'] = nb
        x1, y1, x2, y2 = b['box']
        ax1, ay1, ax2, ay2 = x1, y1, x2, y2
        for _ in range(int(c)):
            grew = False
            if ax1 > 0 and full[ay1:ay2, ax1 - 1].mean() >= 0.97 and x1 - ax1 < c:
                ax1 -= 1; grew = True
            if ax2 < W and full[ay1:ay2, ax2].mean() >= 0.97 and ax2 - x2 < c:
                ax2 += 1; grew = True
            if ay1 > 0 and full[ay1 - 1, ax1:ax2].mean() >= 0.97 and y1 - ay1 < c:
                ay1 -= 1; grew = True
            if ay2 < H and full[ay2, ax1:ax2].mean() >= 0.97 and ay2 - y2 < c:
                ay2 += 1; grew = True
            if not grew:
                break
        b['area'] = [int(ax1), int(ay1), int(ax2), int(ay2)]
        # 泡內遮罩只存有值的那一塊（整張大小的遮罩每塊都存太佔記憶體）：innerBox＝[x1,y1,x2,y2]，inner＝那塊的 bool 陣列
        rows, cols = np.flatnonzero(full.any(axis=1)), np.flatnonzero(full.any(axis=0))
        if len(rows):
            ib = [int(cols[0]), int(rows[0]), int(cols[-1]) + 1, int(rows[-1]) + 1]
        else:
            ib = [x1, y1, x2, y2]
        b['innerBox'] = ib
        b['inner'] = np.ascontiguousarray(full[ib[1]:ib[3], ib[0]:ib[2]])


# ---------------------------------------------------------------------------
# 偵測（整張）與路線判斷
# ---------------------------------------------------------------------------


def detect(img):
    """偵測一張圖。img：H×W×3 uint8 RGB 陣列（或 H×W 灰階、H×W×4 RGBA、PIL 圖）。

    回傳 dict：
      version, width, height, manga(bool), why(str), pages(1|2), cut(跨頁的中縫 x 或 None), charPx(每頁主字級),
      regions：manga 為 True 時才有內容，照 id（1 起連號、閱讀順序）排；每塊
        {id, box:[x1,y1,x2,y2]（字區）, dir, kind:'bubble'|'free', font（px）, area:[...]（可排字的長方形）,
         innerBox:[x1,y1,x2,y2], inner（innerBox 範圍的 bool 陣列：泡內遮罩；不在封閉框裡的是字區外擴一點的長方形）,
         lines, chars, scale, bubble（同一個泡的編號，只有 kind=bubble）, lobes／lobe（同一個泡裡有幾段、這是第幾段）}
      sfx：判成擬聲的大字（不給語言模型看，畫圖時也不動），每塊 {box, dir, font, innerBox, inner}
      metrics：判斷路線用到的數字（見 route()）
    """
    if not _IMPORT_OK:
        raise ImportError('numpy/cv2/PIL')
    # 單執行緒跑：OpenCV 多執行緒的連通元件標號順序可能跟 CPU 核心數有關，後面的合併順序又跟標號順序有關——
    #   同一張圖在不同電腦上要得到一樣的框與編號。跑完還原呼叫端原本的設定（畫圖腳本也在同一個行程裡用 cv2）。
    threads = cv2.getNumThreads()
    cv2.setNumThreads(1)
    try:
        return _detect(img)
    finally:
        cv2.setNumThreads(threads)


def _detect(img):
    rgb = to_rgb_array(img)
    H, W = rgb.shape[:2]
    colorful = colorful_frac(rgb)
    out = {'version': DETECT_VERSION, 'width': W, 'height': H, 'manga': False, 'why': None,
           'pages': 1, 'cut': None, 'charPx': [], 'regions': [], 'sfx': [], 'metrics': {}}
    # 彩色、太小的圖不用找字就知道不走漫畫路線（省下偵測的時間）
    pre = 'color' if colorful > COLOR_FRAC else ('small' if min(W, H) < MIN_SIDE else None)
    if pre:
        out.update(why=pre, metrics={'colorful': round(colorful, 4), 'fails': [pre]})
        return out
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    ink = (gray < INK_T).astype(np.uint8)
    cut = find_gutter(ink) if W >= 1.3 * H else None
    pages = [(0, W)] if cut is None else [(cut, W), (0, cut)]   # 日漫跨頁：右頁先讀
    blocks, chars = [], []
    for x0, x1 in pages:
        r = detect_page(np.ascontiguousarray(rgb[:, x0:x1]), np.ascontiguousarray(gray[:, x0:x1]))
        chars.append(r['charPx'])
        for b in r['blocks']:
            for key in ('box', 'area', 'innerBox'):
                b[key] = [b[key][0] + x0, b[key][1], b[key][2] + x0, b[key][3]]
            if b.get('region'):
                b['region'] = [b['region'][0] + x0, b['region'][1], b['region'][2] + x0, b['region'][3]]
            b['regionId'] = int(b['regionId']) + (0 if x0 == 0 else 10 ** 8)
            b['page'] = len(chars) - 1
            blocks.append(b)
    talk = [b for b in blocks if b['kind'] != 'sfx']
    sfx = [b for b in blocks if b['kind'] == 'sfx']
    manga, why, metrics = route(colorful, talk, gray, W, H, len(pages))
    regions = []
    if manga:
        bn = {}
        for k, b in enumerate(talk[:MAX_REGIONS], 1):
            reg = {
                'id': k, 'box': [int(v) for v in b['box']], 'dir': b['dir'], 'kind': b['kind'],
                'font': int(round(b['charPx'])), 'area': b['area'], 'innerBox': b['innerBox'], 'inner': b['inner'],
                'lines': b['lines'], 'chars': b['chars'], 'scale': b['scale'], 'page': b['page'],
            }
            if b['kind'] == 'bubble':
                bn.setdefault(b['regionId'], []).append(reg)
                reg['bubble'] = list(bn.keys()).index(b['regionId']) + 1
            regions.append(reg)
        for sib in bn.values():
            for j, reg in enumerate(sib, 1):
                reg['lobes'] = len(sib)
                reg['lobe'] = j
    out.update(manga=manga, why=why, pages=len(pages), cut=None if cut is None else int(cut), charPx=chars,
               regions=regions, metrics=metrics,
               sfx=[{'box': b['box'], 'dir': b['dir'], 'font': int(round(b['charPx'])),
                     'innerBox': b['innerBox'], 'inner': b['inner']} for b in sfx] if manga else [])
    return out


def route(colorful, talk, gray, W, H, npages):
    """走不走漫畫路線（plans/yakuru-manga-two-stage.md「進入條件」）。判不準就回 False（退回一段式＝現況）。

    回 (manga, why, metrics)。why＝第一條不過的條件；metrics['fails']＝所有不過的條件（量測用）。
    條件與在判斷什麼狀態（門檻在 28 張真實漫畫頁與 repo 既有／合成的灰階負樣本上量過）：
      color       彩色圖：有顏色的像素佔 2% 以上（黑白漫畫的網點、灰階＝0）。detect() 在找字之前先判。
      small       圖太小：短邊不到 400px（網頁上的小圖、按鈕、縮圖；漫畫頁在網頁上最小約 548×800）。detect() 先判。
      empty       找不到任何一塊台詞／旁白（可能是偵測器漏掉的標題頁，不能當成沒字）。
      text-heavy  字比畫多：找到的字區裡的墨水佔全部墨水 15% 以上（文件、聊天截圖、小說頁、只有標誌的頁）；
                  漫畫頁大部分墨水是畫（真實樣本最多 8%）。
      long-text   有一段字超過 120 個字（文章、小說的段落；漫畫一個泡裡的台詞真實樣本最多約 36 字）。
      no-vertical 一塊直書都沒有（日漫的台詞直書；只有橫書的灰階圖是表格、流程圖、簡報、照片說明、文章）。
      shape       不是直式的單頁（高不到寬的 1.2 倍）也不是有中縫的跨頁（表格、簡報、橫式截圖）。
    """
    ink = gray < INK_T
    textink = np.zeros_like(ink)
    for b in talk:
        x1, y1, x2, y2 = b['box']
        textink[y1:y2, x1:x2] = True
    tink = float((ink & textink).sum()) / max(1, int(ink.sum()))
    nv = sum(1 for b in talk if b['dir'] == 'v')
    maxchars = max([b['chars'] for b in talk] + [0])
    metrics = {'colorful': round(colorful, 4), 'talk': len(talk), 'vertical': nv,
               'textInk': round(tink, 3), 'maxChars': round(float(maxchars), 1)}
    fails = []
    if not talk:
        fails.append('empty')
    else:
        if tink > MAX_TEXT_INK:
            fails.append('text-heavy')
        if maxchars > MAX_BLOCK_CHARS:
            fails.append('long-text')
        if nv == 0:
            fails.append('no-vertical')
    if npages == 1 and H < MIN_PORTRAIT * W:
        fails.append('shape')
    metrics['fails'] = fails
    if fails:
        return False, fails[0], metrics
    return True, 'manga', metrics

# ---------------------------------------------------------------------------
# 標號圖
# ---------------------------------------------------------------------------

def label_font(size):
    for name in ('arialbd.ttf', 'segoeuib.ttf', 'tahomabd.ttf'):
        p = os.path.join(FONT_DIR, name)
        if os.path.isfile(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    try:
        return ImageFont.load_default(size)
    except Exception:
        return ImageFont.load_default()


def _overlap(a, b):
    iw = min(a[2], b[2]) - max(a[0], b[0])
    ih = min(a[3], b[3]) - max(a[1], b[1])
    return iw * ih if iw > 0 and ih > 0 else 0


def label_layout(regions, W, H):
    """每塊的編號標籤放哪裡：回 (字型, [(編號字串, 標籤框 [x1,y1,x2,y2], 字形偏移 (dx, dy))...])。
    標籤貼在紅框外（右上、左上、上、下…），不蓋住任何一塊的紅框與字、也不疊到前面放好的標籤；
    每個位置都會撞到時挑撞得最少的。字級跟長邊成比例：548×800 的小圖上是 15px 粗體數字。"""
    fs = max(15, int(round(max(W, H) / 55)))
    f = label_font(fs)
    ext = MARK_PAD + mark_width(W, H)   # 紅框的外緣（字區外 MARK_PAD 的空隙＋整條線寬）
    texts = [[r['box'][0] - ext, r['box'][1] - ext, r['box'][2] + ext, r['box'][3] + ext] for r in regions]
    placed, out = [], []
    for r, t in zip(regions, texts):
        s = str(r['id'])
        tb = f.getbbox(s)
        tw, th = tb[2] - tb[0] + 6, tb[3] - tb[1] + 6
        x1, y1, x2, y2 = t
        cands = [(x2 + 1, y1), (x1 - tw - 1, y1), (x2 - tw, y1 - th - 1), (x2 - tw, y2 + 1),
                 (x1, y1 - th - 1), (x1, y2 + 1), (x2 + 1, y2 - th), (x1 - tw - 1, y2 - th)]
        best, best_cost = None, None
        for lx, ly in cands:
            lx = int(min(max(0, lx), W - tw))
            ly = int(min(max(0, ly), H - th))
            box = [lx, ly, lx + tw, ly + th]
            cost = sum(_overlap(box, o) for o in texts) * 4 + sum(_overlap(box, o) for o in placed) * 2
            if best_cost is None or cost < best_cost:
                best, best_cost = box, cost
            if cost == 0:
                break
        placed.append(best)
        out.append((s, best, (3 - tb[0], 3 - tb[1])))
    return f, out


def mark_width(W, H):
    # 紅框線寬跟長邊成比例（縮成送語言模型的大小後仍看得到）：548×800 是 2px、3000×4000 是 7px
    return max(2, int(round(max(W, H) / 600)))


def mark(rgb, regions):
    """原圖上每塊畫紅框＋編號標籤（白字紅底，見 label_layout()）。回 PIL RGB 圖（原尺寸，不放大不縮小）。
    紅框整條線都在字區外：字區外先留 MARK_PAD 的空隙，線從那裡往外畫一個線寬（四邊各畫一條實心長條，貼圖邊的那邊
    畫到圖外的部分直接截掉，不往內縮）。最後把每塊字區裡的像素還原成原圖——別塊的框線、編號標籤就算擠到這塊的字區
    （框靠太近、標籤沒地方放）也不會蓋到給語言模型讀的字。"""
    src = to_rgb_array(rgb)
    im = Image.fromarray(src).convert('RGB')
    W, H = im.size
    dr = ImageDraw.Draw(im)
    lw = mark_width(W, H)
    p = MARK_PAD
    for r in regions:
        x1, y1, x2, y2 = r['box']
        ox1, oy1, ox2, oy2 = x1 - p - lw, y1 - p - lw, x2 + p + lw, y2 + p + lw   # 外緣（右下不含）
        for bx1, by1, bx2, by2 in ((ox1, oy1, ox2, y1 - p), (ox1, y2 + p, ox2, oy2),      # 上、下
                                   (ox1, oy1, x1 - p, oy2), (x2 + p, oy1, ox2, oy2)):     # 左、右
            bx1, by1, bx2, by2 = max(0, bx1), max(0, by1), min(W, bx2), min(H, by2)
            if bx1 < bx2 and by1 < by2:
                dr.rectangle([bx1, by1, bx2 - 1, by2 - 1], fill=MARK_RED)
    f, labels = label_layout(regions, W, H)
    for s, box, (dx, dy) in labels:
        dr.rectangle(box, fill=MARK_RED)
        dr.text((box[0] + dx, box[1] + dy), s, fill=(255, 255, 255), font=f)
    out = np.array(im)
    for r in regions:
        x1, y1, x2, y2 = (int(v) for v in r['box'])
        x1, y1, x2, y2 = max(0, x1), max(0, y1), min(W, x2), min(H, y2)
        out[y1:y2, x1:x2] = src[y1:y2, x1:x2]
    return Image.fromarray(out, 'RGB')


def encode_marked(im):
    # JPEG（同正式送圖的格式）：4:4:4 取樣讓紅框與小字清楚；太大就降品質（尺寸不變、不放大）
    for q, sub in ((90, 0), (82, 0), (75, 2), (65, 2)):
        buf = io.BytesIO()
        im.save(buf, format='JPEG', quality=q, subsampling=sub)
        data = buf.getvalue()
        if len(data) <= MARK_MAX_BYTES:
            break
    if len(data) > MARK_MAX_BYTES:
        raise DetectError('DETECT_FAILED', 'marked-too-large')
    return {'mediaType': 'image/jpeg', 'base64': base64.b64encode(data).decode('ascii')}


# ---------------------------------------------------------------------------
# 輸入輸出
# ---------------------------------------------------------------------------

def emit(obj):
    data = (json.dumps(obj, ensure_ascii=True, separators=(',', ':')) + '\n').encode('ascii')
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()


def fail(code, reason):
    emit({'ok': False, 'code': code, 'reason': reason})


def exif_orientation(im):
    try:
        return int(im.getexif().get(0x0112, 1) or 1)
    except Exception:
        return 1


def open_image(raw, W, H):
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    try:
        im = Image.open(io.BytesIO(raw))   # 只讀標頭，不解碼
    except Exception:
        raise DetectError('IMAGE_UNSUPPORTED', 'decode')
    if im.format not in SUPPORTED_FORMATS:
        raise DetectError('IMAGE_UNSUPPORTED', 'format')
    w, h = im.size
    if w > MAX_SIDE or h > MAX_SIDE or w * h > MAX_PIXELS:
        raise DetectError('IMAGE_TOO_LARGE', 'dims')
    if (w, h) != (W, H):
        raise DetectError('DETECT_FAILED', 'size-mismatch')
    if getattr(im, 'n_frames', 1) > 1 or getattr(im, 'is_animated', False):
        raise DetectError('IMAGE_UNSUPPORTED', 'animated')
    if im.format == 'JPEG' and exif_orientation(im) != 1:
        raise DetectError('IMAGE_UNSUPPORTED', 'exif-orientation')   # 框的座標要對得上瀏覽器顯示的方向
    try:
        im.load()
    except Exception:
        raise DetectError('IMAGE_UNSUPPORTED', 'decode')
    if im.mode in ('I;16', 'I;16B', 'I;16L', 'I'):
        arr = np.asarray(im, dtype=np.uint32)
        im = Image.fromarray((arr >> 8 if arr.max() > 255 else arr).astype(np.uint8), 'L')
    return to_rgb_array(im)


def run(req):
    if not isinstance(req, dict):
        raise DetectError('DETECT_FAILED', 'request')
    W, H = req.get('width'), req.get('height')
    if not (isinstance(W, int) and not isinstance(W, bool) and isinstance(H, int) and not isinstance(H, bool)
            and W > 0 and H > 0):
        raise DetectError('DETECT_FAILED', 'dims')
    if W > MAX_SIDE or H > MAX_SIDE or W * H > MAX_PIXELS:
        raise DetectError('IMAGE_TOO_LARGE', 'dims')
    data = req.get('imageBase64')
    if not isinstance(data, str) or not data:
        raise DetectError('DETECT_FAILED', 'image')
    if len(data) > MAX_INPUT_BYTES:
        raise DetectError('IMAGE_TOO_LARGE', 'bytes')
    try:
        raw = base64.b64decode(data, validate=True)
    except Exception:
        raise DetectError('DETECT_FAILED', 'base64')
    rgb = open_image(raw, W, H)
    t0 = time.perf_counter()
    res = detect(rgb)
    marked = encode_marked(mark(rgb, res['regions'])) if res['manga'] else None
    regions = [{'id': r['id'], 'box': r['box'], 'dir': r['dir'], 'kind': r['kind'], 'font': r['font']}
               for r in res['regions']] if res['manga'] else []
    return {'ok': True, 'version': DETECT_VERSION, 'manga': bool(res['manga']), 'why': res['why'],
            'regions': regions, 'marked': marked, 'ms': int(round((time.perf_counter() - t0) * 1000))}


def main():
    try:
        if not _IMPORT_OK:
            raise DetectError('DETECT_UNAVAILABLE', 'import')
        line = sys.stdin.buffer.readline(MAX_INPUT_BYTES + 1024 * 1024)
        try:
            req = json.loads(line.decode('utf-8'))
        except Exception:
            raise DetectError('DETECT_FAILED', 'json')
        emit(run(req))
    except DetectError as e:
        fail(e.code, e.reason)
    except MemoryError:
        fail('DETECT_FAILED', 'memory')
    except Exception as e:  # 不印例外訊息（可能含內容）；只回類別名
        fail('DETECT_FAILED', 'exc:' + type(e).__name__[:40])


if __name__ == '__main__':
    main()
