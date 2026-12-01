#!/usr/bin/env python3
"""VOID: L.I.N.E typefaces, derived from Archivo (OFL).

  .venv/bin/python build.py            # download (cached), build both fonts, render specimens

VoidDisplay.woff2  Archivo wdth 125, static, with THE LINE (a horizontal band) cut through every glyph.
VoidText.woff2     Archivo variable, limited to wdth 112-125 / wght 300-600, uncut.
"""
import json, subprocess, sys, urllib.request
from pathlib import Path

import pathops
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.ttLib.removeOverlaps import skPathFromGlyph, ttfGlyphFromSkPath
from fontTools.varLib import instancer

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SRC = HERE / "src"
OUT = ROOT / "src" / "fonts"
TTF = SRC / "Archivo[wdth,wght].ttf"
REPO = "https://github.com/google/fonts/raw/main/ofl/archivo/"

# --- the shipped values (font units, UPM 1000, cap height 686) ---
DISPLAY_WDTH = 125
DISPLAY_WGHT = 600
CUT_Y = 326          # bottom of THE LINE
CUT_H = 48           # thickness of THE LINE
TEXT_WDTH = (112, 125, 125)   # min, default, max
TEXT_WGHT = (300, 400, 600)

# Glyphs that live inside the band: cutting would erase them, so they stay whole.
NO_CUT = {"hyphen", "endash", "emdash", "periodcentered", "minus", "equal", "plus",
          "bullet", "uni00AD", "hyphentwo", "figuredash", "logicalnot", "plusminus",
          "multiply", "divide", "asciitilde", "less", "greater"}
MAX_LOSS = 0.35      # safety net: never remove more than this share of a glyph's ink

UNICODES = (list(range(0x20, 0x7F)) + list(range(0xA0, 0x100)) +
            [0x2013, 0x2014, 0x2018, 0x2019, 0x201A, 0x201C, 0x201D, 0x201E,
             0x2022, 0x2026, 0x2039, 0x203A, 0x2212, 0x20AC])


def fetch():
    SRC.mkdir(exist_ok=True)
    for name in (TTF.name, "OFL.txt"):
        p = SRC / name
        if not p.exists():
            url = REPO + urllib.request.quote(name)
            print("download", url)
            urllib.request.urlretrieve(url, p)


def do_subset(font):
    opts = subset.Options()
    opts.layout_features = ["*"]      # keeps kern, tnum, case, zero, frac...
    opts.hinting = False
    opts.drop_tables += ["DSIG"]
    opts.name_IDs = ["*"]
    opts.notdef_outline = True
    s = subset.Subsetter(opts)
    s.populate(unicodes=UNICODES)
    s.subset(font)


def rename(font, family, ps):
    name = font["name"]
    keep = {0, 5, 7, 8, 9, 11, 12, 13, 14}      # copyright, version, credits, license stay verbatim
    for rec in list(name.names):
        if rec.nameID in keep:
            continue
        if rec.nameID < 256 and rec.nameID not in (1, 2, 3, 4, 6, 25):
            name.removeNames(nameID=rec.nameID)
        elif rec.nameID >= 256:   # STAT / fvar instance names: swap the family part only
            rec.string = rec.toUnicode().replace("Archivo", ps if "-" in rec.toUnicode() else family)
    for nid in (1, 2, 3, 4, 6, 25):
        name.removeNames(nameID=nid)
    for nid, s in {1: family, 2: "Regular", 3: f"1.000;VOID;{ps}-Regular",
                   4: family, 6: f"{ps}-Regular"}.items():
        name.setName(s, nid, 3, 1, 0x409)
    if "fvar" in font:
        name.setName(ps, 25, 3, 1, 0x409)
    left = [r for r in name.names if r.nameID not in keep and "Archivo" in r.toUnicode()]
    assert not left, left


