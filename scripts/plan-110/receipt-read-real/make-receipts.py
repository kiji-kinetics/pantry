# Generates synthetic Japanese receipt photos with a known truth, for the
# real-model read check of Plan 110 phase 5. Every shop and T-number is
# made up. Output: <out>/NN.jpg and <out>/truth.json.
import json, math, random, sys, datetime
from PIL import Image, ImageDraw, ImageFont, ImageFilter

out = sys.argv[1]
today = datetime.date.fromisoformat(sys.argv[2])
random.seed(110)
F = "/System/Library/Fonts/ヒラギノ角ゴシック W3.ttc"
B = "/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc"

def font(size, bold=False):
    return ImageFont.truetype(B if bold else F, size)

def yen(n):
    return f"¥{n:,}"

def tnum(i):
    base = f"{(7000000000000 + i * 104729) % 10**13:013d}"
    return "T" + base

def era(d):
    return f"令和{d.year - 2018}年{d.month}月{d.day}日"

R = []
def receipt(**k):
    R.append(k)

d = lambda n: today - datetime.timedelta(days=n)
receipt(shop="スーパーみどり 東町店", t=tnum(1), date=d(3), style="in", ds="slash",
        items=[("国産牛乳 1L", 248, 8), ("無塩バター 450g", 1180, 8), ("卵 10個", 298, 8)], distort=dict(rot=1.5))
receipt(shop="コンビニ ルミエ 駅前店", t=tnum(2), date=d(1), style="in", ds="kanji",
        items=[("おにぎり 鮭", 160, 8), ("緑茶 500ml", 140, 8), ("ゴミ袋 45L", 330, 10), ("電池 単3", 420, 10)], distort=dict(rot=-2.5, blur=0.6))
receipt(shop="かっぱ道具店", t=tnum(3), date=d(7), style="ex", ds="slash",
        items=[("天板 60×40", 3200, 10), ("スケッパー", 680, 10)], distort=dict(rot=0.8))
receipt(shop="製菓材料のサクラ", t=tnum(4), date=d(10), style="ex", ds="dash",
        items=[("グラニュー糖 1kg", 420, 8), ("強力粉 2.5kg", 1150, 8), ("ドライイースト", 380, 8)], distort=dict(rot=-1, noise=12))
receipt(shop="ドラッグ ひかり 本店", t=tnum(5), date=d(2), style="in", ds="slash",
        items=[("ハンドソープ 詰替", 398, 10), ("ゴム手袋 M", 548, 10), ("のど飴", 198, 8)], discount=("割引 ハンドソープ", -40, 10), distort=dict(rot=3, blur=0.9))
receipt(shop="100円ショップ ポポ", t=tnum(6), date=d(5), style="ex", ds="slash",
        items=[("ラッピング袋", 100, 10), ("シール", 100, 10), ("リボン", 100, 10), ("紙ナプキン", 100, 10)], distort=dict(rot=-0.5))
receipt(shop="八百屋 まるやま", t=None, date=d(4), style="none", ds="short",
        items=[("いちご", 680, 8), ("レモン 2個", 200, 8)], distort=dict(rot=2, contrast=0.6))
receipt(shop="Coffee Supply TOKYO", t=tnum(8), date=d(12), style="in", ds="iso", english=True,
        items=[("Espresso beans 1kg", 3980, 8), ("Paper filters", 450, 10)], distort=dict(rot=-1.2))
receipt(shop="ホームセンター ツクル", t=tnum(9), date=d(20), style="in", ds="slash",
        items=[("ビス 50本", 298, 10), ("養生テープ", 248, 10), ("軍手 5双", 398, 10), ("バケツ", 598, 10), ("洗剤", 328, 10), ("スポンジ 3個", 198, 10), ("ほうき", 1280, 10), ("ちりとり", 498, 10)], distort=dict(rot=1, blur=0.5))
receipt(shop="牛乳販売店 あおば", t=tnum(10), date=d(1), style="in", ds="era",
        items=[("ジャージー牛乳 900ml×6", 2160, 8)], distort=dict(rot=-3.5))
receipt(shop="スーパーみどり 東町店", t=tnum(1), date=d(8), style="in", ds="slash",
        items=[("生クリーム 200ml", 398, 8), ("クリームチーズ", 498, 8), ("食器用洗剤", 218, 10)], distort=dict(rot=-2, noise=18))
