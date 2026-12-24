# -*- coding: utf-8 -*-
"""漫畫本機翻譯：產品的找字＋框規則（render/mangalocal/detect.py、boxes.py、classify.py）對 56 頁樣本的開發用檢查。

不進產品路徑、不進 npm test；要 torch（manga-local-venv）與 repo 外的樣本根。只 import 產品模組，不 import tools/ 的試驗腳本。

子指令（都要 --set <樣本根>）：
  equiv  前處理和 transformers 的 RTDetrImageProcessorPil 逐像素比；detect() 的整頁框／切塊框和試驗 raw
         （預設 p32-tiles2x2-cuda-v2：src full／tile）逐框比。--pages 指定頁（預設前 5 頁）。
  detect 每頁 Detector.detect → 原始結果存 out\\p35-detect-raw\\<id>.json；
         merge_candidates＋tighten → runs\\p35-detect（去重前，對 p32-free-best）；再 dedupe_nested → runs\\p35-detect-dedupe。
         印補漏去重各規則丟幾個與②的每次觸發。
  blocks 讀 out\\p35-detect-raw → build_blocks → 讀字結果（--ocr-run，預設 p33-mangaocr-best，依框 IoU ≥ 0.5 對回；
         對不回的字框當空字串）→ classify；對 ref 算塊數、「一個參考塊被拆成幾塊」、各 skip 數、誤擋、漏擋；
         --draw 的頁把 block 畫在圖上存 out\\p35-blocks\\<id>.jpg。統計寫 out\\p35-blocks\\summary.json。
  found  兩個 run 逐頁算「找到」（和 manga-compare 同一條：相交框聯集蓋住參考塊 ≥ 50%）：全部該翻、框外該翻（ref note 以 free 開頭）、
         沒對到參考塊的框（框被參考塊聯集蓋住 < 20%）、框到中性塊；並列出兩個 run 逐頁框的差異（IoU ≥ 0.9 算同一框）。
  time   --device cuda|cpu --pages：每頁 detect＋build_blocks 的毫秒（模型已載入、第一頁暖機一次、不含讀圖），印中位數。
"""
import argparse
import json
import os
import statistics
import sys
import time
from pathlib import Path

os.environ.setdefault('USE_HUB_KERNELS', 'NO')
os.environ.setdefault('HF_HUB_OFFLINE', '1')
os.environ.setdefault('TRANSFORMERS_OFFLINE', '1')

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent / 'render'))

import numpy as np  # noqa: E402
from PIL import Image, ImageDraw, ImageFont  # noqa: E402

from mangalocal import boxes as B  # noqa: E402
from mangalocal import classify as C  # noqa: E402

FOUND_COVER = 0.5     # manga-compare score.js 的 FOUND_COVER
EXTRA_COVER = 0.2     # manga-compare score.js 的 EXTRA_COVER
DRAW_DEFAULT = 'cw-kingyo-p07,cw-kingyo-p26,cw-kaito-p08,cw-harebare-p00'
TIME_DEFAULT = ('sjp-C-title,cw-lucky-p05,cw-keroro-p12,cw-cheat-p08,cw-deaimon-p24,cw-heian-p09,'
                'gg-monalisa-p03,cw-harebare-p08,cw-kingyo-p26,bw1-spread')


def die(msg, code=1):
    print(f'錯誤：{msg}', file=sys.stderr)
    sys.exit(code)


def load_json(p):
    return json.loads(Path(p).read_text(encoding='utf-8'))


def write_json(p, obj, indent=None):
    Path(p).parent.mkdir(parents=True, exist_ok=True)
    Path(p).write_text(json.dumps(obj, ensure_ascii=False, indent=indent), encoding='utf-8')


def load_rgb(path):
    img = Image.open(path)
    img.load()
    if img.mode in ('RGBA', 'LA', 'PA') or 'transparency' in img.info:
        im = img.convert('RGBA')
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        bg.alpha_composite(im)
        img = bg
    return np.ascontiguousarray(np.asarray(img.convert('RGB')))


def pages_of(root, only=None):
    pj = load_json(root / 'pages.json')
    ps = [p for p in pj['pages'] if (root / p['file']).is_file()]
    if only:
        want = only.split(',')
        ps = [p for p in ps if p['id'] in want]
    return ps


