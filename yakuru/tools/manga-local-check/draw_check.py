# -*- coding: utf-8 -*-
"""漫畫本機翻譯：貼譯文（render/mangalocal/draw.py）的開發用檢查——真實樣本頁跑「原圖｜擦完｜貼完」並排圖。

不進產品路徑、不進 npm test；要 repo 外的樣本根（manga-local）。只 import 產品模組，不 import tools/ 的試驗腳本。
用 manga-local-venv 的 python（-I -B 也能跑）。

做法（每頁）：
  1. 框：runs\\<--run，預設 p32-free-best>\\<id>.json，每框一塊（text_bubble → kind bubble、text_free → free）；
     對話框的框：raw\\<--raw，預設 ogkalu-cuda>\\<id>.json 的 bubble 類別（score ≥ 0.4、NMS 後），
     字框中心落在哪個就是哪個（boxes.find_bubble）；方向與字級：boxes.estimate_dir_font。
  2. 假譯文：每塊對回 ref\\<id>.json 的參考塊（IoU 最大、≥ 0.3）；參考塊 translate:true 的給一句和原文字數相近的中文
     （從固定的句子輪流取），其餘（擬聲、頁碼、對不上的）不畫、但照樣當「別塊的字區」。
  3. probe／erase：mangalocal.erase（--lama 時用 Inpainter，否則 inpainter=None＝cv2 TELEA）；載不起來才用簡單替身
     （外圈標準差 < 18 填色、其餘 cv2.inpaint）。
  4. draw.plan → 只擦排得下的塊 → draw.paint。
輸出：out\\p35-draw\\<id>.png（三格並排）、<id>-out.png（貼完原尺寸）、<id>.json（每塊 info／沒排上的原因、stats）。

用法：python -I -B draw_check.py [--root <樣本根>] [--pages id …] [--lang zh-TW] [--lama] [--device cuda|cpu]
"""
import argparse
import json
import os
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent / 'render'))

import numpy as np  # noqa: E402
import cv2  # noqa: E402
from PIL import Image  # noqa: E402

from mangalocal import draw as D  # noqa: E402

ROOT = r'C:\Work\SideProject\yakuru-image-samples\manga-local'
MODELS = r'C:\Work\SideProject\yakuru-image-samples\manga-local-models'
PAGES = ['cw-kingyo-p07', 'cw-kingyo-p26', 'cw-kaito-p08', 'cw-harebare-p00']
POOL = ('今天先回去吧，等等我馬上就來。那天晚上發生的事真的很奇怪，這樣真的好嗎？咦，到底是誰在那裡呢。'
        '你在說什麼啊！我才不要這樣，快點過來幫忙。明天的事明天再說吧，總之先休息一下。')
NO_START = set('，。！？、」』）…')


def load_rgb(path):
    im = Image.open(path)
    im.load()
    if im.mode in ('RGBA', 'LA', 'PA') or 'transparency' in im.info:
        im = im.convert('RGBA')
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        im = Image.alpha_composite(bg, im)
    return np.ascontiguousarray(np.asarray(im.convert('RGB'), np.uint8))


def iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    i = ix * iy
    u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i
    return i / u if u > 0 else 0.0


def fake_text(n, k):
    n = max(2, n)
    while POOL[k % len(POOL)] in NO_START:
        k += 1
    s = (POOL * 3)[k % len(POOL):k % len(POOL) + n]
    return s, k + n


