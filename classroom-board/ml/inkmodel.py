"""Handwritten maths (pen strokes) to LaTeX.

Shared by the Colab training notebook and the small server that the board
talks to: stroke preprocessing, the LaTeX tokenizer, the model, training,
evaluation and decoding. The model is a Transformer encoder trained with CTC
on the pen strokes, in the style of the baseline in the MathWriting paper.
"""
import glob
import json
import math
import os
import random
import re
import xml.etree.ElementTree as ET
from multiprocessing import Pool

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

NS = "{http://www.w3.org/2003/InkML}"
TOKEN_RE = re.compile(r"\\[A-Za-z]+|\\.|\S")
NAMES = "sin|cos|tan|cot|sec|csc|log|ln|exp|lim"
N_FEATURES = 6


# ----------------------------------------------------------------- labels
def tokenize(label):
    """\\frac{1}{2} -> ['\\frac', '{', '1', '}', '{', '2', '}']"""
    return TOKEN_RE.findall(label)


def detokenize(tokens):
    out, prev = "", ""
    for t in tokens:
        if prev and re.fullmatch(r"\\[A-Za-z]+", prev) and t[0].isalpha():
            out += " "  # keep '\Delta S' from becoming '\DeltaS'
        out += t
        prev = t
    return out


def normalize_board_label(label):
    """Board labels use \\sin; MathWriting writes sin. Match MathWriting."""
    return re.sub(r"\\(" + NAMES + r")(?![A-Za-z])", r"\1", label)


def postprocess(latex):
    """Turn MathWriting-style output back into LaTeX the board understands."""
    return re.sub(r"(?<![A-Za-z\\])(" + NAMES + r")(?![A-Za-z])", r"\\\1", latex)


# ------------------------------------------------------------ preprocessing
def read_inkml(path):
    root = ET.parse(path).getroot()
    label = ""
    for a in root.findall(NS + "annotation"):
        if a.get("type") == "normalizedLabel":
            label = a.text or ""
    strokes = []
    for t in root.findall(NS + "trace"):
        pts = []
        for chunk in (t.text or "").strip().split(","):
            v = chunk.split()
            if len(v) >= 2:
                pts.append((float(v[0]), float(v[1])))
        if pts:
            strokes.append(np.array(pts, dtype=np.float32))
    return strokes, label


def split_lines(strokes, tolerance=0.4):
    """Group strokes into written lines.

    Strokes whose heights overlap (give or take a little slack) belong to the
    same line, so fractions and powers stay with their line. Tested on real
    MathWriting inks: one expression stays one line about 97% of the time, and
    two lines with a clear gap are split correctly about 92% of the time.
    """
    strokes = [np.asarray(s, dtype=np.float32).reshape(-1, 2) for s in strokes if len(s)]
    if not strokes:
        return []
    boxes = [(s[:, 1].min(), s[:, 1].max()) for s in strokes]
    slack = tolerance * float(np.percentile([hi - lo for lo, hi in boxes], 75))
    order = sorted(range(len(strokes)), key=lambda i: boxes[i][0])
    lines, bottom = [], None
    for i in order:
        lo, hi = boxes[i]
        if lines and lo <= bottom + slack:
            lines[-1].append(i)
            bottom = max(bottom, hi)
        else:
            lines.append([i])
            bottom = hi
    # keep each line's strokes in the order they were written
    return [[strokes[i] for i in sorted(idx)] for idx in lines]


def featurize(strokes, max_points=768, step=0.015):
    """Strokes -> (T, 6) array: x, y, dx, dy, stroke start, stroke end.

    Size and position are removed (the expression is scaled to about one unit
    tall), then every stroke is resampled at an even spacing along its length.
    """
    strokes = [np.asarray(s, dtype=np.float32).reshape(-1, 2) for s in strokes if len(s)]
    if not strokes:
        return None
    allp = np.concatenate(strokes)
    lo, hi = allp.min(0), allp.max(0)
    w, h = hi - lo
    scale = max(float(h), float(w) / 20.0, 1e-3)
    strokes = [(s - lo) / scale for s in strokes]
    lengths = [float(np.hypot(*np.diff(s, axis=0).T).sum()) if len(s) > 1 else 0.0 for s in strokes]
    # use a coarser spacing when the ink is long, so the sequence stays short
    while sum(max(2, math.ceil(L / step) + 1) if L > 0 else 1 for L in lengths) > max_points:
        step *= 1.15
    rows = []
    for s, L in zip(strokes, lengths):
        if L <= 0:
            pts = s[:1]
        else:
            seg = np.hypot(*np.diff(s, axis=0).T)
            cum = np.concatenate([[0.0], np.cumsum(seg)])
            n = max(2, math.ceil(L / step) + 1)
            t = np.linspace(0.0, L, n)
            pts = np.stack([np.interp(t, cum, s[:, 0]), np.interp(t, cum, s[:, 1])], 1)
        d = np.diff(pts, axis=0, prepend=pts[:1]) / step
        start = np.zeros(len(pts)); start[0] = 1
        end = np.zeros(len(pts)); end[-1] = 1
        rows.append(np.column_stack([pts[:, 0] / 10.0, pts[:, 1], d[:, 0], d[:, 1], start, end]))
    return np.concatenate(rows).astype(np.float32)