def cut_line(font, y0=CUT_Y, h=CUT_H):
    """Boolean-subtract a horizontal band [y0, y0+h] from every glyph."""
    gs = font.getGlyphSet()       # draws composites decomposed
    band = pathops.Path()
    band.moveTo(-5000, y0); band.lineTo(5000, y0); band.lineTo(5000, y0 + h)
    band.lineTo(-5000, y0 + h); band.close()
    glyf, hmtx = font["glyf"], font["hmtx"]
    new = {}
    for g in font.getGlyphOrder():
        if g in NO_CUT:
            continue
        p = skPathFromGlyph(g, gs)
        if not p.area:
            continue
        cut = pathops.op(p, band, pathops.PathOp.DIFFERENCE)
        if (p.area - cut.area) / p.area > MAX_LOSS:
            continue
        if glyf[g].isComposite() or abs(p.area - cut.area) > 0.5:
            new[g] = ttfGlyphFromSkPath(cut)
    for g, glyph in new.items():
        glyf[g] = glyph
        w, _ = hmtx[g]
        hmtx[g] = (w, glyph.xMin if glyph.numberOfContours else 0)
    return len(new)


def build_display(out, wght=DISPLAY_WGHT, y0=CUT_Y, h=CUT_H):
    f = instancer.instantiateVariableFont(TTFont(TTF), {"wdth": DISPLAY_WDTH, "wght": wght})
    do_subset(f)
    n = cut_line(f, y0, h)
    for t in ("STAT",):
        if t in f:
            del f[t]
    rename(f, "Void Display", "VoidDisplay")
    f.flavor = "woff2"
    f.save(out)
    return n


def build_text(out):
    f = instancer.instantiateVariableFont(TTFont(TTF), {"wdth": TEXT_WDTH, "wght": TEXT_WGHT})
    do_subset(f)
    rename(f, "Void Text", "VoidText")
    f.flavor = "woff2"
    f.save(out)


def report(path):
    f = TTFont(path)
    feats = {t: sorted({r.FeatureTag for r in f[t].table.FeatureList.FeatureRecord})
             for t in ("GSUB", "GPOS") if t in f}
    axes = [(a.axisTag, a.minValue, a.defaultValue, a.maxValue) for a in f["fvar"].axes] if "fvar" in f else None
    print(f"{path.name}: {path.stat().st_size} bytes, {len(f.getGlyphOrder())} glyphs, "
          f"name={f['name'].getDebugName(4)}, axes={axes}, features={feats}")
    assert "tnum" in feats["GSUB"], "tnum lost"
    assert "kern" in feats["GPOS"], "kern lost"


SPEC_CSS = """
@font-face{font-family:'Void Display';src:url('../src/fonts/VoidDisplay.woff2') format('woff2');font-weight:400;font-display:block}
@font-face{font-family:'Void Text';src:url('../src/fonts/VoidText.woff2') format('woff2');font-weight:300 600;font-stretch:112% 125%;font-display:block}
html,body{margin:0;background:#050507;color:#ECEAE4}
body{padding:56px 72px;box-sizing:border-box;width:1728px;height:1000px;overflow:hidden}
.d,.t{width:max-content}
.d{font-family:'Void Display';line-height:1;margin:0 0 30px;text-transform:uppercase;white-space:nowrap}
.t{font-family:'Void Text';font-stretch:125%;margin:0 0 34px;white-space:nowrap}
.k{font-family:'Void Text';font-size:11px;letter-spacing:.18em;text-transform:uppercase;font-weight:400;font-stretch:125%;color:#8d8a84;margin:0 0 12px}
.acc{color:#E5483B}
hr{border:0;border-top:1px solid #2a2a2e;margin:0 0 26px}
.row{display:flex;gap:64px}
"""

