# -*- coding: utf-8 -*-
"""render/mangalocal/ruby.py（讀字前塗掉標音）的測試驅動，給 test/manga-local-ruby.test.js 跑。

只依賴 numpy、cv2，圖用程式畫。協定同 manga_local_cases.py：stdin 每行一個案例名，每個案例印一行 JSON。
"""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'render'))

import cv2  # noqa: E402
import numpy as np  # noqa: E402

from mangalocal import ruby as R  # noqa: E402

S = 40      # 正文字的邊長
STEP = 46


def canvas(w, h, color=255):
    return np.full((h, w, 3), color, dtype=np.uint8)


def glyph(img, x, y, size, color=(0, 0, 0)):
    t = max(1, int(round(size / 16)))
    cv2.rectangle(img, (x, y), (x + size - 1, y + size - 1), color, t)
    cv2.line(img, (x, y + size // 2), (x + size // 2, y + size // 2), color, t)


def column(img, x, y, n, size, step, color=(0, 0, 0)):
    for k in range(n):
        glyph(img, x, y + k * step, size, color)


def page(extra=None, bg=255, color=(0, 0, 0)):
    """兩欄正文（右欄 x 90～130、左欄 x 20～60，各 5 字）；extra(img) 再往上加東西。回 (完整圖, 只有正文的圖)。"""
    img = canvas(160, 260, bg)
    column(img, 90, 10, 5, S, STEP, color)
    column(img, 20, 10, 5, S, STEP, color)
    plain = img.copy()
    if extra:
        extra(img)
    return img, plain


def run(img, plain, dir='v', font=S):
    """clean＝塗完和只有正文的圖一樣；same＝完全沒動。"""
    src = img.copy()
    out, info = R.mask_ruby(img, dir, font)
    return {'clean': bool((out == plain).all()), 'same': bool((out == img).all()), 'intact': bool((img == src).all()),
            'n': len(info['boxes']), 'reason': info['reason'], 'skipped': info['skipped'], 'shape': out.shape == img.shape}


def ruby_right(img, color=(0, 0, 0)):
    column(img, 134, 12, 3, 16, 18, color)


def v_edge():
    return run(*page(ruby_right))


def v_between():
    return run(*page(lambda im: column(im, 65, 12, 3, 16, 18)))


def v_dark():
    w = (255, 255, 255)
    return run(*page(lambda im: ruby_right(im, w), 0, w))


def h_above():
    img = canvas(260, 160)
    for k in range(5):
        glyph(img, 10 + k * STEP, 30, S)
        glyph(img, 10 + k * STEP, 100, S)
    plain = img.copy()
    for k in range(3):
        glyph(img, 12 + k * 18, 10, 16)
        glyph(img, 104 + k * 18, 80, 16)
    return run(img, plain, 'h')


def dots():
    """著重號：主欄右側每個字一個實心圓點。"""
    return run(*page(lambda im: [cv2.circle(im, (142, 30 + k * STEP), 5, (0, 0, 0), -1) for k in range(3)]))


def ellipsis():
    return run(*page(lambda im: [cv2.circle(im, (142, 20 + k * 12), 2, (0, 0, 0), -1) for k in range(6)]))


def dash():
    return run(*page(lambda im: cv2.rectangle(im, (138, 12), (150, 90), (0, 0, 0), 2)))


def small_tsu():
    """右邊另一欄只有促音：隔著正常行距，不是標音。"""
    img = canvas(200, 260)
    column(img, 90, 10, 5, S, STEP)
    column(img, 20, 10, 5, S, STEP)
    glyph(img, 150, 12, 22)
    return run(img, img.copy())


def narrow_kana():
    """單獨一欄「い」「り」：左右兩筆，右筆不是標音。"""
    img = canvas(60, 260)
    for k in range(5):
        cv2.line(img, (10, 12 + k * STEP), (14, 44 + k * STEP), (0, 0, 0), 3)
        cv2.line(img, (32, 14 + k * STEP), (38, 34 + k * STEP), (0, 0, 0), 3)
    return run(img, img.copy())


def small_text_higher():
    """手寫大字旁邊的小字正文：從比大字更高的地方開始。"""
    img = canvas(120, 260)
    column(img, 20, 24, 5, S, STEP)
    column(img, 64, 10, 10, 18, 21)
    return run(img, img.copy())


def line_in_main():
    """主欄裡混進一條長線（畫或手寫）：旁邊的小筆畫不碰。"""
    def f(im):
        cv2.line(im, (110, 60), (110, 250), (0, 0, 0), 2)
        ruby_right(im)
    img = canvas(160, 260)
    column(img, 90, 10, 1, S, STEP)
    column(img, 20, 10, 5, S, STEP)
    f(img)
    return run(img, img.copy())


def tone():
    img, _ = page(ruby_right)
    yy, xx = np.mgrid[0:img.shape[0], 0:img.shape[1]]
    img[(yy % 5 < 2) & (xx % 5 < 2) & (img[..., 0] == 255)] = 150
    return run(img, img.copy())


def color_bg():
    img, _ = page(ruby_right)
    img[(img == 255).all(axis=2)] = (250, 220, 150)
    return run(img, img.copy())


def font_wrong():
    img, _ = page(ruby_right)
    return run(img, img.copy(), font=80)


def blank():
    img = canvas(40, 40)
    return run(img, img.copy())


CASES = {f.__name__: f for f in (v_edge, v_between, v_dark, h_above, dots, ellipsis, dash, small_tsu, narrow_kana,
                                 small_text_higher, line_in_main, tone, color_bg, font_wrong, blank)}


def main():
    for line in sys.stdin:
        name = line.strip()
        if not name:
            continue
        try:
            res = {'names': sorted(CASES)} if name == '__list__' else CASES[name]()
            row = dict({'case': name, 'ok': True}, **res)
        except Exception as e:  # 案例失敗不影響其他案例
            row = {'case': name, 'ok': False, 'error': '%s: %s' % (type(e).__name__, e)}
        print(json.dumps(row, ensure_ascii=True), flush=True)


if __name__ == '__main__':
    main()
