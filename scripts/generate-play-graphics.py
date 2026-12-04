"""
Google Play listing graphics: the 512 x 512 app icon and the 1024 x 500 feature graphic.

Same brand treatment as the App Store header (generate-asc-header.py): the app's rust-to-bronze
header gradient, the gold/coral wordmark in Bricolage, the admin's lead slogan.

Usage: python3 scripts/generate-play-graphics.py <out-dir>
"""
import importlib.util
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("hdr", HERE / "generate-asc-header.py")
hdr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hdr)


def icon(out: Path):
    # Play applies its own rounded mask: hand it the full square, no transparency.
    im = Image.open(hdr.ICON).convert("RGB").resize((512, 512), Image.LANCZOS)
    im.save(out / "play-icon-512.png", optimize=True)


def feature(out: Path):
    w, h = 1024, 500
    img = hdr.background(w, h)
    # Lockup on the left two thirds, centred vertically; Play may overlay a play button in the
    # middle only for video, so nothing important sits dead centre-right.
    icon_size = 150
    ic = hdr.rounded(Image.open(hdr.ICON).convert("RGBA").resize((icon_size, icon_size), Image.LANCZOS), 34)
    x0, y0 = 84, 92
    sh = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((x0, y0 + 10, x0 + icon_size, y0 + icon_size + 10), radius=34, fill=(0, 0, 0, 140))
    img = Image.alpha_composite(img, sh.filter(ImageFilter.GaussianBlur(14)))
    img.alpha_composite(ic, (x0, y0))
    d = ImageDraw.Draw(img)
    wb = hdr.wordmark(d, x0 + icon_size + 34, y0 + 18, 96)
    f_head = ImageFont.truetype(hdr.XB, 41)
    d.text((x0, y0 + icon_size + 46), "MAKE CHORES THE GAME OF THE HOUSE", font=f_head, fill=hdr.GOLD)
    f_sub = ImageFont.truetype(hdr.SB, 30)
    d.text((x0, y0 + icon_size + 112), "Tasks, rewards, groceries and Poppins AI for the whole family",
           font=f_sub, fill=hdr.CREAM)
    img.convert("RGB").save(out / "play-feature-1024x500.png", optimize=True)


if __name__ == "__main__":
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    icon(out)
    feature(out)
    print("ok")