def model_dir_of(a, root):
    return Path(a.model_dir) if a.model_dir else root.parent / 'manga-local-models' / 'ogkalu-ctbd'


# ---------------------------------------------------------------- equiv

def cmd_equiv(a, root):
    from mangalocal import detect as D
    from transformers.models.rt_detr.image_processing_pil_rt_detr import RTDetrImageProcessorPil
    md = model_dir_of(a, root)
    proc = RTDetrImageProcessorPil.from_pretrained(str(md), local_files_only=True)
    pages = pages_of(root, a.pages) if a.pages else pages_of(root)[:5]
    det = D.Detector(str(md), a.device)
    raw_dir = root / 'raw' / a.raw
    worst = {'prep': 0.0, 'iou': 1.0, 'score': 0.0, 'unmatched': 0}
    for p in pages:
        rgb = load_rgb(root / p['file'])
        img = Image.fromarray(rgb)
        mine = D.preprocess([img])
        ref = proc(images=img, return_tensors='np')['pixel_values']
        diff = float(np.abs(mine - ref).max())
        worst['prep'] = max(worst['prep'], diff)
        r = det.detect(rgb)
        rf = raw_dir / f'{p["id"]}.json'
        if not rf.is_file():
            print(f'{p["id"]}: 前處理最大差 {diff:g}（沒有 raw 可比框）')
            continue
        raw = load_json(rf)
        line = [f'{p["id"]}: 前處理最大差 {diff:g}']
        for name, mine_d, src, thr in (('page', r['page'], 'full', D.PAGE_THR), ('tiles', r['tiles'], 'tile', D.TILE_THR)):
            theirs = [d for d in raw['dets'] if d.get('src') == src and d['cls'] in D.TEXT_CLASSES and d['score'] >= thr]
            if name == 'page':
                theirs = D.nms(theirs, D.NMS_IOU)
            un, ious, sds = 0, [], []
            for d in theirs:
                best = max(mine_d, key=lambda m: B.iou(m['box'], d['box']) if m['cls'] == d['cls'] else -1, default=None)
                if best is None or best['cls'] != d['cls'] or B.iou(best['box'], d['box']) < 0.9:
                    un += 1
                    continue
                ious.append(B.iou(best['box'], d['box'])); sds.append(abs(best['score'] - d['score']))
            extra = len(mine_d) - (len(theirs) - un)
            worst['unmatched'] += un + max(0, extra)
            if ious:
                worst['iou'] = min(worst['iou'], min(ious)); worst['score'] = max(worst['score'], max(sds))
            line.append(f'{name} 我 {len(mine_d)}／試驗 {len(theirs)}、配不上 {un}、多 {max(0, extra)}'
                        + (f'、IoU 最低 {min(ious):.4f}、分數差最大 {max(sds):.4f}' if ious else ''))
        print('  '.join(line))
    print(f'總結：{json.dumps(worst, ensure_ascii=False)}')


# ---------------------------------------------------------------- detect

