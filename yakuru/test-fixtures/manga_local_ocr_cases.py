# -*- coding: utf-8 -*-
"""manga_local_ocr_cases.py：render/mangalocal/ocr.py 的純邏輯案例（不用 torch、不用模型），給
test/manga-local-ocr.test.js 跑：python -I -B manga_local_ocr_cases.py <render 資料夾>
stdout 只印一行 JSON：{ok, torchImported, cases: {名稱: 結果}}；斷言在 Node 那邊做。
有 PIL／numpy 才跑影像前處理的案例（沒有就該案例回 {'skipped': 原因}）；
半形轉全形對照 jaconv.h2z(ascii=True, digit=True)、manga-ocr 前處理對照 transformers 的 ViTImageProcessorPil：
期望輸出存在 manga_local_ocr_ref.json（試驗 venv 產一次），不靠環境裡有沒有 jaconv／transformers，每次都比。
"""
import json
import math
import os
import sys
import tempfile

sys.path.insert(0, os.path.abspath(sys.argv[1]))
from mangalocal import ocr as O  # noqa: E402

AFTER_IMPORT = sorted(m for m in ('torch', 'transformers', 'numpy', 'PIL') if sys.modules.get(m) is not None)


def case_h2z():
    return {
        'ascii': O.h2z('abcXYZ019!?~ '),
        'kana': O.h2z('ｶﾞｷﾞﾊﾟﾎﾟｳﾞｱｲｳｰ'),
        'loneMarks': O.h2z('ﾞﾟ'),
        'punct': O.h2z('･｢｣｡､'),
        'keep': O.h2z('漢字ひらがなカタカナ！？　'),
        'mixed': O.h2z('ﾃｨﾛﾌｨﾅｰﾚ3A'),
    }


REF = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'manga_local_ocr_ref.json')


def _ref():
    with open(REF, encoding='utf-8') as f:
        return json.load(f)


def case_jaconv():
    """半形轉全形對照 jaconv 0.5.0 存好的輸出（manga_local_ocr_ref.json；不靠環境裡有沒有 jaconv）。"""
    ref = _ref()
    pairs = ref['pairs']
    ascii_ok = sorted({ord(s) for s, _ in pairs if len(s) == 1 and 0x20 <= ord(s) <= 0x7E})
    bad = [s for s, want in pairs if O.h2z(s) != want]
    return {'checked': len(pairs), 'mismatch': bad[:20], 'jaconv': ref['jaconv'],
            'asciiCovered': len(ascii_ok) == 0x7F - 0x20}


def vit_inputs():
    """ViT 前處理對照用的固定合成輸入（不用亂數）：黑白方塊、純紅、37×81 的算式漸層。"""
    import numpy as np
    from PIL import Image
    im = Image.new('RGB', (60, 30), (255, 255, 255))
    im.paste((0, 0, 0), (0, 0, 30, 30))
    red = Image.new('RGB', (10, 10), (255, 0, 0))
    y, x = np.mgrid[0:37, 0:81]
    g = np.stack([(x * 7 + y * 3) % 256, (x * x + y * 11) % 256, (x * y * 5 + 13) % 256], axis=2).astype(np.uint8)
    return [im, red, Image.fromarray(g)]


def case_mangaocr_post():
    return {
        'spaces': O.mangaocr_post('も う ぷ ろ ぼ ー ず ! !'),
        'dots3': O.mangaocr_post('こ ん な . . .'),
        'ellipsis': O.mangaocr_post('え …'),
        'nakaguro2': O.mangaocr_post('あ ・ ・ い'),
        'nakaguro1': O.mangaocr_post('ア ・ イ'),
        'ideoSpace': O.mangaocr_post('あ\u3000い\tう\nえ'),
        'digits': O.mangaocr_post('3 1 A ?'),
        'tilde': O.mangaocr_post('お よ く ~ ~'),
    }


def case_decode():
    vocab = list(O.MO_SPECIAL) + ['あ', 'い', '##う', '!', '<unused0>']
    skip = {vocab.index(t) for t in O.MO_SPECIAL}
    return {
        'basic': O.mangaocr_decode([2, 5, 6, 8, 3, 0, 0], vocab, skip),
        'subword': O.mangaocr_decode([5, 7], vocab, skip),
        'unused': O.mangaocr_decode([5, 9], vocab, skip),
        'outOfRange': O.mangaocr_decode([5, 999], vocab, skip),
        'onlySpecial': O.mangaocr_decode([2, 3, 0], vocab, skip),
        'unkSkipped': O.mangaocr_decode([1, 5], vocab, skip),
    }