receipt(shop="紙と包装のヤマト", t=tnum(12), date=d(15), style="ex", ds="kanji",
        items=[("ケーキ箱 6号 ×50", 4500, 10), ("保冷剤 ×100", 1800, 10)], distort=dict(rot=0.4))
receipt(shop="コンビニ ルミエ 駅前店", t=tnum(2), date=d(6), style="in", ds="kanji",
        items=[("サンドイッチ", 380, 8), ("コピー用紙", 550, 10)], distort=dict(rot=4, blur=1.2, contrast=0.7))
receipt(shop="フルーツのはやし", t=tnum(14), date=d(90), style="in", ds="slash",
        items=[("マンゴー", 1980, 8), ("ブルーベリー", 798, 8)], distort=dict(rot=-1))
receipt(shop="酒井商店", t=None, date=d(9), style="in", ds="slash",
        items=[("みりん 1L", 598, 8), ("料理酒 1L", 398, 8)], distort=dict(rot=1.8))
receipt(shop="製菓材料のサクラ", t=tnum(4), date=d(2), style="ex", ds="dash",
        items=[("アーモンドプードル 1kg", 2680, 8), ("製菓用チョコ 1kg", 2380, 8), ("OPP袋 100枚", 480, 10)], distort=dict(rot=2.2, blur=0.7))
receipt(shop="かっぱ道具店", t=tnum(3), date=d(25), style="ex", ds="slash",
        items=[("ケーキ型 18cm", 2400, 10)], distort=dict(rot=-0.7, noise=25, contrast=0.65))
receipt(shop="スーパーみどり 東町店", t=tnum(1), date=d(3), style="in", ds="slash",
        items=[("国産牛乳 1L", 248, 8), ("無塩バター 450g", 1180, 8), ("卵 10個", 298, 8)], distort=dict(rot=-4, blur=0.8), dup_of=0)
receipt(shop="ガス器具のミヤタ", t=tnum(19), date=d(18), style="in", ds="era",
        items=[("ガスホース交換", 8800, 10)], distort=dict(rot=1.1))
receipt(shop="ドラッグ ひかり 本店", t=tnum(5), date=d(11), style="in", ds="slash",
        items=[("キッチンペーパー", 298, 10), ("アルコール除菌 1L", 980, 10)], distort=dict(rot=-2.8))
receipt(shop="花のアトリエ ソラ", t=tnum(21), date=d(4), style="in", ds="kanji",
        items=[("店内用 生花", 3300, 10)], distort=dict(rot=0.3))
receipt(shop="スーパーみどり 東町店", t=tnum(1), date=d(1), style="in", ds="slash",
        items=[("薄力粉 1kg", 298, 8), ("グラニュー糖 1kg", 268, 8), ("ラップ 30m", 238, 10), ("アルミホイル", 198, 10)], distort=dict(rot=5, blur=1.5, noise=20, contrast=0.6))

def lines_of(r):
    rates = {}
    items = list(r["items"]) + ([r["discount"]] if "discount" in r else [])
    for name, price, rate in items:
        rates[rate] = rates.get(rate, 0) + price
    out = []
    for rate in sorted(rates, reverse=True):
        base = rates[rate]
        if r["style"] == "ex":
            tax = base * rate // 100
            out.append(dict(ratePercent=rate, amount=base + tax, tax=tax, base=base))
        else:
            tax = base * rate // (100 + rate)
            out.append(dict(ratePercent=rate, amount=base, tax=tax if r["style"] == "in" else None, base=base))
    return out

def date_text(r):
    dd = r["date"]
    return {"slash": dd.strftime("%Y/%m/%d") + " 14:32", "kanji": f"{dd.year}年{dd.month}月{dd.day}日(土) 09:15",
            "dash": dd.strftime("%Y-%m-%d %H:%M").replace("00:00", "11:08"), "era": era(dd), "iso": dd.isoformat() + " 10:41",
            "short": dd.strftime("%y.%m.%d")}[r["ds"]]

