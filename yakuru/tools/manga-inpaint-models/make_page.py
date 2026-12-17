#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""make_page.py：產生並排頁（靜態 HTML＋局部圖），在樣本根開 `python -m http.server` 後看
  http://127.0.0.1:<埠>/out/p34-inpaint/index.html          入口（兩個找字來源的彙總對照）
  http://127.0.0.1:<埠>/out/p34-inpaint/<來源>/index.html    每個 target 一列＋整頁＋彙總表
  http://127.0.0.1:<埠>/out/p34-inpaint/<來源>/synth.html    合成洞（有標準答案）的並排
  http://127.0.0.1:<埠>/out/p34-inpaint/<來源>/view.html#…   原尺寸檢視（局部圖被縮小的大字塊用）

局部圖：target 框（與對上的參考塊）外接框每邊外擴 max(24, 0.25×長邊)，夾在頁內；
  長邊 < 120 放大 3 倍、< 260 放大 2 倍（最近鄰，像素看得清楚）；長邊 > 560 縮到 560（INTER_AREA），
  這種塊每格圖說多一個「原尺寸」連結（view.html 直接從整頁輸出裁原尺寸，不另存檔）。PNG。
遮罩疊圖：該遮罩半透明洋紅＋輪廓（同頁其他 target 的遮罩一起畫，因為擦的是聯集）。
做法沒跑的塊或遮罩（LaMa（ONNX 512）第二輪沒重跑：沒有集合 C、沒有 ink2）那格寫「這組沒跑」，不放舊圖。

用法：
  python make_page.py --set <樣本根> --det ogkalu|ctd     產生該來源的 index.html、synth.html、view.html 與 img/
  python make_page.py --set <樣本根> --top                 只產生入口 out/p34-inpaint/index.html 與 _info.json
