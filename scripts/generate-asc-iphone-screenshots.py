"""
App Store iPhone 6.1"/6.3" screenshots, 1206 x 2622 portrait, from real device captures.

Usage: python3 scripts/generate-asc-iphone-screenshots.py <captures-dir> <out-dir>
Captures are 1206 x 2622 PNGs named in SHOTS below. Captions live in SHOTS too.
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1206, 2622
S = 1.0
# Google Play: no iPhone details (Dynamic Island, iOS status bar, iPhone buttons) and a
# shorter canvas (Play allows at most 2:1). Set by --android.
ANDROID = False
FONTS = Path(__file__).resolve().parent.parent / "assets" / "fonts"


def fonts():
    return (ImageFont.truetype(str(FONTS / "BricolageGrotesque-ExtraBold.ttf"), round(96 * S)),
            ImageFont.truetype(str(FONTS / "BricolageGrotesque-Medium.ttf"), round(48 * S)))

GOLD = (250, 199, 117)

CREAM = (247, 232, 207)
SUBTLE = (226, 196, 158)

# (output name, capture file, headline, subline, glow colour)
# Headlines: the admin's slogans (Nov 1 brief) where a screen exists; same capitals style for the rest.
SHOTS = [
    ("01-game", "home.png", "MAKE CHORES\nTHE GAME OF\nTHE HOUSE", "Today's tasks for the whole family", (232, 120, 70)),
    ("02-ownership", "tasks.png", "EVERYONE KNOWS\nEXACTLY WHAT\u2019S\nTHEIRS", "Each kid sees their own tasks and XP", (232, 120, 70)),
    ("03-switch", "activity.png", "SWITCH KIDS\nINSTANTLY ON A\nSHARED DEVICE", "Set the roles. Everyone gets their own view.", (110, 200, 170)),
    ("04-health", "health.png", "SEE WHO\u2019S\nACTUALLY DOING\nTHE WORK", "Completion, streaks and open tasks", (70, 200, 150)),
    ("05-motivation", "ranks.png", "CHORES THEY\u2019LL\nFIGHT TO FINISH", "XP, streaks and The Week's Crown", (240, 190, 70)),
    ("06-rewards", "rewards.png", "TURN CHORES INTO\nREAL REWARDS", "Pick from the library or mint your own", (120, 200, 110)),
    ("07-poppins", "poppins.png", "POPPINS KEEPS\nTHE HOUSE\nIN STEP", "Talk or type. Poppins sets it up.", (236, 110, 170)),
    ("08-groceries", "groceries.png", "A SHARED LIST\nTHAT SORTS\nITSELF", "Every item lands in the right aisle", (232, 120, 70)),
    ("09-shopping", "shopping.png", "SHOP IN\nWALKING ORDER", "Your list, sorted by aisle", (220, 160, 80)),
    ("10-trips", "trips.png", "ONE DRIVE,\nEVERY ERRAND", "All the day's stops in one route", (70, 180, 240)),
]


def background(glow):
    top = (92, 44, 32)
    mid = (58, 40, 26)
    bottom = (22, 13, 10)
    bg = Image.new("RGB", (W, H))
    px = bg.load()
    for y in range(H):
        t = y / (H - 1)
        if t < 0.45:
            k = t / 0.45
            c = tuple(int(top[i] + (mid[i] - top[i]) * k) for i in range(3))
        else:
            k = (t - 0.45) / 0.55
            c = tuple(int(mid[i] + (bottom[i] - mid[i]) * k) for i in range(3))
        for x in range(W):
            px[x, y] = c
    # Soft accent glow behind the phone, one per screen.
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse((W * 0.05, H * 0.30, W * 0.95, H * 0.75), fill=glow + (95,))
    layer = layer.filter(ImageFilter.GaussianBlur(round(220 * S)))
    return Image.alpha_composite(bg.convert("RGBA"), layer)


def phone(capture, width):
    shot = Image.open(capture).convert("RGB")
    h = round(shot.height * width / shot.width)
    shot = shot.resize((width, h), Image.LANCZOS)
    k = width / 1206  # capture-to-screen scale
    if ANDROID:
        # Blank the iOS status bar (time, signal, battery): each column takes the colour just below it.
        px = shot.load()
        bar = round(128 * k)
        for x in range(width):
            c = px[x, bar + 4]
            for y in range(bar):
                px[x, y] = c
        shot = shot.convert("RGBA")
        # Android punch-hole front camera.
        cam = ImageDraw.Draw(shot)
        r = 22 * k
        cam.ellipse((width / 2 - r, 46 * k - r, width / 2 + r, 46 * k + r), fill=(0, 0, 0, 255))
    else:
        # Dynamic Island, sized and placed like the real one (iPhone 16/17 Pro, 1206-wide capture)
        isl = Image.new("RGBA", (width, h), (0, 0, 0, 0))
        iw, ih, iy = 372 * k, 110 * k, 34 * k
        ImageDraw.Draw(isl).rounded_rectangle(((width - iw) / 2, iy, (width + iw) / 2, iy + ih), radius=ih / 2, fill=(0, 0, 0, 255))
        shot = Image.alpha_composite(shot.convert("RGBA"), isl)
    bezel = round(18 * S)
    radius = round(150 * k)
    side = round(8 * S)  # room for the side buttons
    fw, fh = width + bezel * 2 + side * 2, h + bezel * 2
    frame = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    fd = ImageDraw.Draw(frame)
    # side buttons: action + volume on the left, power on the right
    btn = (92, 84, 78, 255)
    if ANDROID:
        # Android: power and volume on the right only; a dark graphite band.
        fd.rounded_rectangle((fw - side - 6, fh * 0.20, fw - 1, fh * 0.26), radius=side, fill=btn)
        fd.rounded_rectangle((fw - side - 6, fh * 0.30, fw - 1, fh * 0.42), radius=side, fill=btn)
        band = (70, 66, 64, 255)
    else:
        for top, ln in ((0.17, 0.045), (0.25, 0.075), (0.34, 0.075)):
            fd.rounded_rectangle((0, fh * top, side + 6, fh * (top + ln)), radius=side, fill=btn)
        fd.rounded_rectangle((fw - side - 6, fh * 0.27, fw - 1, fh * 0.38), radius=side, fill=btn)
        band = (150, 136, 124, 255)
    # metal band, then the black bezel
    fd.rounded_rectangle((side, 0, fw - side - 1, fh - 1), radius=radius + bezel, fill=band)
    fd.rounded_rectangle((side + round(4 * S), round(4 * S), fw - side - 1 - round(4 * S), fh - 1 - round(4 * S)),
                         radius=radius + bezel - round(4 * S), fill=(8, 6, 6, 255))
    mask = Image.new("L", (width, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, width - 1, h - 1), radius=radius, fill=255)
    frame.paste(shot, (bezel + side, bezel), mask)
    # soft highlight along the top-left edge of the glass
    sheen = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    ImageDraw.Draw(sheen).rounded_rectangle((side + 2, 2, fw - side - 3, fh - 3), radius=radius + bezel,
                                            outline=(255, 240, 225, 70), width=max(2, round(3 * S)))
    return Image.alpha_composite(frame, sheen)


def gradient_text(canvas, xy, text, font, c1, c2, spacing):
    """Headline filled with a diagonal gradient from c1 to c2."""
    d = ImageDraw.Draw(canvas)
    box = d.multiline_textbbox(xy, text, font=font, spacing=spacing)
    mask = Image.new("L", canvas.size, 0)
    ImageDraw.Draw(mask).multiline_text(xy, text, font=font, fill=255, spacing=spacing)
    bw, bh = box[2] - box[0], box[3] - box[1]
    small = Image.new("RGB", (64, 64))
    px = small.load()
    for y in range(64):
        for x in range(64):
            t = min(1, max(0, (x / 63) * 0.75 + (y / 63) * 0.45))
            px[x, y] = tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(3))
    fill = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    fill.paste(small.resize((bw, bh), Image.BICUBIC), (box[0], box[1]))
    # faint glow in the accent colour behind the words
    glow = Image.new("RGBA", canvas.size, c2 + (0,))
    glow.putalpha(mask.point(lambda v: v * 70 // 255).filter(ImageFilter.GaussianBlur(round(26 * S))))
    out = Image.alpha_composite(canvas, glow)
    out.paste(fill, (0, 0), mask)
    return out, box


def mix(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def render(cap_dir, out_dir, spec):
    name, src, head, sub, glow = spec
    HEAD, SUB = fonts()
    size = HEAD.size
    probe = ImageDraw.Draw(Image.new("RGB", (8, 8)))
    while probe.multiline_textbbox((0, 0), head, font=HEAD, spacing=round(10 * S))[2] > W - round(184 * S):
        size -= 2
        HEAD = HEAD.font_variant(size=size)
    canvas = background(glow)
    x, y = round(92 * S), round(168 * S)
    # gold into a lighter version of the screen's accent, so each headline picks up its page colour
    canvas, hb = gradient_text(canvas, (x, y), head, HEAD, GOLD, mix(glow, (255, 235, 215), 0.25), round(10 * S))
    d = ImageDraw.Draw(canvas)
    d.text((x, hb[3] + round(30 * S)), sub, font=SUB, fill=SUBTLE)

    # The phone takes the height left under the headline (Play's 2:1 canvas is shorter).
    ph_w = min(round(880 * S), round((H - 700 * S) / 2.2)) if ANDROID else round(880 * S)
    ph = phone(cap_dir / src, ph_w)
    px = (W - ph.width) // 2
    py = H - ph.height - round(40 * S)
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((px + round(10 * S), py + round(30 * S), px + ph.width - round(10 * S), py + ph.height + round(10 * S)),
                                             radius=round(110 * S), fill=(0, 0, 0, 170))
    canvas = Image.alpha_composite(canvas, shadow.filter(ImageFilter.GaussianBlur(round(40 * S))))
    canvas.alpha_composite(ph, (px, py))
    out = canvas.convert("RGB")
    assert out.size == (W, H)
    out.save(out_dir / f"{name}.png", optimize=True)
    return out_dir / f"{name}.png"


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if a != "--android"]
    ANDROID = "--android" in sys.argv
    cap, out = Path(args[0]), Path(args[1])
    size = args[2] if len(args) > 2 else "1206x2622"
    W, H = map(int, size.split("x"))
    S = W / 1206
    out.mkdir(parents=True, exist_ok=True)
    only = set(args[3:])
    for s in SHOTS:
        if not only or s[0] in only:
            print(render(cap, out, s))
