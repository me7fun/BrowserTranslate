#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""make_page.py：產生並排頁（靜態 HTML＋局部圖），在樣本根開 `python -m http.server` 後看
  http://127.0.0.1:<埠>/out/p34-inpaint/index.html          入口（兩個找字來源的彙總對照）
  http://127.0.0.1:<埠>/out/p34-inpaint/<來源>/index.html    每個 target 一列＋整頁＋彙總表
  http://127.0.0.1:<埠>/out/p34-inpaint/<來源>/synth.html    合成洞（有標準答案）的並排

局部圖：target 框（與對上的參考塊）外接框每邊外擴 max(24, 0.25×長邊)，夾在頁內；
  長邊 < 120 放大 3 倍、< 260 放大 2 倍（最近鄰，像素看得清楚）；長邊 > 560 縮到 560（INTER_AREA）。PNG。
遮罩疊圖：該遮罩半透明洋紅＋輪廓（同頁其他 target 的遮罩一起畫，因為擦的是聯集）。

用法：
  python make_page.py --set <樣本根> --det ogkalu|ctd     產生該來源的 index.html、synth.html 與 img/
  python make_page.py --set <樣本根> --top                 只產生入口 out/p34-inpaint/index.html
"""
import argparse
import html
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402
import masks as Mk  # noqa: E402

# 白話名稱（欄名、表格、圖說一律用這些，不用 orig／telea／mit 這類代號）。欄的順序固定：
# 原圖 → 遮罩 → 現行做法 → LaMa → LaMa（ONNX 512）→ 漫畫版（＝C.METHODS 的順序）
MASK_LABEL = {'box': '整個框', 'boxpad': '整個框再往外擴', 'tight': '收緊到字的外接長方形', 'ink': '只蓋筆畫',
              'ctd': 'ctd 給的文字遮罩（GPL 來源）', 'whole-ink': '只蓋筆畫，整頁一次送進去（3 頁）'}
METHOD_PLAIN = {'telea': '現行做法（OpenCV 補）', 'lama': 'LaMa', 'lama-onnx512': 'LaMa（ONNX 512）',
                'mit': '漫畫版（GPL，只當比對）'}
COL_ORIG = '原圖'
COL_MASK = '遮罩（洋紅＝要擦的範圍）'
DEV_PLAIN = {'cuda': '顯示卡', 'cpu': 'CPU'}
BG_LABEL = {'solid': '單色底', 'dark': '黑底／暗底', 'color': '彩色', 'tone': '網點', 'lines': '線條密',
            'gradient': '漸層／淡', 'unknown': '不明'}
DET_LABEL = {'ogkalu': '找字用首選（comic-text-and-bubble-detector）', 'ctd': '找字用 ctd（comic-text-detector）——對照用'}
DET_SHORT = {'ogkalu': '找字用首選', 'ctd': '找字用 ctd（對照）'}
# 找字已定案用首選、框要收緊：主要看「收緊到字的外接長方形」「只蓋筆畫」，其他遮罩當對照。顯示順序主要的在前
MASK_ORDER = ('ink', 'tight', 'box', 'boxpad', 'ctd')
MASK_MAIN = ('ink', 'tight')
DET_MAIN = 'ogkalu'


def mask_name(k):
    if k not in MASK_ORDER:
        return MASK_LABEL.get(k, k)
    return '%s（%s）' % (MASK_LABEL[k], '主要' if k in MASK_MAIN else '對照')


def det_note(root, det):
    """對照用的來源：列出實際跑了哪些做法（找字定案後沒補跑的不列）。"""
    rd = os.path.join(C.out_dir(root, det), 'runs')
    done = []
    if os.path.isdir(rd):
        names = {fn[:-5] for fn in os.listdir(rd) if fn.endswith('.json') and not fn.startswith('synth-')}
        order = {m: i for i, m in enumerate(C.METHODS)}
        done = [run_plain(n) for n in sorted(names, key=lambda n: (min([order[m] for m in C.METHODS if n.startswith(m + '-')] or [9]), n))]
    if det == DET_MAIN:
        return '主要結果（找字已定案用首選）。'
    return ('對照用：找字已定案用首選，這組只留已經跑完的部分（%s），沒跑的不補；做法欄沒有圖＝這組沒跑。'
            % ('、'.join(done) or '無'))
NOT_ERASED = ('<b>本來就不擦的字</b>：擬聲詞、招牌、標題、頁邊小註不翻，所以沒擦，圖上還在是正常的；'
              '對話框裡的字由另一個流程（填底色）處理，這頁不擦。')


def run_plain(name):
    """'lama-onnx512-cpu' → 'LaMa（ONNX 512）／CPU'"""
    for m in sorted(METHOD_PLAIN, key=len, reverse=True):
        if name.startswith(m + '-'):
            dev = name[len(m) + 1:]
            return '%s／%s' % (METHOD_PLAIN[m], DEV_PLAIN.get(dev, dev))
    return name

CSS = """
:root{--bg:#fafafa;--fg:#1b1b1b;--mut:#666;--line:#ddd;--card:#fff;--hl:#fff4d6}
body{background:var(--bg);color:var(--fg);font:14px/1.5 "Segoe UI","Microsoft JhengHei",sans-serif;margin:0;padding:12px 16px}
h1{font-size:20px;margin:6px 0 10px} h2{font-size:17px;margin:22px 0 8px;border-bottom:1px solid var(--line)}
.scroll{overflow-x:auto;max-width:100%;border:1px solid var(--line);background:var(--card);margin:6px 0 12px}
table{border-collapse:collapse} td,th{border:1px solid var(--line);padding:3px 6px;white-space:nowrap;vertical-align:top}
th{background:#f0f0f0;font-weight:600} td.num{text-align:right;font-variant-numeric:tabular-nums}
td.wrap{white-space:normal;min-width:260px;max-width:420px}
.ctrl{position:sticky;top:0;background:var(--bg);padding:6px 0;z-index:5;border-bottom:1px solid var(--line)}
.ctrl label{margin-right:10px;white-space:nowrap}
.row{background:var(--card);border:1px solid var(--line);margin:10px 0;padding:6px}
.row .head{font-size:13px;margin-bottom:4px}
.cells{display:flex;gap:6px;overflow-x:auto;align-items:flex-start}
.cells.g6,.cells.g3{display:grid;gap:6px;overflow:visible}
.cells.g6{grid-template-columns:repeat(6,minmax(0,1fr))} .cells.g3{grid-template-columns:repeat(3,minmax(0,1fr))}
@media (max-width:900px){.cells.g6{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:600px){.cells.g6,.cells.g3{grid-template-columns:repeat(2,minmax(0,1fr))}}
.cells.g6 figure img,.cells.g3 figure img{width:100%;height:auto;cursor:zoom-in}
.cells.g6 figcaption,.cells.g3 figcaption{white-space:normal}
figure{margin:0;flex:0 0 auto;min-width:0} figure img{display:block;border:1px solid #ccc;background:#fff}
figcaption{font-size:13px;color:#222;font-weight:600;text-align:center;white-space:nowrap;padding:1px 0}
figcaption small{font-weight:400}
.na{width:120px;height:80px;display:flex;align-items:center;justify-content:center;color:#888;border:1px dashed #bbb}
.howto{background:#eef5ff;border:1px solid #c9dcf5;padding:8px 10px;margin:6px 0 10px}
.now{font-weight:600}
.tag{display:inline-block;padding:0 5px;border-radius:3px;background:#eee;margin-right:4px;font-size:12px}
.warn{background:#ffe0e0} .ok{background:#e0f5e0} .mut{color:var(--mut)}
.pages{display:flex;gap:8px;overflow-x:auto} .pages img{width:300px;height:auto}
small{color:var(--mut)}
"""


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
    if L > 560:
        s = 560.0 / L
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


def build_det(root, det):
    import cv2
    out = C.out_dir(root, det)
    tj = C.read_json(os.path.join(out, 'targets.json'))
    mj = C.read_json(os.path.join(out, 'masks.json'))
    sp = os.path.join(out, 'summary.json')
    sm = C.read_json(sp) if os.path.isfile(sp) else {}
    pages = C.load_pages(root)
    by_page = {}
    for t in tj['targets']:
        by_page.setdefault(t['page'], []).append(t)
    pdir = os.path.join(out, 'pages')
    have = {(m, k) for m in C.METHODS for k in C.MASK_KINDS if os.path.isdir(os.path.join(pdir, m, k))}
    imgdir = os.path.join(out, 'img')
    rows_js = {}
    for pid in sorted(by_page):
        img = C.read_rgb(C.page_path(root, pages[pid]))
        H, W = img.shape[:2]
        mk = {k: C.read_mask_png(os.path.join(out, 'masks', k, pid + '.png')) for k in C.MASK_KINDS}
        outs = {}
        for (m, k) in have:
            p = os.path.join(pdir, m, k, pid + '.png')
            if os.path.isfile(p):
                outs[(m, k)] = C.read_rgb(p)
        for t in by_page[pid]:
            x0, y0, x1, y1 = crop_region(t, W, H)
            base = os.path.join(imgdir, '%s-%d' % (pid, t['id']))
            C.save_png(base + '-orig.png', scale_img(img[y0:y1, x0:x1]))
            for k in C.MASK_KINDS:
                ov = Mk.overlay(img[y0:y1, x0:x1], [(mk[k][y0:y1, x0:x1], (255, 0, 160))])
                bb = t['box']
                cv2.rectangle(ov, (bb[0] - x0, bb[1] - y0), (bb[2] - x0 - 1, bb[3] - y0 - 1), (0, 120, 255), 1)
                C.save_png(base + '-mask-%s.png' % k, scale_img(ov))
            for (m, k), o in outs.items():
                C.save_png(base + '-%s-%s.png' % (m, k), scale_img(o[y0:y1, x0:x1]))
        # 整頁縮圖（ink）
        for m in ('orig', 'lama', 'mit', 'telea', 'lama-onnx512'):
            if m == 'orig':
                a = img
            else:
                p = os.path.join(pdir, m, 'ink', pid + '.png')
                if not os.path.isfile(p):
                    continue
                a = C.read_rgb(p)
            s = 600.0 / a.shape[1]
            C.save_jpg(os.path.join(imgdir, 'page-%s-%s.jpg' % (pid, m)),
                       cv2.resize(a, (600, int(a.shape[0] * s)), interpolation=cv2.INTER_AREA), 90)
        print('%-20s 局部圖 %d 塊' % (pid, len(by_page[pid])))

    # ---- HTML
    agg = sm.get('aggregate', {})
    per = sm.get('perTarget', {})
    H_ = []
    H_.append('<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">'
              '<meta name="viewport" content="width=device-width,initial-scale=1">'
              '<title>擦字比較 %s</title><style>%s</style></head><body>' % (esc(det), CSS))
    H_.append('<h1>P3-4 擦字比較：%s</h1>' % esc(DET_LABEL[det]))
    H_.append('<div class="howto">這頁在比「把壓在圖上的字擦掉、補回底下畫面」的幾種做法。下面每一列是一塊要擦的字，'
              '由左到右固定是：原圖 → 遮罩（洋紅＝要擦的範圍，藍框＝找字框）→ 現行做法（OpenCV 補）→ LaMa → LaMa（ONNX 512）→ '
              '漫畫版（GPL，只當比對）。看每格補完的地方：有沒有殘字、有沒有一塊顏色不對的補丁、線條或網點有沒有糊掉或斷掉。'
              '<br>目前看的是：<span class="now">%s</span>，遮罩：<span class="now" id="nowmask">只蓋筆畫</span>（上方選單可換遮罩）。'
              '<br>%s<br>%s</div>' % (esc(DET_LABEL[det]), esc(det_note(root, det)), NOT_ERASED))
    H_.append('<p><a href="../index.html">← 入口（兩個來源對照）</a>｜<a href="synth.html">合成洞並排</a>｜'
              '要擦的框 %d 個（集合 A %d、B %d），在 %d 頁；參考答案裡要擦的字 %d 塊，這個找字來源漏掉 %d 塊（見下方「漏掉的字」表）。'
              '<br><small>集合 A＝參考答案標為壓在圖上的字；集合 B＝參考答案標為框內、但首選找字模型當成框外字的。'
              'sjp-* 原圖是譯圖（圖上已是中文），照樣擦。局部圖放大用最近鄰。</small></p>'
              % (len(tj['targets']), sum(1 for t in tj['targets'] if t['set'] == 'A'),
                 sum(1 for t in tj['targets'] if t['set'] == 'B'), len(by_page), tj['R']['R'], len(tj['missed'])))
    # 彙總表
    H_.append('<h2>彙總：做法 × 遮罩</h2><div class="scroll"><table><tr><th>做法</th><th>遮罩</th><th>殘字框數（≥0.4）</th>'
              '<th>有殘字的塊</th><th>最高分平均</th><th>筆畫沒變比例平均</th><th>邊緣比中位數</th></tr>')
    ao = sm.get('aggregateOrig', {})
    H_.append('<tr class="mut"><td>原圖（沒擦，對照）</td><td>—</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td>'
              '<td>—</td><td>—</td></tr>' % (fmt(ao.get('residTotal')), fmt(ao.get('residBlocks')), fmt(ao.get('maxScoreMean'), 3)))
    for m in C.METHODS:
        for k in list(MASK_ORDER) + ['whole-ink']:
            r = agg.get(m, {}).get(k)
            if not r:
                continue
            H_.append('<tr><td>%s</td><td>%s</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td>'
                      '<td class="num">%s</td><td class="num">%s</td></tr>'
                      % (esc(METHOD_PLAIN[m]), esc(mask_name(k)), r['residTotal'],
                         r['residBlocks'], fmt(r['maxScoreMean'], 3), fmt(r['stillInkMean'], 3), fmt(r['edgeMedian'], 3)))
    H_.append('</table></div><small>殘字：輸出整頁重新給首選找字模型找，殘字範圍（框∪參考塊外擴 8px）內分數 ≥0.4 的文字框數。'
              '筆畫沒變比例：ink_core 像素輸出和原圖差 &lt; 24 的比例（越低越好）。邊緣比：遮罩邊界梯度 ÷ 外圈梯度（&gt;1 接縫明顯）。'
              '只當輔助，要看圖。</small>')
    # 合成洞
    syn = sm.get('synthetic', {})
    if syn:
        groups = sorted({g for m in syn.values() for sh in ('ink', 'box') for g in (m.get(sh) or {})})
        groups = ['all'] + [g for g in groups if g != 'all']
        H_.append('<h2>合成洞（把遮罩形狀搬到沒字的地方補，和原圖比）</h2><div class="scroll"><table><tr><th>做法</th><th>洞的形狀</th>')
        for g in groups:
            H_.append('<th>%s<br>PSNR / SSIM / 高頻比</th>' % esc('全部' if g == 'all' else BG_LABEL.get(g, g)))
        H_.append('</tr>')
        for m in C.METHODS:
            for sh in ('ink', 'box'):
                d = (syn.get(m) or {}).get(sh)
                if not d:
                    continue
                H_.append('<tr><td>%s</td><td>%s</td>' % (esc(METHOD_PLAIN[m]), esc(MASK_LABEL[sh])))
                for g in groups:
                    v = d.get(g)
                    H_.append('<td class="num">%s</td>' % ('—' if not v else '%s / %s / %s <small>(n=%d)</small>' % (
                        fmt(v['psnr'], 1), fmt(v['ssim'], 3), fmt(v['hfMedian'], 2), v['n'])))
                H_.append('</tr>')
        H_.append('</table></div><small>PSNR（dB，越高越像）、SSIM（灰階，洞內平均）、高頻比（洞內 Laplacian 變異數 輸出÷原圖，'
                  '&lt;1＝網點細節被抹平）。分組依洞底下原圖的特徵自動粗分。</small>')
    # 速度
    spd = sm.get('speed', {})
    if spd:
        H_.append('<h2>速度（只蓋筆畫的遮罩；每頁＝遮罩製作＋推論＋貼回，3 次中位數）</h2><div class="scroll"><table><tr><th>做法／裝置</th>'
                  '<th>精度</th><th>每頁中位數 ms</th><th>全部頁合計 ms</th><th>遮罩製作中位數 ms</th><th>crop 數</th><th>crop 中位數 ms</th>'
                  '<th>crop 中位像素</th><th>整頁送進去 ms（3 頁）</th><th>載入 ms</th><th>匯入 ms</th><th>暖機 ms</th>'
                  '<th>模型 MB</th><th>顯存 allocated/reserved MiB</th><th>nvidia-smi 前→後 MiB</th><th>執行緒</th></tr>')
        order = {m: i for i, m in enumerate(C.METHODS)}
        for name in sorted(spd, key=lambda n: (order.get(spd[n].get('method'), 9), spd[n].get('device') != 'cuda')):
            s = spd[name]
            wh = s.get('whole') or {}
            wtxt = '、'.join('%s %s' % (p, fmt(v.get('ms'), 0) if 'ms' in v else '失敗') for p, v in wh.items())
            smi = s.get('nvidiaSmi') or {}

            def used(x):
                return x[0]['usedMiB'] if x else None
            H_.append('<tr><td>%s</td><td>%s</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td>'
                      '<td class="num">%s</td><td class="num">%s</td><td class="num">%s</td><td>%s</td><td class="num">%s</td>'
                      '<td class="num">%s</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td><td>%s</td><td>%s</td></tr>'
                      % (esc(run_plain(name)), esc(s.get('precision')), fmt(s.get('msMedian'), 0), fmt(s.get('msSum'), 0),
                         fmt(s.get('msMaskMedian'), 0), s.get('crops'), fmt(s.get('cropMsMedian'), 0), fmt(s.get('cropPxMedian'), 0),
                         esc(wtxt), fmt(s.get('loadMs'), 0), fmt(s.get('importMs'), 0), fmt(s.get('firstMs'), 0),
                         fmt(s['modelBytes'] / 1048576.0, 1) if s.get('modelBytes') else '—',
                         '%s / %s' % (fmt(s.get('cudaMaxMemoryAllocatedMiB'), 0), fmt(s.get('cudaMaxMemoryReservedMiB'), 0))
                         if s.get('cudaMaxMemoryAllocatedMiB') is not None else '—',
                         '%s → %s' % (used(smi.get('before')), used(smi.get('after'))) if smi else '—',
                         esc(json.dumps(s.get('threads'), ensure_ascii=False))))
        H_.append('</table></div>')
    # 遮罩統計與漏掉
    ms = sm.get('maskStats', {})
    if ms:
        H_.append('<h2>遮罩</h2><div class="scroll"><table><tr><th>遮罩</th><th>面積合計 px</th><th>蓋住 ctd 遮罩比例（平均）</th>'
                  '<th>不在 ctd 遮罩裡的比例（平均）</th></tr>')
        for k in MASK_ORDER:
            v = ms.get(k) or {}
            H_.append('<tr><td>%s</td><td class="num">%s</td><td class="num">%s</td><td class="num">%s</td></tr>'
                      % (esc(mask_name(k)), v.get('areaSum'), fmt(v.get('coverCtdMean'), 3), fmt(v.get('extraVsCtdMean'), 3)))
        H_.append('</table></div>')
    H_.append('<h2>漏掉的字（找字沒框到，所以沒擦）</h2><div class="scroll"><table><tr><th>頁</th><th>參考塊</th>'
              '<th>類別</th><th>被框蓋住</th><th>原文</th><th>note</th></tr>')
    for x in tj['missed']:
        H_.append('<tr><td>%s</td><td>#%s</td><td>%s</td><td class="num">%s</td><td>%s</td><td class="wrap">%s</td></tr>'
                  % (esc(x['page']), x['ref']['id'], esc(x['ref']['kind']), fmt(x['covered']), esc(x['ref']['text']),
                     esc(x['ref']['note'])))
    H_.append('</table></div>')
    # 控制列
    H_.append('<h2>每一塊要擦的字</h2><div class="ctrl"><b>%s｜遮罩：</b>' % esc(DET_LABEL[det]))
    for k in MASK_ORDER:
        H_.append('<label><input type="radio" name="mk" value="%s"%s> %s</label>' % (k, ' checked' if k == 'ink' else '',
                                                                                     esc(mask_name(k))))
    H_.append('<br><b>底：</b><select id="bgf"><option value="">全部</option>')
    for g in BG_LABEL:
        H_.append('<option value="%s">%s</option>' % (g, esc(BG_LABEL[g])))
    H_.append('</select> <b>集合：</b><select id="setf"><option value="">全部</option><option>A</option><option>B</option></select>'
              ' <label><input type="checkbox" id="solidf"> 只看非單色底</label> <span id="cnt"></span></div>')
    for t in tj['targets']:
        key = t['key']
        mi = mj['targets'][key]
        bg = t['bg']
        base = 'img/%s-%d' % (t['page'], t['id'])
        rows_js[key] = per.get(key, {})
        flags = []
        if t['bg'].get('solid'):
            flags.append('<span class="tag ok">框外一圈是單色（現行填色就夠）</span>')
        if t.get('translatedSource'):
            flags.append('<span class="tag">原圖是譯圖</span>')
        if t.get('mixed'):
            flags.append('<span class="tag warn">框也蓋住不該擦的參考塊 %s</span>' % esc(t['mixed']))
        if mi['ink'].get('fallback'):
            flags.append('<span class="tag warn">ink 遮罩失敗→退回 box</span>')
        if t.get('overlaps'):
            flags.append('<span class="tag">和 #%s 重疊（遮罩取聯集）</span>' % esc(','.join(map(str, t['overlaps']))))
        refs = t.get('refsAll') or [t['ref']]
        H_.append('<div class="row" data-bg="%s" data-set="%s" data-solid="%d" data-key="%s">' % (
            esc(t['bgClass']), t['set'], 1 if t['bg'].get('solid') else 0, esc(key)))
        H_.append('<div class="head"><b>%s #%d</b> <span class="tag">%s</span><span class="tag">%s</span>'
                  '<span class="tag">%s</span> f≈%s ｜ 參考塊 %s ｜ 「%s」 %s<br><small>%s｜底：std %s、彩度 %s、暗 %s、邊緣 %s、hf %s'
                  '｜ink 選 %s、描邊 +%s px、外擴 +%s px｜tags %s</small><div class="scroll mtab"></div></div>'
                  % (esc(t['page']), t['id'], t['set'], esc(t.get('detKind')), esc(BG_LABEL.get(t['bgClass'])), t['font'],
                     esc(','.join('#%s %s' % (r['id'], r['kind']) for r in refs)),
                     esc(' / '.join((r.get('text') or '') for r in refs)), ''.join(flags),
                     esc(' / '.join(r.get('note') or '' for r in refs)), bg.get('ringStd'), bg.get('sat'), bg.get('dark'),
                     bg.get('edge'), bg.get('hf'), esc(mi['ink'].get('chosen')), mi['ink'].get('outlinePx'),
                     mi['ink'].get('growPx'), esc(','.join(t.get('tags') or []))))
        # 直長的局部圖一列六格，橫長的一列三格（兩行：原圖／遮罩／現行做法，LaMa／ONNX／漫畫版）；順序不變、不用橫向捲動
        from PIL import Image
        with Image.open(os.path.join(imgdir, '%s-%d-orig.png' % (t['page'], t['id']))) as im:
            iw, ih = im.size
        H_.append('<div class="cells %s">' % ('g6' if iw <= 0.9 * ih else 'g3'))
        H_.append('<figure><figcaption>%s</figcaption><img loading="lazy" src="%s-orig.png"></figure>' % (COL_ORIG, base))
        H_.append('<figure><figcaption>%s<br><small class="mkc">只蓋筆畫</small></figcaption>'
                  '<img loading="lazy" class="mk" data-pat="%s-mask-{m}.png" src="%s-mask-ink.png"></figure>' % (COL_MASK, base, base))
        for m in C.METHODS:
            if not any(mm == m for mm, _ in have):
                H_.append('<figure><figcaption>%s</figcaption><div class="na">這組沒跑</div></figure>' % esc(METHOD_PLAIN[m]))
                continue
            H_.append('<figure><figcaption>%s</figcaption><img loading="lazy" class="mk" data-pat="%s-%s-{m}.png" '
                      'src="%s-%s-ink.png" alt="（沒跑）"></figure>' % (esc(METHOD_PLAIN[m]), base, m, base, m))
        H_.append('</div></div>')
    # 整頁
    H_.append('<h2>整頁三欄（遮罩：只蓋筆畫；點圖開原尺寸）</h2><p class="howto">由左到右：原圖 → LaMa → 漫畫版（GPL，只當比對）。'
              '%s</p>' % NOT_ERASED)
    for pid in sorted(by_page):
        H_.append('<div class="row"><div class="head"><b>%s</b>（%d 塊）</div><div class="pages">' % (esc(pid), len(by_page[pid])))
        for m, lab, full in (('orig', COL_ORIG, '../../../' + pages[pid]['file']),
                             ('lama', METHOD_PLAIN['lama'], 'pages/lama/ink/%s.png' % pid),
                             ('mit', METHOD_PLAIN['mit'], 'pages/mit/ink/%s.png' % pid)):
            if os.path.isfile(os.path.join(imgdir, 'page-%s-%s.jpg' % (pid, m))):
                H_.append('<figure><figcaption>%s</figcaption><a href="%s" target="_blank"><img loading="lazy" '
                          'src="img/page-%s-%s.jpg"></a></figure>' % (esc(lab), esc(full), esc(pid), m))
        H_.append('</div></div>')
    # 整頁送進去 vs crop
    whole_pages = sorted({p for m in C.METHODS for p in (os.listdir(os.path.join(pdir, m, 'whole-ink'))
                                                         if os.path.isdir(os.path.join(pdir, m, 'whole-ink')) else [])})
    if whole_pages:
        H_.append('<h2>整頁一次送進去 vs 切小塊送（遮罩：只蓋筆畫；原尺寸 PNG 連結）</h2><div class="scroll"><table><tr><th>頁</th>')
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
    H_.append('<script>const PER=%s;const METHODS=%s;const LABEL=%s;const MASKL=%s;</script>' % (
        json.dumps(rows_js, ensure_ascii=False), json.dumps(list(C.METHODS)),
        json.dumps(METHOD_PLAIN, ensure_ascii=False), json.dumps(MASK_LABEL, ensure_ascii=False)))
    H_.append(r"""<script>
function cur(){return document.querySelector('input[name=mk]:checked').value}
function fmt(v,n){return v==null?'—':(typeof v==='number'?v.toFixed(n):v)}
function render(){
  const m=cur();
  document.querySelectorAll('img.mk').forEach(i=>{const s=i.dataset.pat.replace('{m}',m); if(i.getAttribute('src')!==s) i.setAttribute('src',s)});
  document.querySelectorAll('.mkc').forEach(c=>c.textContent=MASKL[m]);
  document.getElementById('nowmask').textContent=MASKL[m];
  document.querySelectorAll('.row[data-key]').forEach(r=>{
    const p=PER[r.dataset.key]||{}; const o=p.orig||{};
    let h='<table><tr><th>做法（遮罩：'+MASKL[m]+'）</th><th>殘字框</th><th>最高分</th><th>筆畫沒變</th><th>邊緣比</th><th>合成洞 PSNR/SSIM/高頻（只蓋筆畫的形狀）</th></tr>';
    h+='<tr class="mut"><td>原圖（沒擦）</td><td class="num">'+fmt(o.resid,0)+'</td><td class="num">'+fmt(o.maxScore,3)+'</td><td>—</td><td>—</td><td>—</td></tr>';
    METHODS.forEach(k=>{const v=(p[k]||{})[m]||{}; const sy=((p.synth||{})[k]||{}).ink||[];
      const st=sy.map(x=>fmt(x.psnr,1)+'/'+fmt(x.ssim,3)+'/'+fmt(x.hf,2)).join('，');
      h+='<tr><td>'+LABEL[k]+'</td><td class="num">'+fmt(v.resid,0)+'</td><td class="num">'+fmt(v.maxScore,3)+'</td><td class="num">'+fmt(v.stillInk,3)+'</td><td class="num">'+fmt(v.edge,2)+'</td><td>'+(st||'—')+'</td></tr>'});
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
          '<div class="howto">這頁在比「補畫面」本身準不準：把每塊字的「只蓋筆畫」形狀搬到同頁沒有字的地方挖洞再補，'
          '原圖就是標準答案。每一列是一個洞，由左到右固定是：原圖（答案）→ 現行做法（OpenCV 補）→ LaMa → LaMa（ONNX 512）→ '
          '漫畫版（GPL，只當比對）；圖下數字是 PSNR／SSIM／高頻比（越接近原圖越好，高頻比 1＝細節和原圖一樣多、小於 1＝糊掉）。'
          '看補的地方和原圖比：有沒有一塊顏色不對的補丁、線條或網點有沒有糊掉或斷掉。</div>' % esc(DET_LABEL[det])]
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
        H_.append('<div class="row"><div class="head"><b>%s #%d 洞 %d</b> <span class="tag">%s</span> std %s</div><div class="cells">'
                  % (esc(pid), h['id'], h['n'], esc(BG_LABEL.get(cls, cls)), h['std']))
        H_.append('<figure><figcaption>原圖（答案）</figcaption><img loading="lazy" src="img/synth-%s-orig.png"></figure>' % name)
        for m in C.METHODS:
            src = os.path.join(out, 'synth', m, '%s-ink.png' % name)
            if not os.path.isfile(src):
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
          '遮罩主要看「只蓋筆畫」「收緊到字的外接長方形」，其他遮罩與 ctd 那份當對照。</b>做法的順序在所有頁面固定：'
          '現行做法（OpenCV 補）→ LaMa → LaMa（ONNX 512）→ 漫畫版（GPL，只當比對）。數字只當輔助，畫質要點進去看圖。'
          '<br>%s</div><ul>' % NOT_ERASED]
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
        H_.append('<h2>要擦的字與漏掉的</h2><div class="scroll"><table><tr><th>找字來源</th><th>要擦的參考塊</th><th>要擦的框</th>'
                  '<th>框外的字 / 框內但首選當框外</th><th>找字漏掉、擦不到的參考塊</th><th>原圖上找到的字框（沒擦，對照）</th></tr>')
        for det, (sm, tj) in sms.items():
            ts = tj['targets']
            H_.append('<tr><td>%s</td><td class="num">%d</td><td class="num">%d</td><td>%d / %d</td><td class="num">%d</td><td class="num">%s</td></tr>'
                      % (esc(DET_LABEL[det]), tj['R']['R'], len(ts), sum(1 for t in ts if t['set'] == 'A'), sum(1 for t in ts if t['set'] == 'B'),
                         len(tj['missed']), sm.get('aggregateOrig', {}).get('residTotal')))
        H_.append('</table></div>')
        H_.append('<h2>殘字框數／筆畫沒變比例／邊緣比（做法 × 遮罩，兩個來源並排）</h2><div class="scroll"><table><tr><th>做法</th><th>遮罩</th>')
        for det in sms:
            dn = esc(DET_SHORT[det])
            H_.append('<th>%s：殘字</th><th>%s：筆畫沒變</th><th>%s：邊緣比</th>' % (dn, dn, dn))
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
                                     % (r['residTotal'], r['residBlocks'], fmt(r['stillInkMean'], 3), fmt(r['edgeMedian'], 3)))
                    else:
                        cells.append('<td>—</td><td>—</td><td>—</td>')
                if anyv:
                    H_.append('<tr><td>%s</td><td>%s</td>%s</tr>' % (esc(METHOD_PLAIN[m]), esc(mask_name(k)), ''.join(cells)))
        H_.append('</table></div>')
        H_.append('<h2>合成洞（全部洞；洞的形狀：只蓋筆畫／整個框）</h2><div class="scroll"><table><tr><th>做法</th>')
        for det in sms:
            dn = esc(DET_SHORT[det])
            H_.append('<th>%s：只蓋筆畫 PSNR / SSIM / 高頻比</th><th>%s：整個框 PSNR / SSIM / 高頻比</th>' % (dn, dn))
        H_.append('</tr>')
        for m in C.METHODS:
            H_.append('<tr><td>%s</td>' % esc(METHOD_PLAIN[m]))
            for det, (sm, _) in sms.items():
                for sh in ('ink', 'box'):
                    v = ((sm.get('synthetic', {}).get(m) or {}).get(sh) or {}).get('all')
                    H_.append('<td class="num">%s</td>' % ('—' if not v else '%s / %s / %s (n=%d)' % (
                        fmt(v['psnr'], 1), fmt(v['ssim'], 3), fmt(v['hfMedian'], 2), v['n'])))
            H_.append('</tr>')
        H_.append('</table></div>')
        H_.append('<h2>速度（遮罩：只蓋筆畫；每頁中位數 ms／全部頁合計 ms）</h2><div class="scroll"><table><tr><th>做法／裝置</th>')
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
        H_.append('</table></div><small>詳細（crop、顯存、整頁送進去、載入時間）在各來源頁的速度表。</small>')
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
            'model card：mit；模型定義程式在 manga-image-translator（GPL-3.0），只當比對組'),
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
                    'modelSha256', 'mitCommit', 'msNote', 'wholeNote') if k in r}
    info = {
        'tool': 'yakuru/tools/manga-inpaint-models',
        'versions': vers,
        'models': models,
        'mitRepo': {'url': 'https://github.com/zyddnys/manga-image-translator', 'commit': mit_commit, 'license': 'GPL-3.0'},
        'detSources': {d: {'run': C.DET_RUNS[d], 'label': DET_LABEL[d]} for d in C.DET_RUNS},
        'maskKinds': {k: MASK_LABEL[k] for k in C.MASK_KINDS},
        'methods': {m: METHOD_PLAIN[m] for m in C.METHODS},
        'measure': {
            'targets': 'R＝ref 的 translate==true 且（note 以 free 開頭，或被 runs/ogkalu-t04 的 text_free 框對上）；'
                       'target＝來源框對上 R 的塊、或蓋住某個 R 塊 ≥50%；對上＝交集最大且 ≥ 兩者較小面積 20%',
            'crop': '遮罩聯集外擴 32px 分群；每邊留 max(96, 長邊×1.0)；長邊 >1280 才縮；reflect 補到 8 的倍數',
            'paste': '只貼遮罩內像素，往內羽化 2px，遮罩外每頁斷言不變',
            'speed': '同一行程、模型已載入、暖機一頁後；每頁＝ink 遮罩製作＋分群＋推論＋貼回（不含讀存圖），重複 3 次取中位數；'
                     'cuda 前後 synchronize',
            'resid': '輸出整頁重新餵 ogkalu（兩個來源都用它當裁判）；範圍＝target 框∪參考塊外擴 8；文字類 ≥0.4 且 ≥50% 在範圍內',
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
