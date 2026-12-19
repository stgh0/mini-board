"""Load MathWriting InkML files as board-style strokes.

Each sample becomes {"id", "label", "strokes"}, where strokes is a list of
strokes and each stroke is a list of {"x", "y"} points: the same shape the
classroom board keeps in memory.

    python mathwriting_loader.py path/to/mathwriting-2024-excerpt/train out.json 50
"""
import glob, json, os, sys
import xml.etree.ElementTree as ET

NS = "{http://www.w3.org/2003/InkML}"


def load_ink(path):
    root = ET.parse(path).getroot()
    notes = {a.get("type"): (a.text or "") for a in root.findall(NS + "annotation")}
    strokes = []
    for trace in root.findall(NS + "trace"):
        points = []
        for chunk in (trace.text or "").strip().split(","):
            v = chunk.split()  # x y t
            if len(v) >= 2:
                points.append({"x": float(v[0]), "y": float(v[1])})
        if points:
            strokes.append(points)
    return {
        "id": notes.get("sampleId", os.path.basename(path)[:-6]),
        "label": notes.get("normalizedLabel") or notes.get("label", ""),
        "strokes": strokes,
    }


def load_folder(folder, limit=None):
    files = sorted(glob.glob(os.path.join(folder, "*.inkml")))
    return [load_ink(f) for f in files[:limit]]


if __name__ == "__main__":
    folder, out = sys.argv[1], sys.argv[2]
    limit = int(sys.argv[3]) if len(sys.argv) > 3 else None
    samples = load_folder(folder, limit)
    with open(out, "w") as fh:
        json.dump(samples, fh)
    print("saved", len(samples), "samples to", out)