def cmd_detect(a, root):
    from mangalocal import detect as D
    det = D.Detector(str(model_dir_of(a, root)), a.device)
    pages = pages_of(root, a.pages)
    raw_out = root / 'out' / 'p35-detect-raw'
    run1, run2 = root / 'runs' / 'p35-detect', root / 'runs' / 'p35-detect-dedupe'
    for d in (run1, run2):
        if d.is_dir() and any(d.glob('*.json')) and not a.overwrite:
            die(f'{d} 已有檔案；要覆寫請加 --overwrite', 2)
    total = {}
    contains = []
    t_all = []
    for p in pages:
        rgb = load_rgb(root / p['file'])
        H, W = rgb.shape[:2]
        t0 = time.perf_counter()
        r = det.detect(rgb)
        t1 = time.perf_counter()
        write_json(raw_out / f'{p["id"]}.json', {'page': p['id'], 'w': W, 'h': H, **r})
        st = {}
        cands = B.merge_candidates(r['page'], r['tiles'], st)
        for k, v in st.items():
            if k != 'contains':
                total[k] = total.get(k, 0) + v
        for c in st['contains']:
            contains.append(dict(c, page=p['id']))
        items = []
        for c in cands:
            tb, info = B.tighten(rgb, B.int_box(c['box'], W, H))
            note = ('tight' + (f' hold={info["hold"]}' if info['hold'] else '')) if info['tight'] else f'kept:{info["reason"]}'
            items.append({'box': tb, 'kind': c['cls'], 'score': round(float(c['score']), 4),
                          'boxBefore': B.int_box(c['box'], W, H), 'note': f'{c["src"]} {note}'})
        t2 = time.perf_counter()
        ms = round((t2 - t0) * 1000, 1)
        t_all.append(ms)
        blocks1 = [dict(b, id=i) for i, b in enumerate(items, 1)]
        dd = B.dedupe_nested(items)
        blocks2 = [dict(b, id=i) for i, b in enumerate(dd, 1)]
        for run, blocks in ((run1, blocks1), (run2, blocks2)):
            write_json(run / f'{p["id"]}.json', {'page': p['id'], 'run': run.name, 'step': 'detect',
                                                 'model': 'mangalocal.detect＋boxes', 'ms': ms, 'blocks': blocks})
        print(f'{p["id"]}: 整頁 {len(r["page"])}、切塊候選 {len(r["tiles"])} → 補漏後 {len(items)}、去重後 {len(dd)}、'
              f'bubble {len(r["bubbles"])}；detect {r["ms"]}、全部 {ms} ms')
    note = ('產品 mangalocal.detect.Detector.detect → boxes.merge_candidates → boxes.tighten'
            f'（{a.device}）')
    for run, extra in ((run1, '；去重前'), (run2, '；再 boxes.dedupe_nested')):
        write_json(run / 'run.json', {'model': 'mangalocal（產品）', 'device': a.device,
                                      'msNote': '同一行程、模型已載入；每頁 ms＝detect（整頁＋切塊）＋補漏去重＋收緊（不含讀圖；第一頁含暖機）',
                                      'note': note + extra}, indent=2)
    write_json(raw_out / '_merge.json', {'dropped': total, 'contains': contains}, indent=2)
    print(f'補漏去重：{json.dumps(total, ensure_ascii=False)}')
    print(f'②觸發 {len(contains)} 次：')
    for c in contains:
        print(f'  {c["page"]} {c["action"]} 候選 {c["box"]} 包住 {c["held"]} 面積比 {c["ratio"]}')


# ---------------------------------------------------------------- found（兩個 run 對 ref）

def cover_frac(target, boxes):
    """boxes 的聯集蓋住 target 面積的比例（像素格算）。"""
    x0, y0, x1, y1 = (int(round(v)) for v in target)
    w, h = x1 - x0, y1 - y0
    if w <= 0 or h <= 0:
        return 0.0
    m = np.zeros((h, w), dtype=bool)
    for b in boxes:
        bx0, by0 = max(x0, int(round(b[0]))), max(y0, int(round(b[1])))
        bx1, by1 = min(x1, int(round(b[2]))), min(y1, int(round(b[3])))
        if bx1 > bx0 and by1 > by0:
            m[by0 - y0:by1 - y0, bx0 - x0:bx1 - x0] = True
    return float(m.mean())


def score_page(ref, blocks):
    trans = [r for r in ref['blocks'] if r['translate']]
    allref = [r['box'] for r in ref['blocks']]
    tboxes = [r['box'] for r in trans]
    found = [r['id'] for r in trans if cover_frac(r['box'], [b['box'] for b in blocks if B.inter(b['box'], r['box']) > 0]) + 1e-9 >= FOUND_COVER]
    free = [r['id'] for r in trans if str(r.get('note') or '').startswith('free')]
    extra, neutral = [], []
    for b in blocks:
        if cover_frac(b['box'], allref) + 1e-9 < EXTRA_COVER:
            extra.append(b['id'])
        elif cover_frac(b['box'], tboxes) + 1e-9 < EXTRA_COVER:
            neutral.append(b['id'])
    return {'refN': len(trans), 'found': found, 'free': free, 'freeFound': [i for i in found if i in free],
            'extra': extra, 'neutral': neutral, 'detN': len(blocks)}


