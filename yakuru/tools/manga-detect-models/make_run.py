# -*- coding: utf-8 -*-
"""把「原始偵測檔」（raw/<名稱>/<id>.json）轉成 manga-compare 的結果檔（runs/<run>/<id>.json）。

純轉檔、不跑模型；各找字模型共用。只用 Python 標準庫。
raw 的 cls 是任意字串；有 dir（"v"|"h"）就原樣帶進 blocks 的 dir。
沒有 raw 檔的頁不寫（讓算分工具報缺頁）；若 runs/<run>/ 裡有那頁的舊結果檔就刪掉（只動這次要處理的頁）。
--classes 有任何類別在所有 raw 裡一次都沒出現（多半拼錯）：不寫任何檔、結束碼 1。
"""
import argparse
import json
import re
import sys
from pathlib import Path


def die(msg, code=1):
    print(f'錯誤：{msg}', file=sys.stderr)
    sys.exit(code)


def iou(a, b):
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    ua = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / ua if ua > 0 else 0.0


def nms(dets, thr):
    """不分類別的貪婪 NMS：分數高的先留，和已留的任一框 IoU > thr 的丟掉。"""
    kept = []
    for d in sorted(dets, key=lambda d: -d['score']):
        if all(iou(d['box'], k['box']) <= thr for k in kept):
            kept.append(d)
    return kept


def int_box(box, w, h):
    """四捨五入成整數、夾在圖內，保證 x1>x0、y1>y0（退化時往能擴的方向補 1 px）。"""
    x0, y0, x1, y1 = (int(round(v)) for v in box)
    x0 = min(max(x0, 0), w); x1 = min(max(x1, 0), w)
    y0 = min(max(y0, 0), h); y1 = min(max(y1, 0), h)
    if x1 <= x0:
        if x0 < w: x1 = x0 + 1
        else: x0, x1 = w - 1, w
    if y1 <= y0:
        if y0 < h: y1 = y0 + 1
        else: y0, y1 = h - 1, h
    return [x0, y0, x1, y1]


def parse_class_thr(spec, classes):
    """'text_free=0.2,text_bubble=0.4' → {cls: thr}。類別要在 --classes 裡、門檻 0–1、不重複；錯就結束碼 2。"""
    out = {}
    if not spec:
        return out
    for part in spec.split(','):
        part = part.strip()
        if not part:
            continue
        if part.count('=') != 1:
            die(f'--class-thr 的「{part}」要寫成 類別=門檻', 2)
        c, t = (s.strip() for s in part.split('='))
        if c not in classes:
            die(f'--class-thr 的類別 {c} 不在 --classes 裡', 2)
        if c in out:
            die(f'--class-thr 的類別 {c} 重複', 2)
        try:
            v = float(t)
        except ValueError:
            die(f'--class-thr 的門檻「{t}」不是數字', 2)
        if not 0 <= v <= 1:
            die(f'--class-thr 的門檻 {v} 要在 0–1', 2)
        out[c] = v
    return out


def load_json(p):
    return json.loads(Path(p).read_text(encoding='utf-8'))


