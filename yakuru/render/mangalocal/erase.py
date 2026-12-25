# -*- coding: utf-8 -*-
"""mangalocal/erase.py：漫畫本機翻譯 worker 的擦字（把要翻的那塊原文從圖上去掉、補回底下的畫面）。

職責：
  probe(rgb, block, others, keep=None)  不動圖、不用模型：判斷這塊的底是不是單色，算出要擦的遮罩、原字顏色、深底淺字。
                             keep＝這次不畫的塊的字框（硬禁區，和自己的框重疊的地方也不擦；見 probe）。
  Inpainter(lama_ckpt, device)  擦字模型：漫畫版 LaMa 權重（lama_large_512px.ckpt）載進同資料夾 lama_net.py 的網路
                             （改自 LaMa 官方程式，Apache-2.0）；第一次 run 才載入。
  erase(rgb, probes, inpainter)  單色底的塊直接填底色；其餘聯集成一張遮罩，周圍是平滑底的照那圈的顏色補（smooth_fill），
                             剩下的才交給 Inpainter（None → OpenCV TELEA）。
  另有可單測的純函式：plan_groups／crop_box／prepare／restore／is_gray_crop／feather_alpha／paste／inpaint_crops。

介面（P3-5 的 interfaces.md；下游：draw.py 吃 probe 的 solid／bg／ink／light／missed／joined／inner，manga_local_worker.py 呼叫 probe、erase、Inpainter）：
  probe → {'id', 'solid': bool, 'bg': [r,g,b]|None, 'ink': [r,g,b], 'light': bool, 'win': [x1,y1,x2,y2], 'mask': H'×W' bool,
           'missed': bool}   missed＝遮罩蓋不到這塊的字（擦不掉）：draw.plan 不排這塊、原文照留，不把譯文疊上去
           'joined': bool（字的筆畫連著框線、另外分出來擦：排版時遮罩裡的筆畫算底色，不是障礙）、
           'inner': {'win', 'mask'}|None}   粗黑框的旁白小框，框線整圈落在字框裡（frame_and_mass）：框線以內的範圍，排版只排在裡面
    座標是原圖像素、左上含右下不含；mask 對應 win 這個視窗；rgb＝H×W×3 uint8 RGB。
  erase → (rgb, {'filled', 'inpainted', 'fallback', 'ms': {'fill', 'lama'}})；遮罩外一個像素都不變（有斷言）。

規則（P3-4 試驗定案，知識頁 decisions/manga-local-inpaint.md；做法照 tools/manga-inpaint-models 的試驗腳本重寫，
不 import 它們）：
  1. 單色底 → 填色（照 boxed_check.py 的「收緊到墨跡再填底色」）：每個成員框外擴 40px 的視窗裡分「字」與「畫面」，
     擦除範圍＝字的外接長方形外擴 0.3f、只在泡內（不碰畫面外擴 2px）；底色＝長方形外緊貼一圈的中位數色，
     各通道標準差 < 18 算單色（不是白也不是黑的底收緊到 8）。kind='free' 改看框外一圈、外圈墨水 ≥ 1% 一律不填。
     kind='bubble' 與 'free' 都先試填色，外圈不是單色才退到 2。
     框內字第一次量不是單色時，只看框裡面（bubble_room）、改看同色佔幾成再判一次：橢圓框的四角、泡外的天空不算。
     判成單色但整塊填會蓋掉底圖（半透明泡的另一截、網點、光暈；fill_harm）→ 不填，退到 2。
     字框裡不是字的墨（粗框線、伸進來的黑色人影；frame_and_mass）不算「沒擦到」，也不擦；連到框線的粗筆畫另外分出來擦（joined_strokes）；
     真的擦不到大半的字 → missed，原文留著。
     框內字填色時，貼著框線、被反鋸齒淡線連到框線的標音小字另外加擦（ruby_parts，本包自訂、第一版）。
  2. 不是單色 → ink2 遮罩（照 masks.py「只蓋筆畫、含標音與白邊」）交給擦字模型；不吃到別塊的字框（others）。
     別塊字框和自己的成員框重疊的地方算自己的（兩塊都要畫時，重疊區的字由自己擦）；但這次不畫的塊（keep）
     的字框一律不擦，重疊區也一樣（複核量到：56 頁裡沒翻的塊在重疊區被擦掉的筆畫）。
     補圖的塊也查漏擦：和遮罩裡的筆畫同色、像字的元件沒蓋到就補進遮罩（lost_strokes；自成一行、又有字連著畫的線而補不完的，整行不補）；補完仍有大半沒蓋到（left_over）→ missed。
     框內字只擦到一截、四周又都是同一個底色的（帶白邊、伸到對話框外的那行），整塊改成照筆畫填色（cut_strokes）。
     遮罩周圍是單色或漸層的（框外字也是）照那圈估的顏色補，不交給模型；有線條、網點、紙紋的才交給模型。
  3. 擦字模型的 crop（照 crops.py）：遮罩聯集外擴 32px 的 8 連通元件＝一群；crop＝群外接框每邊留 max(96, 長邊×1.0)、
     夾在頁內；模型看到的洞＝crop 內全部遮罩像素，只貼回這一群；長邊 > 1280 才等比縮（影像 INTER_AREA、
     遮罩 INTER_AREA 後 > 0 算洞）；往右下 reflect 補到 8 的倍數（**不拉伸**：拉伸再縮回會把網點補糊）；
     輸出 0–1 ×255 四捨五入成 8 位元、裁回、（有縮才）INTER_CUBIC 放大；遮罩外是灰階的 crop 把補出來的轉灰階；
     貼回＝遮罩內往內羽化 2px；最後斷言遮罩外不變。
  4. 模型：torch.load(ckpt, weights_only=True)['gen_state_dict'] → lama_net.build_net（key 原樣、strict）；fp32、
     torch.inference_mode()。cuda 記憶體不夠時這個 crop 改用 CPU 重跑一次。
     驗收：同一批 crop、同樣補邊、fp32，對 manga-image-translator 原程式（repo 外的 clone 當黑盒）8 位元輸出完全相同
     （tools/manga-local-check/erase_check.py pixel）；對以前的載法（big-lama.pt 這個 TorchScript 檔換權重）也逐像素相同（同工具的 net）。

匯入：本模組只在頂層匯入 numpy、cv2；torch 與 lama_net（它頂層就匯入 torch）只在 Inpainter 載入時才匯入（純影像的測試在沒有 torch 的 venv 跑）。
stdout 不印任何東西。
"""
import math
import time

import numpy as np
import cv2

# ---------------------------------------------------------------------------
# 常數（來源：P3-4 試驗腳本 tools/manga-inpaint-models 的 boxed_check.py、masks.py、crops.py，數字照搬）
# ---------------------------------------------------------------------------
# 單色填色（boxed_check.py；INK_T、SOLID_SPREAD、ERASE_PAD 和 render/manga_render.py 同值）
INK_T = 140             # 灰階 < 140＝墨水
SOLID_SPREAD = 18       # 底色各通道標準差最大值 < 18＝單色
MID_SPREAD = 8          # 底色不是白（任一通道 < 235）也不是黑（任一通道 > 25）時收緊到 8（彩色半透明泡的紋理）
ERASE_PAD = 0.3         # 擦除範圍＝字的外接長方形外擴 0.3 字
DARK_BG = 100           # 框內灰階中位數 < 100＝深色底（字比底亮）
MID_BG = 195            # 底色 ≥ 195＝淺底，字一定比底暗
BG_GAP = 40             # 墨水門檻至少離底色 40 灰階
VOTE_GAP = 80           # 中間調的底判極性：看離底 80 以上的亮、暗像素
WIN_MARGIN = 40         # 分墨水／泡內／外圈的視窗：框外擴 40px
SPAN = 0.85             # 寬高都 ≥ 框的 85%＝橫跨整個框（框線），算畫面
OUTLINE_FRAC = 0.6      # 寬高都 ≥ 框的 60%、又稀疏（< 12%）＝細線圍起來的，算畫面
OUTLINE_DENS = 0.12
GLYPH_MAX = 8.0         # 字元件最長邊 ≤ 8 字（直書長波浪號實測到 6.8 字長）
EDGE_MAX = 1.5          # 碰框邊的元件：最長邊 ≤ 1.5 字、伸出框外 ≤ 0.5 字＝被框切到的字
EDGE_OUT = 0.5
DENSE_ART = 0.3         # 畫面元件的線像素佔外接長方形 ≥ 30%＝填滿的區塊（頭髮、網點），裡面有白邊的字可救回
HALO_RING = 0.6         # 墨水子元件外擴 1～3px 那圈 ≥ 60% 是底色＝字有白邊
FREE_RING_INK = 1.0     # kind='free'：框外一圈的墨水 ≥ 1%＝字壓在畫上，不填
ART_GUARD = 2           # 畫面外擴 2px 不動
RING_MIN = 20           # 判底色至少要 20 個像素
DOT_HIJACK = 0.3        # 框內墨水有 3 成以上在「整個在框內、只因為比 GLYPH_MAX 個字長才不算字」的元件裡＝字大小量到的是
                        #   網點、不是字 → 底不是單色，交給 ink2（cw-kuchibeta-p01 #7：網點 4px、字 73px）
FILL_MISS = 0.6         # 填色範圍漏掉成員框裡 6 成以上的墨水＝沒擦到字（96 頁：沒擦到的 ≥ 0.65，擦乾淨、剩的是框內小圖的 ≤ 0.41）
JOIN_THICK = 0.8        #   這時找連到框線的粗筆畫：半寬比框線多 0.8px 以上的像素當種子（見 joined_strokes）
JOIN_MISS = 0.35        #   補完還漏掉 3 成 5 以上（字和框線一樣粗）＝擦不乾淨，當作沒擦到
JOIN_BAND = 25          #   框線的粗細量成員框外 25px 內、同一個元件的墨水
JOIN_MAX = 0.25         #   種子所在的元件在成員框裡最粗的半寬 > 0.25 字＝不是筆畫（白底、人影），整個元件不拿來找筆畫。82 頁裡走到這步的 4 塊：
                        #   真的字 0.08～0.14（cw-shimmai-p23 #11、cw-daija-p02 #1），白底 0.68（cw-kuchibeta-p00 #4）；中間很空
FRAME_MAX = 0.25        # 粗框線（frame_and_mass）：框內底色區凸包以外的墨，半寬 ≤ 0.25 字＋1px 才算框線（20px 的字配 8px 的框也算得到）
MASS_MIN = 0.2          # 實心的畫（人影）：半寬 > 成員框短邊的 0.2 倍。短邊至少一個字寬，字的筆畫不會這麼粗（不用字級比：大字連著框線時字級會量得過小）
FOREIGN = 0.2           # 凸包以外還圍著別的東西（≥ 字的墨水的 0.2 倍，元件長邊 ≥ 0.3 字）：另一半是反白的字（標題徽章），
FOREIGN_SIDE = 0.3      #   那一半沒擦到，照樣算漏掉
RING_HOLE = 0.5         # 旁白框線（frame_ring）：圍起來的空間寬高都 ≥ 成員框的 0.5 倍（20px 的字配 8px 的框約 0.56）
RING_PART = 0.55        #   裡面最大的一個元件長邊 ≤ 空間長邊的 0.55 倍：兩個字以上每個字最多佔一半；「国、図、園」的部件佔 0.73 以上、
                        #   「回」佔 0.57 以上（6 種字型、字級 20／34／80；MS Gothic 20px 的「回」0.53 靠 RING_GLYPH 擋）
RING_GLYPH = 1.3        #   裡面只有一個元件時，框的長邊要 > 短邊的 1.3 倍，不然當成「回」這類的字
RING_LONG = 1.6         #   底色判成黑的、反過來試時（frame_ring 的 strict）：框內長邊 ≥ 短邊的 1.6 倍（20px 的兩個字約 1.7；「日、目」最長 1.5）
RING_JOIN = 0.5         #   伸進空間裡、和框相連的墨 ≤ 裡面分開的墨的 0.5 倍（「団、図」的部件和外框相連時只剩一點是分開的）
RING_ALL = 0.9          #   成員框裡框線以外的墨九成以上在裡面：字有一部分在框外時框內外都要擦，照舊
RING_EVEN = 0.5         #   strict 或框線連到字框外時：四邊的框差不多寬：字框比框內多出來的寬、高差 ≤ 框內短邊的 0.5 倍
                        #   （真的找字框量到的約 0.27；「円」只有下半圍起來，約 0.9）
RING_CLEAN = 0.02       #   同上：RING_JOIN 收緊到 0.02：黑底上並排的白色粗字（「画面」），字和字的縫就是伸進去的黑
RING_GAP = 0.25         #   斷口 ≤ 框短邊的 0.25 倍照樣算連成一圈
PLATE_SPREAD = 8.0      # kind='free' 其實在封閉的單色小框裡（名牌、廣告欄）：框內底色標準差 < 8 就照對話框填色（見 closed_plate）
PLATE_MISS = 0.05       #   而且成員框裡（最外 PLATE_EDGE 個字那圈除外）漏掉的墨水 ≤ 5%：小框裡只有字、沒有畫
PLATE_EDGE = 0.25
INK_TAIL = 30           # 字色：筆畫裡離底色最遠的 30% 像素的中位數（細字大半是反鋸齒，整體中位數會變灰）
INK_TAIL_GAP = 24       #   和整體中位數的灰階差 ≥ 24 才改用（粗字兩者幾乎一樣，照舊）
PART_COLOR_TOL = 16     # 一塊有好幾個成員框時，各框的底色和整塊底色各通道差 ≤ 16 才算同一個單色（本包自訂）

INK_SPLIT_MIN = 0.1     # 字色：core 分暗亮兩群、兩群都 ≥ 10% 才挑筆畫那群（見 stroke_pixels）
INK_DOMINATE = 2.0      #   一群和底的灰階差 ≥ 另一群 2 倍就是字
INK_INNER_EDGE = 0.1    #   差不多時：裡面那群貼外緣比例 ≤ 0.1
INK_ENCLOSED = 0.15     #   而且外面那群比它多 0.15 以上
PART_GROW = 8          # 填色判斷前成員框四邊外擴 8px：產品的框收緊到墨跡（四邊只留 3px），照試驗對貼字框（ctd）的
                        #   CTD_GROW＝8（boxed_check.py）；不外擴時框外的標音小字找不到，框線、頭髮的碎段也容易被當成「被框切到的字」
RUBY_NEAR = 1.0        # 標音（ruby_parts，本包 Fix1 自訂、第一版）：整個落在正文墨跡外擴 1 字以內
RUBY_SIDE = 0.5        #   元件最長邊 ≤ 0.5 字（標音約正文一半大；一個假名的筆畫常分成幾個元件）
RUBY_MIN_PX = 3        #   面積 ≥ 3 px（更小的是雜點，不管）
RUBY_RING_IN = 1       #   元件外擴 1～3px 那圈不是線的像素裡，落在泡外（不是泡內、也不在畫面外擴 1px 裡）的
RUBY_RING_OUT = 3      #   ≤ 2%：框線另一側（泡外）的網點、排線碎段擋掉
RUBY_OUTSIDE = 0.02
RUBY_INK_GAP = 30      #   元件最深的像素和底的灰階差 ≥ 正文墨水（中位數）和底的差 − 30（同一種墨；網點、速度線多半較淡）
FREE_FAR_GAP = 0.25   # kind='free' 另量的第二圈：框外隔 max(3, 0.25f) 再量 max(3, 0.5f) 寬（本包自訂，見 plan_fill）