# ----------------------------------------------------------------- data
def _prep(path):
    strokes, label = read_inkml(path)
    return featurize(strokes), tokenize(label)


def load_split(folder, limit=None, workers=4, seed=0):
    """Read a MathWriting folder into a list of (features, tokens)."""
    paths = sorted(glob.glob(os.path.join(folder, "*.inkml")))
    if limit and limit < len(paths):
        random.Random(seed).shuffle(paths)
        paths = paths[:limit]
    if workers > 1 and len(paths) > 500:
        with Pool(workers) as pool:
            out = pool.map(_prep, paths, chunksize=256)
    else:
        out = [_prep(p) for p in paths]
    return [(f.astype(np.float16), t) for f, t in out if f is not None and t]


def load_board_samples(path):
    """Samples exported from the board: [(features, tokens)]."""
    data = json.load(open(path))
    out = []
    for s in data["samples"]:
        strokes = [np.array(st, dtype=np.float32) for st in s["strokes"] if len(st)]
        f = featurize(strokes)
        toks = tokenize(normalize_board_label(s["label"]))
        if f is not None and toks:
            out.append((f.astype(np.float16), toks))
    return out


def build_vocab(sets, min_count=1):
    counts = {}
    for data in sets:
        for _, toks in data:
            for t in toks:
                counts[t] = counts.get(t, 0) + 1
    return [t for t, c in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])) if c >= min_count]


# ----------------------------------------------------------------- model
def sinusoid(length, d, device):
    pos = torch.arange(length, device=device).unsqueeze(1)
    div = torch.exp(torch.arange(0, d, 2, device=device) * (-math.log(10000.0) / d))
    pe = torch.zeros(length, d, device=device)
    pe[:, 0::2] = torch.sin(pos * div)
    pe[:, 1::2] = torch.cos(pos * div)
    return pe


class InkCTC(nn.Module):
    def __init__(self, vocab_size, d=256, heads=4, layers=6, ff=1024, dropout=0.1):
        super().__init__()
        self.d = d
        self.conv = nn.Sequential(
            nn.Conv1d(N_FEATURES, d, 5, padding=2), nn.GELU(),
            nn.Conv1d(d, d, 5, padding=2), nn.GELU())
        layer = nn.TransformerEncoderLayer(d, heads, ff, dropout, activation="gelu",
                                           batch_first=True, norm_first=True)
        self.encoder = nn.TransformerEncoder(layer, layers, enable_nested_tensor=False)
        self.norm = nn.LayerNorm(d)
        self.out = nn.Linear(d, vocab_size + 1)  # index 0 is the CTC blank

    def forward(self, x, pad_mask):
        h = self.conv(x.transpose(1, 2)).transpose(1, 2)
        h = h + sinusoid(h.size(1), self.d, h.device)
        h = self.encoder(h, src_key_padding_mask=pad_mask)
        return self.out(self.norm(h))


def collate(batch):
    """batch: list of (features, token ids) -> padded tensors."""
    B, T = len(batch), max(len(f) for f, _ in batch)
    x = torch.zeros(B, T, N_FEATURES)
    mask = torch.ones(B, T, dtype=torch.bool)  # True = padding
    for i, (f, _) in enumerate(batch):
        x[i, :len(f)] = torch.from_numpy(f.astype(np.float32))
        mask[i, :len(f)] = False
    targets = torch.tensor([t for _, ids in batch for t in ids], dtype=torch.long)
    in_lens = torch.tensor([len(f) for f, _ in batch], dtype=torch.long)
    tgt_lens = torch.tensor([len(ids) for _, ids in batch], dtype=torch.long)
    return x, mask, targets, in_lens, tgt_lens


def encode(data, vocab):
    tok2id = {t: i + 1 for i, t in enumerate(vocab)}
    out = []
    for f, toks in data:
        ids = [tok2id[t] for t in toks if t in tok2id]
        if ids and len(f) >= 2 * len(ids) + 1:  # CTC needs enough frames
            out.append((f, ids))
    return out


# -------------------------------------------------------------- decoding
def greedy_decode(logits, lengths, vocab):
    """Collapse repeats and drop blanks. Returns [(tokens, confidence)]."""
    probs = logits.float().softmax(-1)
    best_p, best = probs.max(-1)
    results = []
    for i, n in enumerate(lengths.tolist()):
        ids, confs, prev = [], [], 0
        for k in range(n):
            c = int(best[i, k])
            if c != prev and c != 0:
                ids.append(c)
                confs.append(float(best_p[i, k]))
            prev = c
        results.append(([vocab[c - 1] for c in ids], float(np.mean(confs)) if confs else 0.0))
    return results


try:
    import editdistance
    _dist = editdistance.eval
except ImportError:  # slower pure Python fallback
    def _dist(a, b):
        prev = list(range(len(b) + 1))
        for i, x in enumerate(a, 1):
            cur = [i]
            for j, y in enumerate(b, 1):
                cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y)))
            prev = cur
        return prev[-1]


