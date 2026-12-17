"""黑盒比對：把漫畫版權重（lama_large_512px.ckpt）直接載進 Apache-2.0 的 LaMa TorchScript（big-lama.pt）的網路，
輸出和「漫畫版原模型定義＋同一份權重」差多少。用來回答「不用它的 GPL 程式，結果會不會變差」。

用法：python swap_check.py --root <樣本根> [--models <模型資料夾>] [--pages 6] [--device cpu|cuda]

- 兩邊吃同一個輸入（0–1 RGB、遮罩 1＝洞），都用 fp32，直接比模型的浮點輸出。
- 漫畫版原模型定義只在執行時從 repo 外的 clone 匯入（run_inpaint.load_mit_module），不複製進 repo。
- 洞是合成的（幾條直的長方形，像直排字），位置固定；只驗兩個網路算出來一不一樣，不看補得好不好。
"""
import argparse

import numpy as np

import common as C
import crops as K
import run_inpaint as R


def holes(h, w, seed):
    rng = np.random.RandomState(seed)
    m = np.zeros((h, w), bool)
    for _ in range(3):
        bw, bh = rng.randint(18, 40), rng.randint(80, 200)
        x, y = rng.randint(40, w - 40 - bw), rng.randint(40, h - 40 - bh)
        m[y:y + bh, x:x + bw] = True
    return m


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', required=True)
    ap.add_argument('--models')
    ap.add_argument('--pages', type=int, default=6)
    ap.add_argument('--device', default='cpu')
    a = ap.parse_args()
    models = a.models or C.default_models_dir(a.root)
    lj = R.LamaJit(a.device, models, 0)
    mp = R.MitPad(a.device, models, 0)
    torch = lj.torch
    sd = torch.load(mp.model_file, map_location='cpu', weights_only=True)['gen_state_dict']
    own = lj.model.state_dict()
    renamed = {'model.generator.' + k: v for k, v in sd.items()}
    assert set(renamed) == set(own), 'key 對不上'
    assert all(tuple(renamed[k].shape) == tuple(own[k].shape) for k in own), '形狀對不上'
    before = {k: v.clone() for k, v in own.items()}
    lj.model.load_state_dict(renamed)
    changed = sum(1 for k, v in lj.model.state_dict().items() if not torch.equal(v.cpu(), before[k].cpu()))
    print('載入：%d 個 key 全部對上，其中 %d 個的數值被換掉' % (len(own), changed))

    pages = list(C.load_pages(a.root).values())
    step = max(1, len(pages) // a.pages)
    rows = []
    for i, page in enumerate(pages[::step][:a.pages]):
        img = C.read_rgb(C.page_path(a.root, page))
        H, W = img.shape[:2]
        h, w = min(H, 640) // 8 * 8, min(W, 512) // 8 * 8
        y0, x0 = (H - h) // 2, (W - w) // 2
        x = np.ascontiguousarray(img[y0:y0 + h, x0:x0 + w])
        m = holes(h, w, i)
        xt = torch.from_numpy(x).to(a.device).permute(2, 0, 1)[None].float() / 255.0
        mt = torch.from_numpy(m.astype(np.float32)).to(a.device)[None, None]
        with torch.inference_mode(), torch.jit.optimized_execution(False):
            ya = lj.model(xt, mt).float().cpu()[0]
        with torch.no_grad():
            yb = mp.inp.model(xt * (1 - mt), mt).float().cpu()[0]
        d = (ya - yb).abs()
        hm = torch.from_numpy(m)[None].expand_as(d)
        u8 = lambda y: (y.clamp(0, 1) * 255.0).round()
        d8 = (u8(ya) - u8(yb)).abs()
        rows.append({'page': page.get('id') if isinstance(page, dict) else str(page), 'size': [w, h],
                     'hole_max': float(d[hm].max()), 'hole_mean': float(d[hm].mean()),
                     'outside_max': float(d[~hm].max()), 'outside_mean': float(d[~hm].mean()),
                     'hole_u8_max': float(d8[hm].max()), 'hole_u8_changed': float((d8[hm] > 0).float().mean())})
        print(rows[-1])
    print('洞內浮點差 最大 %.6f／平均 %.6f；洞外 最大 %.4f；洞內 8 位元差 最大 %d 階、不同的比例 %.4f' % (
        max(r['hole_max'] for r in rows), float(np.mean([r['hole_mean'] for r in rows])),
        max(r['outside_max'] for r in rows), max(r['hole_u8_max'] for r in rows),
        float(np.mean([r['hole_u8_changed'] for r in rows]))))


if __name__ == '__main__':
    main()
