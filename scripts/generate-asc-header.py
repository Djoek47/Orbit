"""
App Store product-page header ("En-tête"), v2.

The App Store height-fills the header and center-crops it on iPhone: roughly the middle 52%
of the width and the top ~60% of the height stay visible, with the back/share buttons over
the top corners. The lockup (icon, wordmark, tagline) sits inside that window. Real UI cards
from the app float at the sides, seen in full on iPad and Mac, cropped away on iPhone.

Usage: python3 scripts/generate-asc-header.py <captures-dir> <out-dir>
"""
import math
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
XB = str(ROOT / "assets/fonts/BricolageGrotesque-ExtraBold.ttf")
SB = str(ROOT / "assets/fonts/BricolageGrotesque-SemiBold.ttf")
ICON = ROOT / "assets/brand/icons/icon-coral.png"

GOLD = (250, 199, 117)
CORAL = (216, 90, 48)
CREAM = (246, 233, 212)
RUST = (134, 58, 38)
BRONZE = (128, 104, 68)
ESPRESSO = (24, 14, 11)

# Base canvas 5244 x 2950 (16:9); other sizes are rendered from the same layout.
BW, BH = 5244, 2950


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(len(a)))


def background(w, h):
    """The app's own header gradient (rust to bronze, left to right) sinking into espresso."""
    sw, sh = 420, 236
    small = Image.new("RGB", (sw, sh))
    px = small.load()
    for y in range(sh):
        for x in range(sw):
            nx, ny = x / (sw - 1), y / (sh - 1)
            top = lerp(RUST, BRONZE, min(1, nx * 1.15))
            fall = min(1.0, max(0.0, (ny - 0.05) / 0.95)) ** 0.85
            c = lerp(top, ESPRESSO, fall)
            # warm light from behind the lockup
            d = math.hypot((nx - 0.5) * 1.6, ny - 0.36)
            k = max(0.0, 1 - d / 0.55) ** 2 * 0.38
            c = lerp(c, (236, 150, 86), k)
            px[x, y] = c
    img = small.resize((w, h), Image.LANCZOS).filter(ImageFilter.GaussianBlur(max(2, w // 900)))
    # fine grain so the large flat areas don't band
    noise = Image.effect_noise((w, h), 10).convert("RGB")
    return Image.blend(img, noise, 0.025).convert("RGBA")


def rounded(img, radius):
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, img.width - 1, img.height - 1), radius=radius, fill=255)
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.paste(img.convert("RGBA"), (0, 0), mask)
    return out


def float_card(canvas, card, center, angle, scale, alpha=1.0):
    card = card.resize((int(card.width * scale), int(card.height * scale)), Image.LANCZOS)
    pad = int(140 * scale)
    holder = Image.new("RGBA", (card.width + pad * 2, card.height + pad * 2), (0, 0, 0, 0))
    sh = Image.new("RGBA", holder.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((pad, pad + int(40 * scale), pad + card.width, pad + card.height + int(40 * scale)),
                                         radius=int(70 * scale), fill=(0, 0, 0, 160))
    holder = Image.alpha_composite(holder, sh.filter(ImageFilter.GaussianBlur(int(50 * scale))))
    holder.alpha_composite(card, (pad, pad))
    if alpha < 1:
        a = holder.getchannel("A").point(lambda v: int(v * alpha))
        holder.putalpha(a)
    holder = holder.rotate(angle, resample=Image.BICUBIC, expand=True)
    canvas.alpha_composite(holder, (int(center[0] - holder.width / 2), int(center[1] - holder.height / 2)))


def crop_card(path, box, radius=60):
    im = Image.open(path).convert("RGB").crop(box)
    card = rounded(im, radius)
    # thin light edge, like glass
    ImageDraw.Draw(card).rounded_rectangle((1, 1, card.width - 2, card.height - 2), radius=radius,
                                           outline=(255, 235, 210, 60), width=3)
    return card


def orb(path, size):
    im = Image.open(path).convert("RGB").crop((295, 820, 915, 1440)).resize((size, size), Image.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    i = int(size * 0.035)
    ImageDraw.Draw(mask).ellipse((i, i, size - 1 - i, size - 1 - i), fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(im, (0, 0), mask)
    return out


def compose(cap):
    w, h = BW, BH
    img = background(w, h)
    cx = w // 2

    # --- side cards (outside the iPhone crop window) ---
    tasks = crop_card(cap / "home.png", (48, 1390, 1158, 2268))
    crown = crop_card(cap / "ranks.png", (48, 1206, 1158, 1840))
    groceries = crop_card(cap / "groceries.png", (48, 1135, 1158, 1800))
    float_card(img, tasks, (600, 1180), 7, 0.92)
    float_card(img, groceries, (760, 2330), -5, 0.78, 0.92)
    float_card(img, crown, (w - 610, 1060), -7, 0.92)
    o = orb(cap / "poppins.png", 760)
    glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse((w - 1150, 1790, w - 250, 2690), fill=(236, 110, 170, 110))
    img = Image.alpha_composite(img, glow.filter(ImageFilter.GaussianBlur(140)))
    img.alpha_composite(o, (w - 1080, 1860))

    # --- lockup, inside the visible window ---
    icon_size = 400
    icon = rounded(Image.open(ICON).convert("RGBA").resize((icon_size, icon_size), Image.LANCZOS), int(icon_size * 0.2237))
    halo = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    hy = 560
    ImageDraw.Draw(halo).ellipse((cx - 420, hy - 260, cx + 420, hy + icon_size + 260), fill=(255, 150, 90, 70))
    img = Image.alpha_composite(img, halo.filter(ImageFilter.GaussianBlur(120)))
    sh = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((cx - icon_size // 2, hy + 30, cx + icon_size // 2, hy + icon_size + 30),
                                         radius=int(icon_size * 0.2237), fill=(0, 0, 0, 150))
    img = Image.alpha_composite(img, sh.filter(ImageFilter.GaussianBlur(36)))
    img.alpha_composite(icon, (cx - icon_size // 2, hy))

    d = ImageDraw.Draw(img)
    f_word = ImageFont.truetype(XB, 330)
    chore_w = d.textlength("chore", font=f_word)
    maxx_w = d.textlength("maxx", font=f_word)
    total = chore_w + maxx_w
    ty = hy + icon_size + 90
    x0 = cx - total / 2
    # soft shadow under the wordmark
    ws = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    wd = ImageDraw.Draw(ws)
    wd.text((x0, ty + 14), "chore", font=f_word, fill=(0, 0, 0, 140))
    wd.text((x0 + chore_w, ty + 14), "maxx", font=f_word, fill=(0, 0, 0, 140))
    img = Image.alpha_composite(img, ws.filter(ImageFilter.GaussianBlur(18)))
    d = ImageDraw.Draw(img)
    d.text((x0, ty), "chore", font=f_word, fill=GOLD)
    d.text((x0 + chore_w, ty), "maxx", font=f_word, fill=CORAL)
    wb = d.textbbox((x0, ty), "choremaxx", font=f_word)

    f_tag = ImageFont.truetype(SB, 112)
    tag = "The calm OS for your household"
    tw = d.textlength(tag, font=f_tag)
    d.text((cx - tw / 2, wb[3] + 70), tag, font=f_tag, fill=CREAM)
    return img.convert("RGB")



def wordmark(d, x, y, size):
    f = ImageFont.truetype(XB, size)
    cw = d.textlength("chore", font=f)
    d.text((x, y), "chore", font=f, fill=GOLD)
    d.text((x + cw, y), "maxx", font=f, fill=CORAL)
    return d.textbbox((x, y), "choremaxx", font=f)


def phone_frame(path, width, radius=90, bezel=14):
    shot = Image.open(path).convert("RGB")
    h = round(shot.height * width / shot.width)
    shot = rounded(shot.resize((width, h), Image.LANCZOS), radius)
    frame = Image.new("RGBA", (width + bezel * 2, h + bezel * 2), (0, 0, 0, 0))
    ImageDraw.Draw(frame).rounded_rectangle((0, 0, frame.width - 1, frame.height - 1), radius=radius + bezel,
                                            fill=(12, 8, 7, 255), outline=(130, 104, 86, 255), width=3)
    frame.alpha_composite(shot, (bezel, bezel))
    return frame


# Search results, 3840 x 2560 (3:2). iPhone shows about the centre 1540 x 1030
# (x 1150-2690, y 765-1795); iPad shows about 2168 x 1030. Everything that matters lives
# in the iPhone window; the rest is background and side cards.
SW, SH = 3840, 2560
WIN = (1150, 765, 2690, 1795)


def compose_search(cap):
    w, h = SW, SH
    img = background(w, h)
    # lift the whole field a little so the band behind the window glows
    glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse((WIN[0] - 200, WIN[1] - 300, WIN[2] + 200, WIN[3] + 300), fill=(236, 150, 86, 60))
    img = Image.alpha_composite(img, glow.filter(ImageFilter.GaussianBlur(200)))

    # side cards for iPad / larger views
    float_card(img, crop_card(cap / "ranks.png", (48, 1206, 1158, 1840)), (520, 1290), 7, 0.72, 0.9)
    float_card(img, crop_card(cap / "groceries.png", (48, 1135, 1158, 1800)), (w - 520, 1290), -7, 0.72, 0.9)

    # phone on the right of the window, bleeding past its top and bottom
    ph = phone_frame(cap / "home.png", 560)
    ph = ph.rotate(-6, resample=Image.BICUBIC, expand=True)
    sh = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px, py = 2150, 520
    ImageDraw.Draw(sh).rounded_rectangle((px + 60, py + 80, px + ph.width - 40, py + ph.height), radius=120, fill=(0, 0, 0, 170))
    img = Image.alpha_composite(img, sh.filter(ImageFilter.GaussianBlur(60)))
    img.alpha_composite(ph, (px, py))

    # left column: icon + wordmark, then the line
    d = ImageDraw.Draw(img)
    x0 = WIN[0] + 40
    icon_size = 190
    icon = rounded(Image.open(ICON).convert("RGBA").resize((icon_size, icon_size), Image.LANCZOS), int(icon_size * 0.2237))
    isy = WIN[1] + 110
    ish = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(ish).rounded_rectangle((x0, isy + 16, x0 + icon_size, isy + icon_size + 16), radius=42, fill=(0, 0, 0, 140))
    img = Image.alpha_composite(img, ish.filter(ImageFilter.GaussianBlur(20)))
    img.alpha_composite(icon, (x0, isy))
    d = ImageDraw.Draw(img)
    wb = wordmark(d, x0 + icon_size + 36, isy + 30, 112)

    f_head = ImageFont.truetype(XB, 100)
    head = "Chores, rewards\nand Poppins AI"
    hy = isy + icon_size + 90
    d.multiline_text((x0, hy), head, font=f_head, fill=CREAM, spacing=14)
    hb = d.multiline_textbbox((x0, hy), head, font=f_head, spacing=14)
    f_sub = ImageFont.truetype(SB, 56)
    d.text((x0, hb[3] + 44), "For the whole household", font=f_sub, fill=(226, 196, 158))
    return img.convert("RGB")


if __name__ == "__main__":
    cap, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    what = sys.argv[3] if len(sys.argv) > 3 else "both"
    if what in ("both", "header"):
        base = compose(cap)
        base.save(out / "header-5244x2950.png", optimize=True)
        vis = base.crop((int(BW * 0.24), 0, int(BW * 0.76), int(BH * 0.62)))
        vis.resize((vis.width // 4, vis.height // 4)).save(out / "_header-iphone-preview.png")
    if what in ("both", "search"):
        s = compose_search(cap)
        s.save(out / "search-3840x2560.png", optimize=True)
        s.crop(WIN).resize((770, 515)).save(out / "_search-iphone-preview.png")
        s.crop((836, 765, 3004, 1795)).resize((1084, 515)).save(out / "_search-ipad-preview.png")
        s.resize((960, 640)).save(out / "_search-full-preview.png")
    print("ok")