def cmd_found(a, root):
    runs = a.runs.split(',')
    tot = {r: {'refN': 0, 'found': 0, 'free': 0, 'freeFound': 0, 'extra': 0, 'neutral': 0, 'detN': 0} for r in runs}
    diffs = []
    per = {}
    for p in pages_of(root):
        rf = (Path(a.ref_dir) if a.ref_dir else root / 'ref') / f'{p["id"]}.json'
        if not rf.is_file():
            continue
        ref = load_json(rf)
        res = {}
        for r in runs:
            f = root / 'runs' / r / f'{p["id"]}.json'
            blocks = load_json(f)['blocks'] if f.is_file() else []
            s = score_page(ref, blocks)
            res[r] = (s, blocks)
            for k in tot[r]:
                tot[r][k] += len(s[k]) if isinstance(s[k], list) else s[k]
        per[p['id']] = {r: {k: v for k, v in res[r][0].items()} for r in runs}
        if len(runs) == 2:
            (sa, ba), (sb, bb) = res[runs[0]], res[runs[1]]
            only_a = [b for b in ba if not any(B.iou(b['box'], c['box']) >= 0.9 for c in bb)]
            only_b = [b for b in bb if not any(B.iou(b['box'], c['box']) >= 0.9 for c in ba)]
            fa, fb = set(sa['found']), set(sb['found'])
            if only_a or only_b or fa != fb:
                diffs.append({'page': p['id'], 'onlyA': [{'box': b['box'], 'kind': b.get('kind'), 'note': b.get('note'),
                                                          'extra': b['id'] in sa['extra']} for b in only_a],
                              'onlyB': [{'box': b['box'], 'kind': b.get('kind'), 'note': b.get('note'),
                                         'extra': b['id'] in sb['extra']} for b in only_b],
                              'foundOnlyA': sorted(fa - fb), 'foundOnlyB': sorted(fb - fa)})
    for r in runs:
        t = tot[r]
        print(f'{r}: 全部該翻 {t["found"]}／{t["refN"]}、框外該翻 {t["freeFound"]}／{t["free"]}、框 {t["detN"]}、'
              f'沒對到參考塊 {t["extra"]}、框到中性塊 {t["neutral"]}')
    if len(runs) == 2:
        print(f'逐頁差異（A={runs[0]}、B={runs[1]}；框 IoU ≥ 0.9 算同一框）：{len(diffs)} 頁')
        for d in diffs:
            print(f'  {d["page"]}: 只有 A {len(d["onlyA"])} 框、只有 B {len(d["onlyB"])} 框；'
                  f'只有 A 找到 {d["foundOnlyA"]}、只有 B 找到 {d["foundOnlyB"]}')
            for side in ('onlyA', 'onlyB'):
                for b in d[side]:
                    print(f'      {side[-1]} {b["box"]} {b["kind"]} {b["note"] or ""}{" 沒對到參考塊" if b["extra"] else ""}')
    if a.out:
        write_json(root / 'out' / a.out / 'found.json', {'runs': runs, 'total': tot, 'diffs': diffs, 'pages': per}, indent=1)


# ---------------------------------------------------------------- blocks

def ocr_text_for(block, ocr_blocks):
    """block 的每個成員字框找 IoU ≥ 0.5 最好的讀字框，照閱讀順序接起來；回 (文字, 對到幾個成員, hitLimit, conf)。
    conf＝對到的成員裡最低的（產品是整塊讀一次、只有一個信心）；都沒對到，或讀字結果沒記信心 → None（不套擬聲 ⓓ）。"""
    parts = list(block['parts'])
    if block['dir'] == 'v':
        parts.sort(key=lambda b: (-(b[0] + b[2]) / 2, b[1]))
    else:
        parts.sort(key=lambda b: ((b[1] + b[3]) / 2, b[0]))
    texts, hit, lim, confs = [], 0, False, []
    for pb in parts:
        best = max(ocr_blocks, key=lambda o: B.iou(o['box'], pb), default=None)
        if best is not None and B.iou(best['box'], pb) >= 0.5:
            texts.append(best.get('text') or '')
            hit += 1
            lim = lim or bool(best.get('hitLimit'))
            if best.get('conf') is not None:
                confs.append(best['conf'])
    return ''.join(texts), hit, lim, min(confs, default=None)