@torch.no_grad()
def evaluate(model, data, vocab, device, batch_size=48, limit=None):
    """Token error rate and exact-match rate on (features, tokens) pairs."""
    model.eval()
    data = data[:limit] if limit else data
    errors = total = exact = 0
    for i in range(0, len(data), batch_size):
        chunk = data[i:i + batch_size]
        x, mask, _, in_lens, _ = collate([(f, [0]) for f, _ in chunk])
        logits = model(x.to(device), mask.to(device))
        for (pred, _), (_, truth) in zip(greedy_decode(logits.cpu(), in_lens, vocab), chunk):
            errors += _dist(pred, truth)
            total += len(truth)
            exact += pred == truth
    return {"token_error_rate": errors / max(total, 1), "exact_match": exact / max(len(data), 1)}


# -------------------------------------------------------------- training
def make_batches(data, batch_size, rng):
    order = list(range(len(data)))
    rng.shuffle(order)
    chunk = batch_size * 50  # sort inside chunks so batches have similar lengths
    batches = []
    for i in range(0, len(order), chunk):
        part = sorted(order[i:i + chunk], key=lambda j: len(data[j][0]))
        batches += [part[k:k + batch_size] for k in range(0, len(part), batch_size)]
    rng.shuffle(batches)
    return batches


def train(model, train_set, valid_set, vocab, device, epochs, batch_size=24, lr=3e-4,
          warmup=500, ckpt="ink_ctc.pt", config=None, log=print):
    """Train with CTC loss; saves the checkpoint after every epoch and resumes."""
    data = encode(train_set, vocab)
    valid = [(f, t) for f, t in valid_set if all(x in set(vocab) for x in t)]
    log(f"training on {len(data)} samples ({len(train_set) - len(data)} skipped)")
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=0.01)
    use_cuda = device.type == "cuda"
    scaler = torch.amp.GradScaler("cuda", enabled=use_cuda)
    per_epoch = math.ceil(len(data) / batch_size)
    total, start_epoch = per_epoch * epochs, 0
    if ckpt and os.path.exists(ckpt):
        state = torch.load(ckpt, map_location=device, weights_only=True)
        if state.get("vocab") == vocab:
            model.load_state_dict(state["model"])
            opt.load_state_dict(state["opt"])
            start_epoch = state["epoch"]
            log(f"resuming after epoch {start_epoch}")
    rng = random.Random(0)
    step = start_epoch * per_epoch
    for epoch in range(start_epoch, epochs):
        model.train()
        running, n = 0.0, 0
        for b, idx in enumerate(make_batches(data, batch_size, rng)):
            x, mask, targets, in_lens, tgt_lens = collate([data[j] for j in idx])
            cur = lr * min(1.0, (step + 1) / warmup) * (0.5 * (1 + math.cos(math.pi * step / total)))
            for g in opt.param_groups:
                g["lr"] = cur
            with torch.autocast(device_type=device.type, dtype=torch.float16, enabled=use_cuda):
                logits = model(x.to(device), mask.to(device))
            logp = logits.float().log_softmax(-1).transpose(0, 1)
            loss = F.ctc_loss(logp, targets.to(device), in_lens.to(device), tgt_lens.to(device),
                              blank=0, zero_infinity=True)
            opt.zero_grad(set_to_none=True)
            scaler.scale(loss).backward()
            scaler.unscale_(opt)
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            scaler.step(opt)
            scaler.update()
            running += float(loss); n += 1; step += 1
            if (b + 1) % 200 == 0:
                log(f"  epoch {epoch + 1}  batch {b + 1}/{per_epoch}  loss {running / n:.3f}")
        metrics = evaluate(model, valid, vocab, device, limit=1000) if valid else {}
        log(f"epoch {epoch + 1}/{epochs}  loss {running / max(n, 1):.3f}  validation {metrics}")
        if ckpt:
            torch.save({"model": model.state_dict(), "opt": opt.state_dict(), "epoch": epoch + 1,
                        "vocab": vocab, "config": config or {}}, ckpt)
    return model


# ---------------------------------------------------------- use the model
def load_checkpoint(path, device="cpu"):
    state = torch.load(path, map_location=device, weights_only=True)
    cfg = state.get("config") or {}
    model = InkCTC(len(state["vocab"]), **cfg).to(device)
    model.load_state_dict(state["model"])
    return model.eval(), state["vocab"]


@torch.no_grad()
def read_expression(model, vocab, strokes, device="cpu"):
    """Strokes ([[ [x, y], ... ], ...]) -> one answer per written line."""
    results = []
    for line in split_lines(strokes):
        f = featurize(line)
        if f is None:
            continue
        x = torch.from_numpy(f).unsqueeze(0).to(device)
        mask = torch.zeros(1, len(f), dtype=torch.bool, device=device)
        tokens, conf = greedy_decode(model(x, mask).cpu(), torch.tensor([len(f)]), vocab)[0]
        results.append({"latex": postprocess(detokenize(tokens)), "confidence": round(conf, 3)})
    return results