def case_vocab():
    d = tempfile.mkdtemp()
    p = os.path.join(d, 'vocab.txt')
    with open(p, 'wb') as f:
        f.write('[PAD]\n[UNK]\nあ\r\n##い\n'.encode('utf-8'))
    v = O.load_vocab(p)
    os.remove(p)
    os.rmdir(d)
    return {'vocab': v}


def case_paddle_clean():
    def c(raw, hit=False):
        t, log = O.paddle_clean(raw, hit)
        return {'text': t, 'log': log}
    return {
        'special': c('<|begin_of_sentence|>こんにちは</s>\ufffd<pad>'),
        'latex': c('$\\text{第3話}$ \\(x\\)'),
        'rubyParen': c('漢字（かんじ）を読(よ)む'),
        'rubyHtml': c('<ruby>朝倉<rt>あさくら</rt></ruby>さん'),
        'katakanaParen': c('能力（スキル）'),
        'markdown': c('# 見出し\n- 項目\n**太字**と`コード`'),
        'spaces': c('なんで \n ぇえ ！？'),
        'repeatHit': c('あはははははははははは', True),
        'repeatNoHit': c('あはははははははははは', False),
        'repeatUnit3': c('どうしてどうしてどうしてどうしてどうしてどうして', True),
        'repeat5': c('xabababababab', True),
        'noDictRule': c('あさくらかれん朝倉可憐'),
    }


def case_paddle_raw():
    return {
        'tail': O.paddle_raw('テキスト</s><pad><pad>'),
        'unk': O.paddle_raw('あ<unk>い</s>'),
        'midPad': O.paddle_raw('あ<pad>い'),
    }


def case_cut_repeat():
    return {
        'six': list(O.cut_repeat('aaaaaa')),
        'five': list(O.cut_repeat('aaaaa')),
        'unit12': list(O.cut_repeat('一二三四五六七八九十壱弐' * 6)),
        'unit13': list(O.cut_repeat('一二三四五六七八九十壱弐参' * 6)),
    }


def case_geo_mean():
    return {
        'empty': O.geo_mean_prob([]),
        'half': O.geo_mean_prob([math.log(0.5), math.log(0.5)]),
        'mix': O.geo_mean_prob([math.log(0.9), math.log(0.1)]),
    }


def case_make_reader_errors():
    out = {}
    try:
        O.make_reader('rapid', '.', 'cpu')
        out['unknown'] = 'no error'
    except ValueError:
        out['unknown'] = 'ValueError'
    d = tempfile.mkdtemp()
    for name in ('manga-ocr', 'paddle'):
        try:
            O.make_reader(name, d, 'cpu')
            out[name] = 'no error'
        except FileNotFoundError as e:
            out[name] = 'FileNotFoundError'
            out[name + 'Msg'] = str(e)
    os.rmdir(d)
    out['torchAfter'] = sys.modules.get('torch') is not None
    return out


def case_paddle_prep():
    try:
        from PIL import Image
    except Exception:
        return {'skipped': 'no PIL'}
    small = O.paddle_prep(Image.new('RGB', (200, 50), (0, 0, 0)))
    big = O.paddle_prep(Image.new('RGB', (200, 300), (0, 0, 0)))
    gray = O.paddle_prep(Image.new('L', (120, 100), 0))
    return {'small': list(small.size), 'big': list(big.size), 'gray': [gray.mode] + list(gray.size),
            'corner': list(small.getpixel((0, 0))), 'inner': list(small.getpixel((10, 10))),
            'edge': list(big.getpixel((7, 150))), 'firstInk': list(big.getpixel((8, 150)))}