def primary_ref(box, refs):
    """塊主要落在哪個參考塊：和它交集面積最大、而且交集 ≥ 塊面積 20% 的；沒有回 None。"""
    best, bi = None, 0.0
    for r in refs:
        i = B.inter(box, r['box'])
        if i > bi:
            best, bi = r, i
    if best is None or bi < EXTRA_COVER * B.area(box):
        return None
    return best


def draw_blocks(rgb, blocks, out_path):
    img = Image.fromarray(rgb).convert('RGB')
    W, H = img.size
    scale = max(1.0, max(W, H) / 1600)
    lw = max(2, int(round(2 * scale)))
    try:
        font = ImageFont.load_default(size=int(round(16 * scale)))
    except TypeError:
        font = ImageFont.load_default()
    over = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(over)
    for b in blocks:
        if b.get('bubble'):
            d.rectangle(b['bubble'], outline=(0, 170, 255, 160), width=max(1, lw // 2))
    for b in blocks:
        col = (220, 0, 0, 255) if b.get('skip') else ((0, 90, 255, 255) if b['kind'] == 'bubble' else (0, 170, 0, 255))
        for pb in b['parts']:
            d.rectangle(pb, outline=col[:3] + (120,), width=1)
        d.rectangle(b['box'], outline=col, width=lw)
        label = f'{b["id"]} {b["kind"][0]}{b["dir"]} f{b["font"]}' + (f' {b["skip"]}' if b.get('skip') else '')
        if b.get('neighbors'):
            label += ' n' + ','.join(str(i) for i in b['neighbors'])
        tx, ty = b['box'][0], max(0, b['box'][1] - int(18 * scale))
        tb = d.textbbox((tx, ty), label, font=font)
        d.rectangle(tb, fill=(255, 255, 255, 220))
        d.text((tx, ty), label, fill=col, font=font)
    img = Image.alpha_composite(img.convert('RGBA'), over).convert('RGB')
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, quality=90)


def cmd_blocks(a, root):
    raw_dir = root / 'out' / 'p35-detect-raw'
    ocr_dir = root / 'runs' / a.ocr_run
    if not ocr_dir.is_dir():
        die(f'讀字 run 不存在：{ocr_dir}')
    out_dir = root / 'out' / a.blocks_out
    reader = a.reader or ('paddle' if 'paddle' in a.ocr_run else 'manga-ocr' if 'mangaocr' in a.ocr_run else None)
    print(f'讀字 {a.ocr_run}（分類當成讀字器 {reader}）')
    draw = set(a.draw.split(',')) if a.draw else set()
    skips = {k: 0 for k in C.SKIPS}
    split_hist = {}
    nblocks, nparts, part_hit = 0, 0, 0
    wrong, missed_neutral, extra_blocks = [], [], {'skipped': 0, 'kept': 0, 'keptList': []}
    neutral_total, neutral_seen = 0, 0
    trans_with_block = 0
    dir_ok, dir_bad = 0, []
    skip_vs_ref = {}
    per_page = {}
    for p in pages_of(root, a.pages):
        rf = raw_dir / f'{p["id"]}.json'
        if not rf.is_file():
            continue
        det = load_json(rf)
        rgb = load_rgb(root / p['file'])
        H, W = rgb.shape[:2]
        blocks = B.build_blocks(rgb, det)
        of = ocr_dir / f'{p["id"]}.json'
        ocr_blocks = load_json(of)['blocks'] if of.is_file() else []
        for b in blocks:
            b['src'], hit, b['hitLimit'], b['conf'] = ocr_text_for(b, ocr_blocks)
            nparts += len(b['parts'])
            part_hit += hit
        C.classify(blocks, W, H, reader)
        nblocks += len(blocks)
        for b in blocks:
            if b['skip']:
                skips[b['skip']] += 1
        per_page[p['id']] = [{k: b[k] for k in ('id', 'box', 'kind', 'dir', 'font', 'skip', 'src', 'neighbors', 'bubble', 'parts')}
                             for b in blocks]
        if p['id'] in draw:
            draw_blocks(rgb, blocks, out_dir / f'{p["id"]}.jpg')
        reff = root / 'ref' / f'{p["id"]}.json'
        if not reff.is_file():
            continue
        refs = load_json(reff)['blocks']
        trans = [r for r in refs if r['translate']]
        # 一個參考塊被拆成幾塊：主要歸屬它（和該翻參考塊的交集面積最大）、各蓋住它 ≥ 20% 的塊數
        for r in trans:
            n = 0
            for b in blocks:
                ib = B.inter(b['box'], r['box'])
                if ib <= 0 or ib < 0.2 * B.area(r['box']):
                    continue
                if all(B.inter(b['box'], o['box']) <= ib for o in trans):
                    n += 1
            key = str(n) if n < 3 else '3+'
            split_hist[key] = split_hist.get(key, 0) + 1
            if n:
                trans_with_block += 1
        neutral_total += sum(1 for r in refs if not r['translate'])
        seen_neutral = {}
        for b in blocks:
            r = primary_ref(b['box'], refs)
            if b['skip']:
                tag = 'noRef' if r is None else ('translate' if r['translate'] else 'neutral:' + r['kind'])
                sv = skip_vs_ref.setdefault(b['skip'], {})
                sv[tag] = sv.get(tag, 0) + 1
            if r is None:
                if b['skip']:
                    extra_blocks['skipped'] += 1
                else:
                    extra_blocks['kept'] += 1
                    extra_blocks['keptList'].append({'page': p['id'], 'id': b['id'], 'box': b['box'], 'kind': b['kind'], 'src': b['src']})
                continue
            if r['translate'] and r.get('dir') in ('v', 'h'):
                if b['dir'] == r['dir']:
                    dir_ok += 1
                else:
                    dir_bad.append({'page': p['id'], 'id': b['id'], 'ref': r['id'], 'got': b['dir'], 'want': r['dir'], 'box': b['box']})
            if r['translate'] and b['skip']:
                wrong.append({'page': p['id'], 'id': b['id'], 'ref': r['id'], 'refKind': r['kind'], 'skip': b['skip'],
                              'src': b['src'], 'ref_text': r.get('text'), 'kind': b['kind']})
            if not r['translate']:
                seen_neutral.setdefault(r['id'], []).append(b)
        for rid, bs in seen_neutral.items():
            neutral_seen += 1
            r = next(x for x in refs if x['id'] == rid)
            if any(not b['skip'] for b in bs):
                missed_neutral.append({'page': p['id'], 'ref': rid, 'refKind': r['kind'], 'ref_text': r.get('text'),
                                       'blocks': [{'id': b['id'], 'kind': b['kind'], 'src': b['src'], 'skip': b['skip'],
                                                   'font': b['font']} for b in bs]})
    summary = {'blocks': nblocks, 'parts': nparts, 'partsWithOcr': part_hit, 'skips': skips,
               'splitHist': split_hist, 'transWithBlock': trans_with_block,
               'wrongSkip': wrong, 'neutralTotal': neutral_total, 'neutralBoxed': neutral_seen,
               'neutralNotSkipped': missed_neutral, 'extraBlocks': extra_blocks, 'ocrRun': a.ocr_run,
               'dirOk': dir_ok, 'dirBad': dir_bad, 'skipVsRef': skip_vs_ref}
    write_json(out_dir / 'summary.json', summary, indent=1)
    write_json(out_dir / 'blocks.json', per_page)
    print(f'塊 {nblocks}（字框 {nparts}，對回讀字 {part_hit}）；skip {json.dumps(skips, ensure_ascii=False)}')
    print(f'一個該翻參考塊被拆成幾塊：{json.dumps(dict(sorted(split_hist.items())), ensure_ascii=False)}')
    print(f'誤擋（主要落在該翻參考塊、卻被 skip 的塊）{len(wrong)}：')
    for w in wrong:
        print(f'  {w["page"]} #{w["id"]}（{w["kind"]}）→ ref {w["ref"]} {w["refKind"]} skip={w["skip"]} 讀到「{w["src"]}」參考「{w["ref_text"]}」')
    print(f'中性參考塊 {neutral_total}、被塊框到 {neutral_seen}、框到卻沒被擋 {len(missed_neutral)}：')
    for m in missed_neutral:
        print(f'  {m["page"]} ref {m["ref"]} {m["refKind"]}「{m["ref_text"]}」← '
              + '；'.join(f'#{b["id"]} {b["kind"]} f{b["font"]} 「{b["src"]}」 skip={b["skip"]}' for b in m['blocks']))
    print(f'沒對到參考塊的塊：被擋 {extra_blocks["skipped"]}、沒擋 {extra_blocks["kept"]}')
    sym = sum(1 for w in wrong if w['skip'] == 'empty' and not C.letters(C.norm(w['ref_text'] or '')))
    print(f'各 skip 主要落在哪種參考塊：{json.dumps(skip_vs_ref, ensure_ascii=False)}')
    print(f'誤擋裡參考原文本來就只有符號的（計畫規定 empty 擋、原樣留著）：{sym}')
    kinds = {}
    for m in missed_neutral:
        kinds[m['refKind']] = kinds.get(m['refKind'], 0) + 1
    print(f'框到卻沒被擋的中性塊，依參考類別：{json.dumps(kinds, ensure_ascii=False)}')
    print(f'方向（主要落在該翻參考塊、參考有 dir 的塊）：對 {dir_ok}、錯 {len(dir_bad)}')
    for d in dir_bad:
        print(f'  {d["page"]} #{d["id"]} {d["box"]} 判 {d["got"]}、參考 {d["want"]}')


# ---------------------------------------------------------------- time

def cmd_time(a, root):
    from mangalocal import detect as D
    det = D.Detector(str(model_dir_of(a, root)), a.device)
    pages = pages_of(root, a.pages or TIME_DEFAULT)
    imgs = [(p['id'], load_rgb(root / p['file'])) for p in pages]
    det.detect(imgs[0][1])   # 暖機
    res = []
    for pid, rgb in imgs:
        ts = []
        for _ in range(a.repeat):
            t0 = time.perf_counter()
            r = det.detect(rgb)
            B.build_blocks(rgb, r)
            ts.append((time.perf_counter() - t0) * 1000)
        ms = statistics.median(ts)
        res.append(ms)
        print(f'{pid} {rgb.shape[1]}x{rgb.shape[0]}: {ms:.0f} ms（detect {r["ms"]}）')
    print(f'{a.device}：{len(res)} 頁，每頁 detect＋build_blocks 中位數 {statistics.median(res):.0f} ms、最大 {max(res):.0f} ms')


def main():
    ap = argparse.ArgumentParser(description='產品找字＋框規則的 56 頁檢查（開發用）')
    ap.add_argument('cmd', choices=['equiv', 'detect', 'blocks', 'found', 'time'])
    ap.add_argument('--set', required=True)
    ap.add_argument('--device', default='cuda', choices=['cuda', 'cpu'])
    ap.add_argument('--model-dir', default=None)
    ap.add_argument('--pages', default=None, help='逗號分隔的頁 id')
    ap.add_argument('--raw', default='p32-tiles2x2-cuda-v2', help='equiv：要比的試驗 raw')
    ap.add_argument('--runs', default='p32-free-best,p35-detect', help='found：兩個（或一個）run')
    ap.add_argument('--out', default=None, help='found：寫 out\\<名稱>\\found.json')
    ap.add_argument('--ref-dir', default=None, help='found：參考答案資料夾（預設 <樣本根>\\ref）')
    ap.add_argument('--ocr-run', default='p33-mangaocr-best')
    ap.add_argument('--reader', default=None, choices=['paddle', 'manga-ocr'], help='blocks：分類用哪個讀字器的信心門檻（預設看 --ocr-run 的名稱）')
    ap.add_argument('--blocks-out', default='p35-blocks', help='blocks：寫 out\\<名稱>\\')
    ap.add_argument('--draw', default=DRAW_DEFAULT)
    ap.add_argument('--repeat', type=int, default=3)
    ap.add_argument('--overwrite', action='store_true')
    a = ap.parse_args()
    root = Path(a.set)
    if not (root / 'pages.json').is_file():
        die(f'樣本根沒有 pages.json：{root}', 2)
    {'equiv': cmd_equiv, 'detect': cmd_detect, 'blocks': cmd_blocks, 'found': cmd_found, 'time': cmd_time}[a.cmd](a, root)


if __name__ == '__main__':
    main()
