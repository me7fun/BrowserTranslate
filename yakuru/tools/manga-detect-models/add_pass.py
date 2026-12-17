# -*- coding: utf-8 -*-
"""第二輪補漏：在一個找字 run 上，加進另一份原始偵測檔裡「沒和原本的框重疊」的框，寫成新的 run。

開發用：不進產品路徑。只用 Python 標準庫。

  base run（runs/<--base>/）的框全部保留（id 不變）。
  候選＝raw/<--raw>/<id>.json 裡 cls 在 --classes、score ≥ 門檻（--thr、--class-thr）、
        有 --src 時只取 src 相同的 dets。
  丟掉：候選和 base 框交集面積的總和 ≥ 候選面積 × --max-overlap（原本就框到了）；
        候選之間做不分類別的貪婪 NMS（IoU > --nms-iou 丟），
        再丟掉面積 ≥ --contain 落在已留候選裡的（大小框套在一起只留分數高的）；
        --min-side 以下的細小框（寬或高 < px）。
  加進來的塊：id 接在 base 後面、kind＝原 cls、score、note:"add:<raw>"。
  每頁 ms＝base 的 ms＋raw 那頁的 --ms-key 欄位（預設 ms；切塊 raw 用 msTiles）；任一邊沒有就寫 null。
"""
import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from make_run import die, int_box, iou, load_json, nms, parse_class_thr  # noqa: E402


def inter(a, b):
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    return ix * iy


def area(a):
    return max(0.0, a[2] - a[0]) * max(0.0, a[3] - a[1])


def select(cands, base_boxes, max_overlap, nms_iou, contain, min_side):
    out = []
    for d in cands:
        b = d['box']
        ar = area(b)
        if ar <= 0 or min(b[2] - b[0], b[3] - b[1]) < min_side:
            continue
        if sum(inter(b, x) for x in base_boxes) >= max_overlap * ar:
            continue
        out.append(d)
    if nms_iou > 0:
        out = nms(out, nms_iou)
    kept = []
    for d in sorted(out, key=lambda d: -float(d['score'])):
        if contain < 1 and any(inter(d['box'], k['box']) >= contain * area(d['box']) for k in kept):
            continue
        kept.append(d)
    return kept


