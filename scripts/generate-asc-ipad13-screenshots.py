"""
App Store iPad 13" screenshots, 2752 x 2064 landscape, from real iPad captures.

Shares the background and headline treatment with generate-asc-iphone-screenshots.py so both
sets read as one family. Captures are upscaled 2x beforehand (EDSR), see store/screenshots/ipad-captures.

Usage: python3 scripts/generate-asc-ipad13-screenshots.py <captures-dir> <out-dir>
"""
import importlib.util
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("iphone", HERE / "generate-asc-iphone-screenshots.py")
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)

W, H = 2752, 2064
base.W, base.H, base.S = W, H, 1.3

SHOTS = [
    ("01-switch", "home.png", "SWITCH KIDS\nINSTANTLY ON A\nSHARED DEVICE", "Set the roles. Everyone\ngets their own view.", (232, 120, 70)),
    ("02-motivation", "ranks.png", "CHORES THEY’LL FIGHT TO FINISH", "XP, streaks and The Week's Crown", (240, 190, 70)),
    ("03-trips", "trips.png", "ONE DRIVE, EVERY ERRAND", "Poppins bundles the day's stops into one route", (70, 180, 240)),
]


def clean_status(shot):
    """Blank the left of the status bar (TestFlight back label, time, date) on a 2x capture.

    Each column takes the colour from just under the status bar, so the page and the header
    gradient continue up without a seam.
    """
    px = shot.load()
    for x in range(0, 430):
        below = px[x, 66]  # same column, just under the status bar
        for y in range(0, 60):
            px[x, y] = below
    return shot


def ipad(capture, screen_w):
    shot = clean_status(Image.open(capture).convert("RGB"))
    sh = round(shot.height * screen_w / shot.width)
    if shot.width != screen_w:
        shot = shot.resize((screen_w, sh), Image.LANCZOS)
    bezel = 44
    radius = 46
    fw, fh = screen_w + bezel * 2, sh + bezel * 2
    frame = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    d = ImageDraw.Draw(frame)
    d.rounded_rectangle((0, 0, fw - 1, fh - 1), radius=radius + bezel, fill=(160, 150, 142, 255))
    d.rounded_rectangle((5, 5, fw - 6, fh - 6), radius=radius + bezel - 5, fill=(10, 8, 8, 255))
    # front camera on the long top edge (landscape) or the short top edge (portrait)
    cx, cy = fw // 2, bezel // 2
    d.ellipse((cx - 7, cy - 7, cx + 7, cy + 7), fill=(30, 30, 36, 255))
    mask = Image.new("L", shot.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, shot.width - 1, shot.height - 1), radius=radius, fill=255)
    frame.paste(shot, (bezel, bezel), mask)
    sheen = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    ImageDraw.Draw(sheen).rounded_rectangle((2, 2, fw - 3, fh - 3), radius=radius + bezel, outline=(255, 240, 225, 80), width=4)
    return Image.alpha_composite(frame, sheen)


def place(canvas, dev, x, y):
    sh = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((x + 20, y + 50, x + dev.width - 20, y + dev.height + 20), radius=110, fill=(0, 0, 0, 170))
    canvas = Image.alpha_composite(canvas, sh.filter(ImageFilter.GaussianBlur(60)))
    canvas.alpha_composite(dev, (x, y))
    return canvas


def render(cap, out, spec):
    name, src, head, sub, glow = spec
    HEAD, SUB = base.fonts()
    canvas = base.background(glow)
    light = base.mix(glow, (255, 235, 215), 0.25)
    portrait = Image.open(cap / src).height > Image.open(cap / src).width
    if portrait:
        dev = ipad(cap / src, 1250)
        dx, dy = W - dev.width - 190, (H - dev.height) // 2
        canvas = place(canvas, dev, dx, dy)
        HEAD = HEAD.font_variant(size=150)
        SUB = SUB.font_variant(size=70)
        probe = ImageDraw.Draw(Image.new("RGB", (8, 8)))
        room = dx - 190 - 110
        while probe.multiline_textbbox((0, 0), head, font=HEAD, spacing=16)[2] > room:
            HEAD = HEAD.font_variant(size=HEAD.size - 4)
        hb = probe.multiline_textbbox((0, 0), head, font=HEAD, spacing=16)
        sb = probe.multiline_textbbox((0, 0), sub, font=SUB, spacing=14)
        total = hb[3] + 50 + sb[3]
        x, y = 190, (H - total) // 2
        canvas, box = base.gradient_text(canvas, (x, y), head, HEAD, base.GOLD, light, 16)
        ImageDraw.Draw(canvas).multiline_text((x, box[3] + 50), sub, font=SUB, fill=base.SUBTLE, spacing=14)
    else:
        HEAD = HEAD.font_variant(size=128)
        SUB = SUB.font_variant(size=64)
        x, y = 190, 150
        canvas, box = base.gradient_text(canvas, (x, y), head, HEAD, base.GOLD, light, 16)
        ImageDraw.Draw(canvas).text((x, box[3] + 34), sub, font=SUB, fill=base.SUBTLE)
        dev = ipad(cap / src, 2000)
        canvas = place(canvas, dev, (W - dev.width) // 2, H - dev.height - 60)
    img = canvas.convert("RGB")
    assert img.size == (W, H)
    img.save(out / f"{name}.png", optimize=True)
    return out / f"{name}.png"


if __name__ == "__main__":
    cap, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    only = set(sys.argv[3:])
    for s in SHOTS:
        if (not only or s[0] in only) and (cap / s[1]).exists():
            print(render(cap, out, s))