# 彩色底、橢圓泡、漸層（條漫）
NEAR_TOL = 12           # 和底色各通道差 ≤ 12＝同一個底色
ROOM_SAME = 0.9         # 對話框裡（bubble_room）量底色的像素九成以上同色，就照單色填；標準差會被幾條線、泡外的天空拉高
ROOM_HARM = 0.05        #   而且填色範圍裡「不是字、也不是底色」的 ≤ 5%
FILL_HARM = 0.08        # 判成單色、但填色範圍裡有 8% 以上不是字也不是底色（半透明泡的另一截、網點、光暈、花）：整塊填會留方塊，不填
HARM_NEAR = 3           #   字外擴 3px 內不算（反鋸齒、白邊）
SMOOTH_LINE = 24        # 平滑的底（smooth_fill）：遮罩外 2～10px 那圈和估的顏色差 > 24 的（壓縮雜訊多半在 20 以內），
SMOOTH_REACH = 7        #   有一片從 3px 內一直連到 7px 外＝線條伸進遮罩，要接起來，交給模型；
SMOOTH_NEAR = 0.12      #   2～4px 那圈裡佔 12% 以上＝網點、排線，也交給模型（零星的是沒蓋到的白邊、壓縮雜訊）
SMOOTH_FAR = 0.2        #   整圈差 > NEAR_TOL 的 ≤ 20%
SMOOTH_STD = 4.5        #   其餘的殘差標準差 ≤ 4.5：紙紋、淡網點交給模型
SMOOTH_SIDE = 4.0       #   八個方向各自的平均殘差 ≤ 4：底分成兩截（半透明泡壓在兩種顏色上）時平面估不準
DOT_REACH = 24          # 稀疏的小網點（dot_stats）：遮罩外 24px 內的孤立小點。點少、面積小，過得了上面每一條，但補平就整片消失
DOT_SIDE = 5            #   和附近 9x9 的中位數差 > SMOOTH_LINE、長寬 ≤ 5px 的一粒
DOT_MIN = 5             #   5 粒以上，最近的隔壁多半一樣遠（中位數 d ≤ 20px，三成以上在 d 的 ±15% 內），
DOT_GAP = 20            #   而且鋪滿整圈：d² × 粒數 ≥ 面積的一半（排整齊的網點 0.6～1.2；亂散的約 0.2，雜訊、線頭更少）
DOT_EVEN = 0.3
DOT_FULL = 0.5
LOST_TOL = 30           # 漏擦（lost_strokes）：和遮罩裡筆畫的主色 Lab 差 < 30 的像素
LOST_SHARE = 0.23       #   像字的元件有 23% 以上面積、3 個以上沒蓋到，就補進遮罩（漏掉的字 0.24 以上）
LOST_ART = 0.7          #   字框外同色的密度有框內的七成＝那是畫的線條（字壓在細密插畫上），不補（量到的：真的漏字 0～0.6，插畫、背景花紋 0.7 以上；樣本只有幾塊）
LOST_MIN = 3
LOST_BAND = 0.6         #   漏的字自成一行時，只看這一行中間六成的高度（直排看寬度）：貼著行上下緣的格線不算進來
LOST_STEM = 0.6         #   和畫連在一起的元件，在那一段裡切出來的一截粗細 ≥ 這行字的六成才可能是字（小字的筆畫半寬約 1.4～2，1px 的線是 1）
LOST_CHROMA = 25        #   主色只看很深的（L < 40）或有顏色的（彩度 ≥ 25）：灰的多半是網點、排線的平均
HALO_L = 220            # 白邊（halo_chain）：主色裡夠白的那群（L ≥ 220，OpenCV 的 L 是 0～255）
HALO_INK = 0.15         #   白邊外 2px 內的深色筆畫 ≥ 白邊面積的 0.15 倍，才是字的白邊（量到的：漏掉的字 0.25 以上，夾在字框裡的白色的畫 0；樣本只有幾塊）
LEFT_MAX = 0.7          # 補過之後，框裡和外圈底色差很多的像素還有七成以上沒蓋到＝字沒擦到（一般漫畫最多 0.65）→ missed
RIM_INK = 0.2           # 筆畫只擦到一截（cut_strokes）：從底色往字色走兩成以上的像素算筆畫（壓淡的字約 0.25；白邊外的天空約 0.1）
RIM_NEAR = 24           #   筆畫外 2～4px 那圈 RIM_SHARE 以上和底色差 ≤ 24＝四周是同一個底色（泡裡，或字自己的白邊）
RIM_SHARE = 0.85
RIM_ALL = 0.95          #   遮罩裡的筆畫 95% 以上都是這樣才改（94 張裡外面也剩不少、但剩的是效果線或插畫的塊 ≤ 0.76）
RIM_LEFT = 0.5          #   沒擦到的筆畫長邊合計 ≥ 0.5 字（94 張裡只有要修的兩塊 0.7、1.8 達到，其餘符合上一條的 ≤ 0.19）
RIM_REACH = 0.5         #   字框外 0.5 字以內、又在對話框裡的也算：字框常少框最後半個字

# ink2 遮罩（masks.py）
CORE_FRAC_MIN = 0.01    # ink_core 候選留下面積佔框 1%～70% 才合格
CORE_FRAC_MAX = 0.7
INK2_CTX = 0.5          # ink2 視窗：框外擴 max(m, round(0.5f))
INK2_SMALL_MAX = 1.0    # 小而完整的元件：外接框長邊 ≤ 1.0f
INK2_TOPHAT = 0.35      # top-hat 核 max(5, 0.35f)
INK2_TH_WEAK = 40       # top-hat ≥ 40 的像素連成元件
INK2_TH_PEAK = 70       # 元件內 top-hat 最大值 ≥ max(70, 0.5×字筆畫 top-hat 第 90 百分位)
INK2_TH_REL = 0.5
INK2_FAINT_PEAK = 50    #   標音筆畫比正文細，峰值常只有正文的 0.33～0.5 倍（兩頁量到漏掉的 19 個元件 54～80）：這些元件旁邊
INK2_FAINT_REL = 0.3    #     （0.5 字內）的底都是平的（INK2_BLOB_FLAT；82 頁裡平的 ≤ 18.4、壓在畫上的 ≥ 24）就只可能是字，門檻降到 max(50, 0.3×)。
INK2_FAINT_NEAR = 0.5   #     只用在深色字：黑條上的白字放寬後遮罩會伸到條外的白紙
INK2_HALO_REACH = 0.5   # 白邊最多從字往外 max(6, round(0.5f))
INK2_HALO_FRAC = 0.5    # 離字 d px 那一圈「像白邊」的比例 < 0.5 的第一個 d＝白邊寬
INK2_BLOB_IN = 0.6      # 白邊自己成一塊、筆畫太細太淡沒被抓到的字（見 halo_blobs）：六成在框內、長邊 ≤ 1.5 字、
INK2_BLOB_MAX = 1.5     #   裡面夾著比白邊暗 INK2_BLOB_GAP 以上、合計 ≥ 0.3 字長的線
INK2_BLOB_GAP = 40
INK2_BLOB_LINE = 0.3
INK2_BLOB_FLAT = 20.0   #   整塊的底（字與候選以外）標準差 < 20 才找：底是畫的時候，白色的塊多半是畫（臉、衣服、紙）
INK2_BLOB_SIGMA = 8     #   「附近的底」用的模糊：σ 縮到這個值以上才縮小做（見 local_mean）
INK2_BLOB_HALO = 0.2    #   這一塊有白邊＝字（外擴後）的範圍裡 2 成以上像白邊，或緊貼字有一圈像白邊
INK2_SMALL_PARTIAL = 0.5  # 小而完整的元件和已選的字重疊、但重疊不到元件的一半時也收（試驗是「有重疊就不收」：
                          #   字底只抓到標音的幾個像素時，標音整個沒進遮罩、擦完留半個標音；cw-kingyo-p26 #4）

# crop 與貼回（crops.py）
GROUP_GAP = 32
CTX_MIN = 96
CTX_MULT = 1.0
MAX_SIDE = 1280
MULT = 8
FEATHER = 2
GRAY_P90 = 4            # 灰階 crop：遮罩外「各通道最大差」第 90 百分位 ≤ 4、第 99 百分位 ≤ 24
GRAY_P99 = 24

CKPT_KEY = 'gen_state_dict'     # lama_large_512px.ckpt 裡生成器權重的項目名
TELEA_RADIUS = 3


# ---------------------------------------------------------------------------
# 小工具
# ---------------------------------------------------------------------------
def _disk(r):
    r = max(0, int(r))
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def _dil(m, r):
    if r <= 0:
        return m.copy()
    return cv2.dilate(m.astype(np.uint8), _disk(r)) > 0