SPEC_DISPLAY = """<!doctype html><meta charset=utf-8><style>{css}</style><body>
<p class=k>Void Display &middot; Archivo wdth 125 &middot; the line cut at y {y0}&ndash;{y1}</p>
<p class=d id=w12 style="font-size:12px;letter-spacing:.32em">VOID: L.I.N.E</p>
<p class=d id=w120 style="font-size:120px;letter-spacing:.02em">VOID<span class=acc>:</span> L.I.N.E</p>
<p class=d id=loc style="font-size:48px;letter-spacing:.06em">LOCATION INDEX: NULL ENTRY</p>
<p class=d id=you style="font-size:40px;letter-spacing:.04em">YOU WERE NOT SUPPOSED TO BE HERE.</p>
<div class="row d" id=words style="font-size:56px;letter-spacing:.08em"><span>THE LINE</span><span>CONTACT</span><span class=acc>HELD</span><span>ALONE</span></div>
<hr>
<p class=d id=az style="font-size:48px;letter-spacing:.04em">ABCDEFGHIJKLMNOPQRSTUVWXYZ</p>
<p class=d id=num style="font-size:48px;letter-spacing:.04em">0123456789 &nbsp;&middot; &mdash; &ndash; &rsquo; &ldquo; &rdquo; &hellip; / : . , - + = ? !</p>
<p class=d id=lc style="font-size:40px;letter-spacing:.02em;text-transform:none">abcdefghijklmnopqrstuvwxyz &nbsp;&Aacute;&Eacute;&Ntilde;&Uuml; &aacute;&eacute;&ntilde;&uuml;</p>
</body>"""

SPEC_TEXT = """<!doctype html><meta charset=utf-8><style>{css}</style><body>
<p class=k>Void Text &middot; Archivo wdth 112&ndash;125 &middot; wght 300&ndash;600</p>
<p class=t id=lab style="font-size:11px;letter-spacing:.18em;text-transform:uppercase;font-weight:500">FILE 0/4 &middot; CLASSIFICATION: NONE EXISTS</p>
<p class=t id=lab2 style="font-size:11px;letter-spacing:.18em;text-transform:uppercase;font-weight:400;color:#8d8a84">LOCATION INDEX: NULL ENTRY &nbsp;&middot;&nbsp; <span class=acc>THE LINE IS HELD</span></p>
<hr>
<p class=t id=ro style="font-size:13px;font-variant-numeric:tabular-nums;font-weight:400;white-space:pre">DIST 1.42 km  ALT 260 m  SIGNAL 0.0045 Hz</p>
<p class=t id=ro2 style="font-size:13px;font-variant-numeric:tabular-nums;font-weight:400;white-space:pre">DIST 0.08 km  ALT 111 m  SIGNAL 9.1170 Hz</p>
<hr>
<p class=t id=body style="font-size:15px;font-weight:400;font-stretch:112%">This record was never filed. You are reading it anyway.</p>
<p class=t id=sent style="font-size:20px;font-weight:400;font-stretch:118%">It drew a line across the dark. Not to leave. So it could be found.</p>
<hr>
<p class=k>weights 300 / 400 / 500 / 600 at wdth 125, 32 px</p>
<p class=t style="font-size:32px;font-weight:300">300 It drew a line across the dark. 0123456789</p>
<p class=t style="font-size:32px;font-weight:400">400 It drew a line across the dark. 0123456789</p>
<p class=t style="font-size:32px;font-weight:500">500 It drew a line across the dark. 0123456789</p>
<p class=t style="font-size:32px;font-weight:600">600 It drew a line across the dark. 0123456789</p>
<p class=t style="font-size:32px;font-weight:400;font-stretch:112%">wdth 112 It drew a line across the dark. 0123456789</p>
</body>"""

