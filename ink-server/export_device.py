"""Export one variable-length handwriting line for the offline browser runtime."""
import json
from pathlib import Path
import sys

import onnx
import torch
from torch import nn
from torch.nn import functional as F

import inkmodel


class SingleLine(nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model
        self.register_buffer("positions", inkmodel.sinusoid(768, model.d, "cpu"))

    def forward(self, features):
        # Batch size one needs no padding mask. Keep the sequence dimension
        # dynamic across all heads instead of tracing a fixed attention length.
        m = self.model
        h = m.conv(features.transpose(1, 2)).transpose(1, 2)
        h = h + self.positions[:features.shape[1]]
        for block in m.encoder.layers:
            attention = block.self_attn
            count = attention.num_heads
            dim = m.d // count
            qkv = F.linear(block.norm1(h), attention.in_proj_weight, attention.in_proj_bias)
            q, k, v = qkv.reshape(1, -1, 3, count, dim).permute(2, 0, 3, 1, 4).unbind(0)
            scores = (q @ k.transpose(-1, -2)) / (dim ** 0.5)
            values = (scores.softmax(-1) @ v).transpose(1, 2).reshape(1, -1, m.d)
            h = h + attention.out_proj(values)
            h = h + block.linear2(block.activation(block.linear1(block.norm2(h))))
        return m.out(m.norm(h))


@torch.no_grad()
def export(folder):
    folder.mkdir(parents=True, exist_ok=True)
    model, vocab = inkmodel.load_checkpoint(Path(__file__).with_name("ink_ctc.pt"))
    device = SingleLine(model).eval()
    for length in (1, 64, 257, 768):
        x = torch.randn(1, length, 6)
        expected = model(x, torch.zeros(1, length, dtype=torch.bool))
        torch.testing.assert_close(device(x), expected, atol=2e-4, rtol=2e-4)
    path = folder / "ink.onnx"
    torch.onnx.export(device, (torch.zeros(1, 64, 6),), str(path), opset_version=17,
                      input_names=["ink"], output_names=["logits"], dynamo=False,
                      dynamic_axes={"ink": {1: "frames"}, "logits": {1: "frames"}})
    onnx.checker.check_model(str(path))
    (folder / "vocab.json").write_text(json.dumps(vocab), encoding="utf-8")
    print("Exported", path.name, "and", len(vocab), "tokens.")


if __name__ == "__main__":
    export(Path(sys.argv[1]))
