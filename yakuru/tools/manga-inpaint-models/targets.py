#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""targets.py：挑出這次要擦的框（target），量每塊的「底」特徵，寫 out/p34-inpaint/<來源>/targets.json。

「對上」一律是：框和參考塊（<樣本根>/ref/<id>.json 的 blocks）取交集面積最大的那塊，且交集 ≥ 兩者較小面積的 20%。
要擦的參考塊集合 R（兩個來源共用）：
  translate == true，而且（note 以 "free" 開頭，或被首選 runs/ogkalu-t04 的 text_free 框對上）。
  擬聲、招牌、標題、頁邊小註等 translate == false 的不擦。
找字來源（--det）：
  ogkalu：runs/ogkalu-t04 的框（kind 是 text_free 或 text_bubble，照記）。
  ctd   ：runs/ctd 的框（kind 一律 text、沒有框內外之分；raw/ctd-cuda 的 dir、lines、fontSize 一併記）。
  target＝該來源裡「對上的參考塊 ∈ R」或「蓋住某個 R 塊 ≥ 50% 面積」的框（一個參考塊被拆成多個框時全部都算；
  一個框蓋住好幾塊時 refs 全列，蓋住 R 以外的塊 ≥ 50% 時標 mixed＝擦它也會擦到不該擦的）。
  set：A＝參考塊 note 以 free 開頭；B＝R 裡其餘的（參考答案沒標框內外、或原圖是譯圖，但首選 text_free 框對上才進 R）；
       C＝out/p34-boxed/<來源>/summary.json 裡 status == inpaint 的框內字（對話框裡、但底是彩色或漸層，填底色不行；
       已在 A／B 的不重複）。C 不算進 R、missed。
  ogkalu 來源另標 detKind（text_free／text_bubble）。
  missed：R 裡被這個來源的 target 框聯集蓋住 < 50% 面積的塊（找字漏掉、擦不到）。

底的特徵（框外一圈；量法寫在 _info 與 README）：
  ring：框外擴 pad＝max(2, round(0.3·f)) 之後、再往外 e＝max(3, round(0.5·f)) 的一圈（f＝估計字級），
        扣掉同頁其他偵測框（各外擴 1px）。這和 render/manga_render.py 的 _ring_pixels 同一種取法。
  solid：ring 裡「非墨水」（灰階 ≥ 140）的像素 ≥ 20 個、且 RGB 各通道標準差最大值 < 18（SOLID_SPREAD）
         → 現行做法會整片填色，不需要模型。
  另量 ringStd（全部 ring 像素的通道標準差最大值）、sat（HSV 彩度平均，0–255）、dark（灰階 < 60 的比例）、
  edge（Canny 50/150 邊緣比例）、hf（灰階減去 σ=2 高斯模糊後的絕對值平均：網點高、漸層低）。
  bgClass 是依這些數字粗分的（單色／黑底／彩色／網點／線條密／漸層），只當篩選，實際分類主對話用眼睛看。

用法：
  python targets.py --set <樣本根> --det ogkalu|ctd [--only-pages id1,id2]