RENDER_JS = r"""
import { chromium } from 'playwright';
import fs from 'node:fs';
const jobs = JSON.parse(process.argv[1]);
const b = await chromium.launch({ channel: 'chrome' });
const page = await b.newPage({ viewport: { width: 1728, height: 1000 }, deviceScaleFactor: 2 });
const out = {};
for (const j of jobs) {
  await page.goto('file://' + j.html);
  await page.evaluate(() => document.fonts.ready);
  out[j.png] = await page.evaluate(() => {
    const m = (fam, s, css) => { const e = document.createElement('span'); e.style.cssText = `font-family:'${fam}';font-size:100px;position:absolute;white-space:pre;${css||''}`; e.textContent = s; document.body.appendChild(e); const w = e.getBoundingClientRect().width; e.remove(); return w; };
    const r = {};
    for (const fam of ['Void Display', 'Void Text']) {
      r[fam] = {
        loaded: document.fonts.check(`100px '${fam}'`) && [...document.fonts].some(f => f.family.replace(/'|"/g,'') === fam && f.status === 'loaded'),
        tnum: [m(fam, '0000', 'font-variant-numeric:tabular-nums'), m(fam, '1111', 'font-variant-numeric:tabular-nums')],
        kern: [m(fam, 'AVATAR', 'font-kerning:normal'), m(fam, 'AVATAR', 'font-kerning:none')],
      };
    }
    return r;
  });
  await page.screenshot({ path: j.png });
  for (const id of j.crops || []) {
    const el = await page.$('#' + id);
    if (el) await el.screenshot({ path: j.cropdir + '/' + id + '.png' });
  }
}
await b.close();
console.log(JSON.stringify(out, null, 1));
"""


def render(jobs):
    r = subprocess.run(["node", "--input-type=module", "-e", RENDER_JS, json.dumps(jobs)],
                       cwd=ROOT, capture_output=True, text=True)
    if r.returncode:
        sys.exit(r.stderr)
    return json.loads(r.stdout)


def specimens(cropdir=None):
    jobs = []
    for name, tpl, crops in (("display", SPEC_DISPLAY, ["w12", "w120", "loc", "words", "az", "num", "lc"]),
                             ("text", SPEC_TEXT, ["lab", "ro", "ro2", "body", "sent"])):
        html = HERE / f"specimen-{name}.html"
        html.write_text(tpl.format(css=SPEC_CSS, y0=CUT_Y, y1=CUT_Y + CUT_H))
        j = {"html": str(html), "png": str(HERE / f"specimen-{name}.png")}
        if cropdir:
            Path(cropdir).mkdir(parents=True, exist_ok=True)
            j |= {"crops": crops, "cropdir": str(cropdir)}
        jobs.append(j)
    res = render(jobs)
    for png, r in res.items():
        print(Path(png).name, r)
        fam = "Void Display" if "display" in png else "Void Text"
        for v in [r[fam]]:
            assert v["loaded"], f"{fam} did not load"
            assert abs(v["tnum"][0] - v["tnum"][1]) < 0.01, "tnum not tabular"
            assert v["kern"][0] != v["kern"][1], f"{fam} kerning inactive"


def main():
    fetch()
    OUT.mkdir(exist_ok=True)
    n = build_display(OUT / "VoidDisplay.woff2")
    print(f"cut {n} glyphs at y {CUT_Y}..{CUT_H + CUT_Y}")
    build_text(OUT / "VoidText.woff2")
    ofl = (SRC / "OFL.txt").read_text()
    (OUT / "OFL.txt").write_text(
        "Void Display and Void Text are Modified Versions of Archivo, derived for VOID: L.I.N.E "
        "(instanced at wdth 125 / limited to wdth 112-125, wght 300-600; Void Display has a "
        f"horizontal band cut through every glyph at y {CUT_Y}-{CUT_Y + CUT_H}). "
        "Source: https://github.com/google/fonts/tree/main/ofl/archivo\n\n" + ofl)
    for p in ("VoidDisplay.woff2", "VoidText.woff2"):
        report(OUT / p)
    specimens(sys.argv[1] if len(sys.argv) > 1 else None)


if __name__ == "__main__":
    main()