def case_paddle_oom():
    """讀字時爆顯存：送模型那一步換成「補齊後超過 fit 像素就爆」，回送過的批與結果。"""
    try:
        from PIL import Image
    except Exception:
        return {'skipped': 'no PIL'}

    class OutOfMemoryError(RuntimeError):
        pass

    def go(count, fit, size=(1000, 800), error=OutOfMemoryError('CUDA out of memory'), took=0, only=None, sizes=None):
        reader = object.__new__(O.PaddleVLReader)
        reader.min_pixels, reader.max_pixels = 112896, 1003520
        sent, freed, now = [], [], [0.0]
        reader._release = lambda: freed.append(sys.exc_info()[0] is None)
        old, O._now = O._now, lambda: now[0]

        def gen(imgs):
            sent.append(len(imgs))
            now[0] += took
            if len(imgs) * max(im.width * im.height for im in imgs) > fit and (only is None or len(sent) <= only):
                raise error
            return [im.info['n'] for im in imgs]
        reader._generate = gen
        prep, O.paddle_prep = O.paddle_prep, lambda c: c
        try:
            crops = [Image.new('RGB', s) for s in sizes or [size] * count]
            for i, c in enumerate(crops):
                c.info['n'] = i
            try:
                got = reader.read_batch(crops)
            except Exception as e:
                got = type(e).__name__
        finally:
            O.paddle_prep, O._now = prep, old
        return {'sent': sent, 'got': got if isinstance(got, str) else got == list(range(count)), 'freed': freed}
    return {'none': go(40, 1e9), 'once': go(40, 6e6), 'twice': go(40, 3.3e6), 'never': go(40, 1e5), 'single': go(1, 1e5),
            'late': go(40, 6e6, took=40), 'early': go(40, 6e6, took=2), 'other': go(40, 6e6, error=ValueError('bad')),
            'text': go(40, 6e6, error=RuntimeError('CUDA error: out of memory')), 'few': go(3, 1e5, size=(300, 200), only=1),
            'mixed': go(10, 4.5e6, sizes=[(1000, 800)] + [(400, 400)] * 9)}


def case_mangaocr_pixels():
    try:
        import numpy as np
        from PIL import Image
    except Exception:
        return {'skipped': 'no numpy/PIL'}
    im = Image.new('RGB', (60, 30), (255, 255, 255))
    im.paste((0, 0, 0), (0, 0, 30, 30))
    red = Image.new('RGB', (10, 10), (255, 0, 0))
    a = O.mangaocr_pixels([im, red])
    out = {'shape': list(a.shape), 'dtype': str(a.dtype), 'left': float(a[0, 0, 112, 5]), 'right': float(a[0, 2, 112, 218]),
           'redGrayEqual': bool(np.all(a[1, 0] == a[1, 1]) and np.all(a[1, 1] == a[1, 2])),
           'redValue': float(a[1, 0, 0, 0])}
    # 和 transformers 的 ViTImageProcessorPil 比：期望輸出的雜湊存在 manga_local_ocr_ref.json（有 transformers 的試驗 venv
    #   產一次），產品 venv 沒有 transformers 也照樣比
    import hashlib
    got = np.ascontiguousarray(O.mangaocr_pixels(vit_inputs()).astype(np.float32))
    vit = _ref()['vit']
    out['vitShape'] = list(got.shape)
    out['vitWant'] = vit['shape']
    out['vsTransformers'] = hashlib.sha256(got.tobytes()).hexdigest() == vit['sha256']
    return out


CASES = {
    'h2z': case_h2z, 'jaconv': case_jaconv, 'mangaocrPost': case_mangaocr_post, 'decode': case_decode,
    'vocab': case_vocab, 'paddleClean': case_paddle_clean, 'paddleRaw': case_paddle_raw, 'cutRepeat': case_cut_repeat,
    'geoMean': case_geo_mean, 'makeReaderErrors': case_make_reader_errors, 'paddlePrep': case_paddle_prep,
    'paddleOom': case_paddle_oom,
    'mangaocrPixels': case_mangaocr_pixels,
}


def main():
    res = {}
    torch_imported = None
    for name, fn in CASES.items():
        if name == 'mangaocrPixels':
            # 最後一個案例可能為了對照而匯入 transformers（它會帶進 torch）；在那之前記一次
            torch_imported = sys.modules.get('torch') is not None
        try:
            res[name] = fn()
        except Exception as e:
            res[name] = {'error': type(e).__name__ + ': ' + str(e)}
    print(json.dumps({'ok': True, 'afterImport': AFTER_IMPORT, 'torchImported': torch_imported,
                      'cases': res}, ensure_ascii=True))


if __name__ == '__main__':
    main()