結束碼：0 正常；2 參數或環境錯誤。
"""
import argparse
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402

INK_T = 140          # 同 render/manga_render.py：灰階 < 140＝墨水
SOLID_SPREAD = 18    # 同 render/manga_render.py
ERASE_PAD = 0.3
MATCH_MIN = 0.2


def match_ref(box, ref_blocks):
    best, best_i = None, 0
    for rb in ref_blocks:
        i = C.box_inter(box, rb['box'])
        if i > best_i:
            best, best_i = rb, i
    if best is None:
        return None
    if best_i < MATCH_MIN * min(C.box_area(box), C.box_area(best['box'])):
        return None
    return best


def estimate_font(ref, box):
    """估計字級：參考塊面積 ÷ 字數 開根號 ×0.9，夾在 [8, 參考塊短邊]。沒有參考塊就用框短邊 /2。"""
    if ref is None:
        w, h = box[2] - box[0], box[3] - box[1]
        return float(max(8, min(w, h) / 2))
    rb = ref['box']
    rw, rh = rb[2] - rb[0], rb[3] - rb[1]
    n = len([c for c in (ref.get('text') or '') if not c.isspace()])
    f = math.sqrt(max(1, rw * rh) / max(1, n)) * 0.9
    return float(min(max(8.0, f), max(8, min(rw, rh))))


def ring_mask(shape, box, f, others):
    H, W = shape
    pad = max(2, int(round(ERASE_PAD * f)))
    e = max(3, int(round(0.5 * f)))
    x0, y0, x1, y1 = box
    wx0, wy0, wx1, wy1 = max(0, x0 - pad), max(0, y0 - pad), min(W, x1 + pad), min(H, y1 + pad)
    X0, Y0, X1, Y1 = max(0, wx0 - e), max(0, wy0 - e), min(W, wx1 + e), min(H, wy1 + e)
    m = np.zeros(shape, bool)
    m[Y0:Y1, X0:X1] = True
    m[wy0:wy1, wx0:wx1] = False
    for b in others:
        bx0, by0, bx1, by1 = C.int_box(b, W, H)
        m[max(0, by0 - 1):by1 + 1, max(0, bx0 - 1):bx1 + 1] = False
    return m


def bg_features(img, box, f, others):
    return region_features(img, ring_mask(img.shape[:2], box, f, others))


def region_features(img, m):
    """m（bool 頁尺寸）範圍內的底特徵；合成洞直接量洞底下的原圖。"""
    import cv2
    gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
    n = int(m.sum())
    if n == 0:
        return {'ringPx': 0}
    px = img[m].astype(np.float32)
    g = gray[m]
    nonink = px[g >= INK_T]
    solid_std = float(np.std(nonink, axis=0).max()) if len(nonink) >= 20 else None
    hsv = cv2.cvtColor(img, cv2.COLOR_RGB2HSV)
    edges = cv2.Canny(gray, 50, 150) > 0
    blur = cv2.GaussianBlur(gray.astype(np.float32), (0, 0), 2.0)
    hf = np.abs(gray.astype(np.float32) - blur)
    # 白底比例：σ2 模糊後仍 ≥ 225 的像素比例。網點模糊後變灰（低），白紙上夾幾筆字或線仍高
    sat_b = cv2.GaussianBlur(hsv[..., 1].astype(np.float32), (0, 0), 2.0)
    white = (blur >= WHITE_GRAY) & (sat_b < 40)
    return {
        'ringPx': n,
        'nonInkPx': int(len(nonink)),
        'nonInkStd': C.r2(solid_std),
        'solid': bool(solid_std is not None and solid_std < SOLID_SPREAD),
        'ringStd': C.r2(float(np.std(px, axis=0).max())),
        'mean': [int(round(v)) for v in px.mean(axis=0)],
        'sat': C.r2(float(hsv[..., 1][m].mean())),
        'dark': C.r4(float((g < 60).mean())),
        'edge': C.r4(float(edges[m].mean())),
        'hf': C.r2(float(hf[m].mean())),
        'white': C.r4(float(white[m].mean())),
    }


WHITE_GRAY = 225
COLOR_SAT = 45
WHITE_FRAC = 0.6


def bg_class(bg):
    """粗分底的種類（只當篩選）。門檻看樣本數字定的，寫在 README。
    第二輪改：彩度高先判彩色（即使同時偏暗，例：深藍帶）；白紙上夾著字或線（模糊後仍白的比例 ≥ 0.6）判白底，不再被高頻量成網點。"""
    if not bg or not bg.get('ringPx'):
        return 'unknown'
    if bg['solid']:
        return 'solid'
    if bg['sat'] >= COLOR_SAT:
        return 'color'
    if bg['dark'] >= 0.5:
        return 'dark'
    if (bg.get('white') or 0) >= WHITE_FRAC:
        return 'white'
    if bg['hf'] >= 9 and bg['edge'] < 0.35:
        return 'tone'
    if bg['edge'] >= 0.12:
        return 'lines'
    return 'gradient'


BG_LABEL = {'solid': '單色底', 'color': '彩色', 'dark': '黑底／暗底', 'white': '白底（夾著字或線）', 'tone': '網點',
            'lines': '線條密', 'gradient': '漸層／淡', 'unknown': '不明'}


def ref_set_R(root, pid, rblocks):
    """要擦的參考塊集合 R（id 集合）：translate 且（note 以 free 開頭，或被首選 text_free 框對上）。"""
    R = set()
    og = os.path.join(root, 'runs', C.OG_TEXT_FREE_RUN, pid + '.json')
    tf_hit = set()
    if os.path.isfile(og):
        for b in C.read_json(og).get('blocks') or []:
            if b.get('kind') == 'text_free':
                rb = match_ref(b['box'], rblocks)
                if rb is not None:
                    tf_hit.add(rb['id'])
    for rb in rblocks:
        if rb.get('translate') and ((rb.get('note') or '').startswith('free') or rb['id'] in tf_hit):
            R.add(rb['id'])
    return R


def load_det_blocks(root, det, pid):
    rp = os.path.join(root, 'runs', C.DET_RUNS[det], pid + '.json')
    if not os.path.isfile(rp):
        return None
    blocks = [b for b in C.read_json(rp).get('blocks') or []]
    if det == 'ctd':
        # raw/ctd-cuda 的 dir、lines、fontSize（框座標相同就對上）
        raw = os.path.join(root, 'raw', C.CTD_MASK_RAW, pid + '.json')
        if os.path.isfile(raw):
            dets = C.read_json(raw).get('dets') or []
            for b in blocks:
                for d in dets:
                    if all(abs(float(u) - float(v)) < 0.6 for u, v in zip(d['box'], b['box'])):
                        b['ctdRaw'] = {k: d.get(k) for k in ('dir', 'lines', 'fontSize', 'lang')}
                        break
    else:
        blocks = [b for b in blocks if b.get('kind') in ('text_free', 'text_bubble')]
    return blocks


def ref_info(rb):
    return {'id': rb.get('id'), 'kind': rb.get('kind'), 'note': rb.get('note') or '', 'text': rb.get('text'),
            'dir': rb.get('dir'), 'box': rb.get('box'), 'translate': rb.get('translate')}


def load_set_c(root, det):
    """集合 C：out/p34-boxed/<來源>/summary.json 裡 status == 'inpaint' 的框內字塊（對話框裡、但底不是單色，
    填底色不行、一樣要靠擦字模型）。回傳 {page: {框 id: 記錄}}；檔不在就回空 dict。"""
    p = os.path.join(root, 'out', C.BOXED_OUT, det, 'summary.json')
    out = {}
    if not os.path.isfile(p):
        return out
    for b in C.read_json(p).get('blocks') or []:
        if b.get('status') == 'inpaint':
            out.setdefault(b['page'], {})[int(b['boxId'])] = b
    return out


def collect(root, det, only=None):
    pages = C.load_pages(root)
    targets, missed, rsum = [], [], {'R': 0, 'pages': 0, 'C': 0, 'Cdup': []}
    setc = load_set_c(root, det)
    for pid in sorted(pages):
        if only and pid not in only:
            continue
        fp = os.path.join(root, 'ref', pid + '.json')
        if not os.path.isfile(fp):
            continue
        rblocks = C.read_json(fp).get('blocks') or []
        R = ref_set_R(root, pid, rblocks)
        cpage = setc.get(pid) or {}
        if not R and not cpage:
            continue
        rsum['R'] += len(R)
        rsum['pages'] += 1 if R else 0
        rmap = {rb['id']: rb for rb in rblocks}
        blocks = load_det_blocks(root, det, pid)
        page = pages[pid]
        img = C.read_rgb(C.page_path(root, page))
        H, W = img.shape[:2]
        all_boxes = [b['box'] for b in blocks or []]
        chosen = []
        for b in blocks or []:
            rb = match_ref(b['box'], rblocks)
            covers = [r for r in rblocks if C.box_inter(b['box'], r['box']) >= 0.5 * max(1, C.box_area(r['box']))]
            covR = [r for r in covers if r['id'] in R]
            in_c = b['id'] in cpage
            if not ((rb is not None and rb['id'] in R) or covR):
                if not in_c:
                    continue
                # 集合 C：主要參考塊用填色試驗記的那塊（沒有就用對上的）
                cref = rmap.get(cpage[b['id']].get('ref'))
                main = cref or rb
                if main is None:
                    continue
                covR = []
                set_name = 'C'
            else:
                if in_c:
                    rsum['Cdup'].append('%s#%d' % (pid, b['id']))   # 已在 A／B，不重複
                main = rb if (rb is not None and rb['id'] in R) else max(covR, key=lambda r: C.box_inter(b['box'], r['box']))
                set_name = 'A' if (main.get('note') or '').startswith('free') else 'B'
            refs = {main['id']: main}
            for r in covR:
                refs[r['id']] = r
            mixed = [r['id'] for r in covers if r['id'] not in R and r['id'] != main['id']] if set_name != 'C' else []
            box = C.int_box(b['box'], W, H)
            f = estimate_font(main, box)
            others = [ob for ob in all_boxes if ob is not b['box']]
            bg = bg_features(img, box, f, others)
            t = {
                'key': '%s#%d' % (pid, b['id']),
                'page': pid, 'id': b['id'], 'det': det,
                'set': set_name,
                'box': box, 'detKind': b.get('kind'), 'score': b.get('score'), 'font': C.r2(f),
                'ref': ref_info(main), 'refIds': sorted(refs),
                'tags': page.get('tags') or [], 'colorPct': page.get('colorPct'), 'darkPct': page.get('darkPct'),
                'translatedSource': 'translated-source' in (page.get('tags') or []),
                'bg': bg, 'bgClass': bg_class(bg),
            }
            if len(refs) > 1:
                t['refsAll'] = [ref_info(r) for r in refs.values()]
            if mixed:
                t['mixed'] = mixed
            if b.get('ctdRaw'):
                t['ctdRaw'] = b['ctdRaw']
            if set_name == 'C':
                cb = cpage[b['id']]
                t['boxed'] = {k: cb.get(k) for k in ('status', 'spread', 'ringSrc', 'color', 'bInpaintPx', 'refNote')}
                rsum['C'] += 1
            chosen.append(t)
        # 漏掉：R 塊被 target 框聯集蓋住 < 50%
        for rid in sorted(R):
            rb = rmap[rid]
            x0, y0, x1, y1 = C.int_box(rb['box'], W, H)
            cov = np.zeros((max(0, y1 - y0), max(0, x1 - x0)), bool)
            for t in chosen:
                bx0, by0, bx1, by1 = t['box']
                cov[max(0, by0 - y0):max(0, by1 - y0), max(0, bx0 - x0):max(0, bx1 - x0)] = True
            frac = float(cov.mean()) if cov.size else 0.0
            if frac < 0.5:
                missed.append({'page': pid, 'ref': ref_info(rb), 'covered': round(frac, 3)})
        for t in chosen:
            ov = [u['id'] for u in chosen if u is not t and C.box_inter(t['box'], u['box']) > 0]
            if ov:
                t['overlaps'] = ov
        targets.extend(chosen)
    return targets, missed, rsum


def main():
    ap = argparse.ArgumentParser(description='挑出要擦的框與底的特徵 → out/p34-inpaint/<來源>/targets.json')
    ap.add_argument('--set', required=True, help='樣本根目錄（有 pages.json）')
    ap.add_argument('--det', required=True, choices=sorted(C.DET_RUNS), help='找字來源')
    ap.add_argument('--only-pages', default=None, help='只看這些頁（逗號分隔）')
    a = ap.parse_args()
    root = os.path.abspath(a.set)
    if not os.path.isfile(os.path.join(root, 'pages.json')):
        print('找不到 pages.json：%s' % root, file=sys.stderr)
        return 2
    only = set(s for s in a.only_pages.split(',') if s) if a.only_pages else None
    targets, missed, rsum = collect(root, a.det, only)
    out = C.out_dir(root, a.det)
    C.write_json(os.path.join(out, 'targets.json'), {
        'det': a.det, 'source': 'runs/%s + ref' % C.DET_RUNS[a.det],
        'rules': {
            'R': 'ref 的 translate==true 且（note 以 free 開頭，或被 runs/%s 的 text_free 框對上）' % C.OG_TEXT_FREE_RUN,
            'target': '來源框對上的參考塊 ∈ R，或蓋住某個 R 塊 ≥ 50% 面積',
            'set': ('A＝主要參考塊 note 以 free 開頭；B＝R 裡其餘的（參考答案沒標框內外、或原圖是譯圖，但被首選 text_free 框對上才進 R；'
                    '只有少數標 boxed）；C＝out/%s/<來源>/summary.json 裡 status==inpaint 的框內字（底不是單色、填色不行；已在 A／B 的不重複）'
                    % C.BOXED_OUT),
            'missed': 'R 塊被 target 框聯集蓋住 < 50% 面積',
            'mixed': '框也蓋住 R 以外的參考塊 ≥ 50%（列 id）',
            'match': '交集面積最大、且交集 ≥ 兩者較小面積的 %d%%' % int(MATCH_MIN * 100),
            'font': 'sqrt(主要參考塊面積 / 字數) × 0.9，夾在 [8, 參考塊短邊]',
            'ring': '框外擴 max(2, round(0.3f)) 後再往外 max(3, round(0.5f)) 的一圈，扣掉同頁其他來源框（外擴 1px）',
            'solid': 'ring 內灰階 ≥ 140 的像素 ≥ 20 個且 RGB 通道標準差最大值 < 18（同 manga_render.SOLID_SPREAD）',
            'bgClass': 'solid → color(彩度≥45) → dark(暗像素≥0.5) → white(σ2 模糊後灰階≥225 且彩度<40 的比例≥0.6) → '
                       'tone(hf≥9 且 edge<0.35) → lines(edge≥0.12) → gradient',
        },
        'R': rsum, 'targets': targets, 'missed': missed,
    })
    na = sum(1 for t in targets if t['set'] == 'A')
    nb = sum(1 for t in targets if t['set'] == 'B')
    nc = sum(1 for t in targets if t['set'] == 'C')
    ns = sum(1 for t in targets if t['bg'].get('solid'))
    print('[%s] R %d 塊（%d 頁）；target 框 A %d、B %d、C %d（C 已在 A／B 不重複：%s）（單色底 %d），%d 頁；漏掉的 R 塊 %d；mixed %d'
          % (a.det, rsum['R'], rsum['pages'], na, nb, nc, ','.join(rsum['Cdup']) or '無', ns,
             len(set(t['page'] for t in targets)), len(missed), sum(1 for t in targets if t.get('mixed'))))
    for t in targets:
        bg = t['bg']
        print('%-2s %-12s %-20s #%-3d refs=%-10s f=%-6s %-8s std=%-6s hf=%-6s %s%s'
              % (t['set'], t['detKind'], t['page'], t['id'], ','.join(map(str, t['refIds'])), t['font'], t['bgClass'],
                 bg.get('ringStd'), bg.get('hf'), (t['ref']['text'] or '')[:14], '  mixed=%s' % t['mixed'] if t.get('mixed') else ''))
    for m in missed:
        print('漏掉 %-20s ref#%-3s 蓋住 %.2f  %s %s' % (m['page'], m['ref']['id'], m['covered'], m['ref']['kind'],
                                                (m['ref']['text'] or '')[:20]))
    return 0


if __name__ == '__main__':
    sys.exit(main())
