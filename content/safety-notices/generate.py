"""สร้างป้ายประกาศในรถ (1920x1080) — pictogram วาดเองทั้งหมด"""
import asyncio, pathlib
from playwright.async_api import async_playwright

W = "#ffffff"
LIMB = 30
OUT = pathlib.Path("out"); OUT.mkdir(exist_ok=True)
FONTS = pathlib.Path("fonts.css").read_text()

def line(pts, w=LIMB, c=W):
    d = "M" + " L".join(f"{x},{y}" for x, y in pts)
    return f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>'

def person(x, y, s=1.0, arm_l=None, arm_r=None, leg_l=None, leg_r=None, c=W):
    """คนยืน: (x,y)=คอ · แขน/ขา = รายการจุดสัมพัทธ์จากไหล่/สะโพก"""
    k = lambda pts, ox, oy: [(x + ox * s + px * s, y + oy * s + py * s) for px, py in pts]
    head = f'<circle cx="{x}" cy="{y - 42 * s}" r="{30 * s}" fill="{c}"/>'
    torso = line([(x, y + 4 * s), (x, y + 112 * s)], 52 * s, c)
    arm_l = arm_l or [(0, 0), (-22, 60), (-26, 112)]
    arm_r = arm_r or [(0, 0), (22, 60), (26, 112)]
    leg_l = leg_l or [(0, 0), (-10, 80), (-12, 160)]
    leg_r = leg_r or [(0, 0), (10, 80), (12, 160)]
    parts = [head, torso,
             line(k(arm_l, -30, 14), LIMB * s, c), line(k(arm_r, 30, 14), LIMB * s, c),
             line(k(leg_l, -14, 130), 34 * s, c), line(k(leg_r, 14, 130), 34 * s, c)]
    return "".join(parts)

def prohibit(cx=200, cy=200, r=172):
    return (f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="#E53935" stroke-width="30"/>'
            f'<line x1="{cx - r * .707}" y1="{cy - r * .707}" x2="{cx + r * .707}" y2="{cy + r * .707}" stroke="#E53935" stroke-width="30" stroke-linecap="round"/>')

# ─── pictograms (viewBox 0 0 400 400) ───────────────────────────
def pic_doors():
    door = lambda x: (f'<rect x="{x}" y="40" width="120" height="320" rx="10" fill="none" stroke="{W}" stroke-width="16"/>'
                      f'<rect x="{x + 24}" y="74" width="72" height="120" rx="8" fill="{W}" opacity=".35"/>')
    return door(52) + door(228) + person(200, 150, .95) + prohibit()

def pic_hold():
    rail = line([(40, 46), (360, 46)], 16)
    strap = (line([(250, 46), (250, 108)], 12) +
             f'<circle cx="250" cy="134" r="26" fill="none" stroke="{W}" stroke-width="12"/>')
    p = person(190, 180, .95, arm_r=[(0, 0), (34, -40), (58, -92)])
    return rail + strap + p

def pic_belongings():
    seat = (line([(70, 250), (250, 250)], 26) + line([(250, 250), (270, 110)], 26) +
            line([(90, 250), (90, 330)], 18) + line([(230, 250), (230, 330)], 18))
    bag = (f'<rect x="100" y="168" width="110" height="78" rx="14" fill="{W}"/>'
           f'<path d="M128 170 v-18 a10 10 0 0 1 10 -10 h34 a10 10 0 0 1 10 10 v18" fill="none" stroke="{W}" stroke-width="12"/>')
    # แว่นขยาย
    mag = (f'<circle cx="300" cy="200" r="46" fill="none" stroke="#FFD54F" stroke-width="18"/>'
           + line([(334, 234), (372, 272)], 22, "#FFD54F"))
    return seat + bag + mag

def pic_food():
    cup = (f'<path d="M140 150 h120 l-14 190 a12 12 0 0 1 -12 11 h-68 a12 12 0 0 1 -12 -11 z" fill="{W}"/>'
           f'<rect x="128" y="126" width="144" height="30" rx="8" fill="{W}"/>'
           + line([(214, 128), (236, 56), (272, 56)], 14))
    return cup + prohibit()

def pic_phone():
    ph = (f'<rect x="132" y="84" width="128" height="232" rx="22" fill="{W}"/>'
          f'<rect x="148" y="112" width="96" height="164" rx="6" fill="#0E6E64"/>'
          f'<circle cx="196" cy="294" r="9" fill="#0E6E64"/>')
    waves = "".join(f'<path d="M{282 + i * 26} {160 - i * 14} a{56 + i * 26} {56 + i * 26} 0 0 1 0 {80 + i * 28}" fill="none" stroke="{W}" stroke-width="14" stroke-linecap="round"/>' for i in range(2))
    return ph + waves + prohibit()

def pic_priority():
    # ผู้สูงอายุถือไม้เท้า (หลังโค้ง) + สตรีมีครรภ์
    elder = (f'<circle cx="122" cy="96" r="27" fill="{W}"/>' +
             line([(130, 136), (118, 240)], 46) +
             line([(126, 150), (160, 196), (186, 210)], 28) + line([(190, 196), (196, 352)], 14) +
             line([(110, 238), (98, 300), (96, 352)], 32) + line([(126, 238), (142, 300), (150, 352)], 32))
    preg = (f'<circle cx="282" cy="96" r="27" fill="{W}"/>' +
            f'<path d="M266 130 h30 q8 0 10 10 q40 34 22 84 q-6 12 -20 12 h-46 z" fill="{W}"/>' +
            line([(266, 150), (250, 210)], 26) +
            line([(272, 234), (268, 352)], 32) + line([(298, 234), (302, 352)], 32))
    heart = '<path d="M200 128 c-30 -22 -44 -36 -44 -56 a22 22 0 0 1 44 -6 a22 22 0 0 1 44 6 c0 20 -14 34 -44 56z" fill="#FF8A80"/>'
    return elder + preg + heart

