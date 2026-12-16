#!/usr/bin/env python3
"""Put a Claude canvas screenshot and an OpenRender screenshot of the same view side by side, with a diff.

  python3 -I scripts/compare.py <claude.png> <ours.png> <out prefix> [--top N] [--bottom N]
                                [--left X] [--right X] [--label-a ..] [--label-b ..]

Both screenshots must show the same canvas region at the same zoom, taken in the same browser window (so a
screenshot pixel is the same page pixel in both). --top and --bottom cut off the app bars and the toolbar;
--left and --right keep only the columns between them.

Writes <out prefix>-side.png (the two, labelled, side by side), <out prefix>-diff.png (what differs, bright)
and prints the share of pixels that differ clearly.
"""
import sys

from PIL import Image, ImageChops, ImageDraw, ImageOps


def opt(args, name, default):
    if name in args:
        i = args.index(name)
        v = args[i + 1]
        del args[i:i + 2]
        return v
    return default


def main(argv):
    args = list(argv)
    top = int(opt(args, "--top", 70))
    bottom = int(opt(args, "--bottom", 0))
    la = opt(args, "--label-a", "Claude canvas")
    lb = opt(args, "--label-b", "OpenRender")
    opt_x0 = opt(args, "--left", None)
    opt_x1 = opt(args, "--right", None)
    if len(args) != 3:
        sys.exit(__doc__)
    pa, pb, out = args
    a = Image.open(pa).convert("RGB")
    b = Image.open(pb).convert("RGB")
    if a.width != b.width:
        sys.exit("the screenshots differ in width (%d and %d): take both at the same scale" % (a.width, b.width))
    x0 = int(opt_x0) if opt_x0 is not None else 0
    x1 = int(opt_x1) if opt_x1 is not None else a.width
    h = min(a.height, b.height) - bottom
    a, b = a.crop((x0, top, x1, h)), b.crop((x0, top, x1, h))

    d = ImageChops.difference(a, b).convert("L")
    hist = d.histogram()
    share = 100 * sum(hist[40:]) / max(1, sum(hist))
    ImageOps.autocontrast(d).save(out + "-diff.png")

    pad, head = 16, 34
    side = Image.new("RGB", (2 * a.width + 3 * pad, a.height + head + pad), "#ffffff")
    side.paste(a, (pad, head))
    side.paste(b, (2 * pad + a.width, head))
    dr = ImageDraw.Draw(side)
    dr.text((pad, 10), la, fill="#222222")
    dr.text((2 * pad + a.width, 10), lb, fill="#222222")
    for x in (pad, 2 * pad + a.width):
        dr.rectangle((x - 1, head - 1, x + a.width, head + a.height), outline="#bbbbbb")
    side.save(out + "-side.png")
    print("%s: %.2f%% of pixels differ clearly (side by side: %s-side.png)" % (out, share, out))


if __name__ == "__main__":
    main(sys.argv[1:])
