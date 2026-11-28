"""Build the twelve Jardin treatments. Supply the private painting reference and two exported Figma image masters."""
import argparse
import json
import math
from pathlib import Path
from PIL import Image, ImageChops, ImageOps

ROOT = Path(__file__).resolve().parents[1]
PAPER = "#f5f5ed"
FOREST = "#193c35"
MOTIFS = ("iris-bank", "willow-canopy", "garden-at-dusk", "folded-petals", "iris-veil", "willow-edge")
# Coordinates in the supplied 480 x 428 reference. Only this union enters any output.
FLOWERS = (72, 215, 286, 376)
LEAVES = (196, 20, 338, 146)


def mask(size, function):
    small = (256, max(40, round(256 * size[1] / size[0])))
    image = Image.new("L", small)
    image.putdata([round(255 * max(0, min(1, function(x / small[0], y / small[1]))))
                   for y in range(small[1]) for x in range(small[0])])
    return image.resize(size, Image.Resampling.BICUBIC)


def fade(value):
    t = min(1, max(0, value))
    return t * t * (3 - 2 * t)


def compose(name, mobile, painting, iris, willow, brush):
    is_iris = name in ("iris-bank", "iris-veil", "folded-petals")
    dark = name == "garden-at-dusk"
    alpha = name in ("iris-veil", "willow-edge")
    w, h = (740, 900) if mobile else (1560, 700)
    if name == "folded-petals":
        w, h = (720, 840) if mobile else (1000, 720)
    size = w, h
    canvas = Image.new("RGBA", size, (0, 0, 0, 0) if alpha else (FOREST if dark else PAPER))
    art = (iris if is_iris else willow).convert("RGB")
    if name == "folded-petals":
        art = ImageOps.mirror(art)
    if name == "garden-at-dusk":
        art = ImageOps.colorize(ImageOps.grayscale(art), "#132d2b", "#a4ae78")
    art = ImageOps.fit(art, size, centering=(0.76 if is_iris else 0.5, 0.51))
    # Bend the painted edge in the same direction as the two page folds in the F.
    def edge(x, y):
        if name == "folded-petals":
            return fade((.37 - x + .58 * (y - .59)) * 4)
        if name == "willow-edge":
            return fade((x - .55 - .19 * math.sin(3.5 * y)) * 4)
        if mobile:
            return fade((.83 * y + .48 * x - .56) * 3.3)
        return fade((x - .40 + .09 * math.sin(y * 4 + .2)) * 3.8)
    outline = mask(size, edge)
    canvas.paste(art.convert("RGBA"), (0, 0), outline)
    rect = FLOWERS if is_iris or dark else LEAVES
    detail = ImageOps.fit(painting.crop(rect), size)
    if dark:
        detail = Image.blend(detail, Image.new("RGB", size, FOREST), .36)
    # A narrow band of real garden texture between broad, original oil strokes.
    def seam(x, y):
        pos = (.14 if name == "folded-petals" else .71) + .12 * math.sin(4*y+.2)
        return edge(x, y) * max(0, 1 - abs(x-pos)/.22) ** 1.6 * .62
    canvas.paste(detail.convert("RGBA"), (0, 0), mask(size, seam))
    ribbon = ImageOps.fit(brush.convert("RGB"), size)
    if name == "folded-petals":
        ribbon = ImageOps.mirror(ribbon)
    def stroke(x, y):
        line = .87 - .40*x + .10*math.sin(x*5)
        return edge(x,y) * fade((.095-abs(y-line))/.085) * (.82 if dark else .50)
    canvas.paste(ribbon.convert("RGBA"), (0,0), mask(size, stroke))
    if alpha:
        canvas.putalpha(ImageChops.multiply(canvas.getchannel("A"), outline))
    return canvas, rect


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for name in ("painting", "iris", "willow"):
        parser.add_argument("--"+name, type=Path, required=True)
    args = parser.parse_args()
    painting, iris, willow = [Image.open(p).convert("RGB") for p in (args.painting, args.iris, args.willow)]
    if painting.size != (480, 428):
        raise ValueError("Use the supplied 480 by 428 reference so the crop audit remains valid.")
    brush = Image.open(ROOT/"packages/ui/assets/jardin-brushwork.webp")
    destination = ROOT/"public/brand/jardin"
    destination.mkdir(parents=True, exist_ok=True)
    manifest = {"sourceSize": painting.size, "maximumVisibleFraction": .80, "maximumOpaqueFraction": .50, "assets": []}
    figma_ids = ['242:6', '242:7', '242:9', '242:10', '242:12', '242:13', '242:15', '242:16', '242:18', '242:19', '242:21', '242:22']
    for name in MOTIFS:
        for mobile in (False, True):
            art, rect = compose(name, mobile, painting, iris, willow, brush)
            filename = name + ("-mobile" if mobile else "") + ".webp"
            art.save(destination/filename, quality=85, method=6)
            manifest["assets"].append({"file": filename, "figma": figma_ids[len(manifest["assets"])], "sourceRect": rect, "maximumPaintingOpacity": .62, "dimensions": art.size})
    (ROOT/"packages/ui/artwork-manifest.json").write_text(json.dumps(manifest, indent=2)+"\n",encoding="utf8")
