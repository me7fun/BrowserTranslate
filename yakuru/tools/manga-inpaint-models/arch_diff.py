"""比對兩個擦字模型的權重結構（只讀權重檔，不匯入任何模型定義程式）。

用法：python arch_diff.py <big-lama.pt> <lama_large_512px.ckpt> [--out 結果.json]

- big-lama.pt 是 TorchScript（Apache-2.0 的 LaMa），用 torch.jit.load 取 state_dict。
- lama_large_512px.ckpt 用 torch.load(weights_only=True) 取 gen_state_dict。
- 列出：兩邊 key 數與參數量、去掉前綴後 key 名與形狀完全相同的個數、只有形狀不同的、
  只在一邊有的（依「把數字索引換成 N」的樣式歸類），以及同名同形狀的張量數值相同的個數。
"""
import argparse
import collections
import json
import re

import torch


def load_shapes(path):
    """回傳 (state_dict, 載入方式)。"""
    try:
        sd = torch.jit.load(path, map_location="cpu").state_dict()
        return dict(sd), "torchscript"
    except Exception:
        obj = torch.load(path, map_location="cpu", weights_only=True)
        if isinstance(obj, dict) and "gen_state_dict" in obj:
            return dict(obj["gen_state_dict"]), "ckpt:gen_state_dict"
        if isinstance(obj, dict) and "state_dict" in obj:
            return dict(obj["state_dict"]), "ckpt:state_dict"
        return dict(obj), "ckpt"


def common_prefix(keys):
    parts = [k.split(".") for k in keys]
    out = []
    for col in zip(*parts):
        if len(set(col)) != 1:
            break
        out.append(col[0])
    return ".".join(out) + "." if out else ""


def pattern(key):
    return re.sub(r"(?:(?<=\.)|^)\d+(?=\.|$)", "N", key)


def n_params(sd):
    return sum(v.numel() for v in sd.values())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("lama")
    ap.add_argument("manga")
    ap.add_argument("--out")
    a = ap.parse_args()

    sa, how_a = load_shapes(a.lama)
    sb, how_b = load_shapes(a.manga)
    pa, pb = common_prefix(sa), common_prefix(sb)
    ka = {k[len(pa):]: v for k, v in sa.items()}
    kb = {k[len(pb):]: v for k, v in sb.items()}

    both = [k for k in ka if k in kb]
    same_shape = [k for k in both if tuple(ka[k].shape) == tuple(kb[k].shape)]
    diff_shape = [(k, tuple(ka[k].shape), tuple(kb[k].shape)) for k in both if k not in set(same_shape)]
    only_a = [k for k in ka if k not in kb]
    only_b = [k for k in kb if k not in ka]
    same_value = sum(1 for k in same_shape if torch.equal(ka[k], kb[k]))

    def by_pattern(keys, sd):
        g = collections.OrderedDict()
        for k in keys:
            g.setdefault(pattern(k), []).append(tuple(sd[k].shape))
        return {p: {"count": len(s), "shapes": sorted({str(x) for x in s})} for p, s in g.items()}

    idx = lambda sd: sorted({int(m.group(1)) for k in sd for m in [re.match(r"(\d+)\.", k)] if m})
    res = {
        "lama": {"file": a.lama, "load": how_a, "prefix": pa, "keys": len(sa), "params": n_params(sa),
                 "top_level_indices": idx(ka), "patterns": len({pattern(k) for k in ka})},
        "manga": {"file": a.manga, "load": how_b, "prefix": pb, "keys": len(sb), "params": n_params(sb),
                  "top_level_indices": idx(kb), "patterns": len({pattern(k) for k in kb})},
        "same_name_and_shape": len(same_shape),
        "same_name_diff_shape": diff_shape,
        "only_in_lama": by_pattern(only_a, ka),
        "only_in_manga": by_pattern(only_b, kb),
        "same_name_shape_and_value": same_value,
        "first_conv": {k: str(tuple(v.shape)) for k, v in list(kb.items())[:1]},
        "last_keys_manga": {k: str(tuple(kb[k].shape)) for k in list(kb)[-2:]},
        "last_keys_lama": {k: str(tuple(ka[k].shape)) for k in list(ka)[-2:]},
    }
    print(json.dumps(res, ensure_ascii=False, indent=1))
    if a.out:
        res["keys_lama"] = {k: list(v.shape) for k, v in ka.items()}
        res["keys_manga"] = {k: list(v.shape) for k, v in kb.items()}
        with open(a.out, "w", encoding="utf-8") as f:
            json.dump(res, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