def draw(r, i):
    W = 900
    lines = lines_of(r)
    total = sum(l["amount"] for l in lines)
    rows = []
    en = r.get("english")
    rows.append(("C", r["shop"], 44, True))
    rows.append(("C", "TEL 03-0000-" + f"{1000 + i * 37:04d}", 26, False))
    if r["t"]:
        rows.append(("C", ("Registration No. " if en else "登録番号 ") + r["t"], 26, False))
    rows.append(("C", "Receipt" if en else "領 収 書", 36, True))
    rows.append(("L", date_text(r) + ("" if en else f"  レジ{1 + i % 3}"), 28, False))
    rows.append(("HR",))
    for name, price, rate in r["items"]:
        mark = "*" if rate == 8 else " "
        rows.append(("LR", f"{mark}{name}", yen(price), 30))
    if "discount" in r:
        name, price, rate = r["discount"]
        rows.append(("LR", f" {name}", "-" + yen(-price), 30))
    rows.append(("HR",))
    if r["style"] == "ex":
        rows.append(("LR", "Subtotal" if en else "小計", yen(sum(l["base"] for l in lines)), 30))
        for l in lines:
            rows.append(("LR", f"({l['ratePercent']}%対象 {yen(l['base'])})", "", 26))
            rows.append(("LR", f"  外税{l['ratePercent']}%", yen(l["tax"]), 28))
    rows.append(("LR", "TOTAL" if en else "合計", yen(total), 44))
    if r["style"] == "in":
        for l in lines:
            if en:
                rows.append(("LR", f"({l['ratePercent']}% taxable {yen(l['amount'])}", f"incl. tax {yen(l['tax'])})", 26))
            else:
                rows.append(("LR", f"({l['ratePercent']}%対象 {yen(l['amount'])}", f"内消費税 {yen(l['tax'])})", 26))
    paid = (total // 1000 + 1) * 1000
    rows.append(("LR", "Cash" if en else "お預り", yen(paid), 28))
    rows.append(("LR", "Change" if en else "お釣り", yen(paid - total), 28))
    if any(l["ratePercent"] == 8 for l in lines):
        rows.append(("L", "* reduced rate item" if en else "*印は軽減税率(8%)対象商品", 24, False))
    rows.append(("C", "Thank you" if en else "ありがとうございました", 26, False))
    h = 140 + sum(70 if x[0] == "C" and x[2] >= 40 else (24 if x[0] == "HR" else 52) for x in rows)
    paper = Image.new("L", (W, h), 246)
    g = ImageDraw.Draw(paper)
    y = 70
    for x in rows:
        if x[0] == "HR":
            g.line((50, y + 10, W - 50, y + 10), fill=60, width=2); y += 24; continue
        if x[0] == "LR":
            _, left, right, size = x
            f = font(size, size >= 40)
            g.text((60, y + size), left, font=f, fill=25, anchor="ls")
            tw = g.textlength(right, font=f)
            g.text((W - 60 - tw, y + size), right, font=f, fill=25, anchor="ls")
            y += 70 if size >= 40 else 52; continue
        kind, text, size, bold = x
        f = font(size, bold)
        tw = g.textlength(text, font=f)
        g.text(((W - tw) / 2 if kind == "C" else 60, y + size), text, font=f, fill=25, anchor="ls")
        y += 70 if size >= 40 else 52
    dist = r.get("distort", {})
    img = paper.convert("RGB")
    bg = Image.new("RGB", (W + 400, h + 400), (92, 84, 74))
    bg.paste(img, (200, 200))
    if dist.get("contrast"):
        from PIL import ImageEnhance
        bg = ImageEnhance.Contrast(bg).enhance(dist["contrast"])
    bg = bg.rotate(dist.get("rot", 0), resample=Image.BICUBIC, fillcolor=(92, 84, 74))
    if dist.get("noise"):
        import random as rr
        px = bg.load()
        for _ in range(bg.size[0] * bg.size[1] // 6):
            a, b = rr.randrange(bg.size[0]), rr.randrange(bg.size[1])
            v = rr.randint(-dist["noise"], dist["noise"])
            p = px[a, b]
            px[a, b] = tuple(max(0, min(255, c + v)) for c in p)
    if dist.get("blur"):
        bg = bg.filter(ImageFilter.GaussianBlur(dist["blur"]))
    bg.save(f"{out}/{i + 1:02d}.jpg", quality=82)
    return dict(file=f"{i + 1:02d}.jpg", bookDate=r["date"].isoformat(), counterparty=r["shop"],
                registrationNumber=r["t"], lines=[dict(ratePercent=l["ratePercent"], amount=l["amount"], tax=l["tax"]) for l in lines],
                total=total, duplicateOf=(f"{r['dup_of'] + 1:02d}.jpg" if "dup_of" in r else None))

truth = [draw(r, i) for i, r in enumerate(R)]
json.dump(dict(today=today.isoformat(), receipts=truth), open(f"{out}/truth.json", "w"), ensure_ascii=False, indent=1)
print(len(truth))
