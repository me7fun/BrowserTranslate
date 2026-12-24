# -*- coding: utf-8 -*-
"""漫畫本機翻譯：擬聲不翻、台詞不誤擋的案例（test/manga-local-sfx.test.js 用；協定同 manga_local_cases.py，只用標準庫）。"""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'render'))

from mangalocal import classify as C  # noqa: E402


def blk(kind, src, font=20, **kw):
    """kind：'bubble'＝有對到對話框、'nobox'＝標成框內字但沒對到對話框、'free'＝框外。"""
    b = {'id': 1, 'box': [400, 400, 440, 480], 'kind': 'free' if kind == 'free' else 'bubble',
         'bubble': [380, 380, 460, 500] if kind == 'bubble' else None, 'font': font, 'src': src,
         'score': 0.9, 'conf': 0.9, 'hitLimit': False}
    b.update(kw)
    return b


def run(target, others=()):
    blocks = [blk('bubble', 'こんにちは', id=10 + k) for k in range(4)] + list(others) + [target]
    C.classify(blocks, 1000, 1500, 'paddle')
    return target['skip']


def words(kind, srcs, **kw):
    return {s: run(blk(kind, s, **kw)) for s in srcs}


def nobox_sfx():
    # 字級比照實例：バキッ 30／14、カッ 17／16、ボテス 13／27、はっ 41／26
    pos = {'バキッ': 43, 'カッ': 21, 'ボテス': 10, 'はっ': 32}
    return {'pos': {s: run(blk('nobox', s, font=f)) for s, f in pos.items()},
            'neg': {'デカい': run(blk('nobox', 'デカい', font=17)), 'なにそれ': run(blk('nobox', 'なにそれ')),
                    'だから': run(blk('nobox', 'だから', font=40))}}


def nobox_only_sfx():
    # 沒對到對話框也可能只是找字漏了框：頁碼、小註、「沒有字」不套
    return {'neg': {'digits': run(blk('nobox', '12', box=[940, 1440, 960, 1460], font=14)),
                    'margin': run(blk('nobox', '小さい声で', box=[10, 300, 30, 500], font=10)),
                    'faint': run(blk('nobox', '焼き', score=0.3, conf=0.3))}}


def talk_font():
    # 沒對到對話框的大字不算進對話字級：算進去中位數變 60，「うわあっ」就不夠大
    big = [blk('nobox', '見つけた', font=60, id=20 + k) for k in range(6)]
    # 整頁都沒對到對話框時用全部的字
    b = blk('nobox', 'うわあっ', font=60)
    C.classify([b, blk('nobox', '見つけた', font=60)], 1000, 1500, 'paddle')
    return {'mixed': run(blk('free', 'うわあっ', font=40), big), 'none': b['skip']}


def bubble_words():
    return {'pos': words('bubble', ['ハーッ', 'ハーーッ', 'ヒュッ', 'ﾋｭｯ', 'ニヤリ…', 'ニャリ・', 'バキッ！！']),
            'neg': words('bubble', ['ダメッ', 'バカッ', 'えっ', 'あっ', 'はっ', 'ハッ', 'ハハハ', 'ドドド', 'スタスタ', 'はーっ', 'ハー',
                                    'バキッと', 'ニヤリと笑う', 'ハーゾ', 'ハーん', 'ギクッ', 'ガチャ'])}


def free_words():
    # 和對話一樣大，字級與促音規則都擋不到
    return {'pos': words('free', ['チリン', 'はわわ', 'ぐるん', 'ニヤリ']),
            'neg': words('free', ['はわわかった', 'パパ', 'モク', 'バコ', 'あぁ・・・', 'んん…', 'な…'])}


def free_talk():
    return {'neg': words('free', ['だから', 'だから！', 'でも…', 'なんで！？', 'なんでー', 'やだ', 'うそっ', 'そうでしょうか', 'ダメ'], font=60),
            'small': words('free', ['ダメ', 'バカ'], font=14),
            # 讀錯的、本身是聲音的照擋；讀不準的（ⓓ）優先
            'pos': words('free', ['タマゴスッ', 'わーいっ', 'そろん', 'とうしようか'], font=60),
            'unsure': run(blk('free', 'はい', font=60, conf=0.4))}


CASES = {f.__name__: f for f in (nobox_sfx, nobox_only_sfx, talk_font, bubble_words, free_words, free_talk)}


def main():
    for line in sys.stdin:
        name = line.strip()
        if not name:
            continue
        try:
            res = {'names': sorted(CASES)} if name == '__list__' else CASES[name]()
            out = dict({'case': name, 'ok': True}, **res)
        except Exception as e:  # 案例失敗不影響其他案例
            out = {'case': name, 'ok': False, 'error': type(e).__name__}
        sys.stdout.buffer.write((json.dumps(out, ensure_ascii=False) + '\n').encode('utf-8'))
        sys.stdout.buffer.flush()


if __name__ == '__main__':
    main()