"""
import argparse
import html
import json
import os
import sys
from urllib.parse import quote

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402
import masks as Mk  # noqa: E402
import metrics as Q  # noqa: E402

# 白話名稱（欄名、表格、圖說一律用這些，不用 orig／telea／mit 這類代號）。欄的順序固定：
# 原圖 → 遮罩 → 現行做法 → LaMa → LaMa（ONNX 512）→ 漫畫版・照原程式 → 漫畫版・補邊不拉伸（＝C.METHODS 的順序）
MASK_LABEL = {'box': '整個框', 'boxpad': '整個框再往外擴', 'tight': '收緊到字的外接長方形', 'ink': '只蓋筆畫（第一輪）',
              'ink2': '只蓋筆畫（含標音與白邊）', 'ctd': 'ctd 給的文字遮罩（GPL 來源）',
              'whole-ink': '只蓋筆畫（第一輪），整頁一次送進去（3 頁）'}
METHOD_PLAIN = {'telea': '現行做法（OpenCV 補）', 'lama': 'LaMa', 'lama-onnx512': 'LaMa（ONNX 512）',
                'mit': '漫畫版・照原程式（GPL，只當比對）', 'mit-pad': '漫畫版・補邊不拉伸（GPL，只當比對）'}
COL_ORIG = '原圖'
COL_MASK = '遮罩（洋紅＝要擦的範圍）'
DEV_PLAIN = {'cuda': '顯示卡', 'cpu': 'CPU'}
BG_LABEL = {'solid': '單色底', 'color': '彩色', 'dark': '黑底／暗底', 'white': '白底（夾著字或線）', 'tone': '網點',
            'lines': '線條密', 'gradient': '漸層／淡', 'unknown': '不明'}
SET_LABEL = {'A': 'A：壓在圖上的字（參考答案標框外）',
             'B': 'B：首選找字模型當成框外字的（參考答案沒標框內外、或原圖是譯圖）',
             'C': 'C：對話框裡、但底是彩色或漸層（填底色不行）的字'}
DET_LABEL = {'ogkalu': '找字用首選（comic-text-and-bubble-detector）', 'ctd': '找字用 ctd（comic-text-detector）——對照用'}
DET_SHORT = {'ogkalu': '找字用首選', 'ctd': '找字用 ctd（對照）'}
# 找字已定案用首選、框要收緊：主要看「只蓋筆畫（含標音與白邊）」「收緊到字的外接長方形」，其他遮罩當對照。顯示順序主要的在前
MASK_ORDER = ('ink2', 'tight', 'ink', 'box', 'boxpad', 'ctd')
MASK_MAIN = ('ink2', 'tight')
MASK_DEFAULT = 'ink2'
DET_MAIN = 'ogkalu'
BIG = 560
CPU_NOTE = ('CPU 計時受當時機器狀態影響，複核重量約快 1.6～2 倍；LaMa、LaMa（ONNX 512）、漫畫版的 CPU 這輪沒重量（數字是第一輪的），'
            '現行做法（OpenCV 補）的 CPU 這輪有重量。')


def mask_name(k):
    if k not in MASK_ORDER:
        return MASK_LABEL.get(k, k)
    return '%s（%s）' % (MASK_LABEL[k], '主要' if k in MASK_MAIN else '對照')


def run_plain(name):
    """'lama-onnx512-cpu' → 'LaMa（ONNX 512）／CPU'"""
    for m in sorted(METHOD_PLAIN, key=len, reverse=True):
        if name.startswith(m + '-'):
            dev = name[len(m) + 1:]
            if dev in DEV_PLAIN:
                return '%s／%s' % (METHOD_PLAIN[m], DEV_PLAIN[dev])
    return name


def run_method(name):
    for m in sorted(METHOD_PLAIN, key=len, reverse=True):
        if name.startswith(m + '-') and name[len(m) + 1:] in DEV_PLAIN:
            return m
    return None


def det_note(root, det):
    """對照用的來源：列出實際跑了哪些做法（找字定案後沒補跑的不列）。"""
    rd = os.path.join(C.out_dir(root, det), 'runs')
    done = []
    if os.path.isdir(rd):
        names = {fn[:-5] for fn in os.listdir(rd) if fn.endswith('.json') and not fn.startswith('synth-')}
        order = {m: i for i, m in enumerate(C.METHODS)}
        done = [run_plain(n) for n in sorted(names, key=lambda n: (order.get(run_method(n), 9), n))]
    if det == DET_MAIN:
        return '主要結果（找字已定案用首選）。'
    return ('對照用：找字已定案用首選，這組只留第一輪已經跑完的部分（%s），沒跑的不補；做法欄沒有圖＝這組沒跑；'
            '第二輪的改動（只蓋筆畫（含標音與白邊）、漫畫版・補邊不拉伸、集合 C、灰階後處理）沒套到這組。'
            % ('、'.join(done) or '無'))


NOT_ERASED = ('<b>本來就不擦的字</b>：擬聲詞、招牌、作品標題、頁邊的雜誌小註不翻，所以不擦，圖上還在是正常的；'
              '四格小標題、頁邊人物介紹這類參考答案標「要翻」的有擦。對話框裡底是單色的字由另一個流程（填底色）處理，這頁不擦；'
              '對話框裡但底是彩色或漸層的（集合 C）在這頁擦。')

CSS = """
:root{--bg:#fafafa;--fg:#1b1b1b;--mut:#666;--line:#ddd;--card:#fff;--hl:#fff4d6}
body{background:var(--bg);color:var(--fg);font:14px/1.5 "Segoe UI","Microsoft JhengHei",sans-serif;margin:0;padding:12px 16px}
h1{font-size:20px;margin:6px 0 10px} h2{font-size:17px;margin:22px 0 8px;border-bottom:1px solid var(--line)}
h3{font-size:15px;margin:14px 0 6px}
.scroll{overflow-x:auto;max-width:100%;border:1px solid var(--line);background:var(--card);margin:6px 0 12px}
table{border-collapse:collapse} td,th{border:1px solid var(--line);padding:3px 6px;white-space:nowrap;vertical-align:top}
th{background:#f0f0f0;font-weight:600} td.num{text-align:right;font-variant-numeric:tabular-nums}
td.wrap{white-space:normal;min-width:260px;max-width:420px}
tr.hl td{background:var(--hl)}
.ctrl{position:sticky;top:0;background:var(--bg);padding:6px 0;z-index:5;border-bottom:1px solid var(--line)}
.ctrl label{margin-right:10px;white-space:nowrap}
.row{background:var(--card);border:1px solid var(--line);margin:10px 0;padding:6px}
.row .head{font-size:13px;margin-bottom:4px}
.row details{font-size:12px;color:var(--mut)}
.cells{display:flex;gap:6px;overflow-x:auto;align-items:flex-start}
.cells.g7,.cells.g4{display:grid;gap:6px;overflow:visible}
.cells.g7{grid-template-columns:repeat(7,minmax(0,1fr))} .cells.g4{grid-template-columns:repeat(4,minmax(0,1fr))}
@media (max-width:1000px){.cells.g7{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media (max-width:600px){.cells.g7,.cells.g4{grid-template-columns:repeat(2,minmax(0,1fr))}}
.cells.g7 figure img,.cells.g4 figure img{width:100%;height:auto;cursor:zoom-in}
.cells.g7 figcaption,.cells.g4 figcaption{white-space:normal}
.cells.g7 figure>figcaption:first-child,.cells.g4 figure>figcaption:first-child{min-height:2.9em}
figure{margin:0;flex:0 0 auto;min-width:0} figure img{display:block;border:1px solid #ccc;background:#fff}
figcaption{font-size:13px;color:#222;font-weight:600;text-align:center;white-space:nowrap;padding:1px 0}
figcaption small{font-weight:400}
figcaption a.full{font-weight:400;font-size:12px;margin-left:4px}
.na{min-width:80px;min-height:60px;display:flex;align-items:center;justify-content:center;color:#888;border:1px dashed #bbb;padding:6px}
.howto{background:#eef5ff;border:1px solid #c9dcf5;padding:8px 10px;margin:6px 0 10px}
.now{font-weight:600}
.tag{display:inline-block;padding:0 5px;border-radius:3px;background:#eee;margin-right:4px;font-size:12px}
.warn{background:#ffe0e0} .ok{background:#e0f5e0} .mut{color:var(--mut)}
.pages{display:flex;gap:8px;overflow-x:auto} .pages img{width:260px;height:auto}
small{color:var(--mut)}
[hidden]{display:none !important}
"""

VIEW_HTML = """<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>原尺寸檢視</title>
<style>body{background:#fafafa;color:#1b1b1b;font:14px/1.5 "Segoe UI","Microsoft JhengHei",sans-serif;margin:0;padding:12px 16px}
canvas{border:1px solid #ccc;background:#fff;image-rendering:pixelated} .bar{margin:6px 0}</style></head><body>
<div class="bar"><b id="t"></b> <small>原尺寸（1 個像素＝圖上 1 個像素）。<label><input type="checkbox" id="z"> 放大 2 倍</label></small></div>
<div style="overflow:auto"><canvas id="c"></canvas></div>
<script>
const P=new URLSearchParams(location.hash.slice(1)); const r=(P.get('r')||'0,0,0,0').split(',').map(Number);
const box=P.get('box')?P.get('box').split(',').map(Number):null; document.getElementById('t').textContent=P.get('title')||'';
const c=document.getElementById('c'); const w=r[2]-r[0], h=r[3]-r[1]; c.width=w; c.height=h; const g=c.getContext('2d');
function load(u){return new Promise((ok,ng)=>{const i=new Image(); i.onload=()=>ok(i); i.onerror=ng; i.src=u;})}
(async()=>{
  const im=await load(P.get('src')); g.drawImage(im,r[0],r[1],w,h,0,0,w,h);
  if(P.get('mask')){
    const mk=await load(P.get('mask')); const t=document.createElement('canvas'); t.width=w; t.height=h;
    const tg=t.getContext('2d'); tg.drawImage(mk,r[0],r[1],w,h,0,0,w,h);
    const md=tg.getImageData(0,0,w,h).data; const d=g.getImageData(0,0,w,h);
    for(let i=0;i<md.length;i+=4){ if(md[i]>127){ d.data[i]=d.data[i]*0.55+255*0.45; d.data[i+1]=d.data[i+1]*0.55; d.data[i+2]=d.data[i+2]*0.55+160*0.45; } }
    g.putImageData(d,0,0);
  }
  if(box){g.strokeStyle='rgb(0,120,255)'; g.lineWidth=1; g.strokeRect(box[0]-r[0]+0.5,box[1]-r[1]+0.5,box[2]-box[0]-1,box[3]-box[1]-1);}
})();
document.getElementById('z').addEventListener('change',e=>{c.style.width=e.target.checked?(2*w)+'px':''});
</script></body></html>"""


def crop_region(t, W, H):
    bs = [t['box']] + [r['box'] for r in (t.get('refsAll') or [t['ref']]) if r.get('box')]
    x0 = min(b[0] for b in bs)
    y0 = min(b[1] for b in bs)
    x1 = max(b[2] for b in bs)
    y1 = max(b[3] for b in bs)
    m = int(max(24, 0.25 * max(x1 - x0, y1 - y0)))
    return [max(0, int(x0) - m), max(0, int(y0) - m), min(W, int(x1) + m), min(H, int(y1) + m)]


def scale_img(a):
    import cv2
    h, w = a.shape[:2]
    L = max(h, w)
    if L < 120:
        return cv2.resize(a, (w * 3, h * 3), interpolation=cv2.INTER_NEAREST)
    if L < 260:
        return cv2.resize(a, (w * 2, h * 2), interpolation=cv2.INTER_NEAREST)
    if L > BIG:
        s = float(BIG) / L
        return cv2.resize(a, (max(1, int(w * s)), max(1, int(h * s))), interpolation=cv2.INTER_AREA)
    return a


def esc(s):
    return html.escape('' if s is None else str(s))


def fmt(v, nd=2):
    if v is None:
        return '—'
    if isinstance(v, float):
        return ('%.' + str(nd) + 'f') % v
    return str(v)


def threads_plain(th):
    if not th:
        return '—'
    parts = []
    if th.get('torch'):
        parts.append('torch %s' % th['torch'])
    if th.get('onnxIntraOp'):
        parts.append('onnxruntime %s' % th['onnxIntraOp'])
    if th.get('cv2'):
        parts.append('OpenCV %s' % th['cv2'])
    if th.get('cpuCount'):
        parts.append('（CPU 共 %s）' % th['cpuCount'])
    return '、'.join(parts) or '—'


def build_det(root, det):
    import cv2
    out = C.out_dir(root, det)
    tj = C.read_json(os.path.join(out, 'targets.json'))
    mj = C.read_json(os.path.join(out, 'masks.json'))
    sp = os.path.join(out, 'summary.json')
    sm = C.read_json(sp) if os.path.isfile(sp) else {}
    pages = C.load_pages(root)
    targets = tj['targets']
    by_page = {}
    for t in targets:
        by_page.setdefault(t['page'], []).append(t)
    pdir = os.path.join(out, 'pages')
    kinds = [k for k in MASK_ORDER if os.path.isdir(os.path.join(out, 'masks', k))]
    default_k = MASK_DEFAULT if MASK_DEFAULT in kinds else kinds[0]
    cov = {m: Q.coverage(out, m, targets) for m in C.METHODS}
    have = {(m, k) for m in C.METHODS for k in kinds
            if k in cov[m][1] and os.path.isdir(os.path.join(pdir, m, k))}
    meths = [m for m in C.METHODS if any(mm == m for mm, _ in have)]
    imgdir = os.path.join(out, 'img')
    rows_js, big = {}, {}
    for pid in sorted(by_page):
        img = C.read_rgb(C.page_path(root, pages[pid]))
        H, W = img.shape[:2]
        mk = {k: C.read_mask_png(os.path.join(out, 'masks', k, pid + '.png')) for k in kinds}
        outs = {}
        for (m, k) in have:
            p = os.path.join(pdir, m, k, pid + '.png')
            if os.path.isfile(p):
                outs[(m, k)] = C.read_rgb(p)
        for t in by_page[pid]:
            x0, y0, x1, y1 = crop_region(t, W, H)
            if max(x1 - x0, y1 - y0) > BIG:
                big[t['key']] = [x0, y0, x1, y1]
            base = os.path.join(imgdir, '%s-%d' % (pid, t['id']))
            C.save_png(base + '-orig.png', scale_img(img[y0:y1, x0:x1]))
            for k in kinds:
                ov = Mk.overlay(img[y0:y1, x0:x1], [(mk[k][y0:y1, x0:x1], (255, 0, 160))])
                bb = t['box']
                cv2.rectangle(ov, (bb[0] - x0, bb[1] - y0), (bb[2] - x0 - 1, bb[3] - y0 - 1), (0, 120, 255), 1)
                C.save_png(base + '-mask-%s.png' % k, scale_img(ov))
            for (m, k), o in outs.items():
                fn = base + '-%s-%s.png' % (m, k)
                if t['key'] in cov[m][0]:
                    C.save_png(fn, scale_img(o[y0:y1, x0:x1]))
                elif os.path.isfile(fn):
                    os.remove(fn)          # 沒涵蓋的塊不留舊圖（以免看到沒擦的字當成結果）
        # 整頁縮圖（主要遮罩）
        for m in ('orig', 'lama', 'mit', 'mit-pad'):
            if m == 'orig':
                a = img
            else:
                p = os.path.join(pdir, m, default_k, pid + '.png')
                if not os.path.isfile(p):
                    continue
                a = C.read_rgb(p)
            s = 600.0 / a.shape[1]
            C.save_jpg(os.path.join(imgdir, 'page-%s-%s.jpg' % (pid, m)),
                       cv2.resize(a, (600, int(a.shape[0] * s)), interpolation=cv2.INTER_AREA), 90)
        print('%-20s 局部圖 %d 塊' % (pid, len(by_page[pid])))
    with open(os.path.join(out, 'view.html'), 'w', encoding='utf-8') as fh:
        fh.write(VIEW_HTML)

    # ---- HTML
    agg = sm.get('aggregate', {})
    per = sm.get('perTarget', {})
    nset = {s: sum(1 for t in targets if t['set'] == s) for s in ('A', 'B', 'C')}
    b_boxed = [t['key'] for t in targets if t['set'] == 'B' and (t['ref'].get('note') or '').startswith('boxed')]
    H_ = []
    H_.append('<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">'
              '<meta name="viewport" content="width=device-width,initial-scale=1">'
              '<title>擦字比較 %s</title><style>%s</style></head><body>' % (esc(det), CSS))
    H_.append('<h1>P3-4 擦字比較：%s</h1>' % esc(DET_LABEL[det]))
    H_.append('<div class="howto">這頁在比「把壓在圖上的字擦掉、補回底下畫面」的幾種做法。下面每一列是一塊要擦的字，'
              '由左到右固定是：原圖 → 遮罩（洋紅＝要擦的範圍，藍框＝找字框）→ 現行做法（OpenCV 補）→ LaMa → LaMa（ONNX 512）→ '
              '漫畫版・照原程式 → 漫畫版・補邊不拉伸（兩個漫畫版都是 GPL，只當比對）。'
              '看每格補完的地方：有沒有殘字（含標音小字、刪節號、白邊）、有沒有一塊顏色不對的補丁、線條或網點有沒有糊掉或斷掉。'
              '<br>目前看的是：<span class="now">%s</span>，遮罩：<span class="now" id="nowmask">%s</span>（上方選單可換遮罩）。'
              '<br><b>漫畫版兩種前處理</b>：「照原程式」是 manga-image-translator 原本的做法，把每塊圖<b>拉伸</b>成 8 的倍數再縮回'
              '（兩次重取樣，網點容易糊）；「補邊不拉伸」是同一個模型、前處理改成和 LaMa 一樣（往右下補邊到 8 的倍數，不重取樣）。'
              '<br><b>LaMa（ONNX 512）</b>這輪沒重跑（太慢）：只有集合 A、B 與第一輪五種遮罩的舊結果（沒有灰階後處理），'
              '集合 C 與「只蓋筆畫（含標音與白邊）」那格寫「這組沒跑」。'
              '<br><b>灰階後處理</b>（這輪起所有做法都套）：補的那一小塊周圍是灰階時，補出來的像素轉成灰階再貼回；彩色頁不動。'
              '<br>%s<br>%s</div>' % (esc(DET_LABEL[det]), esc(MASK_LABEL[default_k]), esc(det_note(root, det)), NOT_ERASED))
    H_.append('<p><a href="../index.html">← 入口（兩個來源對照）</a>｜<a href="synth.html">合成洞並排</a>｜'
              '要擦的框 %d 個，在 %d 頁；參考答案裡要擦的框外字 %d 塊，這個找字來源漏掉 %d 塊（見下方「漏掉的字」表）。<br><small>'
              % (len(targets), len(by_page), tj['R']['R'], len(tj['missed'])))
    for s in ('A', 'B', 'C'):
        H_.append('%s（%d 塊）<br>' % (esc(SET_LABEL[s]), nset[s]))
    H_.append('集合 B 是「參考答案沒有標框內外、或原圖是譯圖，但首選找字模型當成框外字的」；其中參考答案標框內的只有 %s。'
              '集合 C 取自框內字填色試驗（p34-boxed）判成「底不是單色、要靠擦字模型」的塊，已在 A／B 的不重複（%s）。'
              'sjp-* 原圖是譯圖（圖上已是中文），照樣擦。局部圖放大用最近鄰。</small></p>'
              % (esc('、'.join(b_boxed) or '沒有'), esc('、'.join(tj['R'].get('Cdup') or []) or '無')))

    # 三者並列（重點表）
    H_.append('<h2>重點：LaMa／漫畫版・照原程式／漫畫版・補邊不拉伸 並列</h2>')
    H_.append('<div class="scroll"><table><tr><th>遮罩</th><th>做法</th><th>殘字框數（塊）</th><th>有小殘留的塊／塊數</th>'
              '<th>小殘留元件</th><th>字的像素沒變比例</th><th>合成洞 PSNR / SSIM / 高頻比（只蓋筆畫的洞，A＋B）</th>'
              '<th>合成洞（網點底的洞）</th></tr>')
    syn = sm.get('synthetic', {})
    for k in [x for x in MASK_MAIN if x in kinds]:
        for m in ('telea', 'lama', 'mit', 'mit-pad'):
            r = agg.get(m, {}).get(k)
            if not r:
                continue
            sv = ((syn.get(m) or {}).get('ink') or {})
            a1, tn = sv.get('r1'), sv.get('tone')
            H_.append('<tr class="%s"><td>%s</td><td>%s</td><td class="num">%s（%s 塊）</td><td class="num">%s／%s</td>'
                      '<td class="num">%s</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td></tr>'
                      % ('hl' if m != 'telea' else '', esc(mask_name(k)), esc(METHOD_PLAIN[m]), r['residTotal'], r['residBlocks'],
                         r.get('smallBlocks', '—'), r.get('smallN', '—'), r.get('smallComps', '—'), fmt(r.get('sameFracMean'), 3),
                         '—' if not a1 else '%s / %s / %s (n=%d)' % (fmt(a1['psnr'], 1), fmt(a1['ssim'], 3), fmt(a1['hfMedian'], 2), a1['n']),
                         '—' if not tn else '%s / %s / %s (n=%d)' % (fmt(tn['psnr'], 1), fmt(tn['ssim'], 3), fmt(tn['hfMedian'], 2), tn['n'])))
    H_.append('</table></div><small>殘字框數：輸出整頁重新給首選找字模型找到的文字框數——<b>量不到標音小字、刪節號、半個字這種小殘留</b>。'
              '小殘留：參考塊外擴 8px 內「原圖屬於字的像素」（用 ctd 文字遮罩當參考，只當量測；白邊不算）擦完幾乎沒變、'
              '而且在輸出裡還和周圍的底不同的連通塊（≥ 6px）；有一塊以上就算「有小殘留」。網點底上補出來的點會被誤算，要看圖。字的像素沒變比例：越低越好。合成洞：把字的形狀搬到沒字的地方挖洞再補、和原圖比'
              '（PSNR、SSIM 越高越像，高頻比 1＝細節一樣多、&lt;1＝網點被抹平）。數字只當輔助，畫質要看圖。</small>')

    # 彙總表
    H_.append('<h2>彙總：做法 × 遮罩（全部塊）</h2><div class="scroll"><table><tr><th>做法</th><th>遮罩</th><th>塊數</th>'
              '<th>殘字框數（≥0.4）</th><th>有殘字框的塊</th><th>有小殘留的塊</th><th>小殘留元件</th><th>字的像素沒變比例</th>'
              '<th>筆畫沒變比例（舊量法）</th><th>邊緣比中位數</th></tr>')
    ao = sm.get('aggregateOrig', {})
    H_.append('<tr class="mut"><td>原圖（沒擦，對照）</td><td>—</td><td>—</td><td class="num">%s</td><td class="num">%s</td><td>—</td><td>—</td>'
              '<td>—</td><td>—</td><td>—</td></tr>' % (fmt(ao.get('residTotal')), fmt(ao.get('residBlocks'))))
    for m in C.METHODS:
        for k in list(MASK_ORDER) + ['whole-ink']:
            r = agg.get(m, {}).get(k)
            if not r:
                continue
            H_.append('<tr><td>%s</td><td>%s</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td>'
                      '<td class="num">%s</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td></tr>'
                      % (esc(METHOD_PLAIN[m]), esc(mask_name(k)), r['n'], r['residTotal'], r['residBlocks'],
                         r.get('smallBlocks', '—'), r.get('smallComps', '—'), fmt(r.get('sameFracMean'), 3),
                         fmt(r['stillInkMean'], 3), fmt(r['edgeMedian'], 3)))
    H_.append('</table></div><small>LaMa（ONNX 512）的塊數比較少：這輪沒重跑，只有集合 A、B。殘字框數量不到標音與刪節號，要看「小殘留」。'
              '筆畫沒變比例（舊量法）用第一輪的 ink_core 當字的像素，ink_core 錯的塊不準。邊緣比：遮罩邊界梯度 ÷ 外圈梯度（&gt;1 接縫明顯）。'
              '只當輔助，要看圖。</small>')
    # 依集合
    H_.append('<h3>依集合（遮罩：%s）：有小殘留的塊／塊數、殘字框數</h3><div class="scroll"><table><tr><th>做法</th>' % esc(MASK_LABEL[default_k]))
    for s in ('A', 'B', 'C'):
        H_.append('<th>%s</th>' % esc(SET_LABEL[s]))
    H_.append('</tr>')
    for m in C.METHODS:
        r = agg.get(m, {}).get(default_k)
        if not r:
            H_.append('<tr><td>%s</td><td colspan="3" class="mut">這組沒跑</td></tr>' % esc(METHOD_PLAIN[m]))
            continue
        H_.append('<tr><td>%s</td>' % esc(METHOD_PLAIN[m]))
        for s in ('A', 'B', 'C'):
            v = (r.get('bySet') or {}).get(s)
            H_.append('<td class="num">%s</td>' % ('—' if not v else '%s／%s，殘字框 %s' % (v['smallBlocks'], v['smallN'], v['residTotal'])))
        H_.append('</tr>')
    H_.append('</table></div>')

    # 合成洞
    if syn:
        groups = sorted({g for m in syn.values() for sh in ('ink', 'box') for g in (m.get(sh) or {})} - {'all', 'r1'})
        groups = ['r1', 'all'] + groups
        H_.append('<h2>合成洞（把遮罩形狀搬到沒字的地方補，和原圖比）</h2><div class="scroll"><table><tr><th>做法</th><th>洞的形狀</th>')
        for g in groups:
            lab = {'r1': '集合 A＋B 的洞（五個做法同一批）', 'all': '全部的洞（含集合 C）'}.get(g) or BG_LABEL.get(g, g)
            H_.append('<th>%s<br>PSNR / SSIM / 高頻比</th>' % esc(lab))
        H_.append('</tr>')
        for m in C.METHODS:
            for sh in ('ink', 'box'):
                d = (syn.get(m) or {}).get(sh)
                if not d:
                    continue
                H_.append('<tr class="%s"><td>%s</td><td>%s</td>' % ('hl' if m in ('lama', 'mit', 'mit-pad') else '',
                                                                       esc(METHOD_PLAIN[m]), esc(MASK_LABEL[sh])))
                for g in groups:
                    v = d.get(g)
                    H_.append('<td class="num">%s</td>' % ('—' if not v else '%s / %s / %s <small>(n=%d)</small>' % (
                        fmt(v['psnr'], 1), fmt(v['ssim'], 3), fmt(v['hfMedian'], 2), v['n'])))
                H_.append('</tr>')
        H_.append('</table></div><small>PSNR（dB，越高越像）、SSIM（灰階，洞內平均）、高頻比（洞內 Laplacian 變異數 輸出÷原圖，'
                  '&lt;1＝網點細節被抹平）。洞的形狀是第一輪的「只蓋筆畫」與「整個框」。分組依洞底下原圖的特徵自動粗分。'
                  'LaMa（ONNX 512）是第一輪的結果（只有 A＋B 的洞、沒有灰階後處理）。</small>')
    # 速度
    spd = sm.get('speed', {})
    if spd:
        H_.append('<h2>速度（每頁＝遮罩製作＋推論＋貼回，3 次中位數）</h2><div class="scroll"><table><tr><th>做法／裝置</th>'
                  '<th>精度</th><th>量測</th><th>頁數</th><th>每頁中位數 ms</th><th>全部頁合計 ms</th><th>遮罩製作中位數 ms</th>'
                  '<th>補的小塊數</th><th>每小塊中位數 ms</th><th>小塊中位像素</th><th>整頁送進去 ms（3 頁）</th><th>載入 ms</th>'
                  '<th>匯入 ms</th><th>暖機 ms</th><th>模型 MB</th><th>顯存 allocated / reserved MiB</th>'
                  '<th>整張卡已用 前→後 MiB</th><th>執行緒</th></tr>')
        order = {m: i for i, m in enumerate(C.METHODS)}
        for name in sorted(spd, key=lambda n: (order.get(spd[n].get('method'), 9), spd[n].get('device') != 'cuda')):
            s = spd[name]
            wh = s.get('whole') or {}
            wtxt = '、'.join('%s %s' % (p, fmt(v.get('ms'), 0) if 'ms' in v else '失敗') for p, v in wh.items())
            smi = s.get('nvidiaSmi') or {}
            rnd = ('第二輪（計時遮罩：%s）' % MASK_LABEL.get(s.get('timeMask'), s.get('timeMask'))) if s.get('timeMask') \
                else '第一輪（計時遮罩：只蓋筆畫（第一輪））'

            def used(x):
                return x[0]['usedMiB'] if x else None
            H_.append('<tr><td>%s</td><td>%s</td><td>%s</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td>'
                      '<td class="num">%s</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td><td>%s</td>'
                      '<td class="num">%s</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td>'
                      '<td>%s</td><td>%s</td></tr>'
                      % (esc(run_plain(name)), esc(s.get('precision')), esc(rnd), s.get('pages', '—'), fmt(s.get('msMedian'), 0),
                         fmt(s.get('msSum'), 0), fmt(s.get('msMaskMedian'), 0), s.get('crops'), fmt(s.get('cropMsMedian'), 0),
                         fmt(s.get('cropPxMedian'), 0), esc(wtxt), fmt(s.get('loadMs'), 0), fmt(s.get('importMs'), 0),
                         fmt(s.get('firstMs'), 0), fmt(s['modelBytes'] / 1048576.0, 1) if s.get('modelBytes') else '—',
                         '%s / %s' % (fmt(s.get('cudaMaxMemoryAllocatedMiB'), 0), fmt(s.get('cudaMaxMemoryReservedMiB'), 0))
                         if s.get('cudaMaxMemoryAllocatedMiB') is not None else '—',
                         '%s → %s' % (used(smi.get('before')), used(smi.get('after'))) if smi else '—',
                         esc(threads_plain(s.get('threads')))))
        H_.append('</table></div><small>%s第一輪與第二輪的頁數、計時遮罩不同（第二輪多了集合 C 的 4 頁），合計 ms 不能直接比，'
                  '比每頁中位數。顯示卡平常被別的程式佔用，整張卡已用量記在表上。</small>' % esc(CPU_NOTE))
    # 遮罩統計
    ms_ = sm.get('maskStats', {})
    if ms_:
        H_.append('<h2>遮罩</h2><div class="scroll"><table><tr><th>遮罩</th><th>面積合計 px</th><th>蓋住 ctd 遮罩比例（平均）</th>'
                  '<th>不在 ctd 遮罩裡的比例（平均）</th><th>遮罩外還剩字的塊</th><th>遮罩外剩下的字元件</th></tr>')
        for k in MASK_ORDER:
            v = ms_.get(k) or {}
            if not v:
                continue
            H_.append('<tr><td>%s</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td>'
                      '<td class="num">%s</td></tr>' % (esc(mask_name(k)), v.get('areaSum'), fmt(v.get('coverCtdMean'), 3),
                                                        fmt(v.get('extraVsCtdMean'), 3), v.get('leftBlocks', '—'), v.get('leftComps', '—')))
        H_.append('</table></div><small>「遮罩外剩下的字」：參考塊外擴 8px 內屬於字的像素（ctd 文字遮罩∩和底色差很多）落在同頁遮罩聯集外、'
                  '≥ 6px 的連通塊。<b>收緊到字的外接長方形</b>有幾塊面積比整個框大：不是 bug——找字框本來就貼著字時，'
                  '字的外接長方形每邊再留 max(4, 0.15×字級) px 會超出框（字級 170～260 px 的 hr-kutsujoku 每邊留 26～39 px），'
                  '而且被當成字的元件可以有 40% 在框外。</small>')
    # ink2 逐塊
    H_.append('<h2>只蓋筆畫：第一輪 vs 含標音與白邊（逐塊）</h2><details open><summary>展開／收起</summary>'
              '<div class="scroll"><table><tr><th>塊</th><th>集合</th><th>底</th><th>蓋住 ctd 遮罩比例 第一輪 → 第二輪</th>'
              '<th>遮罩外剩下的字元件 第一輪 → 第二輪</th><th>收進的小元件</th><th>白邊寬 px</th><th>面積 ÷ 整個框</th></tr>')
    for t in targets:
        st = mj['targets'][t['key']]['stats']
        i2 = (mj['targets'][t['key']]['ink'] or {}).get('ink2') or {}
        a1, a2 = st.get('ink') or {}, st.get('ink2') or {}
        warn = (a2.get('leftComps') or 0) > 0
        H_.append('<tr class="%s"><td>%s</td><td>%s</td><td>%s</td><td class="num">%s → %s</td><td class="num">%s → %s</td>'
                  '<td class="num">%s</td><td class="num">%s</td><td class="num">%s</td></tr>'
                  % ('hl' if warn else '', esc(t['key']), t['set'], esc(BG_LABEL.get(t['bgClass'])), fmt(a1.get('coverCtd'), 2),
                     fmt(a2.get('coverCtd'), 2), a1.get('leftComps', '—'), a2.get('leftComps', '—'), i2.get('smallAdded', '—'),
                     i2.get('haloW', '—') if not i2.get('haloOpen') else '（字周圍本來就白）',
                     fmt(a2['area'] / max(1, st['box']['area']), 2) if a2 else '—'))
    H_.append('</table></div></details><small>黃底＝第二輪的遮罩外還剩字元件（≥ 6px）。蓋住 ctd 比例「—」＝那塊沒有 ctd 遮罩。'
              'ctd 遮罩本身也會漏標音或把底算進去，數字只當線索。</small>')
    H_.append('<h2>漏掉的字（找字沒框到，所以沒擦）</h2><div class="scroll"><table><tr><th>頁</th><th>參考塊</th>'
              '<th>類別</th><th>被框蓋住</th><th>原文</th><th>參考答案的備註</th></tr>')
    for x in tj['missed']:
        H_.append('<tr><td>%s</td><td>#%s</td><td>%s</td><td class="num">%s</td><td>%s</td><td class="wrap">%s</td></tr>'
                  % (esc(x['page']), x['ref']['id'], esc(x['ref']['kind']), fmt(x['covered']), esc(x['ref']['text']),
                     esc(x['ref']['note'])))
    H_.append('</table></div>')
    # 控制列
    H_.append('<h2>每一塊要擦的字</h2><div class="ctrl"><b>%s｜遮罩：</b>' % esc(DET_LABEL[det]))
    for k in kinds:
        H_.append('<label><input type="radio" name="mk" value="%s"%s> %s</label>' % (k, ' checked' if k == default_k else '',
                                                                                     esc(mask_name(k))))
    H_.append('<br><b>底：</b><select id="bgf"><option value="">全部</option>')
    for g in BG_LABEL:
        n = sum(1 for t in targets if t['bgClass'] == g)
        if n:
            H_.append('<option value="%s">%s（%d）</option>' % (g, esc(BG_LABEL[g]), n))
    H_.append('</select> <b>集合：</b><select id="setf"><option value="">全部</option>')
    for s in ('A', 'B', 'C'):
        H_.append('<option value="%s">%s（%d）</option>' % (s, esc(SET_LABEL[s]), nset[s]))
    H_.append('</select> <label><input type="checkbox" id="solidf"> 只看非單色底</label> <span id="cnt"></span></div>')
    for t in targets:
        key = t['key']
        mi = mj['targets'][key]
        bg = t['bg']
        base = 'img/%s-%d' % (t['page'], t['id'])
        rows_js[key] = per.get(key, {})
        flags = []
        if bg.get('solid'):
            flags.append('<span class="tag ok">框外一圈是單色（現行填色就夠）</span>')
        if t.get('translatedSource'):
            flags.append('<span class="tag">原圖是譯圖</span>')
        if t.get('mixed'):
            flags.append('<span class="tag warn">框也蓋住不該擦的參考塊 %s</span>' % esc(t['mixed']))
        if mi['ink'].get('fallback'):
            flags.append('<span class="tag warn">只蓋筆畫做不出來→退回整個框</span>')
        if t.get('overlaps'):
            flags.append('<span class="tag">和 #%s 重疊（遮罩取聯集）</span>' % esc(','.join(map(str, t['overlaps']))))
        refs = t.get('refsAll') or [t['ref']]
        i2 = mi['ink'].get('ink2') or {}
        H_.append('<div class="row" data-bg="%s" data-set="%s" data-solid="%d" data-key="%s">' % (
            esc(t['bgClass']), t['set'], 1 if bg.get('solid') else 0, esc(key)))
        H_.append('<div class="head"><b>%s #%d</b> <span class="tag">集合 %s</span><span class="tag">%s</span> 字級約 %s px ｜ 「%s」 %s'
                  '<details><summary>細節（給開發看）</summary>參考塊 %s｜備註：%s｜找字類別 %s、分數 %s｜'
                  '底：通道標準差 %s、彩度 %s、暗 %s、白 %s、邊緣 %s、高頻 %s｜第一輪只蓋筆畫：選 %s、描邊 +%s px、外擴 +%s px｜'
                  '第二輪：收小元件 %s 個（門檻 %s）、白邊寬 %s px、併入白邊 %s px、別塊框內丟掉 %s px｜tags %s</details>'
                  '<div class="scroll mtab"></div></div>'
                  % (esc(t['page']), t['id'], t['set'], esc(BG_LABEL.get(t['bgClass'])), t['font'],
                     esc(' / '.join((r.get('text') or '') for r in refs)), ''.join(flags),
                     esc(','.join('#%s %s' % (r['id'], r['kind']) for r in refs)), esc(' / '.join(r.get('note') or '' for r in refs)),
                     esc(t.get('detKind')), t.get('score'), bg.get('ringStd'), bg.get('sat'), bg.get('dark'), bg.get('white'),
                     bg.get('edge'), bg.get('hf'), esc(mi['ink'].get('chosen')), mi['ink'].get('outlinePx'), mi['ink'].get('growPx'),
                     i2.get('smallAdded'), i2.get('peakMin'), i2.get('haloW'), i2.get('haloPx'), i2.get('droppedForbidPx'),
                     esc(','.join(t.get('tags') or []))))
        # 直長的局部圖一列七格，橫長的一列四格（兩行）；順序不變、不用橫向捲動
        from PIL import Image
        with Image.open(os.path.join(imgdir, '%s-%d-orig.png' % (t['page'], t['id']))) as im:
            iw, ih = im.size
        H_.append('<div class="cells %s">' % ('g7' if iw <= 0.9 * ih else 'g4'))
        bigr = big.get(key)
        fullp = ''
        if bigr:
            fullp = ' data-r="%s" data-box="%s"' % (','.join(map(str, bigr)), ','.join(map(str, t['box'])))
        H_.append('<figure><figcaption>%s%s</figcaption><img loading="lazy" src="%s-orig.png"></figure>'
                  % (COL_ORIG, ('<a class="full" target="_blank" href="view.html#%s">原尺寸</a>' % esc(
                      'src=../../../%s&r=%s&box=%s&title=%s' % (pages[t['page']]['file'], ','.join(map(str, bigr)),
                                                              ','.join(map(str, t['box'])), quote(key + ' 原圖')))) if bigr else '', base))
        H_.append('<figure data-src="../../../%s" data-mask="masks/{m}/%s.png" data-title="%s 遮罩"%s><figcaption>%s<br>'
                  '<small class="mkc">%s</small>%s</figcaption><img loading="lazy" class="mk" data-pat="%s-mask-{m}.png" '
                  'src="%s-mask-%s.png"></figure>'
                  % (esc(pages[t['page']]['file']), esc(t['page']), esc(key), fullp, COL_MASK, esc(MASK_LABEL[default_k]),
                     '<a class="full" target="_blank">原尺寸</a>' if bigr else '', base, base, default_k))
        for m in C.METHODS:
            cov_t = key in cov[m][0] and m in meths
            show = cov_t and (m, default_k) in have      # 預設遮罩這格有圖才給 src（沒跑的不發出找不到檔的請求）
            H_.append('<figure class="meth" data-meth="%s" data-cov="%d" data-src="pages/%s/{m}/%s.png" data-title="%s %s"%s>'
                      '<figcaption>%s%s</figcaption><img loading="lazy" class="mk" data-pat="%s-%s-{m}.png"%s%s>'
                      '<div class="na"%s>這組沒跑</div></figure>'
                      % (m, 1 if cov_t else 0, m, esc(t['page']), esc(key), esc(METHOD_PLAIN[m]), fullp, esc(METHOD_PLAIN[m]),
                         '<a class="full" target="_blank">原尺寸</a>' if bigr else '', base, m,
                         (' src="%s-%s-%s.png"' % (base, m, default_k)) if show else '', '' if show else ' hidden',
                         ' hidden' if show else ''))
        H_.append('</div></div>')
    # 整頁
    H_.append('<h2>整頁四欄（遮罩：%s；點圖開原尺寸）</h2><p class="howto">由左到右：原圖 → LaMa → 漫畫版・照原程式 → '
              '漫畫版・補邊不拉伸（漫畫版都是 GPL，只當比對）。%s</p>' % (esc(MASK_LABEL[default_k]), NOT_ERASED))
    for pid in sorted(by_page):
        H_.append('<div class="row"><div class="head"><b>%s</b>（%d 塊）</div><div class="pages">' % (esc(pid), len(by_page[pid])))
        for m, lab, full in (('orig', COL_ORIG, '../../../' + pages[pid]['file']),
                             ('lama', METHOD_PLAIN['lama'], 'pages/lama/%s/%s.png' % (default_k, pid)),
                             ('mit', METHOD_PLAIN['mit'], 'pages/mit/%s/%s.png' % (default_k, pid)),
                             ('mit-pad', METHOD_PLAIN['mit-pad'], 'pages/mit-pad/%s/%s.png' % (default_k, pid))):
            if os.path.isfile(os.path.join(imgdir, 'page-%s-%s.jpg' % (pid, m))):
                H_.append('<figure><figcaption>%s</figcaption><a href="%s" target="_blank"><img loading="lazy" '
                          'src="img/page-%s-%s.jpg"></a></figure>' % (esc(lab), esc(full), esc(pid), m))
        H_.append('</div></div>')
    # 整頁送進去 vs crop
    whole_pages = sorted({p for m in C.METHODS for p in (os.listdir(os.path.join(pdir, m, 'whole-ink'))
                                                         if os.path.isdir(os.path.join(pdir, m, 'whole-ink')) else [])})
    if whole_pages:
        H_.append('<h2>整頁一次送進去 vs 切小塊送（遮罩：只蓋筆畫（第一輪）；原尺寸 PNG 連結）</h2><div class="scroll"><table><tr><th>頁</th>')
        for m in C.METHODS:
            H_.append('<th>%s</th>' % esc(METHOD_PLAIN[m]))
        H_.append('</tr>')
        for fn in whole_pages:
            pid = fn[:-4]
            H_.append('<tr><td>%s</td>' % esc(pid))
            for m in C.METHODS:
                if not os.path.isfile(os.path.join(pdir, m, 'whole-ink', fn)):
                    H_.append('<td class="mut">這組沒跑</td>')
                    continue
                H_.append('<td><a href="pages/%s/whole-ink/%s" target="_blank">整頁一次送</a>｜'
                          '<a href="pages/%s/ink/%s" target="_blank">切小塊送</a></td>' % (m, esc(fn), m, esc(fn)))
            H_.append('</tr>')
        H_.append('</table></div>')
    H_.append('<script>const PER=%s;const METHODS=%s;const LABEL=%s;const MASKL=%s;const COVM=%s;</script>' % (
        json.dumps(rows_js, ensure_ascii=False), json.dumps(list(C.METHODS)),
        json.dumps(METHOD_PLAIN, ensure_ascii=False), json.dumps(MASK_LABEL, ensure_ascii=False),
        json.dumps({m: sorted(k for mm, k in have if mm == m) for m in C.METHODS})))
    H_.append(r"""<script>
function cur(){return document.querySelector('input[name=mk]:checked').value}
function fmt(v,n){return v==null?'—':(typeof v==='number'?v.toFixed(n):v)}
function fullLink(fig,m){
  const a=fig.querySelector('a.full'); if(!a||!fig.dataset.r) return;
  let q='src='+fig.dataset.src.replace('{m}',m)+'&r='+fig.dataset.r+'&box='+fig.dataset.box+'&title='+encodeURIComponent(fig.dataset.title+'（'+MASKL[m]+'）');
  if(fig.dataset.mask) q+='&mask='+fig.dataset.mask.replace('{m}',m);
  a.href='view.html#'+q;
}
function render(){
  const m=cur();
  document.querySelectorAll('img.mk').forEach(i=>{
    const fig=i.closest('figure'); let ok=true;
    if(fig.dataset.meth){ ok=fig.dataset.cov==='1' && (COVM[fig.dataset.meth]||[]).includes(m); fig.querySelector('.na').hidden=ok; i.hidden=!ok;
      const a=fig.querySelector('a.full'); if(a) a.hidden=!ok; }
    if(ok){const s=i.dataset.pat.replace('{m}',m); if(i.getAttribute('src')!==s) i.setAttribute('src',s);}
    fullLink(fig,m);
  });
  document.querySelectorAll('.mkc').forEach(c=>c.textContent=MASKL[m]);
  document.getElementById('nowmask').textContent=MASKL[m];
  document.querySelectorAll('.row[data-key]').forEach(r=>{
    const p=PER[r.dataset.key]||{}; const o=p.orig||{};
    let h='<table><tr><th>做法（遮罩：'+MASKL[m]+'）</th><th>殘字框</th><th>小殘留：字沒變比例／元件</th><th>最高分</th><th>邊緣比</th><th>合成洞 PSNR/SSIM/高頻（只蓋筆畫形狀的洞）</th></tr>';
    h+='<tr class="mut"><td>原圖（沒擦）</td><td class="num">'+fmt(o.resid,0)+'</td><td>—</td><td class="num">'+fmt(o.maxScore,3)+'</td><td>—</td><td>—</td></tr>';
    METHODS.forEach(k=>{const v=(p[k]||{})[m]; const sy=((p.synth||{})[k]||{}).ink||[];
      const st=sy.map(x=>fmt(x.psnr,1)+'/'+fmt(x.ssim,3)+'/'+fmt(x.hf,2)).join('，');
      if(!v){h+='<tr class="mut"><td>'+LABEL[k]+'</td><td colspan="4">這組沒跑</td><td>'+(st||'—')+'</td></tr>'; return;}
      const s=v.small||{};
      h+='<tr><td>'+LABEL[k]+'</td><td class="num">'+fmt(v.resid,0)+'</td><td class="num">'+(v.small?fmt(s.sameFrac,3)+'／'+s.sameComps:'—')+'</td><td class="num">'+fmt(v.maxScore,3)+'</td><td class="num">'+fmt(v.edge,2)+'</td><td>'+(st||'—')+'</td></tr>'});
    r.querySelector('.mtab').innerHTML=h+'</table>';
  });
  filt();
}
function filt(){
  const bg=document.getElementById('bgf').value, st=document.getElementById('setf').value, ns=document.getElementById('solidf').checked;
  let n=0; document.querySelectorAll('.row[data-key]').forEach(r=>{
    const ok=(!bg||r.dataset.bg===bg)&&(!st||r.dataset.set===st)&&(!ns||r.dataset.solid==='0');
    r.style.display=ok?'':'none'; if(ok) n++});
  document.getElementById('cnt').textContent='顯示 '+n+' 塊';
}
document.querySelectorAll('input[name=mk]').forEach(e=>e.addEventListener('change',render));
['bgf','setf','solidf'].forEach(i=>document.getElementById(i).addEventListener('change',filt));
{const h=(location.hash.match(/mk=([\w-]+)/)||[])[1]; const r=h&&document.querySelector('input[name=mk][value="'+h+'"]'); if(r) r.checked=true;}
render();
document.addEventListener('click',e=>{const i=e.target;if(i.tagName==='IMG'&&i.closest('.cells'))window.open(i.src,'_blank');});
</script></body></html>""")
    with open(os.path.join(out, 'index.html'), 'w', encoding='utf-8') as f:
        f.write(''.join(H_))
    build_synth(root, det, out, pages, sm)
    print('寫好 %s' % os.path.join(out, 'index.html'))


def build_synth(root, det, out, pages, sm):
    sj = C.read_json(os.path.join(out, 'synthetic.json'))
    hb = sm.get('syntheticHoleBg', {})
    scores = {}
    for m in C.METHODS:
        p = os.path.join(out, 'runs', 'synth-%s.json' % m)
        if os.path.isfile(p):
            for r in C.read_json(p)['holes']:
                scores[(m, r['key'], r['n'], r['shape'])] = r
    imgs = {}
    H_ = ['<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" '
          'content="width=device-width,initial-scale=1"><title>合成洞 %s</title><style>%s</style></head><body>' % (esc(det), CSS),
          '<h1>合成洞並排：%s</h1><p><a href="index.html">← 回這個來源的主頁</a></p>'
          '<div class="howto">這頁在比「補畫面」本身準不準：把每塊字的「只蓋筆畫（第一輪）」形狀搬到同頁沒有字的地方挖洞再補，'
          '原圖就是標準答案。每一列是一個洞，由左到右固定是：原圖（答案）→ 現行做法（OpenCV 補）→ LaMa → LaMa（ONNX 512）→ '
          '漫畫版・照原程式 → 漫畫版・補邊不拉伸（漫畫版都是 GPL，只當比對）；圖下數字是 PSNR／SSIM／高頻比'
          '（越接近原圖越好，高頻比 1＝細節和原圖一樣多、小於 1＝糊掉）。'
          '看補的地方和原圖比：有沒有一塊顏色不對的補丁、線條或網點有沒有糊掉或斷掉。'
          'LaMa（ONNX 512）是第一輪的結果，集合 C 的洞沒有那格。</div>' % esc(DET_LABEL[det])]
    for h in sj['holes']:
        pid = h['page']
        if pid not in imgs:
            imgs[pid] = C.read_rgb(C.page_path(root, pages[pid]))
        img = imgs[pid]
        Hh, Ww = img.shape[:2]
        fx0, fy0, fx1, fy1 = h['footprint']
        X0, Y0, X1, Y1 = max(0, fx0 - 16), max(0, fy0 - 16), min(Ww, fx1 + 16), min(Hh, fy1 + 16)
        name = '%s-%d-%s' % (pid, h['id'], h['n'])
        a = img[Y0:Y1, X0:X1].copy()
        C.save_png(os.path.join(out, 'img', 'synth-%s-orig.png' % name), scale_img(a))
        cls = (hb.get('%s/%d' % (h['key'], h['n'])) or {}).get('bgClass')
        H_.append('<div class="row"><div class="head"><b>%s #%d 洞 %d</b> <span class="tag">%s</span></div><div class="cells">'
                  % (esc(pid), h['id'], h['n'], esc(BG_LABEL.get(cls, cls))))
        H_.append('<figure><figcaption>原圖（答案）</figcaption><img loading="lazy" src="img/synth-%s-orig.png"></figure>' % name)
        for m in C.METHODS:
            src = os.path.join(out, 'synth', m, '%s-ink.png' % name)
            if not os.path.isfile(src) or (m, h['key'], h['n'], 'ink') not in scores:
                H_.append('<figure><figcaption>%s</figcaption><div class="na">這組沒跑</div></figure>' % esc(METHOD_PLAIN[m]))
                continue
            C.save_png(os.path.join(out, 'img', 'synth-%s-%s.png' % (name, m)), scale_img(C.read_rgb(src)))
            r = scores.get((m, h['key'], h['n'], 'ink')) or {}
            H_.append('<figure><figcaption>%s</figcaption><img loading="lazy" src="img/synth-%s-%s.png">'
                      '<figcaption><small>%s / %s / %s</small></figcaption></figure>'
                      % (esc(METHOD_PLAIN[m]), name, m, fmt(r.get('psnr'), 1), fmt(r.get('ssim'), 3), fmt(r.get('hf'), 2)))
        H_.append('</div></div>')
    H_.append('</body></html>')
    with open(os.path.join(out, 'synth.html'), 'w', encoding='utf-8') as f:
        f.write(''.join(H_))


def build_top(root):
    top = C.top_dir(root)
    H_ = ['<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" '
          'content="width=device-width,initial-scale=1"><title>擦字比較入口</title><style>%s</style></head><body>' % CSS,
          '<h1>P3-4 擦字比較（入口）</h1>'
          '<div class="howto">這裡比「把壓在圖上的字擦掉、補回底下畫面」的幾種做法。同一套遮罩、做法、量法，'
          '找字用兩個來源各跑一份，下面連到兩邊的並排頁；表格是兩邊的數字對照。<b>找字已定案用首選，主要看首選那份；'
          '遮罩主要看「只蓋筆畫（含標音與白邊）」「收緊到字的外接長方形」，其他遮罩與 ctd 那份當對照。</b>做法的順序在所有頁面固定：'
          '現行做法（OpenCV 補）→ LaMa → LaMa（ONNX 512）→ 漫畫版・照原程式 → 漫畫版・補邊不拉伸（漫畫版都是 GPL，只當比對）。'
          '數字只當輔助，畫質要點進去看圖。<br>第二輪（首選那份）加了：漫畫版・補邊不拉伸、只蓋筆畫（含標音與白邊）、'
          '集合 C（對話框裡、但底是彩色或漸層的字）、小殘留的量法、灰階後處理；ctd 那份沒重跑。<br>%s</div><ul>' % NOT_ERASED]
    sms = {}
    for det in C.DET_RUNS:
        d = C.out_dir(root, det)
        if os.path.isfile(os.path.join(d, 'index.html')):
            H_.append('<li><a href="%s/index.html">%s</a>（<a href="%s/synth.html">合成洞並排</a>）<br><small>%s</small></li>'
                      % (det, esc(DET_LABEL[det]), det, esc(det_note(root, det))))
        if os.path.isfile(os.path.join(d, 'summary.json')):
            sms[det] = (C.read_json(os.path.join(d, 'summary.json')), C.read_json(os.path.join(d, 'targets.json')))
    H_.append('</ul>')
    if sms:
        H_.append('<h2>要擦的字與漏掉的</h2><div class="scroll"><table><tr><th>找字來源</th><th>要擦的框外參考塊</th><th>要擦的框</th>'
                  '<th>集合 A / B / C</th><th>找字漏掉、擦不到的參考塊</th><th>原圖上找到的字框（沒擦，對照）</th></tr>')
        for det, (sm, tj) in sms.items():
            ts = tj['targets']
            H_.append('<tr><td>%s</td><td class="num">%d</td><td class="num">%d</td><td>%d / %d / %d</td><td class="num">%d</td>'
                      '<td class="num">%s</td></tr>'
                      % (esc(DET_LABEL[det]), tj['R']['R'], len(ts), sum(1 for t in ts if t['set'] == 'A'),
                         sum(1 for t in ts if t['set'] == 'B'), sum(1 for t in ts if t['set'] == 'C'),
                         len(tj['missed']), sm.get('aggregateOrig', {}).get('residTotal')))
        H_.append('</table></div>')
        H_.append('<h2>殘字框數／有小殘留的塊／邊緣比（做法 × 遮罩，兩個來源並排）</h2><div class="scroll"><table><tr><th>做法</th><th>遮罩</th>')
        for det in sms:
            dn = esc(DET_SHORT[det])
            H_.append('<th>%s：殘字框</th><th>%s：有小殘留的塊</th><th>%s：邊緣比</th>' % (dn, dn, dn))
        H_.append('</tr>')
        for m in C.METHODS:
            for k in list(MASK_ORDER) + ['whole-ink']:
                cells = []
                anyv = False
                for det, (sm, _) in sms.items():
                    r = sm.get('aggregate', {}).get(m, {}).get(k)
                    if r:
                        anyv = True
                        cells.append('<td class="num">%s（%s 塊）</td><td class="num">%s</td><td class="num">%s</td>'
                                     % (r['residTotal'], r['residBlocks'],
                                        ('%s／%s' % (r['smallBlocks'], r['smallN'])) if 'smallBlocks' in r else '沒量',
                                        fmt(r['edgeMedian'], 3)))
                    else:
                        cells.append('<td>—</td><td>—</td><td>—</td>')
                if anyv:
                    H_.append('<tr><td>%s</td><td>%s</td>%s</tr>' % (esc(METHOD_PLAIN[m]), esc(mask_name(k)), ''.join(cells)))
        H_.append('</table></div><small>殘字框量不到標音與刪節號；小殘留是第二輪加的量法（ctd 那份沒量）。兩個來源的塊數不同，不能直接比總數。</small>')
        H_.append('<h2>合成洞（只蓋筆畫形狀的洞；集合 A＋B 的洞，五個做法同一批）</h2><div class="scroll"><table><tr><th>做法</th>')
        for det in sms:
            dn = esc(DET_SHORT[det])
            H_.append('<th>%s：PSNR / SSIM / 高頻比</th>' % dn)
        H_.append('</tr>')
        for m in C.METHODS:
            H_.append('<tr><td>%s</td>' % esc(METHOD_PLAIN[m]))
            for det, (sm, _) in sms.items():
                d = (sm.get('synthetic', {}).get(m) or {}).get('ink') or {}
                v = d.get('r1') or d.get('all')
                H_.append('<td class="num">%s</td>' % ('—' if not v else '%s / %s / %s (n=%d)' % (
                    fmt(v['psnr'], 1), fmt(v['ssim'], 3), fmt(v['hfMedian'], 2), v['n'])))
            H_.append('</tr>')
        H_.append('</table></div>')
        H_.append('<h2>速度（每頁中位數 ms／全部頁合計 ms）</h2><div class="scroll"><table><tr><th>做法／裝置</th>')
        for det in sms:
            dn = esc(DET_SHORT[det])
            H_.append('<th>%s：每頁中位數</th><th>%s：合計</th>' % (dn, dn))
        H_.append('</tr>')
        order = {m: i for i, m in enumerate(C.METHODS)}
        allsp = {n: s for sm, _ in sms.values() for n, s in sm.get('speed', {}).items()}
        names = sorted(allsp, key=lambda n: (order.get(allsp[n].get('method'), 9), allsp[n].get('device') != 'cuda'))
        for n in names:
            H_.append('<tr><td>%s</td>' % esc(run_plain(n)))
            for det, (sm, _) in sms.items():
                s = sm.get('speed', {}).get(n) or {}
                H_.append('<td class="num">%s</td><td class="num">%s</td>' % (fmt(s.get('msMedian'), 0), fmt(s.get('msSum'), 0)))
            H_.append('</tr>')
        H_.append('</table></div><small>%s首選那份的顯示卡數字是第二輪重量（多了集合 C 的頁、計時遮罩改成只蓋筆畫（含標音與白邊））。'
                  '詳細（小塊、顯存、整頁送進去、載入時間）在各來源頁的速度表。</small>' % esc(CPU_NOTE))
    H_.append('</body></html>')
    with open(os.path.join(top, 'index.html'), 'w', encoding='utf-8') as f:
        f.write(''.join(H_))
    print('寫好 %s' % os.path.join(top, 'index.html'))


MODEL_FILES = {
    'lama': ('lama/big-lama.pt',
             'https://github.com/enesmsahin/simple-lama-inpainting/releases/download/v0.1.0/big-lama.pt',
             'simple-lama-inpainting repo Apache-2.0；權重是 advimman/lama big-lama（Apache-2.0）'),
    'lama-onnx512': ('lama-onnx/lama_fp32.onnx',
                     'https://huggingface.co/Carve/LaMa-ONNX/resolve/main/lama_fp32.onnx（HF commit c3c0c9e468934d62e79c329e35d82dd09ff8c444）',
                     'model card：apache-2.0'),
    'mit': ('mit/ckpt/lama_large_512px.ckpt',
            'https://huggingface.co/dreMaz/AnimeMangaInpainting/resolve/main/lama_large_512px.ckpt（HF commit 2953a4e935bf01ad1471f6cbfd26ab81abeeb92d）',
            'model card：mit；模型定義程式在 manga-image-translator（GPL-3.0），只當比對組；mit 與 mit-pad 用同一份權重'),
}


def write_info(root, models_dir=None):
    """out/p34-inpaint/_info.json：量法、版本、模型來源與 sha256、各來源的 run 設定（從 runs/*.json 抄）。"""
    from importlib import metadata
    top = C.top_dir(root)
    md = models_dir or os.path.join(os.path.dirname(root), 'manga-local-models', 'p34-inpaint')
    vers = {'python': sys.version.split()[0]}
    for pkg in ('torch', 'opencv-python-headless', 'opencv-python', 'numpy', 'onnxruntime', 'pillow', 'transformers'):
        try:
            vers[pkg] = metadata.version(pkg)
        except metadata.PackageNotFoundError:
            pass
    models = {}
    for m, (rel, url, lic) in MODEL_FILES.items():
        p = os.path.join(md, *rel.split('/'))
        models[m] = {'file': rel, 'url': url, 'license': lic,
                     'bytes': os.path.getsize(p) if os.path.isfile(p) else None,
                     'sha256': C.sha256_file(p) if os.path.isfile(p) else None}
    mit_repo = os.path.join(md, 'mit', 'repo')
    mit_commit = None
    try:
        import subprocess
        mit_commit = subprocess.run(['git', '-C', mit_repo, 'rev-parse', 'HEAD'], capture_output=True, text=True,
                                    timeout=20).stdout.strip() or None
    except Exception:  # noqa: BLE001
        pass
    runs = {}
    for det in C.DET_RUNS:
        rd = os.path.join(C.out_dir(root, det), 'runs')
        if not os.path.isdir(rd):
            continue
        for fn in sorted(os.listdir(rd)):
            if fn.endswith('.json') and not fn.startswith('synth-'):
                r = C.read_json(os.path.join(rd, fn))
                runs.setdefault(det, {})[fn[:-5]] = {k: r.get(k) for k in (
                    'method', 'device', 'precision', 'threads', 'importMs', 'loadMs', 'firstMs', 'msMedian', 'msSum',
                    'repeat', 'gpu', 'cudaMaxMemoryAllocatedMiB', 'cudaMaxMemoryReservedMiB', 'nvidiaSmi',
                    'modelSha256', 'mitCommit', 'msNote', 'wholeNote', 'timeMask', 'masks', 'grayFix') if k in r}
    info = {
        'tool': 'yakuru/tools/manga-inpaint-models',
        'versions': vers,
        'models': models,
        'mitRepo': {'url': 'https://github.com/zyddnys/manga-image-translator', 'commit': mit_commit, 'license': 'GPL-3.0'},
        'detSources': {d: {'run': C.DET_RUNS[d], 'label': DET_LABEL[d]} for d in C.DET_RUNS},
        'maskKinds': {k: MASK_LABEL[k] for k in C.MASK_KINDS},
        'methods': {m: METHOD_PLAIN[m] for m in C.METHODS},
        'sets': SET_LABEL,
        'measure': {
            'targets': 'R＝ref 的 translate==true 且（note 以 free 開頭，或被 runs/ogkalu-t04 的 text_free 框對上）；'
                       'target＝來源框對上 R 的塊、或蓋住某個 R 塊 ≥50%；對上＝交集最大且 ≥ 兩者較小面積 20%；'
                       '集合 C＝out/p34-boxed/<來源>/summary.json 的 status==inpaint 框（已在 A／B 的不重複）',
            'crop': '遮罩聯集外擴 32px 分群；每邊留 max(96, 長邊×1.0)；長邊 >1280 才縮；reflect 補到 8 的倍數（mit 照它原程式拉伸）',
            'grayFix': 'crop 遮罩外各通道最大差 p90 ≤ 4 且 p99 ≤ 24 時，補出來的轉灰階再貼回（第二輪起所有做法；ONNX 舊結果沒有）',
            'paste': '只貼遮罩內像素，往內羽化 2px，遮罩外每頁斷言不變',
            'speed': '同一行程、模型已載入、暖機一頁後；每頁＝計時遮罩（第二輪 ink2、第一輪 ink）製作＋分群＋推論＋貼回'
                     '（不含讀存圖），重複 3 次取中位數；cuda 前後 synchronize',
            'resid': '輸出整頁重新餵 ogkalu（兩個來源都用它當裁判）；範圍＝target 框∪參考塊外擴 8；文字類 ≥0.4 且 ≥50% 在範圍內',
            'small': '參考塊外擴 8px 內 ctd 文字遮罩∩和底色 RGB 最大差 >48 的像素，輸出和原圖差 <24 的比例與 ≥6px 元件數',
            'stillInk': 'ink_core 像素裡輸出和原圖 RGB 最大差 <24 的比例',
            'edge': '遮罩邊界 ±1px Sobel 梯度平均 ÷ 遮罩外 5～10px 梯度平均',
            'synthetic': '遮罩形狀平移到同頁沒字處挖洞再補；洞內 RGB PSNR、灰階 SSIM（高斯 11×11 σ1.5）、高頻比（3×3 Laplacian 變異數）',
        },
        'nvidiaSmiNow': C.nvidia_smi(),
        'runs': runs,
    }
    C.write_json(os.path.join(top, '_info.json'), info)
    print('寫好 %s' % os.path.join(top, '_info.json'))


def main():
    ap = argparse.ArgumentParser(description='並排頁')
    ap.add_argument('--set', required=True)
    ap.add_argument('--det', choices=sorted(C.DET_RUNS))
    ap.add_argument('--top', action='store_true')
    a = ap.parse_args()
    root = os.path.abspath(a.set)
    if a.det:
        build_det(root, a.det)
    build_top(root)
    if a.top:
        write_info(root)
    return 0


if __name__ == '__main__':
    sys.exit(main())
