# Composes one board per concept: plan, day and end on desktop, plus the day screen on a phone.

from PIL import Image, ImageDraw, ImageFont
names = {"a": "A · Lamplight: the city is the board", "b": "B · Almanac: the season as an atlas plate", "c": "C · Eight Days: one decision a day"}
for k, title in names.items():
    d = [Image.open(f"shots/{k}-{s}-desktop.png").resize((960, 600)) for s in ("plan", "day", "end")]
    p = [Image.open(f"shots/{k}-{s}-phone.png").resize((285, 617)) for s in ("plan", "day", "end")]
    W, H = 960 * 3 + 80, 70 + 600 + 40 + 617 + 30
    im = Image.new("RGB", (W, H), "#ffffff"); dr = ImageDraw.Draw(im)
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 30); small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 20)
    dr.text((20, 18), title, fill="#111", font=font)
    for i, x in enumerate(d):
        im.paste(x, (20 + i * 980, 70)); dr.text((20 + i * 980, 70 + 604), ["1 · plan, while Halden is set up", "2 · a day, with one contextual choice", "3 · the debrief"][i], fill="#555", font=small)
    for i, x in enumerate(p): im.paste(x, (20 + i * 305, 70 + 640))
    dr.text((20 + 3 * 305 + 10, 70 + 640), "phone: plan · day · end", fill="#555", font=small)
    im.save(f"shots/board-{k}.png", optimize=True)
print("boards done")