def pic_wait():
    seat = (line([(60, 280), (190, 280)], 24) + line([(60, 280), (48, 130)], 24) + line([(80, 280), (80, 350)], 16))
    p = (f'<circle cx="130" cy="112" r="28" fill="{W}"/>' + line([(126, 152), (118, 250)], 48) +
         line([(118, 262), (196, 262), (204, 348)], 32) + line([(124, 170), (160, 230), (196, 236)], 28))
    hand = (f'<circle cx="300" cy="200" r="78" fill="#FFD54F"/>'
            f'<text x="300" y="232" text-anchor="middle" font-family="Prompt" font-weight="700" font-size="92" fill="#0E6E64">!</text>')
    return seat + p + hand

NOTICES = [
    ("01-door",       "#1565C0", pic_doors,      "โปรดอย่ายืน|ขวางประตู",          "Please do not stand in front of the doors",
     "เพื่อให้ผู้โดยสารขึ้น-ลงได้สะดวกและปลอดภัย"),
    ("02-hold",       "#0E6E64", pic_hold,       "โปรดจับห่วง|หรือราวจับ",          "Please hold the strap or handrail",
     "ระหว่างรถเคลื่อนที่ เพื่อความปลอดภัยของท่าน"),
    ("03-belongings", "#5E35B1", pic_belongings, "ตรวจสอบสัมภาระ|ก่อนลงจากรถ",      "Please check your belongings before leaving",
     "อย่าลืมกระเป๋า โทรศัพท์ และสิ่งของมีค่า"),
    ("04-no-food",    "#37474F", pic_food,       "งดรับประทานอาหาร|และเครื่องดื่ม",  "No eating or drinking on board",
     "ช่วยกันรักษาความสะอาดภายในรถ"),
    ("05-quiet",      "#0E6E64", pic_phone,      "โปรดลดเสียงโทรศัพท์|และการสนทนา", "Please keep your voice and phone volume low",
     "เพื่อไม่รบกวนผู้โดยสารท่านอื่น"),
    ("06-priority",   "#AD1457", pic_priority,   "โปรดเอื้อเฟื้อที่นั่ง",            "Please offer your seat to those in need",
     "ผู้สูงอายุ สตรีมีครรภ์ ผู้พิการ และเด็ก"),
    ("07-wait-stop",  "#E65100", pic_wait,       "โปรดรอให้รถจอดสนิท|ก่อนลุกจากที่นั่ง", "Please remain seated until the vehicle stops",
     "ป้องกันการล้มขณะรถเบรกหรือเลี้ยว"),
]

def page(color, pic, th, en, sub):
    return f"""<!DOCTYPE html><html><head><meta charset="utf-8"><style>{FONTS}
*{{margin:0;box-sizing:border-box}}
body{{width:1920px;height:1080px;font-family:'Prompt',sans-serif;background:#F4F6F8;display:flex;flex-direction:column}}
main{{flex:1;display:flex;align-items:center;gap:96px;padding:0 120px}}
.tile{{width:620px;height:620px;border-radius:64px;background:{color};flex:none;display:flex;align-items:center;justify-content:center;box-shadow:0 24px 48px rgba(0,0,0,.12)}}
.tile svg{{width:500px;height:500px}}
.txt{{flex:1}}
.bar{{width:120px;height:14px;border-radius:7px;background:{color};margin-bottom:44px}}
h1 span{{display:block;white-space:nowrap}}
h1{{font-weight:700;font-size:104px;line-height:1.25;color:#102027}}
h2{{font-weight:500;font-size:56px;line-height:1.25;color:#455A64;margin-top:28px}}
p{{font-weight:400;font-size:44px;color:#607D8B;margin-top:40px}}
footer{{height:96px;background:{color};color:#fff;display:flex;align-items:center;justify-content:space-between;padding:0 120px;font-size:36px;font-weight:500}}
footer b{{font-weight:700;letter-spacing:4px}}
</style></head><body><main>
<div class="tile"><svg viewBox="0 0 400 400" xmlns="http://www.w3.org/2000/svg">{pic()}</svg></div>
<div class="txt"><div class="bar"></div><h1>{"".join(f"<span>{l}</span>" for l in th.split("|"))}</h1><h2>{en}</h2><p>{sub}</p></div>
</main><footer><span>ขอบคุณที่ใช้บริการ · Thank you for riding with us</span><b>EVT</b></footer></body></html>"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={"width": 1920, "height": 1080})
        for key, color, pic, th, en, sub in NOTICES:
            html = page(color, pic, th, en, sub)
            (OUT / f"{key}.html").write_text(html)
            await pg.set_content(html)
            await pg.evaluate("document.fonts.ready")
            await pg.evaluate("""()=>{const h=document.querySelector('h1'),t=document.querySelector('.txt');let f=104;while(h.scrollWidth>t.clientWidth&&f>60){f-=2;h.style.fontSize=f+'px'}}""")
            await pg.screenshot(path=str(OUT / f"{key}.png"))
        await b.close()

asyncio.run(main())
