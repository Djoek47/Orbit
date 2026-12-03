"""
App Store iPad 13" screenshots, 2064 x 2752 portrait, from native iPad captures (1640 x 2360).

Shares the background and headline treatment with generate-asc-iphone-screenshots.py so both
sets read as one family. Headlines are the admin's slogans (Nov 1 brief) where a screen exists.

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

W, H = 2064, 2752
base.W, base.H, base.S = W, H, 1.6

SHOTS = [
    ("01-game", "home.png", "MAKE CHORES THE GAME\nOF THE HOUSE", "Today's tasks, progress and streaks for everyone", (232, 120, 70)),
    ("02-ownership", "tasks.png", "EVERYONE KNOWS EXACTLY\nWHAT’S THEIRS", "Each kid has their own list and XP", (232, 120, 70)),
    ("03-motivation", "ranks.png", "CHORES THEY’LL\nFIGHT TO FINISH", "XP, streaks and The Week's Crown", (240, 190, 70)),
    ("04-rewards", "rewards.png", "TURN CHORES INTO\nREAL REWARDS", "Pick from the library or mint your own", (120, 200, 110)),
    ("05-poppins", "poppins.png", "POPPINS KEEPS\nTHE HOUSE IN STEP", "Talk or type. Poppins sets it up.", (236, 110, 170)),
    ("06-alerts", "alerts.png", "NOTHING SLIPS\nTHROUGH THE CRACKS", "Poppins flags what needs a hand", (232, 120, 70)),
    ("07-calendar", "calendar.png", "THE FAMILY’S WEEK\nIN ONE PLACE", "Events, homework and holidays together", (150, 120, 230)),
]


def clean(shot):
    """Paint out the iPadOS window-resize handle in the bottom-right corner."""
    px = shot.load()
    w, h = shot.size
    for y in range(h - 70, h):
        fill = px[w - 90, y]
        for x in range(w - 85, w):
            px[x, y] = fill
    return shot


def ipad(capture, screen_w):
    shot = clean(Image.open(capture).convert("RGB"))
    sh = round(shot.height * screen_w / shot.width)
    shot = shot.resize((screen_w, sh), Image.LANCZOS)
    bezel = 46
    radius = 52
    fw, fh = screen_w + bezel * 2, sh + bezel * 2
    frame = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    d = ImageDraw.Draw(frame)
    d.rounded_rectangle((0, 0, fw - 1, fh - 1), radius=radius + bezel, fill=(160, 150, 142, 255))
    d.rounded_rectangle((5, 5, fw - 6, fh - 6), radius=radius + bezel - 5, fill=(10, 8, 8, 255))
    cx, cy = fw // 2, bezel // 2
    d.ellipse((cx - 7, cy - 7, cx + 7, cy + 7), fill=(30, 30, 36, 255))  # front camera
    mask = Image.new("L", shot.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, shot.width - 1, shot.height - 1), radius=radius, fill=255)
    frame.paste(shot, (bezel, bezel), mask)
    sheen = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    ImageDraw.Draw(sheen).rounded_rectangle((2, 2, fw - 3, fh - 3), radius=radius + bezel,
                                            outline=(255, 240, 225, 80), width=4)
    return Image.alpha_composite(frame, sheen)


def render(cap, out, spec):
    name, src, head, sub, glow = spec
    HEAD, SUB = base.fonts()
    HEAD = HEAD.font_variant(size=132)
    SUB = SUB.font_variant(size=64)
    probe = ImageDraw.Draw(Image.new("RGB", (8, 8)))
    while probe.multiline_textbbox((0, 0), head, font=HEAD, spacing=16)[2] > W - 340:
        HEAD = HEAD.font_variant(size=HEAD.size - 4)

    canvas = base.background(glow)
    light = base.mix(glow, (255, 235, 215), 0.25)
    x, y = 170, 150
    canvas, box = base.gradient_text(canvas, (x, y), head, HEAD, base.GOLD, light, 16)
    ImageDraw.Draw(canvas).text((x, box[3] + 34), sub, font=SUB, fill=base.SUBTLE)

    dev = ipad(cap / src, 1440)
    dx, dy = (W - dev.width) // 2, H - dev.height - 56
    shadow = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((dx + 20, dy + 50, dx + dev.width - 20, dy + dev.height + 20),
                                             radius=110, fill=(0, 0, 0, 170))
    canvas = Image.alpha_composite(canvas, shadow.filter(ImageFilter.GaussianBlur(60)))
    canvas.alpha_composite(dev, (dx, dy))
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