def main():
    ap = argparse.ArgumentParser(description='raw 偵測檔 → manga-compare 結果檔')
    ap.add_argument('--set', required=True)
    ap.add_argument('--raw', required=True)
    ap.add_argument('--run', required=True)
    ap.add_argument('--classes', required=True, help='逗號分隔，例 text_bubble,text_free')
    ap.add_argument('--thr', type=float, required=True, help='score 門檻（≥ 才留）')
    ap.add_argument('--class-thr', default=None,
                    help='個別類別改用別的門檻，例 text_free=0.2[,text_bubble=0.4]；沒列的類別用 --thr')
    ap.add_argument('--only', default=None)
    ap.add_argument('--nms-iou', type=float, default=0.0, help='> 0 時做不分類別的 NMS；0＝不做')
    ap.add_argument('--ms-from', default=None, help='每頁 ms 改從另一個 raw 取（例如專門量速度的那次）')
    a = ap.parse_args()

    for name, v in (('--raw', a.raw), ('--run', a.run)) + ((('--ms-from', a.ms_from),) if a.ms_from else ()):
        if not re.fullmatch(r'[A-Za-z0-9._-]+', v):
            die(f'{name} 只能用英數字與 . _ -', 2)
    classes = [c.strip() for c in a.classes.split(',') if c.strip()]
    if not classes:
        die('--classes 不能是空的', 2)
    class_thr = parse_class_thr(a.class_thr, classes)
    root = Path(a.set)
    raw_dir = root / 'raw' / a.raw
    if not raw_dir.is_dir():
        die(f'raw 資料夾不存在：{raw_dir}')
    ms_dir = root / 'raw' / a.ms_from if a.ms_from else None
    if ms_dir and not ms_dir.is_dir():
        die(f'--ms-from 的 raw 資料夾不存在：{ms_dir}')

    info = {}
    if (raw_dir / '_info.json').is_file():
        info = load_json(raw_dir / '_info.json')
    else:
        print(f'注意：{raw_dir} 沒有 _info.json，run.json 只寫門檻與類別')
    ms_info = load_json(ms_dir / '_info.json') if ms_dir and (ms_dir / '_info.json').is_file() else None

    pj = load_json(root / 'pages.json')
    pages = [p for p in pj['pages'] if a.only is None or p.get('set') == a.only]
    run_dir = root / 'runs' / a.run

    # 先讀完所有 raw、檢查類別，沒問題才開始寫檔（--classes 拼錯時不留任何檔）
    model = info.get('model') or a.raw
    wrote, no_raw, no_ms, seen_cls = 0, [], [], {}
    raws = {}
    for p in pages:
        f = raw_dir / f'{p["id"]}.json'
        if not f.is_file():
            no_raw.append(p['id'])
            continue
        r = load_json(f)
        raws[p['id']] = r
        for d in r['dets']:
            seen_cls[d['cls']] = seen_cls.get(d['cls'], 0) + 1
    unknown = [c for c in classes if c not in seen_cls]
    if unknown:
        print(f'錯誤：--classes 裡的 {unknown} 在這次讀到的 raw 裡一個都沒有（拼錯？）；raw 裡實際有的類別：'
              f'{sorted(seen_cls) if seen_cls else "（沒有任何框）"}。沒有寫任何檔。', file=sys.stderr)
        sys.exit(1)
    run_dir.mkdir(parents=True, exist_ok=True)
    for pid in no_raw:   # 這次要處理、但沒有 raw 的頁：舊結果檔會和 run.json 的門檻不符，刪掉
        old = run_dir / f'{pid}.json'
        if old.is_file():
            old.unlink()
            print(f'刪掉舊結果檔：{pid}（沒有 raw）')

    for p in pages:
        r = raws.get(p['id'])
        if r is None:
            continue
        w, h = int(r['w']), int(r['h'])
        dets = [d for d in r['dets'] if d['cls'] in classes and float(d['score']) >= class_thr.get(d['cls'], a.thr)]
        if a.nms_iou > 0:
            dets = nms(dets, a.nms_iou)
        dets.sort(key=lambda d: -float(d['score']))
        blocks = []
        for i, d in enumerate(dets, 1):
            b = {'id': i, 'box': int_box(d['box'], w, h), 'kind': d['cls'], 'score': round(float(d['score']), 4)}
            if d.get('dir') in ('v', 'h'):
                b['dir'] = d['dir']
            blocks.append(b)
        ms = r.get('ms')
        if ms_dir:
            mf = ms_dir / f'{p["id"]}.json'
            if mf.is_file():
                ms = load_json(mf).get('ms')
            else:
                ms = None
                no_ms.append(p['id'])
        out = {'page': p['id'], 'run': a.run, 'step': 'detect', 'model': model, 'ms': ms, 'blocks': blocks}
        (run_dir / f'{p["id"]}.json').write_text(json.dumps(out, ensure_ascii=False), encoding='utf-8')
        wrote += 1

    src = ms_info or info
    note = f'raw={a.raw}；類別 {",".join(classes)}；score ≥ {a.thr}'
    if class_thr:
        note += '（' + '、'.join(f'{c} ≥ {t}' for c, t in class_thr.items()) + '）'
    note += f'；不分類別 NMS IoU>{a.nms_iou}' if a.nms_iou > 0 else '；不做 NMS'
    if ms_dir:
        note += f'；ms 取自 raw={a.ms_from}'
    run_info = {'model': model, 'msNote': src.get('msNote') or '未說明', 'note': note}
    if src.get('device') in ('cpu', 'cuda'):
        run_info['device'] = src['device']
    if isinstance(src.get('loadMs'), (int, float)) and src['loadMs'] >= 0:
        run_info['loadMs'] = src['loadMs']
    (run_dir / 'run.json').write_text(json.dumps(run_info, ensure_ascii=False, indent=2), encoding='utf-8')

    print(f'寫 {wrote} 頁到 {run_dir}（raw 各類別框數，未篩：{seen_cls}）')
    if no_raw:
        print(f'注意：沒有 raw 檔、沒寫的頁：{", ".join(no_raw)}')
    if no_ms:
        print(f'注意：--ms-from 沒有這些頁，ms 寫 null：{", ".join(no_ms)}')


if __name__ == '__main__':
    main()
