# Void Marks — the notation the structure was labelled in. uv run --with fonttools --with brotli python type/marks.py
# It is a cipher, not decoration: a letter is its number (A=1 … Z=26) in binary, read down a scratched stem: a long cut is 1,
# a nick is 0; vowels have a second stem. A digit is that many cuts across a line; zero is the empty triangle.
import math, os, random
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
R = random.Random(11)
j = lambda a: R.uniform(-a, a)

def cut(pen, x0, y0, x1, y1, w=54):               # one scratch: heavier where the tool went in, never quite straight
    L = math.hypot(x1 - x0, y1 - y0) or 1; nx, ny = -(y1 - y0) / L, (x1 - x0) / L
    a, b, m = w * R.uniform(.46, .60), w * R.uniform(.20, .38), j(7)
    mx, my = (x0 + x1) / 2 + nx * m, (y0 + y1) / 2 + ny * m; c = (a + b) / 2
    P = [(x0 + nx * a, y0 + ny * a), (mx + nx * c, my + ny * c), (x1 + nx * b, y1 + ny * b), (x1 - nx * b, y1 - ny * b), (mx - nx * c, my - ny * c), (x0 - nx * a, y0 - ny * a)]
    pen.moveTo(tuple(map(round, P[0]))); [pen.lineTo(tuple(map(round, p))) for p in P[1:]]; pen.closePath()

def letter(n, vowel):
    p = TTGlyphPen(None); x = 230 if not vowel else 180
    cut(p, x + j(10), 716 + j(16), x + j(10), -14 + j(16), 56)
    if vowel: cut(p, x + 150 + j(8), 700 + j(20), x + 150 + j(8), 10 + j(20), 44)
    for i in range(5):
        y = 640 - i * 142 + j(12)
        if n >> (4 - i) & 1:
            s = 1 if i % 2 == 0 else -1
            cut(p, x - s * 30, y - 14, x + s * (225 if not vowel else 270) * R.uniform(.86, 1.04), y + 26 + j(14), 50)
        else: cut(p, x - 34, y, x + 34, y + j(8), 34)
    return p.glyph(), 520 if not vowel else 580

def digit(n):
    p = TTGlyphPen(None)
    if n == 0:
        cut(p, 70, 40, 270, 640); cut(p, 260, 650, 470, 34); cut(p, 60, 36, 480, 44); return p.glyph(), 540
    w = 90 + n * 62
    cut(p, 40, 330 + j(10), 40 + w, 344 + j(10), 44)
    for i in range(n):
        t = 95 + i * 62 + j(6); h = 270 if i % 5 != 4 else 350
        cut(p, t + j(10), 340 + h, t + 14 + j(10), 340 - h, 46)
    return p.glyph(), w + 90

def lines(adv, *L):
    p = TTGlyphPen(None); [cut(p, *l) for l in L]; return p.glyph(), adv
G = {'.notdef': lines(500, (60, 0, 440, 700)), 'space': (TTGlyphPen(None).glyph(), 330)}
C = {32: 'space', 160: 'space'}
for i in range(26):
    c = chr(65 + i); G[c] = letter(i + 1, c in 'AEIOU'); C[65 + i] = C[97 + i] = c
for n in range(10): G[f'd{n}'] = digit(n); C[48 + n] = f'd{n}'
for name, codes, g in [
    ('stop', '.·', lines(250, (90, 60, 150, 0, 90))), ('comma', ',;', lines(250, (150, 80, 80, -120, 70))),
    ('colon', ':', lines(280, (100, 520, 170, 470, 90), (100, 110, 170, 60, 90))), ('slash', '/', lines(420, (90, -60, 330, 760))),
    ('dash', '-—–−', lines(520, (60, 330, 460, 350))), ('plus', '+', lines(520, (60, 330, 460, 350), (250, 540, 270, 140))),
    ('tick', "'’‘", lines(200, (80, 720, 110, 520)))]:
    G[name] = g
    for ch in codes: C[ord(ch)] = name
order = list(G)
fb = FontBuilder(1000, isTTF=True); fb.setupGlyphOrder(order); fb.setupCharacterMap(C)
fb.setupGlyf({k: v[0] for k, v in G.items()}); fb.setupHorizontalMetrics({k: (v[1], 0) for k, v in G.items()})
fb.setupHorizontalHeader(ascent=900, descent=-250); fb.setupOS2(sTypoAscender=900, sTypoDescender=-250, usWinAscent=900, usWinDescent=250)
fb.setupNameTable({'familyName': 'Void Marks', 'styleName': 'Regular'}); fb.setupPost()
fb.font.flavor = 'woff2'
out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'src/fonts/VoidMarks.woff2'); fb.save(out); print(out, os.path.getsize(out))
