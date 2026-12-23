# -*- coding: utf-8 -*-
"""參考原文修正檔 → 衍生樣本根（P3-3）。不改 <樣本根>/ref/。

    python -I -B reffix.py build --set <樣本根> --out p33-root [--fixes p33-reffix]
    python -I -B reffix.py build --set <樣本根> --out p33-root-orig --ref-dir ref-before-p33-fix --no-fixes
    python -I -B reffix.py build --set <樣本根> --out p33-root-sure --ref-dir ref-before-p33-fix --fixes p33-reffix/applied --only-sure

P3-3 的兩份修正（proof1、proof2）已於 2026-12-18 寫回 <樣本根>/ref/，修正檔搬到 p33-reffix/applied/，寫回前的 ref 在
ref-before-p33-fix/。所以現在 p33-root＝ref 原樣（沒有待套的修正檔）；後兩行是 summary.js 表 7 用的「寫回前」與「寫回前＋只套確定的」。

  --ref-dir  從 <樣本根>/<這個資料夾> 讀參考答案（預設 ref；只能是樣本根底下一層的資料夾名）
  --no-fixes 不讀任何修正檔（ref 原樣）
  --only-sure 只套 sure 不是 false 的（比修正的影響用）

建 <樣本根>/<out>/：
  pages.json        複製
  ref/              <樣本根>/<ref-dir>/ 套用修正後的副本
  pages runs out raw 目錄連結（Windows junction，mklink /J；其他系統用 symlink）指回 <樣本根> 的同名資料夾
  _reffix.json      這次套了哪些、跳過哪些（以及為什麼）
  .p33-derived-root 標記檔：重建時用來確認這個資料夾是這支工具建的

修正檔：<樣本根>/<fixes>/*.json，依檔名順序套用，後面的蓋前面的：
  { "version": 1, "by": "…", "blocks": [ { "page", "id", "was", "text", "changed", "dir", "where", "sure", "why" } ] }
  - was 要等於 ref/ 原本的 text，或等於前面的修正檔已經套上的 text；都不是 → 報錯列出、那一條整條不套。
  - changed:true 才換 text（text 可以是 null＝不計分）。
  - dir（v／h）有給且原本沒有 → 補上；原本有且不同 → 不改、記一筆注意。
  - where（boxed／free）有給、而原 note 開頭不是 boxed／free → note 前面加上「<where> 」。
  - 套過的塊另帶 reffix：{file, by, sure, why}（算分工具不看這個欄位）。
  - --only-sure：sure 是 false 的整條不套（記在 _reffix.json 的 excluded，不算跳過、不影響結束碼）。
    注意：後面的修正檔若有一條的 was 等於被排除那條的 text，它會因 was 對不上而列在「跳過」。

重建很安全：只刪自己建的連結本身（os.rmdir，不跟著連結進去）、ref/ 副本裡的 .json 檔、pages.json、_reffix.json；
看到不是自己建的東西（沒有標記檔、連結位置是一般資料夾、ref/ 裡有子資料夾或連結）就報錯停下，不刪。
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

LINKS = ('pages', 'runs', 'out', 'raw')
MARKER = '.p33-derived-root'
NAME_RE = re.compile(r'^p33-[A-Za-z0-9._-]+$')


class FixError(Exception):
    pass


def is_link(p):
    p = Path(p)
    try:
        if p.is_symlink():
            return True
        isj = getattr(os.path, 'isjunction', None)
        return bool(isj and isj(p))
    except OSError:
        return False


def make_link(link, target):
    """目錄連結：Windows 用 junction（不需要管理員）；其他系統用 symlink。"""
    if sys.platform == 'win32':
        r = subprocess.run(['cmd', '/c', 'mklink', '/J', str(link), str(target)], capture_output=True, text=True)
        if r.returncode != 0 or not is_link(link):
            raise FixError(f'建連結失敗：{link} → {target}：{r.stdout.strip()} {r.stderr.strip()}')
    else:
        os.symlink(str(target), str(link), target_is_directory=True)


def remove_link(link):
    """只刪連結本身（os.rmdir 對 junction 只移除連結；symlink 用 unlink）。"""
    link = Path(link)
    if link.is_symlink():
        link.unlink()
    else:
        os.rmdir(link)


def clear_derived(dest):
    """安全清掉上次建的衍生樣本根。dest 不存在就什麼都不做。"""
    dest = Path(dest)
    if not dest.exists() and not is_link(dest):
        return
    if is_link(dest):
        raise FixError(f'{dest} 本身是連結，不動它')
    if not (dest / MARKER).is_file():
        raise FixError(f'{dest} 已存在但沒有標記檔 {MARKER}（不是這支工具建的），不動它')
    for name in LINKS:
        p = dest / name
        if is_link(p):
            remove_link(p)
        elif p.exists():
            raise FixError(f'{p} 應該是連結，卻是一般檔案／資料夾，不動它')
    ref = dest / 'ref'
    if is_link(ref):
        raise FixError(f'{ref} 是連結（應該是副本），不動它')
    if ref.exists():
        for child in ref.iterdir():
            if is_link(child) or child.is_dir():
                raise FixError(f'{child} 是資料夾或連結（ref 副本只該有 .json），不動它')
        for child in ref.iterdir():
            child.unlink()
        os.rmdir(ref)
    for name in ('pages.json', '_reffix.json', MARKER):
        p = dest / name
        if p.is_file():
            p.unlink()
    left = list(dest.iterdir())
    if left:
        raise FixError(f'{dest} 還有不認得的東西，不刪：{", ".join(x.name for x in left)}')
    os.rmdir(dest)


def read_json(p):
    return json.loads(Path(p).read_text(encoding='utf-8-sig'))


def load_fixes(fix_dir):
    """回 [(檔名, doc)]，依檔名排序；沒有資料夾或沒有檔回 []。"""
    fix_dir = Path(fix_dir)
    if not fix_dir.is_dir():
        return []
    out = []
    for f in sorted(fix_dir.glob('*.json'), key=lambda p: p.name):
        doc = read_json(f)
        if not isinstance(doc, dict) or doc.get('version') != 1 or not isinstance(doc.get('blocks'), list):
            raise FixError(f'{f}：要是 {{"version": 1, "blocks": [...]}}')
        out.append((f.name, doc))
    return out


def apply_fixes(refs, fixes, only_sure=False):
    """refs：{page: ref doc}（會被就地修改）；fixes：load_fixes 的結果。
    only_sure：只套 sure 不是 false 的（sure:false 的整條不套，記在 excluded，不算跳過）。
    回 {applied:[…], skipped:[…], excluded:[…], notes:[…]}；skipped 每筆帶 reason。"""
    orig = {pid: {b['id']: b.get('text') for b in doc['blocks']} for pid, doc in refs.items()}
    res = {'applied': [], 'skipped': [], 'excluded': [], 'notes': []}
    for fname, doc in fixes:
        by = doc.get('by')
        for i, fx in enumerate(doc['blocks']):
            where = f'{fname}#{i}'
            pid, bid = fx.get('page'), fx.get('id')
            rec = {'file': fname, 'index': i, 'page': pid, 'id': bid}
            if only_sure and fx.get('sure') is False:
                res['excluded'].append(dict(rec, reason='sure:false（--only-sure）'))
                continue
            if pid not in refs:
                res['skipped'].append(dict(rec, reason=f'沒有這頁的參考答案：{pid}'))
                continue
            blk = next((b for b in refs[pid]['blocks'] if b.get('id') == bid), None)
            if blk is None:
                res['skipped'].append(dict(rec, reason=f'{pid} 沒有參考塊 id {bid!r}'))
                continue
            if 'was' not in fx:
                res['skipped'].append(dict(rec, reason='沒有 was 欄位'))
                continue
            was = fx['was']
            if was != orig[pid][bid] and was != blk.get('text'):
                res['skipped'].append(dict(rec, reason=f'was 和 ref 的 text 不同：was={was!r}，ref={orig[pid][bid]!r}'
                                           + (f'，已套用的={blk.get("text")!r}' if blk.get('text') != orig[pid][bid] else '')))
                continue
            changed = fx.get('changed') is True
            if changed:
                if 'text' not in fx or not (fx['text'] is None or isinstance(fx['text'], str)):
                    res['skipped'].append(dict(rec, reason='changed:true 但 text 不是字串或 null'))
                    continue
            d = fx.get('dir')
            if d is not None and d not in ('v', 'h'):
                res['skipped'].append(dict(rec, reason=f'dir 只能是 v／h（拿到 {d!r}）'))
                continue
            wh = fx.get('where')
            if wh is not None and wh not in ('boxed', 'free'):
                res['skipped'].append(dict(rec, reason=f'where 只能是 boxed／free（拿到 {wh!r}）'))
                continue
            what = []
            if changed and fx['text'] != blk.get('text'):
                what.append(f'text {blk.get("text")!r} → {fx["text"]!r}')
                blk['text'] = fx['text']
            if d is not None:
                if blk.get('dir') in (None, ''):
                    blk['dir'] = d
                    what.append(f'dir={d}')
                elif blk['dir'] != d:
                    res['notes'].append(f'{where}：{pid}#{bid} 原本 dir={blk["dir"]}，修正檔給 {d}，不改')
            if wh is not None:
                note = blk.get('note') or ''
                if not re.match(r'^(boxed|free)\b', note):
                    blk['note'] = f'{wh} {note}'.rstrip()
                    what.append(f'where={wh}')
            blk['reffix'] = {'file': fname, 'by': by, 'sure': fx.get('sure'), 'why': fx.get('why')}
            res['applied'].append(dict(rec, what=what))
    return res


REF_DIR_RE = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]*$')


def build(root, out_name, fixes_name='p33-reffix', only_sure=False, ref_dir='ref'):
    """fixes_name=None：不讀修正檔（ref 原樣）。ref_dir：參考答案資料夾（樣本根底下一層）。"""
    root = Path(root).resolve()
    if not NAME_RE.match(out_name):
        raise FixError(f'--out 要以 p33- 開頭、只用英數字與 . _ -（拿到 {out_name!r}）')
    if not REF_DIR_RE.match(ref_dir) or ref_dir == out_name:
        raise FixError(f'--ref-dir 要是樣本根底下一層的資料夾名、不能等於 --out（拿到 {ref_dir!r}）')
    if not (root / 'pages.json').is_file():
        raise FixError(f'找不到 {root / "pages.json"}')
    src_ref = root / ref_dir
    if not src_ref.is_dir() or is_link(src_ref):
        raise FixError(f'找不到參考答案資料夾 {src_ref}（或它是連結）')
    dest = root / out_name
    fixes = load_fixes(root / fixes_name) if fixes_name else []   # 先讀修正檔：格式錯就不動任何東西
    refs = {}
    for f in sorted(src_ref.glob('*.json')):
        refs[f.stem] = read_json(f)
    if not refs:
        raise FixError(f'{src_ref} 裡沒有 .json')
    res = apply_fixes(refs, fixes, only_sure=only_sure)
    clear_derived(dest)
    dest.mkdir()
    (dest / MARKER).write_text('built by yakuru/tools/manga-ocr-models/reffix.py\n', encoding='utf-8')
    shutil.copyfile(root / 'pages.json', dest / 'pages.json')
    (dest / 'ref').mkdir()
    for pid, doc in refs.items():
        (dest / 'ref' / f'{pid}.json').write_text(json.dumps(doc, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    for name in LINKS:
        target = root / name
        if not target.is_dir():
            target.mkdir()   # 例如沒有 raw/ 的樣本根：建空資料夾讓連結有目標
        make_link(dest / name, target)
    summary = {'root': str(root), 'refDir': str(src_ref), 'fixDir': str(root / fixes_name) if fixes_name else None,
               'fixFiles': [f for f, _ in fixes], 'onlySure': bool(only_sure), **res}
    (dest / '_reffix.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8')
    return dest, summary


def main(argv=None):
    ap = argparse.ArgumentParser(description='參考原文修正檔 → 衍生樣本根')
    sub = ap.add_subparsers(dest='cmd', required=True)
    b = sub.add_parser('build')
    b.add_argument('--set', required=True)
    b.add_argument('--out', default='p33-root')
    b.add_argument('--fixes', default='p33-reffix', help='修正檔資料夾（相對於樣本根，例：p33-reffix/applied）')
    b.add_argument('--no-fixes', action='store_true', help='不讀任何修正檔（ref 原樣）')
    b.add_argument('--ref-dir', default='ref', help='參考答案資料夾名稱（樣本根底下一層，預設 ref；例：ref-before-p33-fix）')
    b.add_argument('--only-sure', action='store_true',
                   help='只套 sure 不是 false 的修正（sure:false 的不套；比「參考原文修正的影響」用，例：--out p33-root-sure）')
    a = ap.parse_args(argv)
    try:
        fixes = None if a.no_fixes else a.fixes
        if fixes and (Path(fixes).is_absolute() or '..' in Path(fixes).parts):
            raise FixError(f'--fixes 要是樣本根底下的相對路徑（拿到 {fixes!r}）')
        dest, s = build(a.set, a.out, fixes, only_sure=a.only_sure, ref_dir=a.ref_dir)
    except FixError as e:
        print(f'錯誤：{e}', file=sys.stderr)
        return 1
    print(f'建好 {dest}（參考答案 {s["refDir"]}；修正檔 {len(s["fixFiles"])} 個：{", ".join(s["fixFiles"]) or "無"}）')
    print(f'套了 {len(s["applied"])} 條、跳過 {len(s["skipped"])} 條'
          + (f'、sure:false 不套 {len(s["excluded"])} 條（--only-sure）' if a.only_sure else ''))
    for x in s['skipped']:
        print(f'  ！！跳過 {x["file"]}#{x["index"]} {x["page"]}#{x["id"]}：{x["reason"]}')
    for n in s['notes']:
        print(f'  注意：{n}')
    return 1 if s['skipped'] else 0


if __name__ == '__main__':
    sys.exit(main())