def _otsu(vals_u8):
    v = np.ascontiguousarray(vals_u8.reshape(-1, 1).astype(np.uint8))
    t, _ = cv2.threshold(v, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    return float(t)


def _clamp_box(b, W, H):
    """整數框夾在圖內（左上含右下不含）；壞框回 None。"""
    x1 = max(0, min(W, int(round(b[0]))))
    y1 = max(0, min(H, int(round(b[1]))))
    x2 = max(0, min(W, int(round(b[2]))))
    y2 = max(0, min(H, int(round(b[3]))))
    if x2 <= x1 or y2 <= y1:
        return None
    return [x1, y1, x2, y2]


def _forbid_window(win, others, own, keep=()):
    """別塊字框在視窗 win 內的聯集（視窗座標 bool），扣掉自己的成員框（兩框重疊的地方算自己的）；
    keep（這次不畫的塊的字框）是硬禁區：和自己的成員框重疊的地方也不算自己的（不畫的塊原圖一個像素都不動）。"""
    X1, Y1, X2, Y2 = win
    fb = np.zeros((Y2 - Y1, X2 - X1), bool)

    def put(rects, v):
        for b in rects:
            x1, y1, x2, y2 = max(X1, b[0]), max(Y1, b[1]), min(X2, b[2]), min(Y2, b[3])
            if x2 > x1 and y2 > y1:
                fb[y1 - Y1:y2 - Y1, x1 - X1:x2 - X1] = v
    put(others, True)
    put(own, False)
    put(keep, True)
    return fb


# ---------------------------------------------------------------------------
# 1. 單色填色（照 boxed_check.py 的 plan_block 重寫；只留填色要的部分，不是單色時改用 ink2）
# ---------------------------------------------------------------------------
def polarity(gray_box):
    """框內灰階 → (dark, 底色灰階, 墨水門檻)。dark＝字比底亮（黑底白字、紅泡白字）。
    底色＝框內灰階中位數。< DARK_BG 一律字比底亮；≥ MID_BG 一律字比底暗；中間調看離底 VOTE_GAP 以上、所在元件
    不碰框邊的亮／暗像素，兩邊都夠（≥ 框面積 0.5%）就取離底更遠（第 95 百分位）的那邊（黑字的粗白邊不會蓋過黑字）。"""
    bg = float(np.median(gray_box)) if gray_box.size else 255.0
    t_light = float(max(255 - INK_T, bg + BG_GAP))
    t_dark = float(min(INK_T, bg - BG_GAP))
    if bg < DARK_BG:
        return True, bg, t_light
    if bg < MID_BG and gray_box.size:
        h, w = gray_box.shape
        g = gray_box.astype(np.int16)
        far = {}
        for side, m, d in (('light', g > bg + VOTE_GAP, g - bg), ('dark', g < bg - VOTE_GAP, bg - g)):
            n, lab, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
            x, y, ww, hh = st[1:, 0], st[1:, 1], st[1:, 2], st[1:, 3]
            ok = np.concatenate([[False], (x > 0) & (y > 0) & (x + ww < w) & (y + hh < h)])
            sel = ok[lab]
            if sel.sum() >= 0.005 * h * w:
                far[side] = float(np.percentile(d[sel], 95))
        if 'light' in far and ('dark' not in far or far['light'] > far['dark']):
            return True, bg, t_light
    return False, bg, t_dark


def frame_ring(line, ink, box, grow=0, strict=False):
    """旁白小框的框線：成員框裡連成一圈、把框裡其他的墨都圍起來的元件（雙線框兩圈都算）。要在分字之前認：框比 GLYPH_MAX 個字短時，
    框線的長短粗細都像字，成員框又外擴過（PART_GROW），窄框不到 SPAN。「口、日、田」裡面沒有別的墨；「国、回」的部件大到佔滿裡面
    （RING_PART）。框裡只有一個字時和「国」分不開，照字算。line、box 同 split_ink_box；grow：box 是成員框外擴幾 px 來的（比大小用沒外擴的）。
    strict：底色判成黑的、反過來試時用，條件收緊（框線連到字框外的一律收緊）：黑底上的白色粗字（「番、円、画面」）反過來看也像白底黑框。
    回 (框線, 框內＝最裡面那圈圍起來的凸包)，視窗座標 bool，沒有就全 False。"""
    ring = np.zeros(line.shape, bool)
    room = ring.copy()
    x1, y1, x2, y2 = box
    bw, bh = x2 - x1 - 2 * grow, y2 - y1 - 2 * grow
    if min(bw, bh) <= 0:            # 貼頁邊的窄框：外擴的那邊被頁邊切掉，扣回去變成負的；這麼窄裝不下框線和字
        return ring, room
    n, lab, st, _ = cv2.connectedComponentsWithStats(line.astype(np.uint8), connectivity=8)
    own = np.zeros(line.shape, bool)
    own[max(0, y1 + grow):max(0, y2 - grow), max(0, x1 + grow):max(0, x2 - grow)] = True
    ink = ink & own
    area = np.bincount(lab[ink], minlength=n)
    wide = [i for i in range(1, n) if st[i, 2] >= RING_HOLE * bw and st[i, 3] >= RING_HOLE * bh]
    for i in sorted(wide, key=lambda k: int(st[k, 2]) * int(st[k, 3])):         # 由內往外：雙線框的外圈裡面是已認出的內圈
        comp = lab == i
        cx, cy, cw, ch = (int(v) for v in st[i, :4])
        outer = cx < x1 or cy < y1 or cx + cw > x2 or cy + ch > y2
        k = int(RING_GAP * min(cw, ch, bw, bh)) | 1        # 單數：閉合前後對齊
        wall = cv2.morphologyEx(np.pad(comp, k).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((k, k), np.uint8))[k:-k, k:-k]
        m, hl, hs, _ = cv2.connectedComponentsWithStats((wall == 0).astype(np.uint8), connectivity=4)
        around = (st[:, 0] <= cx) & (st[:, 1] <= cy) & (st[:, 0] + st[:, 2] >= cx + cw) & (st[:, 1] + st[:, 3] >= cy + ch)
        rest = int(area[1:][~around[1:]].sum())     # 框以外的墨；包在外面的（雙線框的外圈、框外的黑底）不算
        for j in range(1, m):
            hx, hy, hw, hh = (int(v) for v in hs[j, :4])
            if hx < max(1, x1) or hy < max(1, y1) or hx + hw > min(x2, line.shape[1] - 1) or hy + hh > min(y2, line.shape[0] - 1) \
                    or hw < RING_HOLE * bw or hh < RING_HOLE * bh:
                continue
            hull = np.zeros(line.shape, np.uint8)
            cs, _ = cv2.findContours((hl == j).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
            cv2.fillConvexPoly(hull, cv2.convexHull(np.concatenate(cs)), 1)
            hull = hull > 0
            if (ring & hull).any():
                if not outer:
                    ring |= comp
                break
            kids = np.unique(lab[hull & ink])
            kids = kids[(kids > 0) & (kids != i)]
            text = int(area[kids].sum())
            if not text or text < RING_ALL * rest:
                continue
            if (strict and max(hw, hh) < RING_LONG * min(hw, hh)) or \
                    ((outer or strict) and abs((bw - hw) - (bh - hh)) > RING_EVEN * min(hw, hh)):
                continue
            if int(st[kids, 2:4].max()) > RING_PART * max(hw, hh) or \
                    (len(kids) == 1 and max(hw, hh) <= RING_GLYPH * min(hw, hh)) or \
                    int((comp & ink & hull).sum()) > (RING_CLEAN if outer or strict else RING_JOIN) * text:
                continue
            ring |= comp
            room = cv2.erode(hull.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0      # 離框線留 1px（反鋸齒）
            break
    return ring, room


def split_ink_box(line, box, ring=None):
    """line：視窗裡的「線」（bool）；box：視窗座標的框。回 (glyph, art, f, edge)：字、畫面、估的字大小、被框切到的字候選。
    字＝元件整個在框內、不碰框邊、不是橫跨整個框、不是細線圍起來的、最長邊 ≤ GLYPH_MAX 字；
    字大小＝最大的三分之一個元件最長邊的中位數。ring（frame_ring 認出的框線）一律是畫面。"""
    x1, y1, x2, y2 = box
    n, lab, st, _ = cv2.connectedComponentsWithStats(line.astype(np.uint8), connectivity=8)
    if n <= 1:
        z = np.zeros(line.shape, bool)
        return z, z.copy(), 0.0, z.copy()
    x, y, w, h = st[1:, 0], st[1:, 1], st[1:, 2], st[1:, 3]
    inside = (x > x1) & (y > y1) & (x + w < x2) & (y + h < y2)
    bw, bh = x2 - x1, y2 - y1
    span = (w >= SPAN * bw) & (h >= SPAN * bh)
    dens = st[1:, 4] / np.maximum(1, w * h)
    ring_like = (w >= OUTLINE_FRAC * bw) & (h >= OUTLINE_FRAC * bh) & (dens < OUTLINE_DENS)
    side = np.maximum(w, h)
    text = ~span & ~ring_like
    if ring is not None and ring.any():
        text &= np.bincount(lab[ring], minlength=n)[1:] == 0
    ok = inside & text
    sizes = np.sort(side[ok & (side >= 3)])[::-1]
    if len(sizes) == 0:
        f = float(side[ok].max()) if ok.any() else 0.0
    else:
        f = float(np.median(sizes[:max(1, int(np.ceil(len(sizes) / 3.0)))]))
    ok = ok & (side <= GLYPH_MAX * max(f, 1.0))
    edge = np.zeros(len(ok), bool)
    if f > 0:
        o = EDGE_OUT * f
        edge = ~inside & text & (side <= EDGE_MAX * f) & \
            (x >= x1 - o) & (y >= y1 - o) & (x + w <= x2 + o) & (y + h <= y2 + o) & \
            (x < x2) & (y < y2) & (x + w > x1) & (y + h > y1)
    keep = np.concatenate([[False], ok])
    glyph = keep[lab]
    art = (lab > 0) & ~glyph
    edge_m = np.concatenate([[False], edge])[lab]
    return glyph, art, f, edge_m


def interior_mask(ink, art, glyph):
    """非墨水、扣掉畫面外擴 1px，4 連通分區；碰到字（外擴 1px）的區＝泡內。"""
    free = ~ink & ~_dil(art, 1)
    n, fl = cv2.connectedComponents(free.astype(np.uint8), connectivity=4)
    ids = np.unique(fl[_dil(glyph, 1) & free])
    ids = ids[ids > 0]
    if len(ids) == 0:
        return np.zeros(ink.shape, bool)
    return np.isin(fl, ids)


def accept_edge(line, glyph, art, edge_m):
    """被框切到的字的候選裡，和字在同一個泡內的（外擴 2px 碰到只用框內字算的泡內）併進字。"""
    if not edge_m.any():
        return glyph, art
    inter0 = _dil(interior_mask(line, art, glyph), 2)
    n, lab = cv2.connectedComponents(edge_m.astype(np.uint8), connectivity=8)
    hit = np.unique(lab[inter0 & edge_m])
    hit = hit[hit > 0]
    if len(hit) == 0:
        return glyph, art
    add = np.isin(lab, hit)
    return glyph | add, art & ~add


def rescue_outlined(line, ink, glyph, art, box, f):
    """字壓在頭髮、網點這種填滿的畫面邊上、只靠白邊隔開時會和畫面連成一個元件：「密的」畫面元件（線佔外接長方形
    ≥ DENSE_ART）裡，整個在框內、最長邊 ≤ GLYPH_MAX 字、外擴 1～3px 那圈 ≥ HALO_RING 是底色的墨水子元件改算字。"""
    empty = np.zeros(art.shape, bool)
    if f <= 0 or not art.any():
        return glyph, art, empty
    x1, y1, x2, y2 = box
    n, lab, st, _ = cv2.connectedComponentsWithStats(art.astype(np.uint8), connectivity=8)
    dens = st[:, 4] / np.maximum(1, st[:, 2] * st[:, 3])
    dense = np.zeros(n, bool)
    dense[1:] = dens[1:] >= DENSE_ART
    if not dense.any():
        return glyph, art, empty
    cand = dense[lab] & ink
    m, cl, cs, _ = cv2.connectedComponentsWithStats(cand.astype(np.uint8), connectivity=8)
    rescued = empty.copy()
    for i in range(1, m):
        x, y, w, h, a = (int(v) for v in cs[i])
        if not (x > x1 and y > y1 and x + w < x2 and y + h < y2) or max(w, h) > GLYPH_MAX * f or a < 4:
            continue
        sl = (slice(max(0, y - 4), y + h + 4), slice(max(0, x - 4), x + w + 4))
        c = cl[sl] == i
        ring = _dil(c, 3) & ~_dil(c, 1)
        if ring.sum() and float((ring & ~line[sl]).sum()) / float(ring.sum()) >= HALO_RING:
            rescued[sl] |= c
    if not rescued.any():
        return glyph, art, rescued
    return glyph | rescued, art & ~rescued, rescued


def frame_and_mass(ink, glyph, interior, region, fb, em, room):
    """region（成員框，bool）裡不是字的墨：回 (粗框線, 實心的畫, 框內＝底色區的凸包)，視窗座標 bool。
    旁白小框的字框常收緊到框線外緣，框線整圈落在成員框裡；細框線的墨比字少，5～6px 以上的就比字還多，會被當成
    「沒擦到的字」（FILL_MISS）、「量錯大小的字」（dots_hijacked）或「連到框線的筆畫」（joined_strokes）。
    - 框線：在框內底色區（interior 裡和字相連、最大的那區）的凸包外面，而且細（FRAME_MAX）。連到框線的字從框線伸進框裡，落在凸包裡面，
      不會被算進來。凹的框（雲朵形）凸包會蓋到框線，那部分照舊算墨。
    - 實心的畫：比字的筆畫粗得多（MASS_MIN）的地方，例如伸進字框的黑色人影。
    凸包外面如果還圍著別的字（FOREIGN：一半白底黑字、一半黑底白字的標題），兩個都不算——那邊的字真的沒擦到。
    room：frame_ring 已認出的框內，有就直接用（框線有斷口時底色區會漏到框外；雙線框兩圈中間的縫也不是別的字）。"""
    empty = np.zeros(ink.shape, bool)
    n, lab, st, _ = cv2.connectedComponentsWithStats(interior.astype(np.uint8), connectivity=4)
    if n <= 1:
        return empty, empty, empty
    main = room if room.any() else lab == 1 + int(np.argmax(st[1:, 4]))
    hull = np.zeros(ink.shape, np.uint8)
    cs, _ = cv2.findContours(main.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.fillConvexPoly(hull, cv2.convexHull(np.concatenate(cs)), 1)
    out = hull == 0
    n, lab, st, _ = cv2.connectedComponentsWithStats((~ink & ~_dil(hull > 0, 2)).astype(np.uint8), connectivity=4)   # 2px：底色區離框線留的那圈縫不算
    h, w = ink.shape
    x, y, ww, hh, a = (st[:, k] for k in range(5))
    foreign = (x > 0) & (y > 0) & (x + ww < w) & (y + hh < h) & (np.maximum(ww, hh) >= FOREIGN_SIDE * em) & \
        (np.bincount(lab[region], minlength=n) >= 0.6 * a)
    foreign[0] = False
    if not room.any() and a[foreign].sum() >= FOREIGN * max(1, int((glyph & ink).sum())):
        return empty, empty, empty
    dt = cv2.distanceTransform(ink.astype(np.uint8), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    n, lab = cv2.connectedComponents((ink & region & out & ~fb).astype(np.uint8), connectivity=8)
    thick = np.zeros(n, np.float32)
    np.maximum.at(thick, lab.ravel(), dt.ravel())
    thin = thick <= (np.inf if room.any() else FRAME_MAX * em + 1.0)      # 框線連著框外的黑底、排線時會很粗：認出框內了就不看粗細
    thin[0] = False
    ys, xs = np.nonzero(region)
    lim = MASS_MIN * min(int(xs.max() - xs.min()) + 1, int(ys.max() - ys.min()) + 1)
    core = dt > lim
    mass = empty
    if (core & region).any():       # 離粗的地方（dt > lim 的中心線）lim 以內的墨＝整個粗塊
        mass = ink & region & (cv2.distanceTransform((~core).astype(np.uint8), cv2.DIST_L2, cv2.DIST_MASK_PRECISE) <= lim + 1.5)
    return thin[lab], mass, ~out


def dots_hijacked(line, box, f, frame=None):
    """字大小 f 量到的是不是網點：框內整個在框裡、不橫跨整個框、不是細線圍起來的元件裡，比 GLYPH_MAX×f 長（所以不算字）
    的佔框內墨水 DOT_HIJACK 以上。網點的點數比字的筆畫多很多時，「最大三分之一個元件的中位數」會落在網點上：
    字被當成畫面留著、網點反而被當成字擦白。frame（frame_and_mass 的粗框線）不算墨水：框線本來就比字長。"""
    if f <= 0:
        return False
    x1, y1, x2, y2 = box
    n, lab, st, _ = cv2.connectedComponentsWithStats(line.astype(np.uint8), connectivity=8)
    x, y, w, h, a = (st[1:, k] for k in range(5))
    m = line
    if frame is not None and frame.any():
        m = line & ~_dil(frame, 1)
        a = np.bincount(lab[m], minlength=n)[1:]
    bw, bh = x2 - x1, y2 - y1
    ok = (x > x1) & (y > y1) & (x + w < x2) & (y + h < y2) & ~((w >= SPAN * bw) & (h >= SPAN * bh)) \
        & ~((w >= OUTLINE_FRAC * bw) & (h >= OUTLINE_FRAC * bh) & (a / np.maximum(1, w * h) < OUTLINE_DENS))
    big = ok & (np.maximum(w, h) > GLYPH_MAX * max(f, 1.0))
    return bool(a[big].sum() >= DOT_HIJACK * max(1, int(m[y1:y2, x1:x2].sum())))


def joined_strokes(ink, glyph, own, fb, em, frame):
    """手寫大字的筆畫連到對話框框線時，整個字和框線是同一個元件、被當成畫面留著（cw-shimmai-p23「えっ」）。
    框線比字的筆畫細：量同一個元件在成員框外 JOIN_BAND px 內的半寬當框線粗細，成員框裡半寬比它多 JOIN_THICK 以上的
    像素當種子、長回整條筆畫。只在填色範圍漏掉大半墨水（FILL_MISS）時用。
    粗的不一定是筆畫：黑底白字時整片白底、伸進字框的黑色人影也比框線粗，塗掉就是一大塊黑或白。成員框裡最粗的地方超過
    JOIN_MAX 字的元件整個不用（只濾掉粗的像素不夠：粗塊的邊緣照樣會當種子長回去）。frame（粗框線）也不是筆畫。
    回視窗座標 bool；字和框線一樣粗、分不出來就回全 False。"""
    empty = np.zeros(ink.shape, bool)
    n, lab = cv2.connectedComponents(ink.astype(np.uint8), connectivity=8)
    ids = np.unique(lab[own & ink & ~glyph & ~fb])
    ids = ids[ids > 0]
    if len(ids) == 0:
        return empty
    dt = cv2.distanceTransform(ink.astype(np.uint8), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    thick = np.zeros(n, np.float32)
    np.maximum.at(thick, lab[own & ~fb], dt[own & ~fb])
    ids = ids[thick[ids] <= JOIN_MAX * em]
    if len(ids) == 0:
        return empty
    comp = np.isin(lab, ids)
    ridge = comp & (dt >= cv2.dilate(dt, np.ones((3, 3), np.uint8)) - 1e-6)
    band = ridge & ~own & _dil(own, JOIN_BAND)
    w = float(np.median(dt[band])) if band.any() else 1.0
    usable = comp & own & ~fb & ~frame
    seed = usable & (dt > w + JOIN_THICK)
    if not seed.any():
        return empty
    return _dil(seed, int(math.ceil(w)) + 1) & usable


def closed_plate(interior, base, sub):
    """框外字其實在一個封閉的單色小框裡（人物名牌、頁邊廣告欄）：和字相連的底（interior）不碰視窗邊、
    底色（base 的像素）標準差 < PLATE_SPREAD。框外一圈的墨水是小框的框線和外面的畫，字沒有壓在畫上。
    回 (底色 uint8×3, 標準差, 像素 N×3) 或 None。"""
    if not interior.any() or interior[0].any() or interior[-1].any() or interior[:, 0].any() or interior[:, -1].any():
        return None
    if int(base.sum()) < RING_MIN:
        return None
    px = sub[base]
    spread = float(np.std(px.astype(np.float32), axis=0).max())
    if spread >= PLATE_SPREAD:
        return None
    return np.round(np.median(px, axis=0)).astype(np.uint8), spread, px


def bubble_room(raw, glyph):
    """對話框裡面＝和字接觸最多的那一片底（raw，4 連通），連同被它包住的洞。框線反鋸齒在泡外留下的 1～2px 雜點也算在 glyph 裡，
    interior_mask 會因此把整片泡外的天空算成泡內；這裡只認字最多的那一片。回視窗座標 bool（沒有就全 False）。"""
    n, lab = cv2.connectedComponents(raw.astype(np.uint8), connectivity=4)
    hit = np.bincount(lab[_dil(glyph, 1) & raw], minlength=n)
    hit[0] = 0
    if not hit.any():
        return np.zeros(raw.shape, bool)
    main = lab == int(np.argmax(hit))
    n, lab = cv2.connectedComponents((~main).astype(np.uint8), connectivity=8)
    hole = np.ones(n, bool)
    hole[0] = False
    for v in (lab[0], lab[-1], lab[:, 0], lab[:, -1]):
        hole[v] = False
    return main | hole[lab]


def fill_harm(sub, E, glyph, color):
    """整塊填 color 會蓋掉多少底圖：填色範圍 E 裡不是字（glyph 外擴 HARM_NEAR 以外）、又和 color 差 NEAR_TOL 以上的比例。"""
    off = np.abs(sub.astype(np.int16) - color.astype(np.int16)).max(axis=2) > NEAR_TOL
    return float((E & off & ~_dil(glyph, HARM_NEAR)).sum()) / max(1, int(E.sum()))


def plan_fill(rgb, gray, box, free=False, others=(), own=(), grow=PART_GROW, keep=(), framed=False, font=0):
    """一個成員框的填色判斷。box：整數框（原圖座標）。free＝kind 'free'（看框外一圈）。
    grow：找墨水前框四邊先外擴幾 px（產品的框收緊過，照試驗對貼字的 ctd 框的做法外擴 8；試驗的 ogkalu 框是 0）。
    framed：這塊有偵測到對話框（只有這樣才分得開連到框線的筆畫：沒有框時字框常直接壓在框線上，會連框線一起擦破）。
    font：這塊的字級（分塊量的）；和這裡量到的 f 取大的當「一個字」（筆畫連到框線時 f 只量到旁邊的小字），用來分筆畫、框線與畫。
    回 dict：win（視窗）、status 'fill'|'nofill'|'noglyph'、solid、spread、color（uint8×3 或 None）、ringPx（N×3，判底色的像素）、
    E（填色範圍，視窗座標 bool；已扣別塊字框）、dark（字比底亮）、glyph、inkpx（字的墨水像素 RGB，N×3）、f。"""
    H, W = gray.shape
    bx1, by1, bx2, by2 = box
    bx1, by1, bx2, by2 = max(0, bx1 - grow), max(0, by1 - grow), min(W, bx2 + grow), min(H, by2 + grow)
    X1, Y1 = max(0, bx1 - WIN_MARGIN), max(0, by1 - WIN_MARGIN)
    X2, Y2 = min(W, bx2 + WIN_MARGIN), min(H, by2 + WIN_MARGIN)
    win = [X1, Y1, X2, Y2]
    g = gray[Y1:Y2, X1:X2]
    sub = rgb[Y1:Y2, X1:X2]
    lb = (bx1 - X1, by1 - Y1, bx2 - X1, by2 - Y1)
    fb = _forbid_window(win, others, own, keep)
    dark, bg, t = polarity(gray[by1:by2, bx1:bx2])
    ink = (g > t) if dark else (g < t)
    # 分元件用「線」＝離底色 BG_GAP 以上的像素（含反鋸齒、淡灰線；細框線被反鋸齒切成一段段墨水時整條仍是一個元件）
    line = ((g > bg + BG_GAP) if dark else (g < bg - BG_GAP)) | ink
    ring, room = frame_ring(line, ink, lb, grow)
    if dark and not ring.any():
        # 粗框佔掉大半個字框時底色會判成黑的：框裡其實是淺底就照框裡的判
        r2, m2 = frame_ring(g < 255 - BG_GAP, g < INK_T, lb, grow, True)
        if r2.any():
            d2, b2, t2 = polarity(g[m2].reshape(1, -1))
            if not d2:
                ring, room, dark, bg, t = r2, m2, d2, b2, t2
                ink = g < t
                line = (g < bg - BG_GAP) | ink
    glyph, art, f, edge_m = split_ink_box(line, lb, ring)
    if glyph.any():
        glyph, art = accept_edge(line, glyph, art, edge_m)
    glyph, art, rescued = rescue_outlined(line, ink, glyph, art & ~ring, lb, f)
    if ring.any():                  # 框外的網點、畫不是這塊的字
        out = (glyph & ~_dil(room, 2)) | ring
        glyph, art = glyph & ~out, art | out
    shape = g.shape
    empty = np.zeros(shape, bool)
    plan = {'win': win, 'dark': bool(dark), 'f': f, 'glyph': glyph, 'solid': False, 'spread': None, 'color': None,
            'ringPx': np.zeros((0, 3), np.uint8), 'E': empty, 'inkpx': sub[glyph & ink & ~fb], 'status': 'noglyph', 'joined': False, 'frame': None, 'strokes': None}
    if not glyph.any():
        return plan
    art_ink = art & ink
    art2 = _dil(art, ART_GUARD)
    interior = interior_mask(line, art, glyph)
    # 判底色的範圍不扣淡的線（漸層、淡網點要讓它判成不是單色）
    ai2 = _dil(art_ink, ART_GUARD)
    interior_raw = interior_mask(ink, art_ink, glyph)
    ys, xs = np.nonzero(glyph)
    pad = max(2, int(round(ERASE_PAD * f)))
    # 擦除長方形夾在「框 ∪ 字的外接長方形」裡（被框切到的字伸出框外的部分也要擦）
    cx1, cy1 = min(lb[0], int(xs.min())), min(lb[1], int(ys.min()))
    cx2, cy2 = max(lb[2], int(xs.max()) + 1), max(lb[3], int(ys.max()) + 1)
    rx1, ry1 = max(cx1, int(xs.min()) - pad), max(cy1, int(ys.min()) - pad)
    rx2, ry2 = min(cx2, int(xs.max()) + 1 + pad), min(cy2, int(ys.max()) + 1 + pad)
    rectm = np.zeros(shape, bool)
    rectm[ry1:ry2, rx1:rx2] = True
    gd2 = _dil(glyph, 2)
    E = rectm & (interior | gd2) & ~art2 & ~fb
    own_m = np.zeros(shape, bool)
    own_m[max(0, box[1] - Y1):box[3] - Y1, max(0, box[0] - X1):box[2] - X1] = True
    em = min(max(f, float(font)), box[2] - box[0], box[3] - box[1])
    grown_m = np.zeros(shape, bool)
    grown_m[lb[1]:lb[3], lb[0]:lb[2]] = True
    frame, mass, inner = frame_and_mass(ink, glyph, interior, grown_m, fb, em, room)
    if ring.any():
        plan['frame'] = _dil(frame & ring, 1)
    own_ink = own_m & ink & ~fb
    text_ink = own_ink & ~frame & ~mass
    # 認出框線，或不是字的墨多到會讓下面判錯＝框線整圈落在字框裡（框線可能連著框外的黑底，一起算進 mass）：這時才把框內交給排版。
    # 細框線、框線離字遠的照舊；字的筆畫連到框線的（joined）也照舊：那是大對話框，框內要整個給排版
    tight = (frame | mass).any() and (ring.any() or float((own_ink & ~E).sum()) >= FILL_MISS * int(own_ink.sum()) or dots_hijacked(line, lb, f))
    miss = float((text_ink & ~E).sum()) / max(1, int(text_ink.sum()))
    # 小框的框線常落在成員框最外緣（框收緊到墨跡時把框線也算進去）：判小框時不看成員框最外 PLATE_EDGE 個字那一圈
    r_in = max(3, int(round(PLATE_EDGE * f)))
    core_ink = np.zeros(shape, bool)
    core_ink[box[1] - Y1 + r_in:max(0, box[3] - Y1 - r_in), box[0] - X1 + r_in:max(0, box[2] - X1 - r_in)] = True
    core_ink &= own_ink
    if ring.any():
        core_ink &= ~frame
    in_ink = core_ink if core_ink.any() else own_ink
    miss_in = float((in_ink & ~E).sum()) / max(1, int(in_ink.sum()))
    e = max(3, int(round(0.5 * f)))
    ring_ink_pct = None
    if free:
        ringm = np.zeros(shape, bool)
        ringm[max(0, lb[1] - e):lb[3] + e, max(0, lb[0] - e):lb[2] + e] = True
        ringm[lb[1]:lb[3], lb[0]:lb[2]] = False
        ringm &= ~fb
        srcs = [ringm & ~ink & ~ai2 & ~gd2]
        ring_ink_pct = 100.0 * float((ringm & ink).sum()) / max(1, int(ringm.sum()))
    else:
        ringm = np.zeros(shape, bool)
        ringm[max(0, ry1 - e):ry2 + e, max(0, rx1 - e):rx2 + e] = True
        ringm &= ~rectm
        base = interior_raw & ~ink & ~ai2 & ~fb
        srcs = [ringm & base, base & ~rectm, rectm & base & ~gd2]
    solid, spread, color, px = False, None, None, plan['ringPx']
    for m in srcs:
        if int(m.sum()) >= RING_MIN:
            px = sub[m]
            spread = float(np.std(px.astype(np.float32), axis=0).max())
            color = np.round(np.median(px, axis=0)).astype(np.uint8)
            solid = spread < SOLID_SPREAD
            break
    if solid and int(color.min()) < 235 and int(color.max()) > 25 and spread >= MID_SPREAD:
        solid = False
    if free and ring_ink_pct is not None and ring_ink_pct >= FREE_RING_INK:
        solid = False
    if not free and solid and dots_hijacked(line, lb, f, frame):
        solid = False
    if not free and not solid and not dots_hijacked(line, lb, f, frame):
        # 橢圓泡：只看框裡面、改看同色的比例。填色範圍也跟著限在框裡，泡外不會被塗到
        room = bubble_room(interior_raw, glyph)
        g_in = glyph & room
        ground = room & ~ink & ~ai2 & ~_dil(g_in, HARM_NEAR) & ~fb
        for m in (ringm & ground, ground & rectm, ground):
            if int(m.sum()) < RING_MIN:
                continue
            c = np.round(np.median(sub[m], axis=0)).astype(np.uint8)
            same = m & (np.abs(sub.astype(np.int16) - c.astype(np.int16)).max(axis=2) <= NEAR_TOL)
            t_in = text_ink & room
            lost = float((t_in & ~E).sum()) / max(1, int(t_in.sum()))
            if int(same.sum()) >= max(RING_MIN, ROOM_SAME * int(m.sum())) and lost < JOIN_MISS and \
                    fill_harm(sub, E & room, g_in, c) <= ROOM_HARM:
                solid, color, px, miss = True, c, sub[same], lost
                spread = float(np.std(px.astype(np.float32), axis=0).max())
                E, glyph = E & room, g_in
                # 靠近框線的字，筆畫常被反鋸齒的淡線連到框線、整個算成畫面：夠深的像素（字和底的差的六成）沒有連到框線的照樣擦
                deep = np.abs(g.astype(np.float32) - bg)
                deep = ink & (deep >= 0.6 * (float(np.median(deep[g_in & ink])) if (g_in & ink).any() else BG_GAP))
                n_k, lab_k, st_k, _ = cv2.connectedComponentsWithStats(deep.astype(np.uint8), connectivity=8)
                a_k = np.bincount(lab_k[grown_m], minlength=n_k) >= st_k[:, 4]
                a_k &= np.maximum(st_k[:, 2], st_k[:, 3]) <= EDGE_MAX * em
                a_k[0] = False
                a_k[np.unique(lab_k[fb])] = False
                for k in np.nonzero(a_k)[0]:            # 四周 3px 有一半以上在框裡
                    kx, ky, kw, kh = (int(v) for v in st_k[k, :4])
                    ks = (slice(max(0, ky - 4), ky + kh + 4), slice(max(0, kx - 4), kx + kw + 4))
                    kc = lab_k[ks] == k
                    kr = _dil(kc, 3) & ~_dil(kc, 1)
                    a_k[k] = 2 * int((kr & room[ks]).sum()) >= int(kr.sum())
                near_art = a_k[lab_k] & ~E
                if near_art.any():
                    other = deep & ~a_k[lab_k]
                    E = E | (_dil(near_art, 2) & ~_dil(other, 1) & ~fb)
                plan.update(glyph=glyph, inkpx=sub[glyph & ink & ~fb])
            break
    plate = None
    if free and not solid and miss_in <= PLATE_MISS:
        plate = closed_plate(interior_raw, interior_raw & ~ink & ~ai2 & ~gd2 & ~fb, sub)
        if plate is not None:
            solid = True
            color, spread, px = plate
    if free and solid and plate is None:
        # 產品的框是收緊過的（四邊只留 3px），緊貼框外那一圈常落在字的白邊上、量不到底下的細網點；
        # 試驗量的是沒收緊的模型框。所以框外再隔 FREE_FAR_GAP 字量第二圈，兩圈都要是同一個單色才填。
        gap = max(3, int(round(FREE_FAR_GAP * f)))
        far = np.zeros(shape, bool)
        far[max(0, lb[1] - gap - e):lb[3] + gap + e, max(0, lb[0] - gap - e):lb[2] + gap + e] = True
        far[max(0, lb[1] - gap):lb[3] + gap, max(0, lb[0] - gap):lb[2] + gap] = False
        far &= ~fb
        mfar = far & ~ink & ~ai2 & ~gd2
        if int(far.sum()) and 100.0 * float((far & ink).sum()) / int(far.sum()) >= FREE_RING_INK:
            solid = False
        elif int(mfar.sum()) >= RING_MIN:
            pf = sub[mfar]
            sf = float(np.std(pf.astype(np.float32), axis=0).max())
            cf = np.round(np.median(pf, axis=0)).astype(np.int16)
            mid = int(cf.min()) < 235 and int(cf.max()) > 25
            if sf >= (MID_SPREAD if mid else SOLID_SPREAD) or \
                    int(np.abs(cf - color.astype(np.int16)).max()) > PART_COLOR_TOL:
                solid = False
    if solid and miss < FILL_MISS and fill_harm(sub, E, glyph, color) >= FILL_HARM:
        solid = False
        plan['strokes'] = gd2 & E       # 改走補圖時，這裡認得的字（標音、淡色的字）也要進遮罩
    if solid and not free and framed and miss >= FILL_MISS:
        js = joined_strokes(ink, glyph, own_m, fb, em, frame)
        if js.any():
            # 筆畫外擴 2px（反鋸齒）；框線本身（成員框外的同一個元件）不在裡面，相接的地方留 1px 以內的小缺口
            E = E | (_dil(js, 2) & own_m & ~fb & ~(art & ink & ~_dil(js, 1)))
            plan['inkpx'] = sub[(js | glyph) & ink & ~fb]
            miss = float((text_ink & ~E).sum()) / max(1, int(text_ink.sum()))
            plan['joined'] = True
            # 分得開時，筆畫擦掉後剩下的小碎塊（筆畫轉角、飛白；整塊在成員框裡、緊鄰這些筆畫、不連框線）一起擦。
            # 不算進 miss：分不開的字會碎成一段段，補擦這些只會讓「擦不乾淨」看起來像擦到了
            rem = ink & ~E & ~fb
            n_r, lab_r = cv2.connectedComponents(rem.astype(np.uint8), connectivity=8)
            out_n = np.bincount(lab_r[rem & ~own_m], minlength=n_r)
            near_n = np.bincount(lab_r[rem & _dil(js, 4)], minlength=n_r)
            bits = rem & (out_n == 0)[lab_r] & (near_n > 0)[lab_r]
            if miss < JOIN_MISS and bits.any():
                E = E | (_dil(bits, 2) & own_m & ~fb & ~(art & ink & ~_dil(js | bits, 1)))
    ruby = empty
    if solid and not free:
        own = own_m
        ruby = ruby_parts(ink, line, glyph, art, interior, own, f, np.abs(g.astype(np.int16) - int(round(bg))))
        if ruby.any():
            # 標音本身外擴 1px（不含畫面）＋標音外接框裡、貼著標音 1px 的畫面淡線（把標音和框線連起來的反鋸齒）；
            # 都不碰畫面墨水外擴 ART_GUARD px、別塊字框，也不出這個成員框
            r1 = _dil(ruby, 1)
            hull = np.zeros(shape, bool)
            n_r, lab_r, st_r, _ = cv2.connectedComponentsWithStats(_dil(ruby, 2).astype(np.uint8), connectivity=8)
            for k in range(1, n_r):
                hx, hy, hw, hh = (int(v) for v in st_r[k, :4])
                hull[hy:hy + hh, hx:hx + hw] = True
            add = ((r1 & ~art) | (r1 & art & ~ink & hull)) & ~_dil(art & ink, ART_GUARD) & ~fb & own
            E = E | add
    plan.update(solid=bool(solid), spread=spread, color=color, ringPx=px, E=E if solid else empty,
                status='fill' if solid else 'nofill', ringInkPct=ring_ink_pct, ruby=ruby, miss=miss, missIn=miss_in, inner=inner if solid and tight and not plan['joined'] else None)
    return plan


def ruby_parts(ink, line, glyph, art, interior, own, f, contrast):
    """填色時貼框線的標音（本包 Fix1 自訂，第一版）。
    現象：標音小字貼著對話框框線時，反鋸齒的淡線（離底 BG_GAP 以上、還不到墨水門檻）把標音的幾筆和框線連成同一個
    「線」元件、被算成畫面；擦除範圍又扣掉畫面外擴 ART_GUARD px，標音其餘幾筆也落在裡面，整個字留在圖上
    （cw-kaito-p08「全部」的「ぶ」）。
    標音（回傳的元件）＝字（glyph）裡的小元件，條件全部要中（拿不準就不加擦）：
      - 最長邊 ≤ RUBY_SIDE 字、面積 ≥ RUBY_MIN_PX；整個落在正文墨跡（較大的字元件）外擴 RUBY_NEAR 字以內、也在成員框（own，
        沒外擴的收緊框）裡；
      - 同一種墨：元件最深的像素和底的差 ≥ 正文墨水和底的差（中位數）− RUBY_INK_GAP（速度線、排線的尖端多半較淡）；
      - 在泡內：外擴 RUBY_RING_IN～RUBY_RING_OUT px 那圈不是線的像素，落在泡外的 ≤ RUBY_OUTSIDE（框線另一側的排線擋掉）。
    呼叫端（plan_fill）加擦的範圍：標音外擴 1px 裡不是畫面的像素＋標音外接框裡、貼著標音 1px 的畫面淡線；
    一律不碰畫面墨水外擴 ART_GUARD px、別塊字框，也不出成員框。只限填色（單色底）的框內字。
    56 頁實測（out 用產品分塊）：改到的塊 4 個（kaito-p08 的「ぶ」與「！」的點、另 3 塊 1～2 px 的殘點），沒有擦到框線或畫。
    回視窗座標 bool。"""
    empty = np.zeros(glyph.shape, bool)
    if f <= 0 or not glyph.any():
        return empty
    n, lab, st, _ = cv2.connectedComponentsWithStats(glyph.astype(np.uint8), connectivity=8)
    side = np.maximum(st[:, 2], st[:, 3])
    small = np.zeros(n, bool)
    small[1:] = (side[1:] <= RUBY_SIDE * f) & (st[1:, 4] >= RUBY_MIN_PX)
    big = np.zeros(n, bool)
    big[1:] = ~small[1:] & (side[1:] > RUBY_SIDE * f)
    if not small.any() or not big.any():
        return empty
    body = big[lab] & ink
    if not body.any():
        return empty
    ink_c = float(np.median(contrast[body]))
    near = _dil(body, max(1, int(round(RUBY_NEAR * f)))) & own
    art1 = _dil(art, 1)
    out = empty.copy()
    h0, w0 = glyph.shape
    r = RUBY_RING_OUT
    for i in np.nonzero(small)[0]:
        x, y, w, h = (int(v) for v in st[i, :4])
        sl = (slice(max(0, y - r - 1), min(h0, y + h + r + 1)), slice(max(0, x - r - 1), min(w0, x + w + r + 1)))
        c = lab[sl] == i
        if (c & ~near[sl]).any():
            continue
        if float(contrast[sl][c].max()) < ink_c - RUBY_INK_GAP:
            continue
        ring = _dil(c, r) & ~_dil(c, RUBY_RING_IN) & ~line[sl]
        nb = int(ring.sum())
        if not nb or int((ring & ~interior[sl] & ~art1[sl]).sum()) > RUBY_OUTSIDE * nb:
            continue
        out[sl] |= c
    return out


# ---------------------------------------------------------------------------
# 2. ink2 遮罩：只蓋筆畫（含標音、刪節號、白邊）。照 masks.py 的 ink_core＋ink2_core 重寫（視窗座標）
# ---------------------------------------------------------------------------
def _clean(fg, inbox, f):
    """候選前景 → 留下的字元件：8 連通；碰視窗邊的丟；落在框內 < 60% 的丟；面積 < max(6, 0.02f²) 的小元件
    只有離留下的大元件 0.25f 內才留。回 (kept, 全部前景面積, 留下面積)。"""
    h, w = fg.shape
    n, lab, st, _ = cv2.connectedComponentsWithStats(fg.astype(np.uint8), connectivity=8)
    if n <= 1:
        return np.zeros_like(fg), 0, 0
    xs, ys, ws, hs, area = st[:, 0], st[:, 1], st[:, 2], st[:, 3], st[:, 4]
    touch = (xs == 0) | (ys == 0) | (xs + ws >= w) | (ys + hs >= h)
    inb = np.bincount(lab[inbox].ravel(), minlength=n)
    ok = (~touch) & (inb >= 0.6 * area)
    ok[0] = False
    amin = max(6.0, 0.02 * f * f)
    big = ok & (area >= amin)
    small = ok & (area < amin)
    kept = big[lab]
    if small.any() and kept.any():
        near = _dil(kept, max(1, int(round(0.25 * f))))
        hit = np.bincount(lab[near].ravel(), minlength=n) > 0
        kept |= (small & hit)[lab]
    return kept, int(area[1:].sum()), int(kept.sum())


def _attach(kept, fg, inbox, f):
    """描邊：fg 裡不碰視窗邊、≥60% 在框內、和 kept 相距 ≤ 2px、外接框不超出 kept 外接框外擴 max(4, 0.3f) 的元件。"""
    if not kept.any():
        return np.zeros_like(kept)
    h, w = fg.shape
    n, lab, st, _ = cv2.connectedComponentsWithStats(fg.astype(np.uint8), connectivity=8)
    if n <= 1:
        return np.zeros_like(kept)
    xs, ys, ws, hs, area = st[:, 0], st[:, 1], st[:, 2], st[:, 3], st[:, 4]
    touch = (xs == 0) | (ys == 0) | (xs + ws >= w) | (ys + hs >= h)
    inb = np.bincount(lab[inbox].ravel(), minlength=n)
    ky, kx = np.nonzero(kept)
    e = max(4, int(round(0.3 * f)))
    inside = (xs >= kx.min() - e) & (ys >= ky.min() - e) & (xs + ws <= kx.max() + 1 + e) & (ys + hs <= ky.max() + 1 + e)
    hit = np.bincount(lab[_dil(kept, 2)].ravel(), minlength=n) > 0
    ok = (~touch) & (inb >= 0.6 * area) & inside & hit
    ok[0] = False
    return ok[lab] & ~kept


def _fill_holes(kept, f):
    """不連到視窗邊、面積 < (0.6f)² 的洞補起來（口字的內部、描邊和字之間的縫）。"""
    h, w = kept.shape
    n, lab, st, _ = cv2.connectedComponentsWithStats((~kept).astype(np.uint8), connectivity=4)
    if n <= 1:
        return kept
    xs, ys, ws, hs, area = st[:, 0], st[:, 1], st[:, 2], st[:, 3], st[:, 4]
    touch = (xs == 0) | (ys == 0) | (xs + ws >= w) | (ys + hs >= h)
    fill = (~touch) & (area < (0.6 * f) ** 2)
    fill[0] = False
    return kept | fill[lab]


def ink_core(rgb, box, f):
    """像素級字遮罩（沒用任何模型）。視窗＝框外擴 m＝max(4, round(0.25f))。三個候選前景（σ1.2 模糊後到視窗最外 2px
    一圈 Lab 中位數的距離 Otsu（下限 30）、灰階 Otsu 以下、以上），各自 _clean，挑「留下面積 ÷ 全部前景」最高的
    （佔框 1%～70% 才合格；bgdist 和最高的差 0.1 內就用 bgdist）；再併描邊、補洞。
    回 (kept 視窗座標 bool 或 None（三個都不合格）, 視窗)。"""
    H, W = rgb.shape[:2]
    m = max(4, int(round(0.25 * f)))
    x0, y0, x1, y1 = box
    X0, Y0, X1, Y1 = max(0, x0 - m), max(0, y0 - m), min(W, x1 + m), min(H, y1 + m)
    sub = rgb[Y0:Y1, X0:X1]
    h, w = sub.shape[:2]
    inbox = np.zeros((h, w), bool)
    inbox[y0 - Y0:y1 - Y0, x0 - X0:x1 - X0] = True
    border = np.ones((h, w), bool)
    if h > 4 and w > 4:
        border[2:-2, 2:-2] = False
    blur = cv2.GaussianBlur(sub, (0, 0), 1.2)
    lab = cv2.cvtColor(blur, cv2.COLOR_RGB2LAB).astype(np.float32)
    bgc = np.median(lab[border], axis=0)
    d8 = np.clip(np.sqrt(((lab - bgc) ** 2).sum(axis=2)), 0, 255).astype(np.uint8)
    t1 = max(30.0, _otsu(d8))
    gray = cv2.cvtColor(sub, cv2.COLOR_RGB2GRAY)
    tg = _otsu(gray)
    cands = (('bgdist', d8 > t1), ('dark', gray <= tg), ('light', gray > tg))
    barea = max(1, int(inbox.sum()))
    valid = {}
    for k, fg in cands:
        kept, n_fg, n_kept = _clean(fg, inbox, f)
        frac = n_kept / barea
        interior = n_kept / n_fg if n_fg else 0.0
        if CORE_FRAC_MIN <= frac <= CORE_FRAC_MAX:
            valid[k] = (kept, interior)
    if not valid:
        return None, [X0, Y0, X1, Y1]
    best = max(valid, key=lambda k: valid[k][1])
    if 'bgdist' in valid and valid['bgdist'][1] >= valid[best][1] - 0.1:
        best = 'bgdist'
    kept = valid[best][0].copy()
    for _, fg in cands:
        kept |= _attach(kept, fg, inbox, f)
    return _fill_holes(kept, f), [X0, Y0, X1, Y1]


def _drop_forbidden(kept, fb, frac=0.5):
    """kept 裡一半以上落在別塊框內的元件整個丟掉（不切半個字）。"""
    if not kept.any() or not fb.any():
        return kept
    n, lab = cv2.connectedComponents(kept.astype(np.uint8), connectivity=8)
    area = np.bincount(lab.ravel(), minlength=n)
    inf = np.bincount(lab[fb].ravel(), minlength=n)
    bad = inf > frac * area
    bad[0] = False
    if not bad.any():
        return kept
    return kept & ~bad[lab]


def _small_complete(gray, dark_text, inbox, fb, kept, f):
    """小而完整的墨跡元件（標音、濁點、刪節號的每一點）。σ1.0 模糊灰階的 top-hat（黑字用 black-hat，核 max(5, 0.35f)）
    ≥ 40 連成元件、元件峰值 ≥ max(70, 0.5×字筆畫 top-hat p90)；不碰視窗邊、≥60% 在框（外擴 2）內、長邊 ≤ 1.0f、
    不是細長線、一半以上在別框的不收、和已選的字重疊到元件一半以上的不另收（不到一半的照收，見 INK2_SMALL_PARTIAL）。框外同類小元件每 (0.5f)² 超過 1 個且 ≥ 5 個（網點）時，
    峰值門檻提到框外 p90＋20。平的底上淡而細的標音另外放寬（INK2_FAINT_PEAK）。"""
    h, w = gray.shape
    g = cv2.GaussianBlur(gray, (0, 0), 1.0)
    k = max(5, int(round(INK2_TOPHAT * f)) | 1)
    ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    th = (cv2.morphologyEx(g, cv2.MORPH_CLOSE, ker) - g) if dark_text else (g - cv2.morphologyEx(g, cv2.MORPH_OPEN, ker))
    weak = th >= INK2_TH_WEAK
    n, lab, st, _ = cv2.connectedComponentsWithStats(weak.astype(np.uint8), connectivity=8)
    if n <= 1:
        return np.zeros_like(weak)
    pk_lim = float(INK2_TH_PEAK)
    if kept.any():
        pk_lim = max(pk_lim, INK2_TH_REL * float(np.percentile(th[kept], 90)))
    xs, ys, ws, hs, area = st[:, 0], st[:, 1], st[:, 2], st[:, 3], st[:, 4]
    touch = (xs == 0) | (ys == 0) | (xs + ws >= w) | (ys + hs >= h)
    peak = np.zeros(n, np.float32)
    np.maximum.at(peak, lab.ravel(), th.ravel().astype(np.float32))
    inb = np.bincount(lab[inbox].ravel(), minlength=n)
    inf = np.bincount(lab[fb].ravel(), minlength=n) if fb.any() else np.zeros(n, np.int64)
    ink = np.bincount(lab[kept].ravel(), minlength=n) if kept.any() else np.zeros(n, np.int64)
    L = np.maximum(ws, hs)
    S = np.minimum(ws, hs)
    line = (L >= 0.5 * f) & (L >= 4 * S)
    shape_ok = (~touch) & (L <= INK2_SMALL_MAX * f) & ~line & (area >= 3) & (peak >= pk_lim)
    ok = shape_ok & (inb >= 0.6 * area) & (inf <= 0.5 * area) & (ink < INK2_SMALL_PARTIAL * area)
    ok[0] = False
    outside = shape_ok & (inb == 0) & (inf == 0)
    outside[0] = False
    lim = max(INK2_FAINT_PEAK, INK2_FAINT_REL * float(np.percentile(th[kept], 90))) if kept.any() and dark_text else pk_lim
    if lim < pk_lim:
        faint = (~touch) & (L <= INK2_SMALL_MAX * f) & ~line & (area >= 3) & (peak >= lim) & \
            (inb >= 0.6 * area) & (inf <= 0.5 * area) & (ink < INK2_SMALL_PARTIAL * area)
        faint[0] = False
        rest = _dil((faint & ~ok)[lab], max(4, int(round(INK2_FAINT_NEAR * f)))) & ~_dil(kept | faint[lab], 3)
        if rest.sum() >= RING_MIN and float(gray[rest].std()) < INK2_BLOB_FLAT:
            ok |= faint
    ring_px = int((~inbox).sum())
    dens = float(outside.sum()) / max(1.0, ring_px / max(1.0, (0.5 * f) ** 2))
    if dens > 1.0 and outside.sum() >= 5:
        ok &= peak >= float(np.percentile(peak[outside], 90)) + 20.0
    return ok[lab]


def local_mean(gray, w, sig):
    """灰階的加權平均（權重 w，高斯 σ＝sig）。σ 大時先等比縮小再模糊、放大回來：OpenCV 的 GaussianBlur 記憶體跟著 σ × 視窗長，
    大字級（σ 上百）在整頁大的視窗會吃 10 GB 以上。縮小後 σ 仍有 INK2_BLOB_SIGMA px 以上，平均本來就很平滑；和原式的差在大字級不到 1 灰階、字級 11～20 px 最多約 17（實測真實頁 724 塊的擦字遮罩只差 1 px）；
    縮不到 2 倍的小字級照原樣算。"""
    k = int(sig / INK2_BLOB_SIGMA)
    h, wd = gray.shape
    if k < 2:
        return cv2.GaussianBlur(gray * w, (0, 0), sig) / np.maximum(cv2.GaussianBlur(w, (0, 0), sig), 1e-3)
    size = (max(1, int(round(wd / float(k)))), max(1, int(round(h / float(k)))))
    a = cv2.resize(gray * w, size, interpolation=cv2.INTER_AREA)
    b = cv2.resize(w, size, interpolation=cv2.INTER_AREA)
    s = sig / float(k)
    # 邊界用 REFLECT（對著格子邊緣反射）：縮小後一格是好幾個像素，照預設對著格子中心反射，靠邊的地方會整個偏半格
    m = cv2.GaussianBlur(a, (0, 0), s, borderType=cv2.BORDER_REFLECT) / \
        np.maximum(cv2.GaussianBlur(b, (0, 0), s, borderType=cv2.BORDER_REFLECT), 1e-3)
    return cv2.resize(m, (wd, h), interpolation=cv2.INTER_LINEAR)


def halo_blobs(g15, gray, core, grown, inbox, fb, taken, f, dark_text, r):
    """白邊自己成一塊的字：筆畫細又淡（「三」「一」的橫畫，1px、和底差不多灰）時抓不到筆畫，但它的白邊看得到
    （cw-sekai1-p05 #3 的「三」）。白邊和「附近的底」比（底是漸層時整個視窗的中位數不準）：附近的底＝字（core 外擴 r，grown）
    以外的灰階、σ 1.5 字的加權平均。先看這一塊的字是不是真的有白邊（見 INK2_BLOB_HALO）、底是不是平的（INK2_BLOB_FLAT），不是就不找。
    塊的條件：不在已選的遮罩（taken）裡、INK2_BLOB_IN 以上在框內、長邊 0.4～INK2_BLOB_MAX 字，而且塊裡（閉合後）比白邊
    暗（白字黑邊時反過來）INK2_BLOB_GAP 以上的像素 ≥ INK2_BLOB_LINE 字長——純白的亮點裡沒有筆畫。回視窗座標 bool。"""
    out = np.zeros(core.shape, bool)
    w = (~_dil(grown, 2)).astype(np.float32)
    local = local_mean(gray, w, 1.5 * f)
    halo_like = (g15 >= local + np.maximum(18.0, 0.35 * (255.0 - local))) if dark_text \
        else (g15 <= local - np.maximum(18.0, 0.35 * local))
    # core 有時連白邊一起算進去（和底差很多的都收），白邊就不在 core 外圈、而在裡面：兩種都算有白邊
    near = grown & ~fb
    if halo_like[near].mean() < INK2_BLOB_HALO if near.any() else True:
        dk = cv2.distanceTransform((~core).astype(np.uint8), cv2.DIST_L2, 3)
        if not any(b.sum() >= 8 and halo_like[b].mean() >= INK2_HALO_FRAC
                   for b in ((dk > d - 1) & (dk <= d) & ~fb for d in range(1, r + 3))):
            return out
    cand = halo_like & ~fb & ~taken
    rest = ~_dil(grown | taken | cand, 3) & ~fb
    if rest.sum() < RING_MIN or float(g15[rest].std()) >= INK2_BLOB_FLAT:
        return out
    n, lab, st, _ = cv2.connectedComponentsWithStats(cand.astype(np.uint8), connectivity=8)
    if n <= 1:
        return out
    inb = np.bincount(lab[inbox].ravel(), minlength=n)
    h0, w0 = cand.shape
    for i in range(1, n):
        x, y, w, h, a = (int(v) for v in st[i])
        if x == 0 or y == 0 or x + w >= w0 or y + h >= h0 or max(w, h) > INK2_BLOB_MAX * f or max(w, h) < 0.4 * f:
            continue
        if inb[i] < INK2_BLOB_IN * a:
            continue
        sl = (slice(y, y + h), slice(x, x + w))
        c = np.pad((lab[sl] == i).astype(np.uint8), 2)
        # 筆畫夾在兩條白邊中間（兩端開口也算）：直向、橫向各閉合一次。不用方形閉合：圓的亮點會被補出四個角，角落的底被當成筆畫
        k = max(3, int(round(0.25 * f)) | 1)
        c = ((cv2.morphologyEx(c, cv2.MORPH_CLOSE, np.ones((k, 1), np.uint8)) |
              cv2.morphologyEx(c, cv2.MORPH_CLOSE, np.ones((1, k), np.uint8))) > 0)[2:-2, 2:-2]
        ring = float(np.median(gray[sl][lab[sl] == i]))
        inner = (gray[sl] <= ring - INK2_BLOB_GAP) if dark_text else (gray[sl] >= ring + INK2_BLOB_GAP)
        # 最外 1px 是白邊模糊出去的底，不算筆畫
        core_c = cv2.erode(np.pad(c, 1).astype(np.uint8), np.ones((3, 3), np.uint8))[1:-1, 1:-1] > 0
        if int((inner & core_c).sum()) >= INK2_BLOB_LINE * f:
            out[sl] |= c
    return out & ~fb


def _geo_grow(seed, allowed, limit, steps):
    """從 seed 往 allowed 像素一格一格長（8 連通），最多 steps 次、不出 limit。"""
    k = np.ones((3, 3), np.uint8)
    g = seed.copy()
    ok = allowed & limit
    for _ in range(steps):
        n = ((cv2.dilate(g.astype(np.uint8), k) > 0) & ok) | g
        if np.array_equal(n, g):
            break
        g = n
    return g


def ink2_mask(rgb, box, f, others=(), own=(), keep=()):
    """ink2：回 (遮罩 視窗座標 bool, 視窗, info{'textDark', 'core'（字的像素，視窗座標）, 'fallback'})。
    1. 底：ink_core，一半以上落在別塊字框內的元件整個丟掉。 2. 小而完整的元件全收。
    3. 外擴 r＝max(3, round(0.12f))；再併緊鄰的白邊（字比底暗時 σ1.5 灰階 ≥ 底＋max(18, 0.35×(255−底)) 算像白邊，
       白字反過來；白邊寬用離字 d px 那圈像白邊的比例估，一直到 max(6, 0.5f) 都像白邊＝白紙，不加）。
    4. 補洞、外擴 1px、邊界顏色檢查（外 2px 那圈和 5～8px 那圈 Lab 差 > max(12, 0.3·t1) 再擴 2px，最多 2 次）。
    5. 限在框外擴 max(m, round(0.5f)) 內、別塊字框外。ink_core 三個候選都不合格或沒有字 → 整個框（扣別塊）。"""
    H, W = rgb.shape[:2]
    f = float(max(1.0, f))
    core, cwin = ink_core(rgb, box, f)
    m0 = max(4, int(round(0.25 * f)))
    e = max(m0, int(round(INK2_CTX * f)))
    x0, y0, x1, y1 = box
    X0, Y0, X1, Y1 = max(0, x0 - e), max(0, y0 - e), min(W, x1 + e), min(H, y1 + e)
    win = [X0, Y0, X1, Y1]
    sub = rgb[Y0:Y1, X0:X1]
    h, w = sub.shape[:2]
    fb = _forbid_window(win, others, own, keep)
    boxm = np.zeros((h, w), bool)
    boxm[y0 - Y0:y1 - Y0, x0 - X0:x1 - X0] = True

    def fallback():
        return boxm & ~fb, win, {'textDark': None, 'core': np.zeros((h, w), bool), 'fallback': 'box'}

    if core is None:
        return fallback()
    kept = np.zeros((h, w), bool)
    cx0, cy0, cx1, cy1 = cwin
    kept[cy0 - Y0:cy1 - Y0, cx0 - X0:cx1 - X0] = core
    kept = _drop_forbidden(kept, fb)
    inbox = np.zeros((h, w), bool)
    inbox[max(0, y0 - Y0 - 2):y1 - Y0 + 2, max(0, x0 - X0 - 2):x1 - X0 + 2] = True
    border = np.ones((h, w), bool)
    if h > 4 and w > 4:
        border[2:-2, 2:-2] = False
    border &= ~fb
    if border.sum() < 10:
        border = np.ones((h, w), bool)
        border[2:-2, 2:-2] = False
    blur = cv2.GaussianBlur(sub, (0, 0), 1.2)
    lab = cv2.cvtColor(blur, cv2.COLOR_RGB2LAB).astype(np.float32)
    bgc = np.median(lab[border], axis=0)
    dist = np.sqrt(((lab - bgc) ** 2).sum(axis=2))
    t1 = max(30.0, _otsu(np.clip(dist, 0, 255).astype(np.uint8)))
    gray = cv2.cvtColor(sub, cv2.COLOR_RGB2GRAY).astype(np.float32)
    g15 = cv2.GaussianBlur(gray, (0, 0), 1.5)
    bgG = float(np.median(g15[border]))
    textG = float(np.median(gray[kept])) if kept.any() else 0.0
    dark_text = textG < bgG
    small = _small_complete(gray, dark_text, inbox, fb, kept, f)
    K2 = kept | small
    if not K2.any():
        return fallback()
    r = int(max(3, round(0.12 * f)))
    D = _dil(K2, r)
    reach = int(max(6, round(INK2_HALO_REACH * f)))
    if dark_text and bgG < 230:
        halo_like = g15 >= bgG + max(18.0, 0.35 * (255.0 - bgG))
    elif (not dark_text) and bgG > 25:
        halo_like = g15 <= bgG - max(18.0, 0.35 * bgG)
    else:
        halo_like = None
    M = D
    if halo_like is not None and halo_like.any():
        dk = cv2.distanceTransform((~K2).astype(np.uint8), cv2.DIST_L2, 3)
        valid = ~fb
        start, halo_w = None, 0
        for d in range(1, reach + 1):
            band = (dk > d - 1) & (dk <= d) & valid
            if band.sum() < 8:
                continue
            fr = float(halo_like[band].mean())
            if start is None:
                if fr >= INK2_HALO_FRAC and d <= r + 2:
                    start = d          # 白邊要緊貼字
                elif d > r + 2:
                    break
            elif fr < INK2_HALO_FRAC:
                halo_w = d
                break
        else:
            if start is not None:
                halo_w = -1            # 一直到最遠都像白邊：那是底，不是白邊
        if start is not None and halo_w > 0:
            M = _geo_grow(D, halo_like, (dk <= halo_w + 1) & valid, halo_w + r + 2)
    M = M | halo_blobs(g15, gray, K2, D, inbox, fb, M, f, dark_text, r)
    M = _fill_holes(M, f)
    M = _dil(M, 1)
    for _ in range(2):
        ring = _dil(M, 2) & ~M
        outer = _dil(M, 8) & ~_dil(M, 5)
        if ring.sum() < 10 or outer.sum() < 10:
            break
        d = float(np.linalg.norm(np.median(lab[ring], axis=0) - np.median(lab[outer], axis=0)))
        if d <= max(12.0, 0.3 * t1):
            break
        M = _dil(M, 2)
    M &= ~fb
    return M, win, {'textDark': bool(dark_text), 'core': K2, 'fallback': None}


def line_ids(lo, hi, lost):
    """像字的元件（垂直於行的方向佔 [lo, hi)；lost＝漏擦的，其餘是遮罩已經抓到的）分行：高的先排，中心落在哪一行就歸那一行、把行撐開；
    不到同類（漏的、抓到的各看各的，兩行字級可以不同）最高的一半的（濁點、短橫、標點、字緣的碎片）自己不成行，歸最近的行。
    抓到的也一起排，抓到的那行旁邊的碎片才不會算到漏的那行去。回 (每個元件的行號, [[起, 迄], …])。"""
    ids, lines, k = np.zeros(len(lo), int), np.zeros((len(lo), 2)), 0
    size, mid = hi - lo, (lo + hi) / 2.0
    tall = np.where(lost, size.max(initial=0, where=lost), size.max(initial=0, where=~lost))
    for i in np.argsort(-size, kind='stable'):
        off = np.maximum(0, np.maximum(lines[:k, 0] - mid[i], mid[i] - lines[:k, 1]))
        near = int(np.lexsort((np.abs(mid[i] - lines[:k].mean(axis=1)), off))[0]) if k else 0
        if k == 0 or (off[near] > 0 and size[i] >= 0.5 * tall[i]):
            near = k
            lines[k] = lo[i], hi[i]
            k += 1
        elif off[near] == 0:
            lines[near] = min(lines[near, 0], lo[i]), max(lines[near, 1], hi[i])
        ids[i] = near
    return ids, lines[:k].astype(int).tolist()


def forked(q, width):
    """一塊相連的筆畫 q 有沒有分岔或圈。從一端沿著筆畫往前走：一條線（彎的也一樣）前緣一直只有一處；有分岔或圈，前緣會分成兩處以上，
    走過這樣的路至少 width（一個筆畫的寬）才算。先從任一點走到最遠處找出一端。"""
    k, far = np.ones((3, 3), np.uint8), np.argwhere(q)[0]
    for _ in range(2):
        seen = np.zeros(q.shape, np.uint8)
        seen[tuple(far)] = 1
        split = 0
        while True:
            new = cv2.dilate(seen, k) & q & ~seen.astype(bool)
            if not new.any():
                break
            split += cv2.connectedComponents(new.astype(np.uint8), connectivity=8)[0] > 2
            far = np.argwhere(new)[0]
            seen[new.astype(bool)] = 1
    return split >= width


def passes(near):
    """near＝一截畫和它上下左右各四分之一行高的範圍：有沒有相連的一塊從最上面一列穿到最下面一列（畫的線穿過這一行；字只會連著一邊的線）。"""
    _, lab = cv2.connectedComponents(near.astype(np.uint8), connectivity=8)
    return bool(np.intersect1d(lab[0][lab[0] > 0], lab[-1]).size)


def glyph_on_art(row, mid, stem, near):
    """row＝一行裡和畫連成一個元件的像素（整行的高）。有沒有像字的一截：在行的中段 mid（貼著上下緣的格線不在裡面）高有一半、
    寬不超過行高的 1.6 倍、粗細夠（半寬 ≥ LOST_STEM×stem）；再看同一段寬度、整行的高：橫切或直切過半的位置切到兩筆以上，而且筆畫有
    分岔或圈（forked），又不是從這行上面一路穿到下面（passes）。直線、斜線只切得到一筆，彎的線沒有分岔，交叉的線會穿過去。
    只有一筆的字（I、一）和線分不出來，當成線（plans/yakuru-webtoon.md 第 1 節）。near＝row 上下各多四分之一行高。"""
    pad = (len(near) - len(row)) // 2
    n, lab, st, _ = cv2.connectedComponentsWithStats(row[mid].astype(np.uint8), connectivity=8)
    for j in range(1, n):
        x, _, w, h = st[j, :4]
        if h < 0.5 * (mid.stop - mid.start) or w > 1.6 * len(row):
            continue
        part = lab[:, x:x + w] == j
        dt = cv2.distanceTransform(np.pad(part, ((0, 0), (1, 1))).astype(np.uint8), cv2.DIST_L2, 5)      # 上下是切出來的邊，不算筆畫的邊
        if float(dt.max()) < LOST_STEM * stem:
            continue
        _, whole = cv2.connectedComponents(row[:, x:x + w].astype(np.uint8), connectivity=8)
        q = np.isin(whole, np.unique(whole[mid][part]))
        q = np.pad(q[q.any(axis=1)], 1)
        cuts = (q[1:] & ~q[:-1]).sum(axis=0)[1:-1], (q[:, 1:] & ~q[:, :-1]).sum(axis=1)[1:-1]
        if max(float((c >= 2).mean()) for c in cuts) >= 0.5 and forked(q, 2 * stem) and not passes(near[:, max(0, x - pad):x + w + pad]):
            return True
    return False


def unfinished_lines(found, M, core, inbox, out, vertical):
    """漏擦的字（lost_strokes 每個主色的 (cl, st, thick, ok, lost)；ok＝像字的元件，lost＝其中漏擦的）排成一行一行（直排是一欄一欄），把「自成一行、又補不完」的整行從 lost 拿掉。
    自成一行＝中間那段沒有遮罩已經抓到的筆畫（core）。補不完＝這一行裡有字和畫連成一個元件，分不出來就擦不掉：那個元件從字框裡
    一路伸到視窗邊（字框外約半個字，out＝視窗最外圈、不在字框裡的地方），在這行裡又有像字的一截（glyph_on_art）。
    沒碰到字的線、小碎片、只框到一部分的字都不算。取捨：補不完就不補，這種行整行留著原文，不擦到剩一兩個字；代價是同一塊裡會有
    一行沒擦（docs/knowledge/decisions/manga-local-inpaint.md；範圍見 plans/yakuru-webtoon.md 第 1 節）。回留著的筆畫（bool）。"""
    k = 0 if vertical else 1
    stay = np.zeros(M.shape, bool)
    idx = [np.flatnonzero(ok) for _, _, _, ok, _ in found]
    if not idx:
        return stay
    lo, size, miss = (np.concatenate(v) for v in zip(*((st[i, k], st[i, k + 2], lost[i]) for i, (_, st, _, _, lost) in zip(idx, found))))
    ids, lines = line_ids(lo, lo + size, miss)
    ids[~miss] = -1         # 下面只看漏擦的
    own = np.split(ids, np.cumsum([len(i) for i in idx])[:-1])       # 字芯、描邊各自成元件：分行與判定都跨主色一起做
    turn = (lambda x: x.T) if vertical else (lambda x: x)
    arts = []
    for cl, st, _, _, lost in found:
        art = np.bincount(cl[out], minlength=len(st)) > 0
        art[0] = False
        arts.append(art & ~lost)
    for j, (a, b) in enumerate(lines):
        cut = (b - a) * (1 - LOST_BAND) / 2
        mid = slice(int(round(a + cut)), max(int(round(a + cut)) + 1, int(round(b - cut))))
        if not (ids == j).any() or (turn(core)[mid] & turn(inbox)[mid]).any():
            continue
        free = (turn(inbox) & ~turn(M))[a:b]
        pad = max(1, int(round((b - a) / 4)))
        if any((o == j).any() and glyph_on_art(art[turn(cl)[a:b]] & free, slice(mid.start - a, mid.stop - a), float(np.median(thick[i[o == j]])),
                                               np.pad(art[turn(cl)], ((pad, pad), (0, 0)))[a:b + 2 * pad])
               for (cl, _, thick, _, _), i, o, art in zip(found, idx, own, arts)):
            for (cl, _, _, _, lost), i, o in zip(found, idx, own):
                gone = np.zeros(len(lost), bool)
                gone[i[o == j]] = True
                lost &= ~gone
                stay |= gone[cl]
    return stay


def halo_chain(cl, st, ink, room, f, vertical):
    """帶白邊的字：相鄰的字白邊連成一長條，整條比 1.6 個字長，照單字的大小看會被當成不是字（plans/yakuru-webtoon-join.md〈設計三：韓文〉）。
    room＝放寬長度以外、其他條件都過的元件；留下行高是一個字、而且緊貼著深色筆畫 ink 的。回 (每個元件算不算, 沿著行的長度)。"""
    high, long = (st[:, 2], st[:, 3]) if vertical else (st[:, 3], st[:, 2])
    ok = room & (high >= 0.3 * f) & (high <= 1.6 * f)
    ok[0] = False
    for i in np.flatnonzero(ok):
        x, y, w, h, a = (int(v) for v in st[i])
        sl = (slice(max(0, y - 2), y + h + 2), slice(max(0, x - 2), x + w + 2))
        ok[i] = int((_dil(cl[sl] == i, 2) & ink[sl]).sum()) >= HALO_INK * a
    return ok, long


def lost_strokes(rgb, box, f, M, win, core, fb, vertical=False):
    """走補圖的成員框有沒有漏擦的字。遮罩裡的筆畫（core）分 3 群取主色（字芯、描邊、深淺不同的字）；和主色相同、整個在字框裡、
    大小與筆畫粗細像字的元件，沒被遮罩 M 蓋到的面積佔 LOST_SHARE 以上（至少 LOST_MIN 個）＝漏了。主色是字的白邊時不限長度
    （halo_chain），漏的合計要有一個字長。
    自成一行、又補不完的（unfinished_lines；vertical＝直排，看欄）整行不補、一點都不擦。回要補的遮罩（win 座標 bool）或 None。"""
    if int(core.sum()) < RING_MIN:
        return None
    X0, Y0, X1, Y1 = win
    lab = cv2.cvtColor(np.ascontiguousarray(rgb[Y0:Y1, X0:X1]), cv2.COLOR_RGB2LAB).astype(np.float32)
    away = ~_dil(core, 3)
    bg = np.median(lab[away], axis=0) if away.any() else np.median(lab.reshape(-1, 3), axis=0)
    px = lab[core]
    px = px[::max(1, len(px) // 4000)]
    cv2.setRNGSeed(1)       # 同一張圖每次結果一樣
    _, own, cen = cv2.kmeans(px, 3, None, (3, 20, 1.0), 2, cv2.KMEANS_PP_CENTERS)
    share = np.bincount(own.ravel(), minlength=3) / float(len(px))
    inbox = np.zeros(M.shape, bool)
    inbox[max(0, box[1] - Y0):box[3] - Y0, max(0, box[0] - X0):box[2] - X0] = True
    inbox &= ~fb
    outer = ~_dil(inbox | fb | M, 3)
    found = []
    for k in range(3):
        chroma = float(np.hypot(cen[k][1] - 128, cen[k][2] - 128))
        if share[k] < 0.15 or float(np.linalg.norm(cen[k] - bg)) < BG_GAP:
            continue
        halo = cen[k][0] >= HALO_L and chroma < LOST_CHROMA         # OpenCV 的 L 是 0～255
        dark = cen[int(np.argmin(cen[:, 0]))]
        if float(np.linalg.norm(cen[k] - dark)) < 2 * BG_GAP if halo else cen[k][0] >= 100 and chroma < LOST_CHROMA:
            continue
        same = np.sqrt(((lab - cen[k]) ** 2).sum(axis=2)) < LOST_TOL
        if outer.any() and inbox.any() and same[outer].mean() >= LOST_ART * same[inbox].mean():
            continue
        n, cl, st, _ = cv2.connectedComponentsWithStats(same.astype(np.uint8), connectivity=8)
        a = np.maximum(1, st[:, 4]).astype(np.float64)
        dt = cv2.distanceTransform(np.pad(same, 1).astype(np.uint8), cv2.DIST_L2, 5)[1:-1, 1:-1]
        thick = np.zeros(n, np.float32)
        np.maximum.at(thick, cl.ravel(), dt.ravel())
        side = np.maximum(st[:, 2], st[:, 3])
        ok = (np.bincount(cl[inbox], minlength=n) >= 0.9 * a) & (thick <= 0.18 * f + 1)
        if halo:            # 底也很暗時，要比底更像筆畫才算
            d = np.linalg.norm(lab - dark, axis=2)
            near_dark = (d < LOST_TOL) & (d < np.linalg.norm(lab - bg, axis=2))
            ok, long = halo_chain(cl, st, near_dark, ok, f, vertical)
        else:
            ok &= (side >= 0.3 * f) & (side <= 1.6 * f)
        ok[0] = False
        lost = ok & (np.bincount(cl[M], minlength=n) < 0.6 * a)
        if (long[lost].sum() >= f if halo else int(lost.sum()) >= LOST_MIN) and a[lost].sum() >= LOST_SHARE * a[ok].sum():
            found.append((cl, st, thick, ok, lost))
    out = np.ones(M.shape, bool)
    out[1:-1, 1:-1] = False
    out[max(0, box[1] - Y0):box[3] - Y0, max(0, box[0] - X0):box[2] - X0] = False
    stay = unfinished_lines(found, M, core, inbox, out, vertical)
    add = np.zeros(M.shape, bool)
    for cl, _, _, _, lost in found:
        add |= lost[cl]
    if not add.any():
        return None
    return _fill_holes(_dil(add, int(max(3, round(0.12 * f))) + 1), f) & ~fb & ~stay


def left_over(rgb, box, f, M, win):
    """字框裡和框外一圈底色差很多的像素，沒被遮罩 M（win 座標）蓋到的比例。遮罩整個落在別的地方時接近 1。"""
    H, W = rgb.shape[:2]
    m = max(6, int(0.3 * f))
    X0, Y0, X1, Y1 = max(0, box[0] - m), max(0, box[1] - m), min(W, box[2] + m), min(H, box[3] + m)
    lab = cv2.cvtColor(cv2.GaussianBlur(rgb[Y0:Y1, X0:X1], (0, 0), 1), cv2.COLOR_RGB2LAB).astype(np.float32)
    inbox = np.zeros(lab.shape[:2], bool)
    inbox[box[1] - Y0:box[3] - Y0, box[0] - X0:box[2] - X0] = True
    if inbox.all():
        return 0.0
    d = np.sqrt(((lab - np.median(lab[~inbox], axis=0)) ** 2).sum(axis=2))
    fg = inbox & (d > max(30.0, _otsu(np.clip(d, 0, 255).astype(np.uint8))))
    done = np.zeros(fg.shape, bool)
    a0, b0, a1, b1 = max(X0, win[0]), max(Y0, win[1]), min(X1, win[2]), min(Y1, win[3])
    if a0 < a1 and b0 < b1:
        done[b0 - Y0:b1 - Y0, a0 - X0:a1 - X0] = M[b0 - win[1]:b1 - win[1], a0 - win[0]:a1 - win[0]]
    return float((fg & ~done).sum()) / max(1, int(fg.sum()))


def cut_strokes(rgb, box, bubble, f, M, win, ink, others, own, keep):
    """走補圖的框內字有沒有筆畫只擦到一截：剩的那截貼著遮罩，模型會照著它再畫出字來。
    遮罩裡的筆畫幾乎都被同一個底色圍著、外面又還剩不少這樣的筆畫，就整塊改成照筆畫填那個底色：
    不碰字的白邊以外，也不碰框線與畫（連在一起的太長、太粗，或四周不是底色）。
    回 (視窗, 遮罩, 底色)；不符合回 None。"""
    H, W = rgb.shape[:2]
    g = int(RIM_REACH * f)
    X0, Y0, X1, Y1 = max(0, box[0] - g - 8), max(0, box[1] - g - 8), min(W, box[2] + g + 8), min(H, box[3] + g + 8)
    X0, Y0, X1, Y1 = min(X0, win[0]), min(Y0, win[1]), max(X1, win[2]), max(Y1, win[3])
    sub = rgb[Y0:Y1, X0:X1].astype(np.float32)
    done = np.zeros(sub.shape[:2], bool)
    done[win[1] - Y0:win[3] - Y0, win[0] - X0:win[2] - X0] = M
    near = _dil(done, 3) & ~done
    if int(near.sum()) < RING_MIN:
        return None
    color = np.median(sub[near], axis=0)
    way = color - np.array(ink, np.float32)
    if float(np.linalg.norm(way)) < 2 * BG_GAP:
        return None
    text = ((color - sub) @ way) / float(way @ way) > RIM_INK
    flat = np.abs(sub - color).max(axis=2) <= RIM_NEAR
    zone = np.zeros(done.shape, bool)
    zone[max(box[1] - g, bubble[1]) - Y0:min(box[3] + g, bubble[3]) - Y0, max(box[0] - g, bubble[0]) - X0:min(box[2] + g, bubble[2]) - X0] = True
    fb = _forbid_window([X0, Y0, X1, Y1], others, own, keep)
    zone &= ~fb
    n, lab, st, _ = cv2.connectedComponentsWithStats(text.astype(np.uint8), connectivity=8)
    dt = cv2.distanceTransform(np.pad(text, 1).astype(np.uint8), cv2.DIST_L2, 5)[1:-1, 1:-1]
    ok = np.zeros(n, bool)
    for k in range(1, n):
        x, y, w, h = (int(v) for v in st[k, :4])
        if max(w, h) > 3 * f:
            continue
        sl = (slice(max(0, y - 5), y + h + 5), slice(max(0, x - 5), x + w + 5))
        c = lab[sl] == k
        if (c & ~zone[sl]).any() or float(dt[sl][c].max()) > 0.18 * f + 1.5:
            continue
        r = _dil(c, 4) & ~_dil(c, 2) & ~text[sl]
        ok[k] = not r.any() or float(flat[sl][r].mean()) >= RIM_SHARE
    strokes = ok[lab]
    if int((strokes & done).sum()) < RIM_ALL * max(1, int((text & done).sum())):
        return None
    _, _, st, _ = cv2.connectedComponentsWithStats((strokes & ~done).astype(np.uint8), connectivity=8)
    side = np.maximum(st[1:, 2], st[1:, 3])
    if int(side[side >= max(3, 0.12 * f)].sum()) < RIM_LEFT * f:
        return None
    return [X0, Y0, X1, Y1], _dil(strokes, 3) & ~fb & ~_dil(text & ~strokes, 1), [int(v) for v in np.round(color)]


# ---------------------------------------------------------------------------
# probe：每塊要怎麼擦（不動圖、不用模型）
# ---------------------------------------------------------------------------
def _median_rgb(px, default):
    if px is None or len(px) == 0:
        return list(default)
    return [int(v) for v in np.round(np.median(px.reshape(-1, 3), axis=0))]


def ink_color(px, default):
    """字色：筆畫像素（N×3）的中位數；細字、小字的筆畫大半是反鋸齒的灰，中位數會比真正的墨淡很多（黑字變成 108～134，
    cw-sekai1-p17 #6、cw-aoharu-p03 #9），所以另取離底色最遠的那一側 INK_TAIL% 的中位數，兩者差 INK_TAIL_GAP 以上就用它。
    default 黑（0,0,0）＝字比底暗，取最暗的；白＝字比底亮，取最亮的。"""
    if px is None or len(px) == 0:
        return list(default)
    px = px.reshape(-1, 3)
    g = px.astype(np.float32) @ np.array([0.299, 0.587, 0.114], np.float32)
    light = default[0] > 127
    order = np.argsort(-g if light else g, kind='stable')
    tail = order[:max(1, len(g) * INK_TAIL // 100)]
    if abs(float(np.median(g[tail])) - float(np.median(g))) >= INK_TAIL_GAP:
        px = px[tail]
    return _median_rgb(px, default)


def stroke_pixels(core, g, bgG):
    """core（bool）裡真正的筆畫像素；分不出來回 None（照試驗的做法取字那一側的像素）。g：視窗灰階（int）；bgG：底的灰階。
    core 的灰階用 Otsu 分成暗、亮兩群（兩群都要有 ≥ INK_SPLIT_MIN），只在兩群都和底差 BG_GAP 以上時才判
    （有一群接近底色＝字裡的小洞、或白底上的空心字，照試驗的判法）：
      1. 看誰被誰包住：一群貼 core 外緣（2px 內）的比例 ≤ INK_INNER_EDGE、另一群 ≥ 它＋INK_ENCLOSED：回裡面那群
         （cw-harebare-p00 #4：底 128、字 37、白邊 222，白邊整圈包住字；暗底上的白字黑邊時裡面是白字）。
      2. 一群和底的灰階差 ≥ INK_DOMINATE 倍另一群、且 ≥ 2·BG_GAP：回那群（#6：底 178、字 22、白邊 240，
         白邊沒有整圈包住）。"""
    v = g[core]
    if v.size == 0 or int(v.max()) - int(v.min()) < BG_GAP:
        return None
    t = _otsu(np.clip(v, 0, 255).astype(np.uint8).reshape(-1, 1))
    lo = core & (g <= t)
    hi = core & (g > t)
    n = float(v.size)
    if lo.sum() < INK_SPLIT_MIN * n or hi.sum() < INK_SPLIT_MIN * n:
        return None
    cl = abs(float(np.median(g[lo])) - bgG)
    ch = abs(float(np.median(g[hi])) - bgG)
    if min(cl, ch) < BG_GAP:
        return None
    edge = core & ~(cv2.erode(core.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0)
    fl = float((lo & edge).sum()) / float(lo.sum())
    fh = float((hi & edge).sum()) / float(hi.sum())
    if fl <= INK_INNER_EDGE and fh >= fl + INK_ENCLOSED:
        return lo
    if fh <= INK_INNER_EDGE and fl >= fh + INK_ENCLOSED:
        return hi
    if cl >= INK_DOMINATE * ch and cl >= 2 * BG_GAP:
        return lo
    if ch >= INK_DOMINATE * cl and ch >= 2 * BG_GAP:
        return hi
    return None


def probe(rgb, block, others, keep=None):
    """見檔頭。block：interfaces.md 的 block（用 id、box、parts、kind、font）；others：別塊的字框 [[x1,y1,x2,y2], …]。
    keep（選填）：這次不畫的塊（skip、沒翻成、排不下）的字框——硬禁區：和自己的成員框重疊的地方也不擦
    （others 裡和自己重疊的地方算自己的；不畫的塊原圖一個像素都不能動，所以另給）。None＝沒有。"""
    H, W = rgb.shape[:2]
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    parts = [b for b in (_clamp_box(p, W, H) for p in (block.get('parts') or [block['box']])) if b is not None]
    if not parts:
        bb = _clamp_box(block['box'], W, H) or [0, 0, 1, 1]
        parts = [bb]
    oth = [b for b in (_clamp_box(o, W, H) for o in (others or [])) if b is not None]
    kp = [b for b in (_clamp_box(o, W, H) for o in (keep or [])) if b is not None]
    free = block.get('kind') == 'free'
    font = float(block.get('font') or 0) or float(min(parts[0][2] - parts[0][0], parts[0][3] - parts[0][1]))

    joined = False
    missed = False       # 填色範圍沒蓋到字（字和框線一樣粗、連在一起，分不開）：draw 不畫這塊，原文留著
    # 1. 每個成員框試填色；全部單色、而且各框底色一致才算 solid
    plans = [plan_fill(rgb, gray, p, free, oth, parts, keep=kp, framed=bool(block.get('bubble')), font=font) for p in parts]
    solid = all(pl['solid'] for pl in plans)
    bg = None
    if solid:
        ring = np.concatenate([pl['ringPx'] for pl in plans], axis=0)
        bg = _median_rgb(ring, (255, 255, 255))
        for pl in plans:
            if int(np.abs(pl['color'].astype(np.int16) - np.array(bg, np.int16)).max()) > PART_COLOR_TOL:
                solid = False
                bg = None
                break
    masks = []
    if solid:
        for pl in plans:
            masks.append((pl['win'], pl['E']))
        inkpx = np.concatenate([pl['inkpx'] for pl in plans], axis=0)
        nd = sum(int(pl['glyph'].sum()) for pl in plans if pl['dark'])
        nl = sum(int(pl['glyph'].sum()) for pl in plans if not pl['dark'])
        light = nd > nl
        ink = ink_color(inkpx, (255, 255, 255) if light else (0, 0, 0))
        joined = any(pl['joined'] for pl in plans)
        missed = any(pl['miss'] >= (JOIN_MISS if pl['joined'] else FILL_MISS) for pl in plans)
    else:
        # 2. 不是單色：ink2 遮罩（不吃別塊字框）。原字顏色取筆畫像素（stroke_pixels：core 分暗亮兩群，取不貼外緣的那群）
        #    的中位數，亮暗也照它和底比。帶白邊（光暈）的深色字，core 常是白邊連著補起來的字，
        #    整個 core 的中位數會落在白邊上、判成淺字（cw-harebare-p00 #4 #6）；白邊在外圈，筆畫在裡面。
        #    白字黑邊反過來：中心是白字。（ink2 遮罩本身照試驗用 textDark，不受影響。）
        inkpx, votes = [], [0, 0]
        for p, pl in zip(parts, plans):
            M, win, info = ink2_mask(rgb, p, font, oth, parts, kp)
            if pl['frame'] is not None:             # 認出的框線不擦、也不拿來算字色
                (a0, b0, a1, b1), (c0, d0, c1, d1) = win, pl['win']
                hold = np.zeros(M.shape, bool)
                q = max(a0, c0), max(b0, d0), min(a1, c1), min(b1, d1)
                hold[q[1] - b0:q[3] - b0, q[0] - a0:q[2] - a0] = pl['frame'][q[1] - d0:q[3] - d0, q[0] - c0:q[2] - c0]
                M = M & ~hold
                info['core'] = info['core'] & ~hold
            fb = _forbid_window(win, oth, parts, kp)
            if pl['strokes'] is not None:
                (a0, b0, a1, b1), (c0, d0, c1, d1) = win, pl['win']
                q = max(a0, c0), max(b0, d0), min(a1, c1), min(b1, d1)
                M[q[1] - b0:q[3] - b0, q[0] - a0:q[2] - a0] |= pl['strokes'][q[1] - d0:q[3] - d0, q[0] - c0:q[2] - c0]
                M &= ~fb
            more = lost_strokes(rgb, p, font, M, win, info['core'], fb, block.get('dir') == 'v')
            if more is not None:
                M = M | more
            missed = missed or left_over(rgb, p, font, M, win) >= LEFT_MAX
            masks.append((win, M))
            if info['textDark'] is None:
                continue
            X0, Y0, X1, Y1 = win
            sub = rgb[Y0:Y1, X0:X1]
            core = info['core']
            if not core.any():
                continue
            g = gray[Y0:Y1, X0:X1].astype(np.int16)
            bgG = float(np.median(g[~_dil(core, 3)])) if (~_dil(core, 3)).any() else 128.0
            sel = stroke_pixels(core, g, bgG)
            if sel is None:
                sel = core & ((g < bgG - 20) if info['textDark'] else (g > bgG + 20))
                if not sel.any():
                    sel = core
                light_p = not info['textDark']
            else:
                light_p = float(np.median(g[sel])) > bgG
            inkpx.append(sub[sel])
            votes[1 if light_p else 0] += int(core.sum())
        if votes[0] or votes[1]:
            light = votes[1] > votes[0]
        else:
            nd = sum(int(pl['glyph'].sum()) for pl in plans if pl['dark'])
            nl = sum(int(pl['glyph'].sum()) for pl in plans if not pl['dark'])
            light = nd > nl
            inkpx = [pl['inkpx'] for pl in plans]
        ink = ink_color(np.concatenate(inkpx, axis=0) if inkpx else None, (255, 255, 255) if light else (0, 0, 0))
        if len(parts) == 1 and not free and block.get('bubble') and not missed:
            win, M = masks[0]
            cut = cut_strokes(rgb, parts[0], block['bubble'], font, M, win, ink, oth, parts, kp)
            if cut is not None:
                masks, bg, solid = [cut[:2]], cut[2], True
    inner = None
    if solid and any(pl['inner'] is not None for pl in plans):
        # 各成員框的框內（沒有粗框的成員框＝它的視窗）聯集；往內縮 1px（凸包離框線 1px，反鋸齒再讓 1px）
        iw = [min(pl['win'][0] for pl in plans), min(pl['win'][1] for pl in plans),
              max(pl['win'][2] for pl in plans), max(pl['win'][3] for pl in plans)]
        im = np.zeros((iw[3] - iw[1], iw[2] - iw[0]), np.uint8)
        for pl in plans:
            x0, y0, x1, y1 = pl['win']
            im[y0 - iw[1]:y1 - iw[1], x0 - iw[0]:x1 - iw[0]] |= np.uint8(1) if pl['inner'] is None else pl['inner'].astype(np.uint8)
        inner = {'win': iw, 'mask': cv2.erode(im, np.ones((3, 3), np.uint8)) > 0}
    # 合成一個視窗：所有成員遮罩的聯集，視窗收緊到遮罩的外接框（沒有遮罩就用塊的框、遮罩全 False）
    full_win = [min(w[0] for w, _ in masks), min(w[1] for w, _ in masks),
                max(w[2] for w, _ in masks), max(w[3] for w, _ in masks)]
    FX0, FY0, FX1, FY1 = full_win
    U = np.zeros((FY1 - FY0, FX1 - FX0), bool)
    for (X0, Y0, X1, Y1), M in masks:
        U[Y0 - FY0:Y1 - FY0, X0 - FX0:X1 - FX0] |= M
    if U.any():
        ys, xs = np.nonzero(U)
        a0, b0, a1, b1 = int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1
        win = [FX0 + a0, FY0 + b0, FX0 + a1, FY0 + b1]
        U = np.ascontiguousarray(U[b0:b1, a0:a1])
    else:
        bb = _clamp_box(block['box'], W, H) or parts[0]
        win = list(bb)
        U = np.zeros((bb[3] - bb[1], bb[2] - bb[0]), bool)
    return {'id': block.get('id'), 'solid': bool(solid), 'bg': bg, 'ink': ink, 'light': bool(light),
            'win': win, 'mask': U, 'missed': bool(missed), 'joined': bool(joined), 'inner': inner}


def page_mask(shape, probes, solid=None):
    """probes 的遮罩聯集（整頁 bool）。solid：None＝全部；True／False＝只算填色／只算交給模型的塊。"""
    H, W = shape[:2]
    M = np.zeros((H, W), bool)
    for p in probes:
        if solid is not None and bool(p['solid']) != solid:
            continue
        x0, y0, x1, y1 = p['win']
        M[y0:y1, x0:x1] |= p['mask']
    return M


# ---------------------------------------------------------------------------
# 3. crop、補邊、貼回（照 crops.py 重寫；純函式）
# ---------------------------------------------------------------------------
def plan_groups(mask, gap=GROUP_GAP):
    """遮罩 → [(群遮罩 bool 整頁, 外接框 [x0,y0,x1,y1])]：外擴 gap 後的 8 連通元件＝一群，依外接框上、左排序。"""
    if not mask.any():
        return []
    big = cv2.dilate(mask.astype(np.uint8), _disk(gap)) > 0
    n, lab = cv2.connectedComponents(big.astype(np.uint8), connectivity=8)
    out = []
    for i in range(1, n):
        g = mask & (lab == i)
        if not g.any():
            continue
        ys, xs = np.nonzero(g)
        out.append((g, [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]))
    out.sort(key=lambda t: (t[1][1], t[1][0]))
    return out


def crop_box(bbox, shape, ctx_min=CTX_MIN, ctx_mult=CTX_MULT):
    """群外接框每邊留 max(96, 長邊×1.0) px，夾在頁內。"""
    H, W = shape[:2]
    x0, y0, x1, y1 = bbox
    m = int(max(ctx_min, round(max(x1 - x0, y1 - y0) * ctx_mult)))
    return [max(0, x0 - m), max(0, y0 - m), min(W, x1 + m), min(H, y1 + m)]


def pad_reflect(x, ph, pw):
    """往下、往右 reflect 補邊；邊長比補的量還小時改用 symmetric（np.pad reflect 要求 pad < 邊長）。"""
    h, w = x.shape[:2]
    pads = ((0, ph), (0, pw)) + (((0, 0),) if x.ndim == 3 else ())
    if ph < h and pw < w:
        return np.pad(x, pads, mode='reflect')
    return np.pad(x, pads, mode='symmetric')


def prepare(img, hole, max_side=MAX_SIDE, mult=MULT):
    """crop（RGB uint8）、洞（bool）→ (x uint8, m bool, meta)：長邊 > max_side 才等比縮（影像 INTER_AREA；遮罩 INTER_AREA
    後 > 0 算洞），再往右下 reflect 補到 mult 的倍數。**不拉伸**。max_side=None 不縮。"""
    h, w = img.shape[:2]
    s = 1.0
    if max_side and max(h, w) > max_side:
        s = max_side / float(max(h, w))
    if s < 1.0:
        nw, nh = max(1, int(round(w * s))), max(1, int(round(h * s)))
        x = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA)
        m = cv2.resize(hole.astype(np.uint8) * 255, (nw, nh), interpolation=cv2.INTER_AREA) > 0
    else:
        nw, nh = w, h
        x, m = img, hole
    ph = (-nh) % mult
    pw = (-nw) % mult
    if ph or pw:
        x = pad_reflect(x, ph, pw)
        m = np.pad(m, ((0, ph), (0, pw)), mode='constant', constant_values=False)
    return np.ascontiguousarray(x), np.ascontiguousarray(m), {'orig': (h, w), 'scaled': (nh, nw), 'scale': s, 'pad': (ph, pw)}


def restore(y, meta):
    """模型輸出（uint8，和 prepare 的 x 同尺寸）→ 裁掉補邊、（有縮才）INTER_CUBIC 放大回 crop 原尺寸。"""
    nh, nw = meta['scaled']
    y = y[:nh, :nw]
    h, w = meta['orig']
    if (nh, nw) != (h, w):
        y = cv2.resize(y, (w, h), interpolation=cv2.INTER_CUBIC)
    return np.ascontiguousarray(y)


def is_gray_crop(img, hole):
    """crop 的遮罩外像素是不是灰階（各通道最大差 p90 ≤ 4 且 p99 ≤ 24）；遮罩外 < 50px 回 False。"""
    out = ~hole
    if int(out.sum()) < 50:
        return False
    sp = (img.max(axis=2).astype(np.int16) - img.min(axis=2).astype(np.int16))[out]
    return bool(np.percentile(sp, 90) <= GRAY_P90 and np.percentile(sp, 99) <= GRAY_P99)


def to_gray3(res):
    """轉灰階（BT.601，同 cv2 RGB2GRAY），三通道相同。"""
    g = cv2.cvtColor(np.ascontiguousarray(res), cv2.COLOR_RGB2GRAY)
    return np.ascontiguousarray(np.repeat(g[..., None], 3, axis=2))


def feather_alpha(m, feather=FEATHER):
    """遮罩內往內羽化：alpha＝min(1, 到遮罩外的精確歐氏距離 ÷ feather)；遮罩外 0（頁邊也算遮罩外）。"""
    if feather <= 0:
        return m.astype(np.float32)
    mm = np.pad(m.astype(np.uint8), 1, mode='constant')
    d = cv2.distanceTransform(mm, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)[1:-1, 1:-1]
    a = np.clip(d / float(feather), 0.0, 1.0).astype(np.float32)
    a[~m] = 0.0
    return a


def paste(out, crop, result, group_mask, feather=FEATHER):
    """out：整頁（就地改）；crop：[x0,y0,x1,y1]；result：crop 尺寸 RGB uint8；group_mask：整頁 bool。
    只改 group_mask 內的像素（羽化混合、四捨五入）。回傳改了幾個像素。"""
    x0, y0, x1, y1 = crop
    gm = group_mask[y0:y1, x0:x1]
    if not gm.any():
        return 0
    a = feather_alpha(gm, feather)[..., None]
    o = out[y0:y1, x0:x1]
    blend = np.round(result.astype(np.float32) * a + o.astype(np.float32) * (1.0 - a)).clip(0, 255).astype(np.uint8)
    o[gm] = blend[gm]
    return int(gm.sum())


def assert_outside_unchanged(orig, out, mask):
    """斷言：遮罩外一個像素都沒變。"""
    bad = np.any(orig != out, axis=2) & ~mask
    if bad.any():
        raise AssertionError('mask-outside-changed:%d' % int(bad.sum()))


def plan_crops(mask):
    """遮罩 → [{'crop', 'bbox', 'group'}]。"""
    return [{'crop': crop_box(bb, mask.shape), 'bbox': bb, 'group': g} for g, bb in plan_groups(mask)]


def inpaint_crops(rgb, mask, infer, prep=True, log=None):
    """共用的 crop 流程：每群一個 crop，模型看到的洞＝crop 裡整頁遮罩的全部像素；infer(x uint8, m bool) → uint8 同尺寸。
    prep＝True 時照 prepare 縮放補邊、restore 裁回放大（infer 看到的邊長一定是 8 的倍數）；False 原尺寸（TELEA）。
    補完做灰階後處理、只貼回這一群（羽化 2px），最後斷言遮罩外不變。log（list）會 append 每個 crop 的資料。"""
    out = rgb.copy()
    for c in plan_crops(mask):
        x0, y0, x1, y1 = c['crop']
        ci = rgb[y0:y1, x0:x1]
        ch = mask[y0:y1, x0:x1]
        if prep:
            x, m, meta = prepare(ci, ch)
            res = restore(infer(x, m), meta)
        else:
            meta = None
            res = infer(np.ascontiguousarray(ci), np.ascontiguousarray(ch))
        if res.shape != ci.shape or res.dtype != np.uint8:
            raise RuntimeError('inpaint-shape')
        g = is_gray_crop(ci, ch)
        if g:
            res = to_gray3(res)
        paste(out, c['crop'], res, c['group'])
        if log is not None:
            log.append({'crop': c['crop'], 'px': (x1 - x0) * (y1 - y0), 'gray': g,
                        'scale': meta['scale'] if meta else 1.0, 'pad': list(meta['pad']) if meta else [0, 0]})
    assert_outside_unchanged(rgb, out, mask)
    return out


def _ground_terms(xs, ys, w, h, order):
    x, y = (xs - 12 - w / 2.0) / 100.0, (ys - 12 - h / 2.0) / 100.0
    t = [np.ones(len(xs)), x, y]
    return np.stack(t if order == 1 else t + [x * x, x * y, y * y], axis=1)


def _fit_ground(xs, ys, px, w, h, order):
    """一圈底的像素（位置 xs、ys，顏色 px）→ (係數, 符合的 bool, 每個像素的差)；不是平滑的底回 None。"""
    A = _ground_terms(xs, ys, w, h, order)
    off = np.abs(px - np.median(px, axis=0)).max(axis=1)
    ok = off <= NEAR_TOL
    if ok.mean() < 1 - SMOOTH_FAR:
        ok = off <= 4 * NEAR_TOL
    for _ in range(3):
        if ok.sum() < 2 * RING_MIN:
            return None
        coef = np.linalg.lstsq(A[ok], px[ok], rcond=None)[0]
        res = px - A @ coef
        off = np.abs(res).max(axis=1)
        ok = off <= NEAR_TOL
    if ok.sum() < 2 * RING_MIN or ok.mean() < 1 - SMOOTH_FAR or float(res[ok].std(axis=0).max()) > SMOOTH_STD:
        return None
    way = ((np.arctan2((ys - ys.mean()) / max(1, h), (xs - xs.mean()) / max(1, w)) / np.pi + 1) * 4).astype(int) % 8
    for k in range(8):
        q = ok & (way == k)
        if q.sum() >= RING_MIN and np.abs(res[q].mean(axis=0)).max() > SMOOTH_SIDE:
            return None
    return coef, ok, off


def dot_stats(sub, taken, near):
    """near 裡的孤立小點：回 (粒數, 最近的隔壁有多遠的中位數, 面積, 是不是規則的網點)。sub＝裁圖，taken＝裡面全部的遮罩。"""
    off = np.abs(sub.astype(np.int16) - cv2.medianBlur(sub, 9)).max(axis=2)
    n, _, st, ce = cv2.connectedComponentsWithStats(((off > SMOOTH_LINE) & ~taken).astype(np.uint8), connectivity=8)
    area = int(near.sum())
    if n < 2 or not area:
        return 0, 0.0, area, False
    at = np.round(ce[1:]).astype(int)
    p = ce[1:][near[at[:, 1], at[:, 0]] & (st[1:, 2:4].max(axis=1) <= DOT_SIDE)].astype(np.float32)
    if len(p) < DOT_MIN:
        return len(p), 0.0, area, False
    q = p[::len(p) // 200 + 1]          # 大字的圈裡可能有上萬粒：抽兩百多粒量距離就夠，不建整張距離表
    gap = np.sqrt(np.partition(((q[:, None] - p[None]) ** 2).sum(axis=2), 1, axis=1)[:, 1])
    d = float(np.median(gap))
    even = float((np.abs(gap - d) <= max(1.0, 0.15 * d)).mean())
    return len(p), d, area, d <= DOT_GAP and even >= DOT_EVEN and d * d * len(p) >= DOT_FULL * area


def dotted_parts(rgb, mask, lab, st):
    """周圍是稀疏小網點的遮罩片（lab 的編號）。標點這種小片，圈裡只有幾粒、自己判不出來：旁邊有判成網點的片，
    而自己的圈小到看不出、或點也一樣密，就跟著算。"""
    H, W = mask.shape
    info = []
    for i in range(1, len(st)):
        x, y, w, h = (int(v) for v in st[i, :4])
        m = DOT_REACH + 6
        sl = (slice(max(0, y - m), min(H, y + h + m)), slice(max(0, x - m), min(W, x + w + m)))
        far = cv2.distanceTransform((lab[sl] != i).astype(np.uint8), cv2.DIST_L2, 5)
        info.append(dot_stats(rgb[sl], mask[sl], (far <= DOT_REACH) & ~_dil(mask[sl], 2)))
    yes = np.array([v[3] for v in info], bool)
    if not yes.any():
        return set()
    if not yes.all():
        x, y, w, h = st[1:, :4].T.astype(np.int64)
        d2 = np.array([v[1] for v in info])[yes] ** 2
        X, Y, X2, Y2 = x[yes], y[yes], (x + w)[yes], (y + h)[yes]
        for k in np.flatnonzero(~yes):      # 片可能上萬：一片對全部網點片一次算完
            n, _, area, _ = info[k]
            by = np.maximum(np.maximum(X - x[k] - w[k], x[k] - X2), np.maximum(Y - y[k] - h[k], y[k] - Y2)) <= DOT_REACH
            yes[k] = bool((by & ((area < DOT_MIN * d2) | (n * d2 >= DOT_FULL * area))).any())
    out = {int(k) + 1 for k in np.flatnonzero(yes)}
    return out


def smooth_fill(rgb, mask):
    """遮罩的每一片：周圍一圈是平滑的底（單色或漸層）就照那圈估的平面（或二次曲面）補，不交給模型——模型在這種底上會自己畫出灰點與字影。
    那圈有線條、網點（稀疏的小點也算，見 dotted_parts）、紙紋的不補。回 (新圖, 還沒補的遮罩)。"""
    out = rgb.copy()
    rest = mask.copy()
    H, W = mask.shape
    n, lab, st, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
    dotted = dotted_parts(rgb, mask, lab, st)
    for i in range(1, n):
        if i in dotted:
            continue
        x, y, w, h = (int(v) for v in st[i, :4])
        X0, Y0, X1, Y1 = max(0, x - 12), max(0, y - 12), min(W, x + w + 12), min(H, y + h + 12)
        sl = (slice(Y0, Y1), slice(X0, X1))
        c = lab[sl] == i
        free = ~_dil(mask[sl], 1)
        near = _dil(c, 4) & free
        ring = _dil(c, 10) & free
        # 旁邊大半是別片遮罩、頁邊：看不到底，估不準
        if int(ring.sum()) < 2 * RING_MIN or 2 * int(near.sum()) < int((_dil(c, 4) & ~_dil(c, 1)).sum()):
            continue
        ys, xs = np.nonzero(ring)
        px = rgb[sl][ring].astype(np.float64)
        fit = None
        for order in (1, 2):            # 先試平面，不行再試二次曲面（長條的字跨過彎的漸層）
            fit = _fit_ground(xs, ys, px, w, h, order)
            if fit is not None:
                break
        if fit is None:
            continue
        coef, ok, off = fit
        bad = np.zeros(c.shape, bool)
        bad[ys, xs] = off > SMOOTH_LINE
        if (bad & near).sum() > SMOOTH_NEAR * near.sum():
            continue
        _, bl = cv2.connectedComponents(bad.astype(np.uint8), connectivity=8)
        if np.intersect1d(np.unique(bl[bad & _dil(c, 3)]), np.unique(bl[bad & ~_dil(c, SMOOTH_REACH)])).size:
            continue
        ys, xs = np.nonzero(c)
        v = _ground_terms(xs, ys, w, h, 1 if len(coef) == 3 else 2) @ coef
        if float(np.ptp(v, axis=0).max()) <= 2:         # 單色：用中位數，不留捨入的一階色差
            v = np.repeat(np.median(px[ok], axis=0)[None], len(xs), axis=0)
        out[sl][ys, xs] = np.clip(np.round(v), 0, 255).astype(np.uint8)
        rest[sl] &= ~c
    return out, rest


def telea_infer(x, m):
    """OpenCV TELEA（半徑 3）：沒有擦字模型時的退路。"""
    return cv2.inpaint(np.ascontiguousarray(x), m.astype(np.uint8), TELEA_RADIUS, cv2.INPAINT_TELEA)


# ---------------------------------------------------------------------------
# 4. 擦字模型
# ---------------------------------------------------------------------------
def _is_oom(e, torch):
    oom = getattr(torch.cuda, 'OutOfMemoryError', None)
    return (oom is not None and isinstance(e, oom)) or 'out of memory' in str(e).lower()


class Inpainter:
    """漫畫版 LaMa（lama_large_512px.ckpt 的權重）＋ lama_net.py 的網路。延後載入：第一次 run 才載。"""

    def __init__(self, lama_ckpt, device):
        self.lama_ckpt = lama_ckpt
        self.device = 'cuda' if device == 'cuda' else 'cpu'
        self._torch = None
        self._nets = {}
        self.load_ms = None
        self.cpu_retries = 0     # cuda 記憶體不夠、改用 CPU 重跑的 crop 數
        self.last_log = []

    def build(self, device):
        """建一份網路（device 上）：讀權重檔 → lama_net.build_net（strict）。"""
        import torch
        from . import lama_net
        self._torch = torch
        ck = torch.load(self.lama_ckpt, map_location='cpu', weights_only=True)
        sd = ck.get(CKPT_KEY) if isinstance(ck, dict) else None
        if not isinstance(sd, dict) or not sd:
            raise RuntimeError('lama-ckpt-format')
        return lama_net.build_net(sd, device)

    def net(self, device=None):
        device = device or self.device
        if device not in self._nets:
            t = time.perf_counter()
            self._nets[device] = self.build(device)
            if device == self.device:
                self.load_ms = int(round((time.perf_counter() - t) * 1000))
        return self._nets[device]

    def load(self):
        self.net(self.device)
        return self

    def forward_u8(self, x, m, device=None):
        """x：H×W×3 uint8（邊長 8 的倍數）；m：H×W bool（True＝洞）→ 模型輸出 H×W×3 uint8（0–1 夾住、×255 四捨五入）。
        網路的 forward(image, mask) 自己會把洞清 0、接上遮罩，並輸出 mask·pred＋(1−mask)·image。"""
        device = device or self.device
        net = self.net(device)
        torch = self._torch
        xt = torch.from_numpy(np.ascontiguousarray(x)).to(device).permute(2, 0, 1)[None].float().div_(255.0)
        mt = torch.from_numpy(np.ascontiguousarray(m).astype(np.float32)).to(device)[None, None]
        with torch.inference_mode():
            y = net(xt, mt)
        return to_u8(y[0].permute(1, 2, 0), torch)

    def _infer(self, x, m):
        try:
            return self.forward_u8(x, m)
        except Exception as e:      # cuda 記憶體不夠：清顯存，這個 crop 改用 CPU 重跑一次
            torch = self._torch
            if self.device != 'cuda' or torch is None or not _is_oom(e, torch):
                raise
            torch.cuda.empty_cache()
            self.cpu_retries += 1
            return self.forward_u8(x, m, 'cpu')

    def run(self, rgb, mask):
        """整頁 rgb、整頁遮罩 → 補好的整頁（遮罩外一個像素不變）。"""
        self.load()
        log = []
        try:
            out = inpaint_crops(rgb, mask, self._infer, True, log)
        finally:
            self.last_log = log
            if self.device == 'cuda' and self._torch is not None:
                self._torch.cuda.empty_cache()
        return out


def to_u8(y, torch):
    """模型輸出（H×W×3 浮點 0–1）→ uint8：夾在 0–1、×255、四捨五入（比對腳本兩邊用同一個函式）。"""
    return (y.float().clamp(0, 1) * 255.0).round().to(torch.uint8).cpu().numpy()


# ---------------------------------------------------------------------------
# erase：擦掉 probes 的塊
# ---------------------------------------------------------------------------
def erase(rgb, probes, inpainter):
    """solid 的塊直接填 bg；其餘遮罩聯集交 inpainter.run（None → TELEA，記 fallback）。全部做完再回傳。"""
    t0 = time.perf_counter()
    out = rgb.copy()
    filled = 0
    allm = np.zeros(rgb.shape[:2], bool)
    rest = []
    for p in probes:
        x0, y0, x1, y1 = p['win']
        if p['solid'] and p['bg'] is not None:
            o = out[y0:y1, x0:x1]
            o[p['mask']] = np.array(p['bg'], np.uint8)
            allm[y0:y1, x0:x1] |= p['mask']
            filled += 1
        else:
            rest.append(p)
    t1 = time.perf_counter()
    M = page_mask(rgb.shape, rest)
    touched = allm | M
    if rest and M.any():
        out, M = smooth_fill(out, M)
    inpainted = fallback = 0
    if rest and M.any():
        if inpainter is not None:
            out = inpainter.run(out, M)
            inpainted = len(rest)
        else:
            out = inpaint_crops(out, M, telea_infer, prep=False)
            fallback = len(rest)
    t2 = time.perf_counter()
    assert_outside_unchanged(rgb, out, touched)
    return out, {'filled': filled, 'inpainted': inpainted, 'fallback': fallback,
                 'ms': {'fill': int(round((t1 - t0) * 1000)), 'lama': int(round((t2 - t1) * 1000))}}
