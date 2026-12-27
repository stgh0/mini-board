"""Convert the human validation split from Google's MathWriting excerpt for Review handwriting."""
import argparse
import json
from pathlib import Path, PurePosixPath
import tarfile

from inkmodel import postprocess, read_inkml


def prepare(archive):
    samples = []
    # Read only the validation partition. Never extract archive paths to disk.
    with tarfile.open(archive, "r:gz") as source:
        for member in source:
            path = PurePosixPath(member.name)
            if (not member.isfile() or path.parent.name != "valid"
                    or path.suffix != ".inkml"):
                continue
            if len(samples) >= 100 or member.size > 1_000_000:
                raise ValueError("Use the small MathWriting 2024 excerpt.")
            with source.extractfile(member) as ink:
                strokes, label = read_inkml(ink)
            if not strokes or not label:
                raise ValueError(f"Missing ink or normalizedLabel in {path.name}")
            samples.append({
                "id": "mw-" + path.stem, "label": postprocess(label),
                "strokes": [stroke.tolist() for stroke in strokes],
            })
    if len(samples) != 100 or len({s["id"] for s in samples}) != len(samples):
        raise ValueError("Expected 100 distinct validation samples from the MathWriting excerpt.")
    return {
        "format": "board-samples-v1",
        "source": "MathWriting 2024 excerpt, Google LLC, valid split",
        "url": "https://github.com/google-research/google-research/tree/master/mathwriting",
        "license": "https://creativecommons.org/licenses/by-nc-sa/4.0/",
        "changes": "Converted InkML to XY strokes and board LaTeX. Times omitted.",
        "samples": sorted(samples, key=lambda s: s["id"]),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    data = prepare(args.archive)
    with args.output.open("x", encoding="utf-8") as out:
        json.dump(data, out, allow_nan=False, separators=(",", ":"))
    print(f"Wrote {len(data['samples'])} reference samples to {args.output}")