def stand_in_probe(rgb, blk, others):
    """包 D 載不起來時的替身：外圈（box 外 0.5 字）標準差 < 18 → solid、底色＝中位數；墨跡＝box 裡和底色差 > 60 的像素。"""
    H, W = rgb.shape[:2]
    x1, y1, x2, y2 = blk['box']
    f = blk['font']
    e = max(3, int(round(0.5 * f)))
    X1, Y1, X2, Y2 = max(0, x1 - e), max(0, y1 - e), min(W, x2 + e), min(H, y2 + e)
    ring = np.ones((Y2 - Y1, X2 - X1), bool)
    ring[y1 - Y1:y2 - Y1, x1 - X1:x2 - X1] = False
    for o in others:
        ring[max(0, o[1] - Y1):max(0, o[3] - Y1), max(0, o[0] - X1):max(0, o[2] - X1)] = False
    px = rgb[Y1:Y2, X1:X2][ring].astype(np.float32)
    bg = np.median(px, axis=0) if len(px) else np.array([255, 255, 255], np.float32)
    solid = len(px) >= 20 and float(px.std(axis=0).max()) < 18
    sub = rgb[y1:y2, x1:x2].astype(np.float32)
    d = np.abs(sub - bg).max(axis=2)
    inkm = d > 60
    ink = np.median(sub[inkm], axis=0) if inkm.any() else np.array([0, 0, 0], np.float32)
    mask = cv2.dilate(inkm.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    return {'id': blk['id'], 'solid': bool(solid), 'bg': [int(v) for v in bg] if solid else None,
            'ink': [int(v) for v in ink], 'light': bool(ink.mean() > bg.mean()), 'win': [x1, y1, x2, y2], 'mask': mask}


def stand_in_erase(rgb, probes):
    out = rgb.copy()
    M = np.zeros(rgb.shape[:2], bool)
    for p in probes:
        x1, y1, x2, y2 = p['win']
        if p['solid']:
            out[y1:y2, x1:x2][p['mask']] = np.array(p['bg'], np.uint8)
        else:
            M[y1:y2, x1:x2] |= p['mask']
    if M.any():
        out = cv2.inpaint(out, M.astype(np.uint8), 3, cv2.INPAINT_TELEA)
    return out, {}


def build_blocks(root, pid, rgb, run, raw):
    H, W = rgb.shape[:2]
    try:
        from mangalocal import boxes as B
    except Exception:
        B = None
    dets = json.load(open(os.path.join(root, 'runs', run, pid + '.json'), encoding='utf-8'))['blocks']
    rawp = os.path.join(root, 'raw', raw, pid + '.json')
    bubbles = []
    if os.path.isfile(rawp):
        rd = json.load(open(rawp, encoding='utf-8'))['dets']
        bubbles = [d for d in rd if d['cls'] == 'bubble' and d['score'] >= 0.4]
    bub_boxes = B.dedupe_bubbles(bubbles, W, H) if B else [[int(round(v)) for v in d['box']] for d in bubbles]
    blocks = []
    for k, d in enumerate(dets):
        box = [int(v) for v in d['box']]
        if B:
            dr, font, _ = B.estimate_dir_font(rgb, box)
            bi = B.find_bubble(box, bub_boxes) if d['kind'] == 'text_bubble' else None
        else:
            dr = 'v' if box[3] - box[1] >= box[2] - box[0] else 'h'
            font = max(10, min(box[2] - box[0], box[3] - box[1]))
            bi = None
        blocks.append({'id': k + 1, 'box': box, 'parts': [box], 'kind': 'bubble' if d['kind'] == 'text_bubble' else 'free',
                       'bubble': list(bub_boxes[bi]) if bi is not None else None, 'dir': dr, 'font': int(font),
                       'score': d.get('score', 0.0), 'neighbors': [], 'src': '', 'conf': 1.0, 'hitLimit': False, 'skip': None})
    return blocks


def make_items(root, pid, blocks):
    ref = json.load(open(os.path.join(root, 'ref', pid + '.json'), encoding='utf-8'))['blocks']
    items, k, used = [], 0, set()
    for b in blocks:
        best, bi = 0.0, None
        for j, r in enumerate(ref):
            v = iou(b['box'], r['box'])
            if v > best:
                best, bi = v, j
        if bi is None or best < 0.3 or bi in used or not ref[bi].get('translate'):
            b['skip'] = 'margin'      # 不畫（只當別塊的字區）
            continue
        used.add(bi)
        n = len([c for c in ref[bi]['text'] if not c.isspace()])
        s, k = fake_text(n, k)
        items.append({'id': b['id'], 'dst': s})
    return items


def run_page(root, pid, args, inpainter, E):
    rgb = load_rgb(os.path.join(root, 'pages', pid + '.png'))
    blocks = build_blocks(root, pid, rgb, args.run, args.raw)
    items = make_items(root, pid, blocks)
    want = {it['id'] for it in items}
    t0 = time.perf_counter()
    probes = {}
    for b in blocks:
        if b['id'] not in want:
            continue
        others = [p for o in blocks if o['id'] != b['id'] for p in o['parts']]
        probes[b['id']] = E.probe(rgb, b, others) if E else stand_in_probe(rgb, b, others)
    t1 = time.perf_counter()
    report = []
    plans, st1 = D.plan(rgb, blocks, items, args.lang, probes, report=report)
    t2 = time.perf_counter()
    ps = [probes[p['id']] for p in plans]
    if E:
        erased, est = E.erase(rgb, ps, inpainter)
    else:
        erased, est = stand_in_erase(rgb, ps)
    t3 = time.perf_counter()
    out, st3, info = D.paint(erased, plans)
    t4 = time.perf_counter()
    os.makedirs(args.out, exist_ok=True)
    H, W = rgb.shape[:2]
    gap = 12
    sheet = np.full((H, 3 * W + 2 * gap, 3), 128, np.uint8)
    for k, im in enumerate((rgb, erased, out)):
        sheet[:, k * (W + gap):k * (W + gap) + W] = im
    Image.fromarray(sheet).save(os.path.join(args.out, pid + '.png'))
    Image.fromarray(out).save(os.path.join(args.out, pid + '-out.png'))
    Image.fromarray(erased).save(os.path.join(args.out, pid + '-erased.png'))
    byid = {b['id']: b for b in blocks}
    rec = {'page': pid, 'lang': args.lang, 'erase': 'mangalocal.erase' if E else 'stand-in',
           'inpainter': 'lama' if inpainter is not None else 'telea',
           'stats': D.merge_stats(st1, st3), 'eraseStats': est,
           'ms': {'probe': round((t1 - t0) * 1000), 'plan': round((t2 - t1) * 1000), 'erase': round((t3 - t2) * 1000),
                  'paint': round((t4 - t3) * 1000)},
           'drawn': [dict(q, box=byid[q['id']]['box'], dir=byid[q['id']]['dir'], font=byid[q['id']]['font'],
                          solid=probes[q['id']]['solid'], ink=probes[q['id']]['ink'],
                          dst=next(it['dst'] for it in items if it['id'] == q['id'])) for q in info],
           'failed': [dict(r, box=byid[r['id']]['box'] if r['id'] in byid else None) for r in report],
           'notDrawn': [b['id'] for b in blocks if b.get('skip')]}
    with open(os.path.join(args.out, pid + '.json'), 'w', encoding='utf-8') as fh:
        json.dump(rec, fh, ensure_ascii=False, indent=1)
    return rec


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=ROOT)
    ap.add_argument('--pages', nargs='*', default=PAGES)
    ap.add_argument('--run', default='p32-free-best')
    ap.add_argument('--raw', default='ogkalu-cuda')
    ap.add_argument('--lang', default='zh-TW')
    ap.add_argument('--out', default=None)
    ap.add_argument('--lama', action='store_true')
    ap.add_argument('--device', default='cuda')
    args = ap.parse_args()
    args.out = args.out or os.path.join(args.root, 'out', 'p35-draw')
    try:
        from mangalocal import erase as E
    except Exception:
        E = None
    inpainter = None
    if args.lama and E is not None:
        inpainter = E.Inpainter(os.path.join(MODELS, 'p34-inpaint', 'lama', 'big-lama.pt'),
                                os.path.join(MODELS, 'p34-inpaint', 'mit', 'ckpt', 'lama_large_512px.ckpt'), args.device)
    for pid in args.pages:
        rec = run_page(args.root, pid, args, inpainter, E)
        st = {k: v for k, v in rec['stats'].items() if v}
        sizes = ' '.join('#%d:%s%d/%d%s%s' % (q['id'], q['mode'], q['size'], q['orig'], 'L2' if q['level'] == 2 else '',
                                              's%d' % q['stroke'] if q['stroke'] else '') for q in rec['drawn'])
        print(pid, rec['erase'], rec['inpainter'], json.dumps(st), json.dumps(rec['ms']))
        print('  ', sizes)
        if rec['failed']:
            print('   failed', rec['failed'])


if __name__ == '__main__':
    main()