def main():
    ap = argparse.ArgumentParser(description='第二輪補漏：base run ＋ 另一份 raw 裡沒和 base 重疊的框')
    ap.add_argument('--set', required=True)
    ap.add_argument('--base', required=True, help='base run 名稱（runs/<名稱>/）')
    ap.add_argument('--raw', required=True, help='補漏用的 raw 名稱（raw/<名稱>/）')
    ap.add_argument('--run', required=True, help='輸出的 run 名稱')
    ap.add_argument('--classes', required=True)
    ap.add_argument('--thr', type=float, required=True)
    ap.add_argument('--class-thr', default=None)
    ap.add_argument('--src', default=None, help='只取 dets 裡 src 等於這個值的（例 tile）')
    ap.add_argument('--max-overlap', type=float, default=0.3, help='和 base 框交集佔候選面積 ≥ 這個值就丟')
    ap.add_argument('--nms-iou', type=float, default=0.5)
    ap.add_argument('--contain', type=float, default=0.7, help='候選面積 ≥ 這個比例落在已留候選裡就丟；1＝不做')
    ap.add_argument('--min-side', type=float, default=0, help='寬或高小於這個 px 的候選丟掉')
    ap.add_argument('--ms-key', default='ms', help='raw 每頁要加進 ms 的欄位（例 msTiles）')
    ap.add_argument('--only', default=None)
    ap.add_argument('--overwrite', action='store_true', help='--run 已有檔案時要加這個才寫')
    a = ap.parse_args()

    for name, v in (('--base', a.base), ('--raw', a.raw), ('--run', a.run)):
        if not re.fullmatch(r'[A-Za-z0-9._-]+', v):
            die(f'{name} 只能用英數字與 . _ -', 2)
    if a.run == a.base:
        die('--run 不能和 --base 一樣', 2)
    classes = [c.strip() for c in a.classes.split(',') if c.strip()]
    if not classes:
        die('--classes 不能是空的', 2)
    class_thr = parse_class_thr(a.class_thr, classes)
    root = Path(a.set)
    base_dir, raw_dir, run_dir = root / 'runs' / a.base, root / 'raw' / a.raw, root / 'runs' / a.run
    if not base_dir.is_dir():
        die(f'base run 不存在：{base_dir}')
    if not raw_dir.is_dir():
        die(f'raw 資料夾不存在：{raw_dir}')
    if run_dir.is_dir() and any(run_dir.glob('*.json')) and not a.overwrite:
        die(f'{run_dir} 已有檔案；要覆寫請加 --overwrite', 2)

    pages = [p for p in load_json(root / 'pages.json')['pages'] if a.only is None or p.get('set') == a.only]
    seen = {}
    work = []
    for p in pages:
        bf, rf = base_dir / f'{p["id"]}.json', raw_dir / f'{p["id"]}.json'
        if not bf.is_file():
            continue
        r = load_json(rf) if rf.is_file() else None
        for d in (r or {}).get('dets', []):
            seen[d['cls']] = seen.get(d['cls'], 0) + 1
        work.append((p['id'], load_json(bf), r))
    unknown = [c for c in classes if c not in seen]
    if unknown:
        die(f'--classes 裡的 {unknown} 在 raw 裡一個都沒有；raw 有：{sorted(seen)}')
    run_dir.mkdir(parents=True, exist_ok=True)

    added_total, no_raw = 0, []
    for pid, base, r in work:
        blocks = [dict(b) for b in base['blocks']]
        ms = base.get('ms')
        if r is None:
            no_raw.append(pid)
            ms = None
        else:
            w, h = int(r['w']), int(r['h'])
            cands = [d for d in r['dets'] if d['cls'] in classes and float(d['score']) >= class_thr.get(d['cls'], a.thr)
                     and (a.src is None or d.get('src') == a.src)]
            kept = select(cands, [b['box'] for b in blocks], a.max_overlap, a.nms_iou, a.contain, a.min_side)
            nid = max([b['id'] for b in blocks] + [0])
            for d in sorted(kept, key=lambda d: -float(d['score'])):
                nid += 1
                nb = {'id': nid, 'box': int_box(d['box'], w, h), 'kind': d['cls'], 'score': round(float(d['score']), 4),
                      'note': f'add:{a.raw}'}
                if d.get('dir') in ('v', 'h'):
                    nb['dir'] = d['dir']
                blocks.append(nb)
            added_total += len(kept)
            extra_ms = r.get(a.ms_key)
            ms = round(ms + extra_ms, 1) if isinstance(ms, (int, float)) and isinstance(extra_ms, (int, float)) else None
        out = {'page': pid, 'run': a.run, 'step': 'detect', 'model': base.get('model'), 'ms': ms, 'blocks': blocks}
        (run_dir / f'{pid}.json').write_text(json.dumps(out, ensure_ascii=False), encoding='utf-8')

    binfo = load_json(base_dir / 'run.json') if (base_dir / 'run.json').is_file() else {}
    rinfo = load_json(raw_dir / '_info.json') if (raw_dir / '_info.json').is_file() else {}
    note = (f'base={a.base}＋raw={a.raw} 補漏：類別 {",".join(classes)} score ≥ {a.thr}'
            + (('（' + '、'.join(f'{c} ≥ {t}' for c, t in class_thr.items()) + '）') if class_thr else '')
            + (f'、src={a.src}' if a.src else '')
            + f'；和 base 交集 ≥ {a.max_overlap} 丟、NMS {a.nms_iou}、套疊 {a.contain}、最小邊 {a.min_side} px')
    info = {'model': f'{binfo.get("model", a.base)} ＋ {rinfo.get("model", a.raw)}',
            'msNote': f'base 的 ms＋補漏 raw 的 {a.ms_key}。base：{binfo.get("msNote", "未說明")}；補漏：{rinfo.get("msNote", "未說明")}',
            'note': note}
    if binfo.get('device') in ('cpu', 'cuda'):
        info['device'] = binfo['device']
    (run_dir / 'run.json').write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'寫 {len(work)} 頁到 {run_dir}；加了 {added_total} 個框')
    if no_raw:
        print(f'注意：沒有補漏 raw、只抄 base 的頁（ms 寫 null）：{", ".join(no_raw)}')


if __name__ == '__main__':
    main()
