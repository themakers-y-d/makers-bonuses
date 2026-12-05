#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""style-maker kit: the tested plumbing for animation and sound over a talking-head reel.

Always run it with the Python inside the studio folder:
  mac      ~/reel-studio/.venv/bin/python        kit.py <command> ...
  windows  ~/reel-studio/.venv/Scripts/python.exe kit.py <command> ...

Commands
  doctor                         check that every tool is in place
  font [--hand]                  get the Hebrew font(s) and draw a test image
  model <ivrit|medium|small>     download a transcription model (large, run in background)
  info <video>                   duration, size, fps, audio
  sheet <video>                  12 frames with a percent ruler
  frames <video> <t> [<t> ...]   full frames at given seconds, with ruler and face box
  face <video> [--manual x0 y0 x1 y1]   find the face box, write face.json
  band <video> [--mode full|split|window] [--captions-top P [--burned]] [--headline P0 P1] [--owner keep|half]
                                 the free band between chin and captions, band.json; --owner records his answer when the face fills the frame
  palette <image>                5 colors from a logo, with roles and contrast
  transcribe <video> [--model ivrit|medium|small]      word timings, write words.json/words.txt
  strip <video> <from> <to> <y0%> <y1%> [--step 0.1]   caption strip to verify word timings
  scaffold <video>               write a starting scenes.py into the job folder
  sfx                            synthesize the sound library into the studio
  mix <video> <cues.json>        place sounds, add the bed, set loudness, write mix.wav
  story <video> [--presence overlay|iris|split|window] [--end-ok]   hook, empty stretches, speaker time, labels
                                 that only repeat the caption, text held under 1.2s, a mid-sentence ending, closing, sourced words,
                                 nothing on the full frame when the face fills it (band none), and in an overlay
                                 style no half-frame or split unless the owner agreed (band --owner half)
  cut <video> <second>           cut the end at the last whole sentence (sound fades), job files carried over
  proof <video> [--terms "..."]  listen a second time, print every place the two listens differ and every unsure word
  fix <video> take N | keep N | N "<words>" | flag I J "<why>" | hide N | done   decide each place; done marks the captions proofread
  fix <video> spell "<as written>" "<right>" | owner "<flagged>" ["<right>"]   after done: a spelling fix, or a caption the owner flagged
  web <video> <name> <url | wiki:Title>   a real picture of a site, app or tool the video names, into material/
  add <video> <name> <file>      a photo or screenshot the owner gave, into material/
  drop <video> <name> [words|blurry|unrelated]   take a picture out of material/, with the reason kit summary counts
  crop <video> <name> x0 y0 x1 y1   cut a picture in material/ to what matters, its source stays
  sense <video> [done]           after the proof: the whole transcript to read for words that make no sense
  render <video> --check t [t ...]   stills of the composite, with rule checks
  render <video> [--audio mix.wav] [--out file.mp4]  the full render (long, run in background)
  verify <video.mp4> [--at t ...]    check the delivered file and pull frames from it
  remux <video.mp4> <mix.wav>    replace only the sound of a rendered file (after a sound note)
  wait <log> <marker>            wait up to 90 s for a background job, print its latest line
  summary <video> <mp4>          the report's lines (checked, caught, not fixed, time) from what the checks really found
  open <path>                    open a file with the system viewer

Every frame is a function of time only (no clock, no unseeded randomness).
"""
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time
import unicodedata
from pathlib import Path

W, H, FPS, SS = 1080, 1920, 30, 2          # output canvas, frame rate, supersampling for drawing
SR = 48000                                 # audio sample rate
STUDIO = Path(os.environ.get("REEL_STUDIO", Path.home() / "reel-studio"))
KIT_DIR = Path(__file__).resolve().parent
os.environ.setdefault("HF_HOME", str(STUDIO / "models"))       # keep every download inside the studio folder
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
os.environ.setdefault("OPENCV_LOG_LEVEL", "SILENT")                # no alarming log line when the face finder loads from memory

MODEL_REVISIONS = {"ivrit-ai/whisper-large-v3-turbo-ct2": "72ad623a37947395efcc3933132353790e5a12f5"}
MODELS = {
    "ivrit": "ivrit-ai/whisper-large-v3-turbo-ct2",   # Hebrew fine-tune, about 1.6 GB
    "medium": "medium",                               # multilingual, about 1.5 GB
    "small": "small",                                 # multilingual, about 0.5 GB, faster, less accurate
}
FONT_URLS = {
    "main": "https://github.com/google/fonts/raw/23e54b51ddffbc7713c583748e3bd86f62b1fa4a/ofl/assistant/Assistant%5Bwght%5D.ttf",
    "hand": "https://github.com/google/fonts/raw/23e54b51ddffbc7713c583748e3bd86f62b1fa4a/ofl/playpensanshebrew/PlaypenSansHebrew%5Bwght%5D.ttf",
}


# ----------------------------------------------------------------------------- basics

def say(*a):
    print(*a, flush=True)


def die(msg, code=2):
    say("PROBLEM " + msg)
    sys.exit(code)


def ffmpeg_exe():
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        p = shutil.which("ffmpeg")
        if p:
            return p
    die("ffmpeg not found. Run the install stage again.")


def job_dir(video):
    d = STUDIO / "jobs" / Path(video).stem
    d.mkdir(parents=True, exist_ok=True)
    return d


def load_json(p, default=None):
    p = Path(p)
    if not p.exists():
        return default
    return json.loads(p.read_text(encoding="utf-8"))


def save_json(p, data):
    Path(p).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def ssl_ctx():
    import ssl
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


def download(url, dest):
    import urllib.request
    dest = Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    with urllib.request.urlopen(url, context=ssl_ctx(), timeout=60) as r, open(tmp, "wb") as f:
        shutil.copyfileobj(r, f)
    tmp.replace(dest)


def free_name(p):
    """Never overwrite: returns p, or p-2, p-3... whichever does not exist yet."""
    p = Path(p)
    if not p.exists():
        return p
    i = 2
    while True:
        q = p.with_name(f"{p.stem}-{i}{p.suffix}")
        if not q.exists():
            return q
        i += 1


# ----------------------------------------------------------------------------- easing (rule 11: exact 0 before, exact 1 after)

def clamp01(x):
    return 0.0 if x <= 0 else 1.0 if x >= 1 else float(x)


def seg(t, a, b):
    """Progress of t across [a, b]. Exactly 0 before a, exactly 1 after b."""
    if t <= a:
        return 0.0
    if t >= b:
        return 1.0
    return (t - a) / (b - a)


def ease_out_cubic(x):
    x = clamp01(x)
    return 1 - (1 - x) ** 3


def ease_in_cubic(x):
    x = clamp01(x)
    return x ** 3


def ease_in_out_cubic(x):
    x = clamp01(x)
    return 4 * x ** 3 if x < 0.5 else 1 - (-2 * x + 2) ** 3 / 2


def expo_in(x):
    x = clamp01(x)
    return 0.0 if x == 0 else 1.0 if x == 1 else 2 ** (10 * x - 10)


def back(x, s=2.4):
    """Overshoot entrance. s=2.4 peaks about 18% above the final size."""
    x = clamp01(x)
    if x in (0.0, 1.0):
        return x
    return 1 + (s + 1) * (x - 1) ** 3 + s * (x - 1) ** 2


def spring(x, dur=0.6, zeta=0.6, hz=2.2):
    """Damped spring over dur seconds. x is progress 0..1."""
    x = clamp01(x)
    if x in (0.0, 1.0):
        return x
    t = x * dur
    w = 2 * math.pi * hz
    return 1 - math.exp(-zeta * w * t) * math.cos(w * math.sqrt(1 - zeta ** 2) * t)


def bezier(x1, y1, x2, y2):
    """cubic-bezier(x1, y1, x2, y2) as a function of progress, like CSS."""
    def f(x):
        x = clamp01(x)
        if x in (0.0, 1.0):
            return x
        lo, hi = 0.0, 1.0
        for _ in range(40):
            u = (lo + hi) / 2
            bx = 3 * (1 - u) ** 2 * u * x1 + 3 * (1 - u) * u ** 2 * x2 + u ** 3
            if bx < x:
                lo = u
            else:
                hi = u
        u = (lo + hi) / 2
        return 3 * (1 - u) ** 2 * u * y1 + 3 * (1 - u) * u ** 2 * y2 + u ** 3
    return f


def rand(seed, i=0):
    """Deterministic pseudo random in [0, 1) from two integers."""
    v = math.sin(seed * 12.9898 + i * 78.233) * 43758.5453
    return v - math.floor(v)


def on_twos(t, fps=12):
    """Time held in steps of 1/fps (12 = animation on twos): pass it to the material layers, not to the video."""
    return math.floor(t * fps + 1e-9) / fps


def torn(x0, y0, x1, y1, t, seed=1, jitter=6, step=28):
    """The outline of a torn piece of paper (or any material) as a polygon for c.poly.
    The edge shakes once per 1/12 s, the same at the same t."""
    k = int(math.floor(t * 12 + 1e-9))
    pts = []
    sides = [((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))]
    for si, (a, b) in enumerate(sides):
        n = max(2, int(math.dist(a, b) / step))
        for i in range(n):
            f = i / n
            j = (rand(seed * 31 + k, si * 997 + i) - 0.5) * 2 * jitter
            nx, ny = (b[1] - a[1]), -(b[0] - a[0])
            L = math.hypot(nx, ny) or 1
            pts.append((a[0] + (b[0] - a[0]) * f + j * nx / L, a[1] + (b[1] - a[1]) * f + j * ny / L))
    return pts


def _resample(points, n):
    if len(points) < 2:
        return [tuple(points[0])] * n if points else [(0.0, 0.0)] * n
    lens = [math.dist(points[i], points[i + 1]) for i in range(len(points) - 1)]
    total = sum(lens) or 1.0
    out, i, acc = [], 0, 0.0
    for k in range(n):
        want = total * k / (n - 1)
        while i < len(lens) - 1 and acc + lens[i] < want:
            acc += lens[i]
            i += 1
        f = 0.0 if lens[i] == 0 else min(1.0, max(0.0, (want - acc) / lens[i]))
        a, b = points[i], points[i + 1]
        out.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f))
    return out


def morph(a, b, p, n=64):
    """One shape becoming the next: two point lists (any lengths) at p 0..1. Use with c.line or c.poly."""
    p, n = clamp01(p), max(2, int(n))
    A, B = _resample(list(a), n), _resample(list(b), n)
    return [(x0 + (x1 - x0) * p, y0 + (y1 - y0) * p) for (x0, y0), (x1, y1) in zip(A, B)]


def hexrgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


# ----------------------------------------------------------------------------- Hebrew text

HEB = range(0x0590, 0x0600)


def _cls(ch):
    o = ord(ch)
    if 0x0590 <= o <= 0x05FF or 0xFB1D <= o <= 0xFB4F:
        return "R"
    if unicodedata.combining(ch):
        return "M"
    if ch.isdigit():
        return "N"
    if ch.isalpha():
        return "L"
    return "O"


MIRROR = {"(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<", "«": "»", "»": "«"}
NUM_INNER = set(".,:/-")            # 3.5  1,000  10:30  1/2  10-20
NUM_AFFIX = set("%$₪€£°#+")         # 100%  ₪50  +972
LTR_INNER = set(" -'._&/+:@")        # Word Press, e-mail, Node.js, Q&A, GPT-4


def _visual_core(s):
    """Logical Hebrew string to left-to-right drawing order, for a right-to-left line.

    Pillow here draws without a bidi engine, so the line is reordered here, following the Unicode
    bidi rules that matter for captions: Hebrew runs right to left; English words and numbers keep
    their own order (GPT-4, 3.5, 10:30, 100%); punctuation between two Hebrew words, or at the edge
    of the line, belongs to the Hebrew (a question mark at the end shows on the left); brackets are
    mirrored; niqqud stays on its letter. The same reordering as the video editor's captions, so a
    comma after an English word lands where a Hebrew reader expects it (",CapCut את לי"), never
    between the English word and the Hebrew one before it.
    """
    s = s.strip()
    if not s:
        return s
    # 1. classify, attaching combining marks to the character before them
    units = []
    for ch in s:
        c = _cls(ch)
        if c == "M" and units:
            units[-1][0] += ch
        else:
            units.append([ch, "R" if c == "M" else c])
    n = len(units)
    cl = [u[1] for u in units]
    # 2. numbers swallow their separators and affixes
    for i in range(n):
        if cl[i] == "O":
            ch = units[i][0]
            if ch in NUM_INNER and 0 < i < n - 1 and cl[i - 1] == "N" and cl[i + 1] == "N":
                cl[i] = "N"
    changed = True
    while changed:
        changed = False
        for i in range(n):
            if cl[i] == "O" and units[i][0] in NUM_AFFIX:
                if (i > 0 and cl[i - 1] == "N") or (i < n - 1 and cl[i + 1] == "N"):
                    cl[i] = "N"
                    changed = True
    # 3. a number after English (GPT 4, iPhone 15) is part of the English run
    last_strong = "R"
    for i in range(n):
        if cl[i] in ("L", "R"):
            last_strong = cl[i]
        elif cl[i] == "N" and last_strong == "L":
            cl[i] = "L"
    # 4. neutrals: between two runs of the same direction they take it; otherwise they are Hebrew
    i = 0
    while i < n:
        if cl[i] != "O":
            i += 1
            continue
        j = i
        while j < n and cl[j] == "O":
            j += 1
        before = cl[i - 1] if i > 0 else "R"
        after = cl[j] if j < n else "R"
        b = "R" if before == "N" else before
        a2 = "R" if after == "N" else after
        txt = "".join(u[0] for u in units[i:j])
        if b == "L" and a2 == "L" and all(c in LTR_INNER for c in txt):
            d = "L"
        elif b == a2:
            d = b
        else:
            d = "R"
        for k in range(i, j):
            cl[k] = d
        i = j
    # 5. runs: R at level 1, L and N at level 2; reverse the line, keep level-2 runs in their order
    runs = []
    for u, c in zip(units, cl):
        lvl = 1 if c == "R" else 2
        if runs and runs[-1][0] == lvl:
            runs[-1][1].append(u[0])
        else:
            runs.append([lvl, [u[0]]])
    out = []
    for lvl, chars in reversed(runs):
        if lvl == 2:
            out.append("".join(chars))
        else:
            out.append("".join(MIRROR.get(ch, ch) for ch in reversed(chars)))
    return "".join(out)


def visual(s):
    """_visual_core for a line that may start or end with spaces. Spaces are kept, never trimmed: a scene that
    measures the width of " " to place words one by one must get a real width, not zero. A space typed at the
    start of a right-to-left line is drawn at its right end, and one at the end at its left end."""
    core = s.strip()
    if not core:
        return s
    lead, trail = s[:len(s) - len(s.lstrip())], s[len(s.rstrip()):]
    return trail[::-1] + _visual_core(core) + lead[::-1]


_font_cache = {}


def font(size, weight=700, which="main"):
    from PIL import ImageFont
    key = (size, weight, which)
    if key in _font_cache:
        return _font_cache[key]
    path = STUDIO / "fonts" / ("Assistant.ttf" if which == "main" else "PlaypenSansHebrew.ttf")
    if not path.exists():
        die(f"font missing at {path}. Run: kit.py font" + (" --hand" if which == "hand" else ""))
    f = ImageFont.truetype(str(path), int(size), layout_engine=ImageFont.Layout.BASIC)
    try:
        axes = f.get_variation_axes()
        lo, hi = axes[0]["minimum"], axes[0]["maximum"]
        f.set_variation_by_axes([max(lo, min(hi, weight))])
    except Exception:
        pass
    _font_cache[key] = f
    return f


# ----------------------------------------------------------------------------- the drawing canvas

class Canvas:
    """Everything above the video. Coordinates are in the 1080x1920 output space.

    Drawing happens at 2x and is scaled down, so edges are smooth.
    Each element is drawn on its own small tile and blended, so alpha works.
    """
    seen = None     # the full render sets a set here: every string drawn with text(), for kit summary

    def __init__(self):
        self.S = SS
        self._img = None       # created on the first drawing, so empty frames cost nothing
        self.dirty = False
        self.glow = False      # set c.glow = True for the dark glowing look (slower)

    @property
    def img(self):
        if self._img is None:
            from PIL import Image
            self._img = Image.new("RGBA", (W * SS, H * SS), (0, 0, 0, 0))
        return self._img

    # -- internals
    def _tile(self, x0, y0, x1, y1, pad=4):
        from PIL import Image, ImageDraw
        S = self.S
        X0, Y0 = int(math.floor(x0 * S)) - pad * S, int(math.floor(y0 * S)) - pad * S
        X1, Y1 = int(math.ceil(x1 * S)) + pad * S, int(math.ceil(y1 * S)) + pad * S
        tile = Image.new("RGBA", (max(1, X1 - X0), max(1, Y1 - Y0)), (0, 0, 0, 0))
        return tile, ImageDraw.Draw(tile), X0, Y0

    def _put(self, tile, X0, Y0, alpha):
        if alpha <= 0:
            return
        if alpha < 1:
            a = tile.getchannel("A").point(lambda v: int(v * alpha))
            tile.putalpha(a)
        # clip to canvas
        cx0, cy0 = max(0, X0), max(0, Y0)
        cx1, cy1 = min(self.img.width, X0 + tile.width), min(self.img.height, Y0 + tile.height)
        if cx1 <= cx0 or cy1 <= cy0:
            return
        part = tile.crop((cx0 - X0, cy0 - Y0, cx1 - X0, cy1 - Y0))
        self.img.alpha_composite(part, dest=(cx0, cy0))
        self.dirty = True

    @staticmethod
    def _c(col, a=255):
        if isinstance(col, str):
            col = hexrgb(col)
        return tuple(col[:3]) + (a,)

    # -- primitives
    def rect(self, x0, y0, x1, y1, fill=None, outline=None, width=0, radius=0, alpha=1.0):
        S = self.S
        tile, d, X0, Y0 = self._tile(x0, y0, x1, y1)
        box = (x0 * S - X0, y0 * S - Y0, x1 * S - X0, y1 * S - Y0)
        d.rounded_rectangle(box, radius=radius * S, fill=self._c(fill) if fill else None,
                            outline=self._c(outline) if outline else None, width=int(width * S))
        self._put(tile, X0, Y0, alpha)

    def card(self, x0, y0, x1, y1, fill, border=5, ink="#1a1a1a", radius=21, shadow=None,
             shadow_fill=None, scale=1.0, alpha=1.0):
        """A filled card. border=0 means no outline. shadow=(dx, dy) adds a block shadow of the same shape.
        scale grows or shrinks the card around its center (use it for entrances)."""
        if scale <= 0 or alpha <= 0:
            return
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        hw, hh = (x1 - x0) / 2 * scale, (y1 - y0) / 2 * scale
        x0, x1, y0, y1 = cx - hw, cx + hw, cy - hh, cy + hh
        r, b = radius * scale, border * scale
        line = ink if border > 0 else None
        if shadow:
            dx, dy = shadow[0] * scale, shadow[1] * scale
            self.rect(x0 + dx, y0 + dy, x1 + dx, y1 + dy, fill=shadow_fill or ink, outline=line, width=b, radius=r, alpha=alpha)
        self.rect(x0, y0, x1, y1, fill=fill, outline=line, width=b, radius=r, alpha=alpha)

    def circle(self, cx, cy, r, fill=None, outline=None, width=0, alpha=1.0):
        if r <= 0:
            return
        S = self.S
        tile, d, X0, Y0 = self._tile(cx - r, cy - r, cx + r, cy + r)
        d.ellipse((cx * S - r * S - X0, cy * S - r * S - Y0, cx * S + r * S - X0, cy * S + r * S - Y0),
                  fill=self._c(fill) if fill else None, outline=self._c(outline) if outline else None,
                  width=int(width * S))
        self._put(tile, X0, Y0, alpha)

    def poly(self, points, fill=None, outline=None, width=0, alpha=1.0):
        """A filled polygon (a torn piece of paper, a shape from morph)."""
        if len(points) < 3:
            return
        S = self.S
        xs, ys = [q[0] for q in points], [q[1] for q in points]
        tile, d, X0, Y0 = self._tile(min(xs) - width, min(ys) - width, max(xs) + width, max(ys) + width)
        if outline and width <= 0:
            width = 3  # an outline with no width would not be drawn at all
        d.polygon([(x * S - X0, y * S - Y0) for x, y in points], fill=self._c(fill) if fill else None,
                  outline=self._c(outline) if outline else None, width=max(0, int(width * S)))
        self._put(tile, X0, Y0, alpha)

    def line(self, points, color, width=3, progress=1.0, alpha=1.0):
        """Polyline with round caps. progress 0..1 draws it on along its length."""
        progress = clamp01(progress)
        if progress <= 0 or len(points) < 2:
            return
        lens = [math.dist(points[i], points[i + 1]) for i in range(len(points) - 1)]
        total, want, pts = sum(lens), sum(lens) * progress, [points[0]]
        for i, L in enumerate(lens):
            if want >= L:
                pts.append(points[i + 1])
                want -= L
            else:
                if L > 0 and want > 0:
                    a, b = points[i], points[i + 1]
                    pts.append((a[0] + (b[0] - a[0]) * want / L, a[1] + (b[1] - a[1]) * want / L))
                break
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        S = self.S
        tile, d, X0, Y0 = self._tile(min(xs) - width, min(ys) - width, max(xs) + width, max(ys) + width)
        sp = [(x * S - X0, y * S - Y0) for x, y in pts]
        col = self._c(color)
        if len(sp) >= 2:
            d.line(sp, fill=col, width=int(width * S), joint="curve")
        rr = width * S / 2
        for x, y in (sp[0], sp[-1]):
            d.ellipse((x - rr, y - rr, x + rr, y + rr), fill=col)
        self._put(tile, X0, Y0, alpha)

    def hand_ellipse(self, cx, cy, rx, ry, color, width=9, progress=1.0, turns=2.0, jitter=6, seed=1, alpha=1.0):
        """Marker circle drawn by hand: two slightly different turns, drawn on with progress."""
        n = int(90 * turns)
        pts = []
        for i in range(n + 1):
            a = -math.pi / 2 + 2 * math.pi * turns * i / n
            j = (rand(seed, i // 6) - 0.5) * 2 * jitter
            k = 1 + 0.04 * (i / n)
            pts.append((cx + (rx + j) * k * math.cos(a), cy + (ry + j) * k * math.sin(a)))
        self.line(pts, color, width, progress, alpha)

    def text(self, x, y, s, size, fill, weight=700, anchor="mm", stroke=0, stroke_fill=None,
             tracking=0, which="main", alpha=1.0, reveal=None, rotate=0, wipe=None):
        """Hebrew-safe text. s is in normal (logical) order. anchor like Pillow: 'mm', 'rm', 'lm', 'mt'...
        reveal=n shows only the first n characters in reading order (typing effect).
        rotate=degrees turns the text around its anchor point (positive is counter-clockwise).
        wipe=0..1 reveals the line from the right edge (reading direction), 1 = fully shown.
        Returns the (x0, y0, x1, y1) box in output space."""
        if reveal is not None:
            s = s[:max(0, int(reveal))]
        if not s or size * self.S < 2 or alpha <= 0:
            return (x, y, x, y)
        if Canvas.seen is not None and alpha > 0.05 and s.strip():
            Canvas.seen.add(s.strip())
        S = self.S
        f = font(size * S, weight, which)
        vs = visual(s)
        if tracking:
            widths = [f.getlength(ch) + tracking * S for ch in vs]
            tw = sum(widths) - tracking * S
        else:
            tw = f.getlength(vs)
        asc, desc = f.getmetrics()
        th = asc + desc
        ax = {"l": 0, "m": tw / 2, "r": tw}[anchor[0]]
        ay = {"t": 0, "m": th / 2, "b": th, "a": asc, "s": asc}.get(anchor[1], th / 2)
        X, Y = x * S - ax, y * S - ay
        pad = int(stroke * S) + 4 * S
        from PIL import Image, ImageDraw
        tile = Image.new("RGBA", (int(tw + 2 * pad) + 1, int(th + 2 * pad) + 1), (0, 0, 0, 0))
        d = ImageDraw.Draw(tile)
        kw = dict(font=f, fill=self._c(fill))
        if stroke:
            kw.update(stroke_width=int(stroke * S), stroke_fill=self._c(stroke_fill or "#1a1a1a"))
        if tracking:
            cx = pad
            for ch, wch in zip(vs, widths):
                d.text((cx, pad), ch, **kw)
                cx += wch
        else:
            d.text((pad, pad), vs, **kw)
        if wipe is not None:
            wipe = clamp01(wipe)
            if wipe <= 0:
                return ((X) / S, (Y) / S, (X + tw) / S, (Y + th) / S)
            cut = int(tile.width * (1 - wipe))
            if cut > 0:
                a = tile.getchannel("A")
                a.paste(0, (0, 0, cut, tile.height))
                tile.putalpha(a)
        if rotate:
            ox, oy = x * S - (X - pad), y * S - (Y - pad)       # anchor inside the tile
            big = Image.new("RGBA", (tile.width * 2 + 2 * int(abs(ox)), tile.height * 2 + 2 * int(abs(oy))), (0, 0, 0, 0))
            cx0, cy0 = big.width // 2, big.height // 2
            big.paste(tile, (int(cx0 - ox), int(cy0 - oy)))
            big = big.rotate(rotate, resample=Image.BICUBIC)
            self._put(big, int(x * S - cx0), int(y * S - cy0), alpha)
        else:
            self._put(tile, int(X) - pad, int(Y) - pad, alpha)
        return ((X) / S, (Y) / S, (X + tw) / S, (Y + th) / S)

    def text_width(self, s, size, weight=700, which="main"):
        return font(size * self.S, weight, which).getlength(visual(s)) / self.S

    def shot(self, path, x0, y0, x1, y1, fill=(255, 255, 255), ink="#1a1a1a", border=5, radius=21, bar=False,
             fit="contain", pad=14, shadow=None, shadow_fill=None, align="top", dots=("#ff6c4c", "#ffc83d", "#00a896"),
             pic_bottom=None, scale=1.0, alpha=1.0):
        """Real material in a frame: a card (like c.card) with the picture fitted inside it, corners rounded.
        path: a file in the job's material folder (kit web / kit add). bar=True draws a browser bar on top.
        fit="contain" shows the whole picture, fit="cover" fills the frame and crops the edges.
        align="top" puts the picture at the top of the frame (right for a frame that runs off the bottom), or "center".
        dots: the three colours of the browser bar, from the style tokens.
        pic_bottom: the lowest y of the picture inside the frame (the captions' top minus 20, so they never cover it).
        The frame may run off the bottom of the screen; keep what matters above y 1600."""
        if scale <= 0 or alpha <= 0 or x1 <= x0 or y1 <= y0:
            return None
        from PIL import Image, ImageDraw
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        hw, hh = (x1 - x0) / 2 * scale, (y1 - y0) / 2 * scale
        x0, x1, y0, y1 = cx - hw, cx + hw, cy - hh, cy + hh
        self.card(x0, y0, x1, y1, fill=fill, border=border, ink=ink, radius=radius, shadow=shadow,
                  shadow_fill=shadow_fill, alpha=alpha)
        top = y0
        if bar:
            bh = 46 * scale
            self.rect(x0 + border * scale / 2, y0 + border * scale / 2, x1 - border * scale / 2, y0 + bh,
                      fill=ink, radius=radius * scale, alpha=alpha)
            for i, col in enumerate(dots):
                self.circle(x0 + (30 + 26 * i) * scale, y0 + bh / 2 + 2, 8 * scale, fill=col, alpha=alpha)
            top = y0 + bh
        p = pad * scale + border * scale
        ix0, iy0, ix1, iy1 = x0 + p, top + p, x1 - p, min(y1 - p, 1600, 1600 if pic_bottom is None else pic_bottom)
        if ix1 - ix0 < 4 or iy1 - iy0 < 4:
            return None
        im = _material(path)
        S = self.S
        bw, bh2 = (ix1 - ix0) * S, (iy1 - iy0) * S
        k = (max if fit == "cover" else min)(bw / im.width, bh2 / im.height)
        w2, h2 = max(1, int(im.width * k)), max(1, int(im.height * k))
        pic = im.resize((w2, h2), Image.LANCZOS)
        if fit == "cover":
            l, t = (w2 - int(bw)) // 2, (h2 - int(bh2)) // 2
            pic = pic.crop((l, t, l + int(bw), t + int(bh2)))
        mask = Image.new("L", pic.size, 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, pic.width - 1, pic.height - 1), radius=max(0, (radius - 6) * S * scale), fill=255)
        a = Image.composite(pic.getchannel("A"), mask, mask)
        pic.putalpha(a)
        X0 = int(ix0 * S + (bw - pic.width) / 2)
        Y0 = int(iy0 * S + ((bh2 - pic.height) / 2 if align == "center" else 0))
        self._put(pic, X0, Y0, alpha)
        return (X0 / S, Y0 / S, (X0 + pic.width) / S, (Y0 + pic.height) / S)   # where the picture itself landed

    def image(self, path, cx, cy, w, alpha=1.0, scale=1.0):
        from PIL import Image
        im = _material(path).copy()
        w2 = max(1, int(w * scale * self.S))
        h2 = max(1, int(im.height * w2 / im.width))
        im = im.resize((w2, h2), Image.LANCZOS)
        self._put(im, int(cx * self.S - w2 / 2), int(cy * self.S - h2 / 2), alpha)

    def result(self):
        """RGBA numpy array at 1080x1920, or None if nothing was drawn."""
        if not self.dirty:
            return None
        import numpy as np
        from PIL import Image, ImageFilter
        im = self.img.resize((W, H), Image.BOX)
        if self.glow:
            # two blurred copies added on top: sigma 8 at 0.6 and sigma 60 at 0.5 (the big one at half size)
            base = np.asarray(im, dtype=np.float32)
            g1 = np.asarray(im.filter(ImageFilter.GaussianBlur(8)), dtype=np.float32)
            small = im.resize((W // 2, H // 2), Image.BOX).filter(ImageFilter.GaussianBlur(30))
            g2 = np.asarray(small.resize((W, H), Image.BILINEAR), dtype=np.float32)
            rgb = base[..., :3] * base[..., 3:4] / 255 + 0.6 * g1[..., :3] * g1[..., 3:4] / 255 + 0.5 * g2[..., :3] * g2[..., 3:4] / 255
            a = np.clip(base[..., 3] + 0.6 * g1[..., 3] + 0.5 * g2[..., 3], 0, 255)
            rgb = np.where(a[..., None] > 0, rgb * 255 / np.maximum(a[..., None], 1), 0)
            return np.dstack([np.clip(rgb, 0, 255), a]).astype(np.uint8)
        return np.asarray(im, dtype=np.uint8)


# ----------------------------------------------------------------------------- video io

_MATERIAL_CACHE = {}


def _material(path):
    """A picture opened once per run (frames are many, files are few)."""
    from PIL import Image
    key = str(path)
    if key not in _MATERIAL_CACHE:
        if not Path(path).is_file():
            die(f"picture {Path(path).name} is not in material/ (kit drop took it out?). Take it out of scenes.py too")
        _MATERIAL_CACHE[key] = Image.open(path).convert("RGBA")
    return _MATERIAL_CACHE[key]


def vf_fit():
    return (f"fps={FPS},scale={W}:{H}:force_original_aspect_ratio=increase:flags=bicubic,"
            f"crop={W}:{H},setsar=1,format=rgb24")


def grab(video, t):
    """One composited-size frame (1080x1920 RGB numpy) at time t."""
    import numpy as np
    cmd = [ffmpeg_exe(), "-v", "error", "-ss", f"{max(0, t):.3f}", "-i", str(video), "-frames:v", "1",
           "-vf", vf_fit(), "-f", "rawvideo", "-"]
    raw = subprocess.run(cmd, capture_output=True).stdout
    if len(raw) < W * H * 3:
        # past the end of the video (a closing that runs after the last word): use the last frame
        cmd[4] = f"{max(0, min(t, probe(video)['duration']) - 0.1):.3f}"
        raw = subprocess.run(cmd, capture_output=True).stdout
    if len(raw) < W * H * 3:
        return np.zeros((H, W, 3), np.uint8)
    return np.frombuffer(raw[:W * H * 3], np.uint8).reshape(H, W, 3).copy()


def probe(video):
    import re
    p = subprocess.run([ffmpeg_exe(), "-hide_banner", "-i", str(video)], capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    err = p.stderr
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", err)
    if not m:
        die(f"could not read the video: {video}. On a Mac, check that Claude Code (VS Code or Terminal) may access this folder: "
            "System Settings, Privacy & Security, Files and Folders. On Windows, if the video is in OneDrive, make sure it is "
            "on this computer: right click the file, Always keep on this device")
    dur = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
    v = re.search(r"Stream #.*Video: .*?(\d{2,5})x(\d{2,5})", err)
    fps = re.search(r"([\d.]+) fps", err)
    rot = re.search(r"rotation of (-?[\d.]+)", err) or re.search(r"rotate\s*:\s*(-?\d+)", err)
    w, h = (int(v.group(1)), int(v.group(2))) if v else (0, 0)
    if rot and abs(abs(float(rot.group(1))) - 90) < 1:
        w, h = h, w
    return {
        "duration": round(dur, 3), "width": w, "height": h,
        "fps": float(fps.group(1)) if fps else None,
        "has_audio": "Audio:" in err,
        "aspect": round(w / h, 4) if h else None,
    }


def ruler(img, step=10, face=None):
    """Draw a percent ruler (and the forbidden face box) on a PIL RGB image."""
    from PIL import ImageDraw, ImageFont
    d = ImageDraw.Draw(img)
    w, h = img.size
    try:
        lf = ImageFont.load_default(size=max(12, w // 36))
    except Exception:
        lf = None
    for p in range(step, 100, step):
        y = int(h * p / 100)
        d.line((0, y, w, y), fill=(255, 0, 180), width=1 if p % 10 else 2)
        d.text((4, y - (w // 30)), f"{p}%", fill=(255, 0, 180), font=lf)
    if face:
        k = w / W
        x0, y0, x1, y1 = [v * k for v in face]
        d.rectangle((x0, y0, x1, y1), outline=(255, 40, 40), width=3)
    return img


# ----------------------------------------------------------------------------- commands: setup

def cmd_doctor(a):
    ok = True
    say(f"python   {sys.version.split()[0]}  {sys.executable}")
    say(f"kit      {Path(__file__).resolve()}")
    say(f"studio   {STUDIO}")
    import importlib.util
    for mod in ("numpy", "PIL", "cv2", "faster_whisper", "imageio_ffmpeg", "certifi"):
        # find_spec, not import: cv2 and faster_whisper must never load in the same process
        if importlib.util.find_spec(mod):
            say(f"OK       {mod}")
        else:
            ok = False
            say(f"MISSING  {mod}")
    try:
        import cv2
        if not hasattr(cv2, "CascadeClassifier"):
            ok = False
            say("PROBLEM  opencv 5 has no face finder. Install opencv-python-headless<5")
    except Exception:
        pass
    try:
        ff = ffmpeg_exe()
        v = subprocess.run([ff, "-hide_banner", "-version"], capture_output=True, text=True).stdout.split("\n")[0]
        enc = subprocess.run([ff, "-hide_banner", "-encoders"], capture_output=True, text=True).stdout
        say(f"OK       ffmpeg  {v[:40]}  x264={'yes' if 'libx264' in enc else 'NO'}")
        ok &= "libx264" in enc
    except SystemExit:
        ok = False
    for which, name in (("main", "Assistant.ttf"), ("hand", "PlaypenSansHebrew.ttf")):
        p = STUDIO / "fonts" / name
        state = "OK      " if p.exists() else ("LATER   " if which == "main" else "OPTIONAL")
        say(f"{state} font {name}" + ("  (the font step downloads it)" if which == "main" else "  (only for the handwriting style)"))
    mdir = STUDIO / "models"
    have = [k for k, v in MODELS.items() if any(mdir.glob(f"models--*{v.split('/')[-1]}*"))] if mdir.exists() else []
    say(f"{'OK      ' if have else 'MISSING '} transcription model  {', '.join(have) or 'none yet'}")
    free = shutil.disk_usage(STUDIO if STUDIO.exists() else Path.home()).free / 1e9
    say(f"disk     {free:.1f} GB free")
    say("ALL GOOD" if ok and have else "NOT READY")
    if ok and not have:
        say("tools are in place; only the transcription model is missing (kit model ivrit)")


def cmd_font(a):
    from PIL import Image
    want = ["main"] + (["hand"] if "--hand" in a else [])
    for which in want:
        dest = STUDIO / "fonts" / ("Assistant.ttf" if which == "main" else "PlaypenSansHebrew.ttf")
        if not dest.exists():
            say(f"downloading {dest.name} (free Google font, OFL license)")
            download(FONT_URLS[which], dest)
        say(f"OK font {dest}")
    c = Canvas()
    c.rect(0, 0, W, 900, fill=(255, 251, 241))
    lines = ["שלום עולם", "3 שעות ביום", "בלי WordPress ובלי Wix", "(בסוגריים) 100%", "שאלה? תשובה!"]
    for i, s in enumerate(lines):
        c.text(W - 60, 110 + i * 150, s, 80, (26, 26, 26), 700, anchor="rm")
    if "hand" in want:
        c.text(W - 60, 850, "כתב יד בעברית", 70, (242, 108, 76), 500, anchor="rm", which="hand")
    out = STUDIO / "fonts" / "test.png"
    Image.fromarray(c.result()).crop((0, 0, W, 920)).save(out)
    say(f"TEST IMAGE {out}")
    say("Look at it. Each line must read correctly right to left:")
    for s in lines:
        say("   " + s)


def cmd_model(a):
    import threading
    name = a[0] if a else "ivrit"
    if name not in MODELS:
        die(f"unknown model {name}. Use one of {', '.join(MODELS)}")
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
    mdir = STUDIO / "models"
    mdir.mkdir(parents=True, exist_ok=True)
    stop = False

    def watch():
        while not stop:
            size = sum(f.stat().st_size for f in mdir.rglob("*") if f.is_file()) / 1e9
            say(f"downloaded so far {size:.2f} GB")
            time.sleep(10)

    th = threading.Thread(target=watch, daemon=True)
    th.start()
    from faster_whisper.utils import download_model
    path = download_model(MODELS[name], cache_dir=str(mdir), revision=MODEL_REVISIONS.get(MODELS[name]))
    stop = True
    say(f"MODEL READY {name} at {path}")


# ----------------------------------------------------------------------------- commands: intake

def cmd_info(a):
    video = Path(a[0])
    info = probe(video)
    fit = "vertical 9:16" if info["aspect"] and abs(info["aspect"] - 9 / 16) < 0.02 else "NOT 9:16 (will be cropped to fill 1080x1920)"
    info["render"] = f"{W}x{H} @ {FPS}fps"
    info["note"] = fit
    save_json(job_dir(video) / "info.json", info)
    say(json.dumps(info, ensure_ascii=False))
    if info["width"] > 1080:
        say("NOTE source is larger than 1080x1920; frames are scaled down for speed and the output is 1080x1920.")
    if not info["has_audio"]:
        say("NOTE the video has no audio track.")
    if info["duration"] > 90:
        say("NOTE longer than 90 seconds: the first render will take longer than the usual estimate.")
    say(f"JOB FOLDER {job_dir(video)}")


def cmd_sheet(a):
    import numpy as np
    from PIL import Image, ImageDraw
    video = Path(a[0])
    info = probe(video)
    n, tw, th = 12, 270, 480
    ts = [0.3 + (info["duration"] - 0.6) * i / (n - 1) for i in range(n)]
    face = (load_json(job_dir(video) / "face.json") or {}).get("forbid")
    sheet = Image.new("RGB", (tw * 6, (th + 24) * 2), (20, 20, 20))
    d = ImageDraw.Draw(sheet)
    for i, t in enumerate(ts):
        fr = Image.fromarray(grab(video, t)).resize((tw, th), Image.BILINEAR)
        ruler(fr, 10, face)
        x, y = (i % 6) * tw, (i // 6) * (th + 24)
        sheet.paste(fr, (x, y + 24))
        d.text((x + 6, y + 6), f"{t:.1f}s", fill=(255, 255, 255))
    out = job_dir(video) / "sheet.png"
    sheet.save(out)
    say(f"SHEET {out}")
    say("Read it for: where the face is, burned-in captions (y range in %), a burned-in headline, hard cuts, screens or B-roll.")


def cmd_frames(a):
    from PIL import Image
    video, ts = Path(a[0]), [float(x) for x in a[1:]]
    face = (load_json(job_dir(video) / "face.json") or {}).get("forbid")
    outd = job_dir(video) / "frames"
    outd.mkdir(exist_ok=True)
    for t in ts:
        im = ruler(Image.fromarray(grab(video, t)), 5, face)
        p = outd / f"f_{t:07.2f}.png"
        im.save(p)
        say(f"FRAME {p}")


def cmd_face(a):
    import numpy as np
    import cv2
    video = Path(a[0])
    jd = job_dir(video)
    if "--manual" in a:
        i = a.index("--manual")
        box = [float(v) for v in a[i + 1:i + 5]]
        found = 1.0
        med = box
    else:
        info = probe(video)
        xml = os.path.join(cv2.data.haarcascades, "haarcascade_frontalface_default.xml")
        casc = cv2.CascadeClassifier(xml)
        if casc.empty():
            # on Windows opencv cannot open a path with non-ASCII letters (a Hebrew user folder): load it from memory
            fs = cv2.FileStorage(Path(xml).read_text(encoding="utf-8"), cv2.FILE_STORAGE_READ | cv2.FILE_STORAGE_MEMORY)
            casc = cv2.CascadeClassifier()
            casc.read(fs.getFirstTopLevelNode())
        if casc.empty():
            die("the face finder could not load. Measure the face by eye and run: kit face <video> --manual x0 y0 x1 y1")
        boxes, times = [], []
        n = 30
        say("looking for the face in 30 frames")
        for k in range(n):
            if k and k % 10 == 0:
                say(f"  {k}/30 frames checked")
            t = 0.2 + (info["duration"] - 0.4) * k / (n - 1)
            fr = grab(video, t)
            g = cv2.cvtColor(cv2.resize(fr, (W // 2, H // 2)), cv2.COLOR_RGB2GRAY)
            fs = casc.detectMultiScale(g, scaleFactor=1.1, minNeighbors=6, minSize=(70, 70))
            if len(fs):
                x, y, w, h = max(fs, key=lambda b: b[2] * b[3])
                boxes.append([x * 2, y * 2, (x + w) * 2, (y + h) * 2])
                times.append(t)
        found = len(boxes) / n
        if not boxes:
            cmd_frames([str(video), f"{info['duration'] / 2:.2f}"])
            say("NO FACE FOUND automatically. Open the frame above (5% ruler lines), measure the face and run:")
            say("  kit face <video> --manual x0 y0 x1 y1   (pixels on 1080x1920; x from the left, y from the top)")
            sys.exit(3)
        arr = np.array(boxes, float)
        med = list(np.median(arr, axis=0))
        mw = med[2] - med[0]
        mc = ((med[0] + med[2]) / 2, (med[1] + med[3]) / 2)
        cx, cy = (arr[:, 0] + arr[:, 2]) / 2, (arr[:, 1] + arr[:, 3]) / 2
        keep = arr[(np.abs((arr[:, 2] - arr[:, 0]) - mw) < 0.35 * mw) & (np.hypot(cx - mc[0], cy - mc[1]) < 0.5 * mw)]
        if len(keep) == 0:
            keep = arr
        # the face as it moves while talking: 10th to 90th percentile of the steady detections
        box = [np.percentile(keep[:, 0], 10), np.percentile(keep[:, 1], 10),
               np.percentile(keep[:, 2], 90), np.percentile(keep[:, 3], 90)]
    bw, bh = box[2] - box[0], box[3] - box[1]
    forbid = [max(0, box[0] - 0.12 * bw), max(0, box[1] - 0.12 * bh), min(W, box[2] + 0.12 * bw), min(H, box[3] + 0.12 * bh)]
    data = {"box": [round(v) for v in box], "median": [round(v) for v in med], "forbid": [round(v) for v in forbid],
            "center": [round((box[0] + box[2]) / 2), round((box[1] + box[3]) / 2)], "found_in": round(found, 2),
            "note": "pixels on the 1080x1920 canvas; forbid = face box grown by 12%, nothing may be drawn there"}
    save_json(jd / "face.json", data)
    say(json.dumps(data, ensure_ascii=False))
    if found < 0.3:
        say("LOW CONFIDENCE the face was found in few frames. Check frames/ and correct with --manual if needed.")
    say(f"face spans y {forbid[1] / H * 100:.0f}% to {forbid[3] / H * 100:.0f}% of the height")
    # show a frame where the face was actually found (not a screen recording in the middle)
    ft = times[len(times) // 2] if "--manual" not in a and times else probe(video)["duration"] / 2
    cmd_frames([str(video), f"{ft:.2f}"])


def cmd_band(a):
    video = Path(a[0])
    jd = job_dir(video)
    mode = a[a.index("--mode") + 1] if "--mode" in a else "full"
    if mode in ("split", "window"):
        # the animation lives on its own panel, the face does not limit it
        if mode == "split":
            band, cap_y = [1056 + 60, H - 320], 1056
        else:
            band, cap_y = [900, H - 320], 830
        data = {"mode": mode, "band": band, "band_pct": round((band[1] - band[0]) / H * 100, 1),
                "rule": "panel: the whole panel is free for the animation; captions sit at captions_y",
                "captions_y": cap_y, "instagram_safe": {"x": [110, 930], "y": [270, 1600]}}
        save_json(jd / "band.json", data)
        say(json.dumps(data, ensure_ascii=False))
        return
    face = load_json(jd / "face.json")
    if not face:
        die("run face first")
    cap_top = None
    head = None
    if "--captions-top" in a:
        cap_top = float(a[a.index("--captions-top") + 1]) / 100 * H
    if "--headline" in a:
        i = a.index("--headline")
        head = [float(a[i + 1]) / 100 * H, float(a[i + 2]) / 100 * H]
    top = max(face["forbid"][3], face["box"][3] + 0.06 * H)
    if head and head[0] > face["box"][3]:
        top = max(top, head[1] + 40)
    bottom = H - 320
    if cap_top:
        bottom = min(bottom, cap_top - 40)
    h = max(0, bottom - top)
    pct = h / H * 100
    # never above the head: on a phone that is where the name row and the top crop sit
    if pct >= 18:
        rule = "normal: elements up to 22% of H inside the band"
    elif pct >= 10:
        rule = ("narrow: the speaker stays on screen. One element at a time, no taller than the band, between the chin "
                "and the captions. At most one full-screen moment, for the key line only")
    else:
        rule = ("none: the face fills the frame, so nothing is drawn on the full frame while he talks. Each idea opens a "
                "half-frame: half(t, ...) lifts the video (cropped, never shrunk, the whole face stays) and a panel rises "
                "under it, where the object is at least half the width, 1.25 to 3 s, between panel_top + 40 and captions_top - 40. "
                "Our captions sit at captions_top (76% of H or lower) for the whole video. Never above the head or in the "
                "margins. Up to two full-screen punch cards")
    side = {}
    for k, (x0, x1) in {"left": (int(0.04 * W), int(face["forbid"][0]) - 20), "right": (int(face["forbid"][2]) + 20, W - 120)}.items():
        side[k] = [x0, x1] if x1 - x0 >= 0.18 * W else "too narrow"
    owner = a[a.index("--owner") + 1] if "--owner" in a and a.index("--owner") + 1 < len(a) else None
    if owner not in (None, "keep", "half"):
        die("--owner is keep (he stays full screen, as he chose) or half (he agreed to the half-frame for this video)")
    if pct < 10:
        # half-frame: the panel starts near 55% of H, so captions above about 76% would sit where the object goes.
        # Our captions move down to 76% of H for the whole video (one place, never jumping); burned ones cannot move.
        if not (cap_top and "--burned" in a):          # burned captions cannot move
            cap_top = max(cap_top or 0, 0.76 * H)
        if owner == "keep":
            # the owner's answer wins over the footage (05.12): he stays full screen, the animation is small,
            # one element at a time between the chin and the captions, never on the face
            top = min(top, face["forbid"][3] + 20)
            rule = ("kept: the face fills the frame and the owner chose to stay full screen, so the video never moves "
                    "(no half-frame). One element at a time in the band, as tall as the band and up to the full safe "
                    "width, never on the face. Up to two full-screen punch cards for the key lines")
        bottom = max(top, min(H - 320, cap_top - 40))
    data = {"mode": "full", "band": [round(top), round(bottom)], "band_pct": round(pct, 1),
            "rule": rule, "side_margins_x": side,
            "captions_top": round(cap_top) if cap_top else None, "headline": [round(v) for v in head] if head else None,
            "instagram_safe": {"x": [110, 930], "y": [270, 1600]}}
    if pct < 10:
        data["owner"] = owner
    save_json(jd / "band.json", data)
    say(json.dumps(data, ensure_ascii=False))
    if pct < 10 and owner is None:
        say("ASK THE OWNER the face fills the frame. In an overlay or iris style (axis 1a or 1c) he chose to stay full screen: ask him "
            "in one line whether to keep that (small animation under the chin) or move to a half-frame for this video "
            "only, then run band again with --owner keep or --owner half. Never switch without his answer")


def cmd_palette(a):
    import numpy as np
    from PIL import Image
    im = Image.open(a[0]).convert("RGBA")
    im.thumbnail((300, 300))
    px = np.asarray(im).reshape(-1, 4).astype(float)
    px = px[px[:, 3] > 200][:, :3]
    px = px[~np.all(px > 240, axis=1)]
    if len(px) < 10:
        die("the image has almost no colored pixels")
    k = min(5, len(np.unique(px.astype(int), axis=0)))
    cent = px[np.linspace(0, len(px) - 1, k).astype(int)]
    for _ in range(25):
        lab = np.argmin(((px[:, None, :] - cent[None]) ** 2).sum(-1), 1)
        cent = np.array([px[lab == j].mean(0) if np.any(lab == j) else cent[j] for j in range(k)])
    cols = [tuple(int(v) for v in c) for c in cent]

    def lum(c):
        r = [(v / 255) / 12.92 if v / 255 <= 0.03928 else ((v / 255 + 0.055) / 1.055) ** 2.4 for v in c]
        return 0.2126 * r[0] + 0.7152 * r[1] + 0.0722 * r[2]

    def sat(c):
        mx, mn = max(c), min(c)
        return 0 if mx == 0 else (mx - mn) / mx

    def contrast(c1, c2):
        l1, l2 = sorted((lum(c1), lum(c2)), reverse=True)
        return (l1 + 0.05) / (l2 + 0.05)

    hexs = lambda c: "#%02x%02x%02x" % c
    bg = max(cols, key=lum)
    if lum(bg) < 0.6:
        bg = (255, 251, 241)
    import colorsys
    hue = lambda c: colorsys.rgb_to_hsv(*(v / 255 for v in c))[0]
    by_sat = sorted(cols, key=sat, reverse=True)
    primary = by_sat[0]
    # the accent must look different from the primary: another hue, or else a light tint of the primary
    others = [c for c in by_sat[1:] if min(abs(hue(c) - hue(primary)), 1 - abs(hue(c) - hue(primary))) > 0.08 and sat(c) > 0.25]
    accent = others[0] if others else tuple(int(v + (255 - v) * 0.6) for v in primary)
    ink = min(cols, key=lum)
    if contrast(ink, bg) < 4.5:
        ink = (17, 17, 17) if lum(bg) > 0.4 else (255, 255, 255)
    def warm_score(c):
        h, l, sv = colorsys.rgb_to_hls(*(v / 255 for v in c))
        return sv if (h < 0.17 or h > 0.92) and sv > 0.35 else -1
    warm = max(cols, key=warm_score)
    warm = warm if warm_score(warm) > 0 else (255, 108, 76)
    res = {"all": [hexs(c) for c in cols], "bg": hexs(bg), "ink": hexs(ink), "primary": hexs(primary), "accent": hexs(accent),
           "warm": hexs(warm), "contrast_ink_on_bg": round(contrast(ink, bg), 2)}
    say(json.dumps(res))


# ----------------------------------------------------------------------------- commands: words

def cmd_transcribe(a):
    video = Path(a[0])
    name = a[a.index("--model") + 1] if "--model" in a else "ivrit"
    lang = a[a.index("--lang") + 1] if "--lang" in a else "he"
    jd = job_dir(video)
    wav = jd / "voice16k.wav"
    subprocess.run([ffmpeg_exe(), "-v", "error", "-y", "-i", str(video), "-vn", "-ac", "1", "-ar", "16000",
                    "-c:a", "pcm_s16le", str(wav)], check=True)
    # the sound goes to the model as samples decoded by our own ffmpeg, never as a file path: faster-whisper's
    # own file reader depends on the PyAV version that happened to install, and PyAV 19 breaks it
    import wave
    import numpy as np
    with wave.open(str(wav), "rb") as wf:
        audio = np.frombuffer(wf.readframes(wf.getnframes()), np.int16).astype(np.float32) / 32768.0
    from faster_whisper import WhisperModel
    say(f"loading model {name} (first time on this computer it downloads, see the model command)")
    model = WhisperModel(MODELS[name], device="cpu", compute_type="int8", download_root=str(STUDIO / "models"),
                         revision=MODEL_REVISIONS.get(MODELS[name]))
    say("transcribing, one line per sentence as it finishes")
    segs, info = model.transcribe(audio, language=None if lang == "auto" else lang, beam_size=5,
                                  word_timestamps=True, vad_filter=False, condition_on_previous_text=False)
    words, lines = [], []
    for s in segs:
        say(f"[{s.start:6.2f} -> {s.end:6.2f}] {s.text.strip()}")
        lines.append({"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip()})
        for w in s.words or []:
            words.append({"w": w.word.strip(), "s": round(w.start, 2), "e": round(w.end, 2), "p": round(w.probability, 2)})
    save_json(jd / "words.json", {"model": name, "words": words, "lines": lines})
    try:
        (jd / "proof.json").unlink()   # a proof belongs to the words it was made from
    except FileNotFoundError:
        pass
    (jd / "words.txt").write_text("\n".join(f"{w['s']:7.2f} {w['e']:7.2f}  {w['w']}" for w in words), encoding="utf-8")
    if words:
        span = words[-1]["e"] - words[0]["s"]
        say(f"TRANSCRIBED {len(words)} words ({len(words) / max(span, 0.1):.1f} words per second), saved to {jd / 'words.json'}")
    else:
        say("PROBLEM the model heard no speech. Check that the video has sound, or try --lang auto")
        sys.exit(2)


# ----------------------------------------------------------------------------- real material and the caption proof

WEB_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
WIKI_UA = "style-maker-kit/1.0 (reel video tool; python urllib)"


def _get(url, ua=WEB_UA, limit=12 << 20):
    import urllib.request
    if not url.lower().startswith(("https://", "http://")):
        raise ValueError("only http and https addresses")
    req = urllib.request.Request(url, headers={"User-Agent": ua, "Accept-Language": "he,en;q=0.8"})
    with urllib.request.urlopen(req, context=ssl_ctx(), timeout=30) as r:
        return r.read(limit), r.headers.get("Content-Type", ""), r.geturl()


def _save_material(jd, name, data, src, page):
    import io
    from PIL import Image
    safe = re.sub(r"[^\w\-]+", "-", name, flags=re.UNICODE).strip("-") or "material"
    mdir = jd / "material"
    mdir.mkdir(parents=True, exist_ok=True)
    from PIL import ImageOps
    im = Image.open(io.BytesIO(data))
    im.load()
    im = ImageOps.exif_transpose(im)   # a phone photo is stored sideways with a turn flag: apply the turn
    im = im.convert("RGBA")
    if max(im.size) > 1600:
        k = 1600 / max(im.size)
        im = im.resize((max(1, int(im.width * k)), max(1, int(im.height * k))), Image.LANCZOS)
    out = mdir / f"{safe}.png"
    im.save(out)
    src_file = mdir / "sources.json"
    rows = load_json(src_file, []) or []
    rows = [r for r in rows if r.get("file") != out.name] + [{"file": out.name, "name": name, "from": src, "page": page}]
    save_json(src_file, rows)
    say(f"MATERIAL {out}  {im.width}x{im.height}  from {src}")
    if min(im.size) < 200:
        say("NOTE small picture: fine for a logo or an icon inside a frame, too small to fill a frame")
    return out


def cmd_web(a):
    """Bring a real picture of something the video names (a site, an app, a tool) into the job's material folder.
    web <video> <name> <https://...>   the page's own share picture (og:image), or its icon
    web <video> <name> wiki:<Title>    the picture of that Wikipedia article (wiki:he:<Title> for Hebrew Wikipedia)"""
    import html as htmlmod
    import urllib.parse
    if len(a) < 3:
        die("usage: web <video> <name> <https://... | wiki:Title>")
    video, name, where = Path(a[0]), a[1], a[2]
    jd = job_dir(video)
    try:
        if where.startswith("wiki:"):
            rest = where[5:]
            lang, title = ("he", rest[3:]) if rest.startswith("he:") else ("en", rest)
            api = f"https://{lang}.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(title.replace(" ", "_"))
            j = json.loads(_get(api, WIKI_UA)[0].decode("utf-8"))
            img = (j.get("originalimage") or {}).get("source") or ""
            if not img or img.lower().split("?")[0].endswith(".svg") or (j.get("originalimage") or {}).get("width", 0) < 400:
                img = (j.get("thumbnail") or {}).get("source") or img
            if not img:
                die(f"NO IMAGE the article {title} has no picture. Try the official site of the thing instead", 3)
            data = None
            # a bigger render of the same picture, in the sizes Wikimedia serves
            for size in ((960, 500, 330) if "/thumb/" in img else (0,)):
                try:
                    data = _get(re.sub(r"/\d+px-", f"/{size}px-", img) if size else img, WIKI_UA)[0]
                    img = re.sub(r"/\d+px-", f"/{size}px-", img) if size else img
                    break
                except Exception as e:
                    say(f"SKIP size {size}: {e}")
            if data is None:
                die(f"NO IMAGE could not download the picture of {title}", 3)
            _save_material(jd, name, data, img, j.get("content_urls", {}).get("desktop", {}).get("page", api))
            return
        data, ctype, final = _get(where)
        if ctype.startswith("image/") and "svg" not in ctype:
            _save_material(jd, name, data, final, where)
            return
        page = data.decode("utf-8", "ignore")
        cands = []
        for m in re.finditer(r"<meta\b[^>]*>", page, re.I):
            tag = m.group(0)
            if re.search(r"""(?:property|name)\s*=\s*["'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["']""", tag, re.I):
                c = re.search(r"""content\s*=\s*["']([^"']+)["']""", tag, re.I)
                if c:
                    cands.append(c.group(1))
        icons = []
        for m in re.finditer(r"<link\b[^>]*>", page, re.I):
            tag = m.group(0)
            if re.search(r"""rel\s*=\s*["'][^"']*(?:apple-touch-icon|icon)[^"']*["']""", tag, re.I):
                c = re.search(r"""href\s*=\s*["']([^"']+)["']""", tag, re.I)
                if c and not c.group(1).startswith("data:") and not c.group(1).lower().split("?")[0].endswith(".svg"):
                    sz = re.search(r"""sizes\s*=\s*["'](\d+)""", tag, re.I)
                    icons.append((int(sz.group(1)) if sz else (180 if "apple-touch" in tag else 16), c.group(1)))
        cands += [u for _, u in sorted(icons, key=lambda x: -x[0])]   # the biggest icon first
        for c in cands:
            url = urllib.parse.urljoin(final, htmlmod.unescape(c))
            try:
                d2, ct2, _ = _get(url)
                if "svg" in ct2:
                    continue
                _save_material(jd, name, d2, url, where)
                return
            except Exception as e:
                say(f"SKIP {url}: {e}")
        die(f"NO IMAGE the page {where} has no share picture or icon that can be read. "
            "Try wiki:<the name> or another official page", 3)
    except SystemExit:
        raise
    except Exception as e:
        die(f"NO IMAGE could not read {where} ({e}). Try wiki:<the name> or another official page", 3)


def cmd_add(a):
    """Put a file the owner gave (photo, screenshot) into the material folder: add <video> <name> <file>.
    Only the owner's own files: a picture from the web comes in with kit web, and is cut with kit crop."""
    if len(a) < 3:
        die("usage: add <video> <name> <file>")
    f = Path(a[2])
    if not f.exists():
        die(f"no such file: {f}")
    if f.suffix.lower() in (".heic", ".heif"):
        die("HEIC photos cannot be read here. Ask the owner to send it as JPG or PNG (on iPhone: share, save as JPEG), "
            "or to take a screenshot of the photo", 3)
    try:
        _save_material(job_dir(Path(a[0])), a[1], f.read_bytes(), str(f.name), "from the owner")
    except Exception as e:
        die(f"could not open {f.name} as a picture ({e})", 3)


def _words_stamp(words):
    import hashlib
    return hashlib.sha256(json.dumps(words, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()[:16]


def _apply_proof(base, sugg):
    """The proofread words: the words kit proof listened to, with every decided place applied by its own
    position in them (places never overlap), the last place first so earlier positions do not move."""
    words = [dict(w) for w in base]
    def key(x):   # at the same position the word is replaced first, then the insert goes in front of it
        return (x["from"], 0 if x["kind"] == "insert" else 1)
    for x in sorted((y for y in sugg if y.get("decided") in ("take", "text") and y["kind"] != "sense"), key=key, reverse=True):
        i1, i2 = x["from"], x["to"] + 1          # an insert has to = from - 1: nothing is replaced
        if x["decided"] == "take":
            repl = [{"w": w["w"], "s": w["s"], "e": w["e"], "p": 1.0} for w in x["new_words"]]
        else:
            toks = x["text"].split()
            span = base[i1:i2] or x["new_words"]
            s0, e0 = (span[0]["s"], span[-1]["e"]) if span else (x["s"], x["e"])
            tot = sum(len(t) for t in toks) or 1
            repl, t = [], s0
            for tk in toks:
                d = (e0 - s0) * len(tk) / tot
                repl.append({"w": tk, "s": round(t, 2), "e": round(t + d, 2), "p": 1.0})
                t += d
        words[i1:i2] = repl
    return words


def _words_txt(jd, words):
    (jd / "words.txt").write_text("\n".join(f"{w['s']:7.2f} {w['e']:7.2f}  {w['w']}" for w in words), encoding="utf-8")


def cmd_proof(a):
    """Listen to the video a second time, piece by piece, with the names of the video as context, and print every
    place where the two listens differ, plus every word the model was unsure of. Nothing changes until kit fix.
    proof <video> [--terms "Claude Code, After Effects, ..."]"""
    import difflib
    import wave
    import numpy as np
    video = Path(a[0])
    jd = job_dir(video)
    wj = load_json(jd / "words.json")
    if not wj or not wj.get("words"):
        die("no words.json, run transcribe first")
    words = [{k: v for k, v in w.items() if k != "hide"} for w in wj["words"]]
    wj["words"] = words
    terms = a[a.index("--terms") + 1] if "--terms" in a else ""
    wav = jd / "proof16k.wav"
    subprocess.run([ffmpeg_exe(), "-v", "error", "-y", "-i", str(video), "-vn", "-ac", "1", "-ar", "16000",
                    "-c:a", "pcm_s16le", str(wav)], check=True)
    with wave.open(str(wav), "rb") as wf:
        audio = np.frombuffer(wf.readframes(wf.getnframes()), np.int16).astype(np.float32) / 32768.0
    from faster_whisper import WhisperModel
    name = wj.get("model", "ivrit")
    say(f"loading model {name} for the second listen")
    model = WhisperModel(MODELS.get(name, MODELS["ivrit"]), device="cpu", compute_type="int8",
                         download_root=str(STUDIO / "models"), revision=MODEL_REVISIONS.get(MODELS.get(name, "")))
    # pieces of up to 9 s, cut at pauses, so each piece is a sentence or two
    pieces, cur = [], [words[0]]
    for w in words[1:]:
        if w["e"] - cur[0]["s"] > 9 or w["s"] - cur[-1]["e"] > 0.6:
            pieces.append(cur)
            cur = []
        cur.append(w)
    pieces.append(cur)
    new = []
    prompt = (terms + ".") if terms else None
    for pc in pieces:
        s0, e0 = max(0.0, pc[0]["s"] - 0.3), pc[-1]["e"] + 0.3
        seg_audio = audio[int(s0 * 16000):int(e0 * 16000)]
        segs, _ = model.transcribe(seg_audio, language="he", beam_size=5, initial_prompt=prompt, word_timestamps=True,
                                   condition_on_previous_text=False, vad_filter=False)
        got = []
        for sg in segs:
            for w in sg.words or []:
                t0 = s0 + w.start
                # only words of this piece: the padding hears the edge of the next and previous ones
                last_mid = (pc[-1]["s"] + pc[-1]["e"]) / 2
                if pc[0]["s"] - 0.15 <= t0 < last_mid:
                    got.append({"w": w.word.strip(), "s": round(t0, 2), "e": round(s0 + w.end, 2), "p": round(w.probability, 2)})
        new += got
        say(f"[{pc[0]['s']:6.2f}] first:  {' '.join(x['w'] for x in pc)}")
        say(f"[{pc[0]['s']:6.2f}] second: {' '.join(x['w'] for x in got)}")
    A = [_norm_word(w["w"]) for w in words]
    B = [_norm_word(w["w"]) for w in new]
    sm = difflib.SequenceMatcher(None, A, B, autojunk=False)
    sugg = []
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == "equal":
            continue
        old_ws, new_ws = words[i1:i2], new[j1:j2]
        k = j2 - j1
        if op == "insert" and (A[max(0, i1 - k):i1] == B[j1:j2] or A[i1:i1 + k] == B[j1:j2]):
            continue   # the same words heard twice at the edge of two pieces
        sugg.append({"n": len(sugg) + 1, "kind": op, "from": i1, "to": i2 - 1,
                     "old": " ".join(w["w"] for w in old_ws), "new": " ".join(w["w"] for w in new_ws),
                     "s": (old_ws or new_ws)[0]["s"], "e": (old_ws or new_ws)[-1]["e"], "new_words": new_ws,
                     "decided": None})
    unsure = [i for i, w in enumerate(words) if w.get("p", 1) < 0.6 and not any(x["from"] <= i <= x["to"] for x in sugg)]
    for i in unsure:
        sugg.append({"n": len(sugg) + 1, "kind": "unsure", "from": i, "to": i, "old": words[i]["w"], "new": "",
                     "s": words[i]["s"], "e": words[i]["e"], "new_words": [], "decided": None})
    stamp = _words_stamp(words)
    kept = (load_json(jd / "proof.json", {}) or {}).get("spelled", [])   # spelling fixes and owner flags stay on record
    save_json(jd / "proof.json", {"suggestions": sugg, "base": words, "stamp": stamp, "spelled": kept})
    wj["proof"] = {"done": False, "open": len(sugg), "stamp": stamp}
    save_json(jd / "words.json", wj)
    say("")
    for x in sugg:
        if x["kind"] == "unsure":
            say(f"#{x['n']:<3} {x['s']:6.2f}  word {x['from']}  \"{x['old']}\"  the model was unsure of it (keep, or the right words)")
        else:
            say(f"#{x['n']:<3} {x['s']:6.2f}  words {x['from']}-{x['to']}  first \"{x['old']}\"  second \"{x['new']}\"")
    say(f"PROOF {len(sugg)} places to decide. For each one: kit fix <video> take N (the second listen is right), "
        "kit fix <video> keep N (the first is right), or kit fix <video> N \"<words>\" (join a word that was cut in two, "
        "or the right spelling of a name). Only words one of the two listens heard. Then: kit fix <video> done")


def cmd_fix(a):
    """Decide the places kit proof printed. fix <video> take N | keep N | N "<words>" | done"""
    usage = ('usage: fix <video> take N | keep N | N "<words>" | flag I J "<why>" | hide N | done'
             ' | spell "<as written>" "<right spelling>" | owner "<what he flagged>" ["<right words>"]')
    if len(a) < 2:
        die(usage)
    video = Path(a[0])
    jd = job_dir(video)
    wj = load_json(jd / "words.json")
    pj = load_json(jd / "proof.json")
    if not wj or not pj:
        die("run kit proof first")
    sugg = pj["suggestions"]
    stamp = pj.get("stamp")
    if not stamp or (wj.get("proof") or {}).get("stamp") != stamp or "base" not in pj:
        die("this proof was made from other words (the video was transcribed again). Run kit proof again", 4)
    sense = pj.get("sense")
    if a[1] == "done":
        left = [x["n"] for x in sugg if not x.get("decided")]
        if left:
            die("not done yet, still to decide: " + ", ".join(f"#{n}" for n in left), 4)
        if not sense or not sense.get("read"):
            die("read the whole transcript first: kit sense <video>, flag what makes no sense, then kit sense <video> done", 4)
        words = _apply_sense(sense["base"], [x for x in sugg if x["kind"] == "sense"])
        for r in pj.get("spelled", []):
            if r.get("right"):
                words, _ = _apply_spell(words, r["wrong"], r["right"])
        changed = sum(1 for x in sugg if x["decided"] in ("take", "text"))
        hidden = [x for x in sugg if x["kind"] == "sense" and x["decided"] == "hide"]
        wj["words"] = words
        wj["proof"] = {"done": True, "open": 0, "changed": changed, "stamp": stamp,
                       "ask_owner": [{"at": x["s"], "heard": x["old"], "why": x.get("why", "")} for x in hidden]}
        save_json(jd / "words.json", wj)
        _words_txt(jd, words)
        say(f"PROOF DONE {changed} places changed. The captions now follow the proofread words")
        for x in hidden:
            say(f'ASK THE OWNER at {x["s"]:.1f}s the captions skip "{x["old"]}" ({x.get("why", "")}). '
                "Ask him what he said there, in the message before the render, or in the report if he said not to wait")
        return
    if a[1] == "flag":
        if not sense or "base" not in sense:
            die("run kit sense <video> first: flags point at the numbers it prints", 4)
        if sense.get("read"):
            die("the reading is marked done. To flag more, the proof has to run again", 4)
        try:
            i1, i2, why = int(a[2]), int(a[3]), " ".join(a[4:]).strip()
        except (IndexError, ValueError):
            die('usage: fix <video> flag <first> <last> "<why>"')
        ws = sense["base"]
        if not (0 <= i1 <= i2 < len(ws)):
            die(f"the numbers are 0 to {len(ws) - 1}")
        taken = [y for y in sugg if y["kind"] == "sense" and not (i2 < y["from"] or i1 > y["to"])]
        if taken:
            die(f"words {i1}-{i2} overlap place #{taken[0]['n']}")
        n = max([y["n"] for y in sugg] or [0]) + 1
        old = " ".join(w["w"] for w in ws[i1:i2 + 1])
        sugg.append({"n": n, "kind": "sense", "from": i1, "to": i2, "old": old, "new": "", "why": why,
                     "s": ws[i1]["s"], "e": ws[i2]["e"], "new_words": [], "decided": None})
        save_json(jd / "proof.json", pj)
        wj["proof"] = {"done": False, "open": sum(1 for y in sugg if not y.get("decided")), "stamp": stamp}
        save_json(jd / "words.json", wj)
        say(f'#{n} flagged: "{old}" ({why}). Decide it: kit fix <video> {n} "<the words one of the two listens heard>" '
            f"when a listen had it right, or kit fix <video> hide {n} when no listen did: the captions skip it and you ask the owner")
        return
    if a[1] in ("spell", "owner"):
        # spell: the same sound written right ("לאורכי" is "לעורכי", a name's spelling), never another word.
        # owner: a caption the owner flagged; it stays on record, and kit summary says if it is still in the video.
        wrong = a[2].strip() if len(a) > 2 else ""
        right = " ".join(a[3:]).strip() if len(a) > 3 else ""
        if not wrong or (a[1] == "spell" and not right):
            die(usage)
        if not (wj.get("proof") or {}).get("done"):
            die("finish the proof first (kit fix <video> done), then fix the spelling", 4)
        n_ = 0
        if right:
            words, n_ = _apply_spell(wj["words"], wrong, right)
            if n_:
                wj["words"] = words
                save_json(jd / "words.json", wj)
                _words_txt(jd, words)
        if a[1] == "spell" and not n_:
            die(f'"{wrong}" is not in the captions as written. Copy it exactly from words.txt', 4)
        pj.setdefault("spelled", []).append({"wrong": wrong, "right": right, "by": "owner" if a[1] == "owner" else "me",
                                             "applied": n_})
        save_json(jd / "proof.json", pj)
        if n_:
            say(f'FIXED "{wrong}" is now "{right}" in {n_} place(s). Render again so the video has it')
        elif right:
            say(f'NOT FOUND "{wrong}" is not in the captions as written. Recorded as the owner\'s note; '
                "copy the words exactly from words.txt and run it again")
        else:
            say(f'RECORDED the owner flagged "{wrong}". Fix it (kit fix <video> owner "{wrong}" "<right words>"), '
                "render again, and kit summary says if it is still in the video")
        return
    try:
        if a[1] in ("take", "keep", "hide"):
            n, how, text = int(a[2]), a[1], None
        else:
            n, how, text = int(a[1]), "text", " ".join(a[2:]).strip()
    except (IndexError, ValueError):
        die(usage)
    if how == "text" and not text:
        die('write the words: fix <video> N "<words>"')
    x = next((y for y in sugg if y["n"] == n), None)
    if not x:
        die(f"no place #{n} in proof.json")
    if x.get("decided"):
        die(f"#{n} is already decided ({x['decided']})")
    if x["kind"] == "sense" and how in ("take", "keep"):
        die(f"#{n} makes no sense as heard, it is never shown silently. kit fix <video> {n} \"<words one listen heard>\", "
            f"or kit fix <video> hide {n} and ask the owner", 4)
    if x["kind"] != "sense" and how == "hide":
        die(f"hide is for places flagged with kit fix flag (#{n} is a place of the second listen)", 4)
    if x["kind"] != "sense" and sense and "base" in sense:
        die("the proof places are locked once kit sense started. To change one, run kit proof again", 4)
    if how == "take" and x["kind"] == "unsure":
        die(f"#{n} is a word the model was unsure of, there is no second version to take. "
            f"kit fix <video> keep {n} (it is right), or kit fix <video> {n} \"<the right words>\"", 4)
    x["decided"], x["text"] = how, text
    if x["kind"] == "sense":
        words = _apply_sense(sense["base"], [y for y in sugg if y["kind"] == "sense"])
    else:
        words = _apply_proof(pj["base"], sugg)
    if how == "hide":
        say(f"#{n}: \"{x['old']}\" is hidden from the captions. Ask the owner what he said at {x['s']:.1f}s")
    elif how == "keep":
        say(f"#{n}: kept \"{x['old']}\"")
    else:
        now = x["new"] if how == "take" else text
        say(f"#{n}: \"{x['old']}\" is now \"{now}\"" if now else f"#{n}: \"{x['old']}\" is removed")
    save_json(jd / "proof.json", pj)
    wj["words"] = words
    wj["proof"] = {"done": False, "open": sum(1 for y in sugg if not y.get("decided")), "stamp": stamp}
    save_json(jd / "words.json", wj)
    _words_txt(jd, words)


def cmd_crop(a):
    """Cut a picture in the material folder to the part that matters, keeping where it came from:
    crop <video> <name> <x0> <y0> <x1> <y1>   in pixels of the picture (kit web prints its size)"""
    if len(a) < 6:
        die("usage: crop <video> <name> <x0> <y0> <x1> <y1>")
    from PIL import Image
    jd = job_dir(Path(a[0]))
    safe = re.sub(r"[^\w\-]+", "-", a[1], flags=re.UNICODE).strip("-") or "material"
    f = jd / "material" / f"{safe}.png"
    if not f.exists():
        die(f"no picture {f.name} in material/. Bring it first with kit web (or kit add for the owner's own file)")
    try:
        x0, y0, x1, y1 = (int(float(v)) for v in a[2:6])
    except ValueError:
        die("usage: crop <video> <name> <x0> <y0> <x1> <y1>")
    im = Image.open(f).convert("RGBA")
    x0, y0, x1, y1 = max(0, x0), max(0, y0), min(im.width, x1), min(im.height, y1)
    if x1 - x0 < 8 or y1 - y0 < 8:
        die(f"the box is outside the picture ({im.width}x{im.height})")
    im.crop((x0, y0, x1, y1)).save(f)
    src = f.parent / "sources.json"
    rows = load_json(src, []) or []
    for r in rows:
        if r.get("file") == f.name:
            r["cropped"] = [x0, y0, x1, y1]
    save_json(src, rows)
    say(f"CROPPED {f.name} to {x1 - x0}x{y1 - y0}, the source stays as it was")


def _apply_spell(words, wrong, right):
    """Replace every run of words that reads `wrong` (punctuation and niqqud aside) with `right`, keeping the times of
    the run. Returns (new words, number of places)."""
    want = [_norm_word(x) for x in wrong.split() if _norm_word(x)]
    toks = right.split()
    if not want or not toks:
        return words, 0
    out, i, n = [], 0, 0
    norm = [_norm_word(w["w"]) for w in words]
    while i < len(words):
        if norm[i:i + len(want)] == want:
            run = words[i:i + len(want)]
            s0, e0 = run[0]["s"], run[-1]["e"]
            tail = re.search(r"[.,?!:;…]+$", run[-1]["w"].strip())
            tk = list(toks)
            if tail and not re.search(r"[.,?!:;…]$", tk[-1]):
                tk[-1] += tail.group(0)
            tot = sum(len(x) for x in tk) or 1
            t = s0
            for x in tk:
                d = (e0 - s0) * len(x) / tot
                out.append({"w": x, "s": round(t, 2), "e": round(t + d, 2), "p": 1.0})
                t += d
            i += len(want)
            n += 1
        else:
            out.append(words[i])
            i += 1
    return out, n


def _apply_sense(base, places):
    words = [dict(w) for w in base]
    for x in sorted((y for y in places if y.get("decided") in ("text", "hide")), key=lambda y: y["from"], reverse=True):
        i1, i2 = x["from"], x["to"] + 1
        if x["decided"] == "hide":
            for w in words[i1:i2]:
                w["hide"] = True
            continue
        toks = x["text"].split()
        s0, e0 = base[i1]["s"], base[i2 - 1]["e"]
        tot = sum(len(tk) for tk in toks) or 1
        repl, t = [], s0
        for tk in toks:
            d = (e0 - s0) * len(tk) / tot
            repl.append({"w": tk, "s": round(t, 2), "e": round(t + d, 2), "p": 1.0})
            t += d
        words[i1:i2] = repl
    return words


def cmd_sense(a):
    """After every proof place is decided: print the whole transcript, numbered, to read for words that are not real
    Hebrew words or make no sense where they stand. sense <video> prints it; flag with kit fix <video> flag I J "why";
    sense <video> done when you read it all."""
    if not a:
        die("usage: sense <video> [done]")
    jd = job_dir(Path(a[0]))
    wj = load_json(jd / "words.json")
    pj = load_json(jd / "proof.json")
    if not wj or not pj:
        die("run kit proof first")
    if (wj.get("proof") or {}).get("stamp") != pj.get("stamp"):
        die("this proof was made from other words. Run kit proof again", 4)
    left = [x["n"] for x in pj["suggestions"] if x["kind"] != "sense" and not x.get("decided")]
    if left:
        die("decide the proof places first: " + ", ".join(f"#{n}" for n in left), 4)
    sense = pj.setdefault("sense", {})
    if "base" not in sense:
        sense["base"] = _apply_proof(pj["base"], pj["suggestions"])
        sense["read"] = False
    if len(a) > 1 and a[1] == "done":
        sense["read"] = True
        save_json(jd / "proof.json", pj)
        flagged = [x for x in pj["suggestions"] if x["kind"] == "sense"]
        say(f"SENSE READ {len(flagged)} places flagged. Decide each one, then kit fix <video> done")
        return
    save_json(jd / "proof.json", pj)
    ws = sense["base"]
    say("Read every line as a sentence of the owner. Flag every run of words that is not a real Hebrew word, or that "
        "makes no sense where it stands (a word cut in two, a word that sounds like the right one but is another):")
    say('  kit fix <video> flag <first> <last> "<why, in a few words>"')
    line, start = [], 0
    for i, w in enumerate(ws):
        line.append(f"{w['w']}({i})")
        if len(line) >= 10 or w["w"].rstrip()[-1:] in ".?!" or i == len(ws) - 1:
            say(f"{ws[start]['s']:6.2f}  " + " ".join(line))
            line, start = [], i + 1
    say("When you read it all (flagged or not): kit sense <video> done")


def cmd_drop(a):
    """Take a picture out of the material folder (one that does not show what the sentence says):
    drop <video> <name> [words|blurry|unrelated]"""
    if len(a) < 2:
        die("usage: drop <video> <name> [words|blurry|unrelated]")
    jd = job_dir(Path(a[0]))
    safe = re.sub(r"[^\w\-]+", "-", a[1], flags=re.UNICODE).strip("-") or "material"
    mdir = jd / "material"
    f = mdir / f"{safe}.png"
    if not f.exists():
        die(f"no picture {f.name} in {mdir}")
    why = " ".join(a[2:]).strip()
    if why and why not in ("words", "blurry", "unrelated"):
        die("the reason is words (a sentence on it that was not said), blurry, or unrelated")
    f.unlink()
    rows = [r for r in (load_json(mdir / "sources.json", []) or []) if r.get("file") != f.name]
    save_json(mdir / "sources.json", rows)
    if why:
        # kit summary counts the pictures that did not go up, and why
        dropped = load_json(mdir / "dropped.json", []) or []
        dropped.append({"file": f.name, "why": why})
        save_json(mdir / "dropped.json", dropped)
    say(f"DROPPED {f.name}, {len(list(mdir.glob('*.png')))} pictures left in material/")


def cmd_strip(a):
    from PIL import Image, ImageDraw
    video, t0, t1, y0, y1 = Path(a[0]), float(a[1]), float(a[2]), float(a[3]), float(a[4])
    step = float(a[a.index("--step") + 1]) if "--step" in a else 0.1
    ts, t = [], t0
    while t <= t1 + 1e-6 and len(ts) < 40:
        ts.append(round(t, 2))
        t += step
    Y0, Y1 = int(y0 / 100 * H), int(y1 / 100 * H)
    rh = Y1 - Y0
    k = 540 / W
    out = Image.new("RGB", (540 + 90, int(rh * k) * len(ts)), (0, 0, 0))
    d = ImageDraw.Draw(out)
    for i, t in enumerate(ts):
        fr = Image.fromarray(grab(video, t)).crop((0, Y0, W, Y1)).resize((540, int(rh * k)))
        out.paste(fr, (90, i * int(rh * k)))
        d.text((6, i * int(rh * k) + 4), f"{t:.2f}s", fill=(255, 255, 0))
    p = job_dir(video) / f"strip_{t0:.2f}-{t1:.2f}.png"
    out.save(p)
    say(f"STRIP {p}  (one row per {step}s; the time a word first appears is its real onset)")


# ----------------------------------------------------------------------------- compositing

class Layouter:
    """Turns the scene's layout(t) answer into a base frame (the video where it should be)."""

    def __init__(self):
        import numpy as np
        self.np = np
        self.yy, self.xx = np.mgrid[0:H, 0:W].astype(np.float32)

    def base(self, frame, L):
        np = self.np
        bg = np.array(Canvas._c(L.get("bg", (255, 251, 241)))[:3], np.float32)
        mode = L.get("mode", "full")
        if mode == "full":
            z = float(L.get("zoom", 1.0))
            if z <= 1.0:
                return frame.astype(np.float32), ("full", 1.0, 0.0, 0.0)
            import cv2
            fx, fy = L.get("focus", (W / 2, H / 2))
            cw, ch = W / z, H / z
            sx = min(max(fx - cw / 2, 0), W - cw)
            sy = min(max(fy - ch / 2, 0), H - ch)
            crop = frame[int(sy):int(sy + ch), int(sx):int(sx + cw)]
            return cv2.resize(crop, (W, H), interpolation=cv2.INTER_LINEAR).astype(np.float32), ("full", z, sx, sy)
        out = np.empty((H, W, 3), np.float32)
        out[:] = bg
        if mode == "hidden":
            return out, None
        if mode == "iris":
            cx, cy, r = L["cx"], L["cy"], L["r"]
            vis = L.get("alpha", 1.0)
            if r <= 0 or vis <= 0:
                return out, None
            d = np.sqrt((self.xx - cx) ** 2 + (self.yy - cy) ** 2)
            m = np.clip(r - d + 0.5, 0, 1)[..., None] * vis
            out = out * (1 - m) + frame.astype(np.float32) * m
            ring = L.get("ring", 6)
            if ring and r < max_radius(cx, cy) - 1:
                ink = np.array(Canvas._c(L.get("ink", (26, 26, 26)))[:3], np.float32)
                rm = (np.clip(ring / 2 - np.abs(d - r) + 0.5, 0, 1) * vis)[..., None]
                out = out * (1 - rm) + ink * rm
            return out, ("circle", cx, cy, r)
        if mode == "split":
            h = int(L.get("h", 1056))
            fy = L.get("focus_y", H / 2)
            y0 = int(min(max(fy - h / 2, 0), H - h))
            out[:h] = frame[y0:y0 + h]
            return out, ("window", 0, 0, W, h, 0, y0, W, h)
        if mode == "window":
            import cv2
            x, y, w, h = int(L["x"]), int(L["y"]), int(L["w"]), int(L["h"])
            fx, fy = L.get("focus", (W / 2, H / 2))
            if w / h < W / H:
                src_h, src_w = H, H * w / h
            else:
                src_w, src_h = W, W * h / w
            z = max(1.0, L.get("zoom", 1.0))
            src_w, src_h = max(1, int(src_w / z)), max(1, int(src_h / z))
            sx = int(min(max(fx - src_w / 2, 0), W - src_w))
            sy = int(min(max(fy - src_h / 2, 0), H - src_h))
            crop = cv2.resize(frame[sy:sy + src_h, sx:sx + src_w], (w, h), interpolation=cv2.INTER_AREA)
            rad = L.get("radius", 32)
            yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
            dx = np.maximum(np.maximum(rad - xx, xx - (w - 1 - rad)), 0)
            dy = np.maximum(np.maximum(rad - yy, yy - (h - 1 - rad)), 0)
            m = np.clip(rad - np.sqrt(dx ** 2 + dy ** 2) + 0.5, 0, 1)[..., None]
            region = out[y:y + h, x:x + w]
            out[y:y + h, x:x + w] = region * (1 - m) + crop.astype(np.float32) * m
            return out, ("window", x, y, w, h, sx, sy, src_w, src_h)
        die(f"unknown layout mode {mode}")


def max_radius(cx, cy):
    return max(math.dist((cx, cy), c) for c in ((0, 0), (W, 0), (0, H), (W, H))) + 2


def iris(t, hide_at, show_at, face_c, dot, bg, ink=(26, 26, 26), ring=6):
    """The iris transition numbers, ready to return from layout(t).

    hide_at: the word where the full-screen scene starts. The circle starts closing 0.20 s before,
             shrinks to a 38 px dot over 0.45 s while its center travels from the face to dot (x, y),
             the empty spot where the full-screen scene's first element will appear, usually (540, 900),
             the dot holds 0.30 s and fades.
    show_at: the word where the speaker comes back. The circle opens from 38 px, 0.15 s before,
             over 0.45 s, around the face.
    show_at=None: the circle closes and never reopens (the closing: dot, then the logo in draw).
    Outside [hide_at - 0.2, show_at + 0.3] the answer is simply full screen.
    """
    c0 = hide_at - 0.20
    c1 = c0 + 0.45
    o0 = show_at - 0.15 if show_at is not None else float("inf")
    o1 = o0 + 0.45
    rf = max_radius(*face_c)
    if t < c0 or t >= o1:
        return {"mode": "full", "bg": bg}
    if t < c1:
        p = seg(t, c0, c1)
        k = 0.6 * expo_in(p) + 0.4 * ease_in_out_cubic(p)
        cx = face_c[0] + (dot[0] - face_c[0]) * ease_in_out_cubic(p)
        cy = face_c[1] + (dot[1] - face_c[1]) * ease_in_out_cubic(p)
        return {"mode": "iris", "cx": cx, "cy": cy, "r": rf + (38 - rf) * k, "bg": bg, "ink": ink, "ring": ring}
    if t < c1 + 0.30 + 0.15:
        fade = 1 - seg(t, c1 + 0.30, c1 + 0.45)
        return {"mode": "iris", "cx": dot[0], "cy": dot[1], "r": 38, "alpha": fade, "bg": bg, "ink": ink, "ring": ring}
    if t < o0:
        return {"mode": "hidden", "bg": bg}
    p = ease_in_out_cubic(seg(t, o0, o1))
    return {"mode": "iris", "cx": face_c[0], "cy": face_c[1], "r": 38 + (rf - 38) * p, "bg": bg, "ink": ink, "ring": ring}


def half(t, open_at, close_at, face, bg, h=None):
    """The half-frame numbers, ready to return from layout(t), for a face that fills the frame (band.json says none).

    The video is lifted and cropped, never shrunk: the whole face stays in the top part at full size, and a panel in
    bg rises under it, where the object of the line is drawn big (at least half the width).
    open_at:  the word the object lands on. The panel starts rising 0.15 s before, over 0.30 s (ease out).
    close_at: when the object has left. The panel goes down over 0.25 s (ease in), faster than it came (rule 9).
    h: the height of the video part once open. By default the face box plus 6% of H, between 45% and 62% of H
       (a face taller than about 62% of H is cropped at the chin, never shrunk).
    The answer has "panel_top": the y where the panel starts at time t (H when closed), for draw to place the object.
    Outside [open_at - 0.15, close_at + 0.25] the answer is simply full screen.
    """
    box = face["box"]
    if h is None:
        h = (box[3] - box[1]) + 0.06 * H
    h = int(min(0.62 * H, max(0.45 * H, h)))
    fy = (box[1] + box[3]) / 2
    o0, o1 = open_at - 0.15, open_at + 0.15
    c0, c1 = close_at, close_at + 0.25
    if t < o0 or t >= c1:
        return {"mode": "full", "bg": bg, "panel_top": H}
    if t < o1:
        k = ease_out_cubic(seg(t, o0, o1))
    elif t < c0:
        k = 1.0
    else:
        k = 1 - ease_in_cubic(seg(t, c0, c1))
    cur = int(round(H + (h - H) * k))
    if cur >= H:
        return {"mode": "full", "bg": bg, "panel_top": H}
    return {"mode": "split", "h": cur, "focus_y": fy, "bg": bg, "panel_top": cur}


KINETIC_MIN = 110   # a text this big or bigger is kinetic type (the key word itself), not a label


def punch(c, t, word, t0, top, bottom, color, x0=110, x1=930, weight=800, until=None):
    """The spoken key word as big kinetic type: it lands from large (1.25) on its onset t0 and springs back to 1,
    as in the punch cards of the MAKERS reels. One or two words, as said. It fills the width x0..x1 (the Instagram-safe
    x 110 to 930) and the height
    top..bottom (on a half-frame: L["panel_top"] + 40 to captions_top - 40), about 250 px tall when there is room.
    until: when it leaves (a quick fade over 0.15 s). Returns its box, or None when it is not on screen."""
    if t < t0 - 0.05 or (until is not None and t >= until + 0.15):
        return None
    room_h = bottom - top
    if room_h < 80:
        return None
    size = min(330, room_h / 1.3)          # room for the landing at 1.25 times the size
    w = c.text_width(word, size, weight) * 1.25
    if w > (x1 - x0):
        size = size * (x1 - x0) / w
    size = max(KINETIC_MIN, size)
    p = clamp01((t - (t0 - 0.05)) / 0.45)
    k = 1.25 - 0.25 * spring(p, dur=0.45)
    al = clamp01((t - (t0 - 0.05)) / 0.08)
    if until is not None and t > until:
        al *= 1 - clamp01((t - until) / 0.15)
    return c.text((x0 + x1) / 2, (top + bottom) / 2, word, size * k, color, weight=weight, anchor="mm", alpha=al)


def current_word(t, words, max_hold=0.9):
    """The word on screen at time t for one-word captions: from its onset until the next onset, at most max_hold.
    A word kit fix hid (it makes no sense and goes to the owner as a question) is never shown."""
    words = [w for w in words if not w.get("hide")]
    cur = None
    for i, w in enumerate(words):
        if w["s"] <= t:
            nxt = words[i + 1]["s"] if i + 1 < len(words) else w["e"] + max_hold
            if t < min(nxt, w["s"] + max_hold):
                cur = w
        else:
            break
    return cur


LINK_WORDS = {"של", "את", "על", "עם", "כי", "אם", "או", "גם", "רק", "כל", "לא", "אז", "זה", "זאת", "כמו", "הכי",
              "אני", "אתם", "אתה", "הוא", "היא", "אנחנו", "שאני", "שאתם", "כש", "יותר", "פשוט", "באמת", "ממש"}


def caption_chunks(words, max_words=3, max_gap=0.35):
    """Group words into caption chunks of up to max_words, breaking on pauses longer than max_gap.
    Each chunk: {"text", "s", "e", "words"}. Draw the chunk whose s <= t < e. A comma, period or
    semicolon at the end of a chunk is dropped from its text, as in the video editor's captions."""
    out = []
    for w in words:
        if w.get("hide"):   # hidden by kit fix: it makes no sense, it goes to the owner as a question, never on screen
            continue
        last = out[-1]["words"][-1]["w"].rstrip()[-1:] if out else ""
        ended = bool(last) and last in ".?!"   # a sentence ends with its chunk
        if out and not ended and len(out[-1]["words"]) < max_words and w["s"] - out[-1]["e"] < max_gap:
            out[-1]["words"].append(w)
            out[-1]["e"] = w["e"]
        else:
            # a chunk that ends on "של", "את", "כי"... cuts the phrase in two: carry that word to the next chunk
            moved = []
            if out and not ended and w["s"] - out[-1]["e"] < max_gap and len(out[-1]["words"]) > 1 \
                    and out[-1]["words"][-1]["w"].strip(".,") in LINK_WORDS:
                moved = [out[-1]["words"].pop()]
                out[-1]["e"] = out[-1]["words"][-1]["e"]
            out.append({"words": moved + [w], "s": (moved or [w])[0]["s"], "e": w["e"]})
    for ch in out:
        t = " ".join(x["w"] for x in ch["words"]).rstrip()
        while t and t[-1] in ".,…،;":
            t = t[:-1].rstrip()
        ch["text"] = t
    return out


def load_scenes(video):
    import importlib.util
    jd = job_dir(video)
    p = jd / "scenes.py"
    if not p.exists():
        die(f"no scenes.py in {jd}. Run: kit.py scaffold <video>")
    sys.path.insert(0, str(KIT_DIR))
    spec = importlib.util.spec_from_file_location("scenes", p)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    for need in ("layout", "draw"):
        if not hasattr(mod, need):
            die(f"scenes.py must define {need}(t, ...)")
    return mod


def compose(frame, t, scenes, lay):
    """Return (rgb uint8 frame, overlay alpha array or None, video placement)."""
    import numpy as np
    L = scenes.layout(t)
    base, placement = lay.base(frame, L)
    c = Canvas()
    scenes.draw(t, c)
    ov = c.result()
    if ov is not None:
        a = ov[..., 3:4].astype(np.float32) / 255
        base = base * (1 - a) + ov[..., :3].astype(np.float32) * a
        alpha = ov[..., 3]
    else:
        alpha = None
    return np.clip(base + 0.5, 0, 255).astype(np.uint8), alpha, placement


def face_hits(alpha, placement, face):
    """Rule 1: count overlay pixels on the face where the face is actually visible, in every layout mode."""
    import numpy as np
    if alpha is None or not face or placement is None:
        return 0
    fx0, fy0, fx1, fy1 = face["forbid"]
    kind = placement[0]
    if kind == "full":
        _, z, sx, sy = placement
        box = [(fx0 - sx) * z, (fy0 - sy) * z, (fx1 - sx) * z, (fy1 - sy) * z]
        clip = [0, 0, W, H]
    elif kind == "circle":
        box, clip = [fx0, fy0, fx1, fy1], [0, 0, W, H]
    elif kind == "window":
        _, x, y, w, h, sx, sy, sw, sh = placement
        box = [x + (fx0 - sx) * w / sw, y + (fy0 - sy) * h / sh, x + (fx1 - sx) * w / sw, y + (fy1 - sy) * h / sh]
        clip = [x + 8, y + 8, x + w - 8, y + h - 8]     # a frame drawn on the window edge is not "on the face"
    else:
        return 0
    x0, y0 = int(max(box[0], clip[0])), int(max(box[1], clip[1]))
    x1, y1 = int(min(box[2], clip[2])), int(min(box[3], clip[3]))
    if x1 <= x0 or y1 <= y0:
        return 0
    region = alpha[y0:y1, x0:x1] > 25
    if kind == "circle":
        _, cx, cy, r = placement
        yy, xx = np.mgrid[y0:y1, x0:x1]
        region &= (xx - cx) ** 2 + (yy - cy) ** 2 < r * r
    return int(region.sum())


def cmd_render(a):
    import numpy as np
    from PIL import Image, ImageDraw
    video = Path(a[0])
    jd = job_dir(video)
    scenes = load_scenes(video)
    face = load_json(jd / "face.json")
    lay = Layouter()
    if "--check" in a:
        ts = [float(x) for x in a[a.index("--check") + 1:] if not x.startswith("--")]
        cd = jd / "checks"
        cd.mkdir(exist_ok=True)
        thumbs, bad = [], 0
        for t in ts:
            fr, alpha, pl = compose(grab(video, t), t, scenes, lay)
            hits = face_hits(alpha, pl, face)
            p = cd / f"check_{t:07.2f}.png"
            Image.fromarray(fr).save(p)
            flag = f"  FACE COVERED ({hits} px) rule 1" if hits > 50 else ""
            bad += hits > 50
            say(f"STILL {p}{flag}")
            thumbs.append((t, Image.fromarray(fr).resize((270, 480)), hits > 50))
        cols = min(6, len(thumbs))
        rows = math.ceil(len(thumbs) / cols)
        sh = Image.new("RGB", (270 * cols, 504 * rows), (20, 20, 20))
        d = ImageDraw.Draw(sh)
        for i, (t, im, b) in enumerate(thumbs):
            x, y = (i % cols) * 270, (i // cols) * 504
            sh.paste(im, (x, y + 24))
            d.text((x + 6, y + 6), f"{t:.2f}s" + ("  FACE!" if b else ""), fill=(255, 80, 80) if b else (255, 255, 255))
        sp = cd / "sheet.png"
        sh.save(sp)
        say(f"CHECK SHEET {sp}")
        say("RULE 1 OK no overlay on the face" if not bad else f"RULE 1 BROKEN in {bad} stills")
        return
    info = probe(video)
    end = float(getattr(scenes, "END", info["duration"]))
    nframes = int(round(end * FPS))
    audio = a[a.index("--audio") + 1] if "--audio" in a else None
    out = Path(a[a.index("--out") + 1]) if "--out" in a else STUDIO / "out" / (video.stem + "-animated.mp4")
    if out.resolve() == Path(video).resolve():
        die("the output path is the original video. Choose another name, the original is never overwritten.")
    out = free_name(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    ff = ffmpeg_exe()
    dec = subprocess.Popen([ff, "-v", "error", "-i", str(video), "-vf", vf_fit(), "-f", "rawvideo", "-"],
                           stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    enc_cmd = [ff, "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-"]
    if audio:
        enc_cmd += ["-i", str(audio), "-map", "0:v", "-map", "1:a"]
    elif info["has_audio"]:
        enc_cmd += ["-i", str(video), "-map", "0:v", "-map", "1:a:0"]
    if "--grain" in a:
        enc_cmd += ["-vf", "noise=alls=4:allf=t", "-tune", "grain"]
    enc_cmd += ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "192k", "-t", f"{end:.3f}", "-movflags", "+faststart", str(out)]
    log = open(jd / "encode.log", "w")
    enc = subprocess.Popen(enc_cmd, stdin=subprocess.PIPE, stderr=log)
    size = W * H * 3
    last = np.zeros((H, W, 3), np.uint8)
    face_frames, lum_prev, jumps, frozen = [], None, [], 0
    wj = load_json(jd / "words.json", {}) or {}
    cap_words = [[w["w"], w["s"]] for w in wj.get("words", []) if not w.get("hide")]
    talk = (wj["words"][0]["s"], wj["words"][-1]["e"]) if wj.get("words") else (0.0, -1.0)
    modes = {}
    Canvas.seen = set()
    t_start = time.time()
    say(f"rendering {nframes} frames to {out}")
    for i in range(nframes):
        raw = dec.stdout.read(size)
        if raw and len(raw) == size:
            last = np.frombuffer(raw, np.uint8).reshape(H, W, 3)
        t = i / FPS
        if talk[0] <= t <= talk[1]:
            md = str(scenes.layout(t).get("mode", "full"))
            modes[md] = modes.get(md, 0) + 1
        fr, alpha, pl = compose(last, t, scenes, lay)
        if t > info["duration"] + 0.05 and pl is not None:
            frozen += 1
        if face_hits(alpha, pl, face) > 50:
            face_frames.append(round(t, 2))
        lum = float(fr[::8, ::8].mean())
        if lum_prev is not None and abs(lum - lum_prev) > 40:
            jumps.append(round(t, 2))
        lum_prev = lum
        enc.stdin.write(fr.tobytes())
        if i % FPS == 0 or i == nframes - 1:
            el = time.time() - t_start
            eta = el / (i + 1) * (nframes - i - 1)
            left = f"left about {eta / 60:.1f} min" if i >= nframes * 0.05 else "estimating time left"
            say(f"frame {i + 1}/{nframes}  {100 * (i + 1) / nframes:.0f}%  elapsed {el / 60:.1f} min  {left}")
    enc.stdin.close()
    enc.wait()
    dec.kill()
    log.close()
    if enc.returncode != 0:
        die(f"the encoder failed, see {jd / 'encode.log'}")
    flashes = [t for t in jumps if sum(1 for u in jumps if t <= u < t + 1) > 3]
    say("RULE 1 OK no overlay on the face" if not face_frames else f"RULE 1 BROKEN at {face_frames[:20]}")
    say("RULE 8 OK no flashing" if not flashes else f"RULE 8 CHECK brightness jumps at {sorted(set(flashes))[:20]}")
    if frozen:
        say(f"CHECK the source video ends at {info['duration']:.2f}s but {frozen} later frames still show it (a frozen picture). "
            "Make layout return hidden or a closed iris after the last word.")
    if jumps and not flashes:
        say(f"NOTE single brightness jumps (cuts in the source or iris edges) at {jumps[:10]}")
    # kit summary reads this: what this render really drew, so the report says only what is in the file
    save_json(jd / "render.json", {"out": str(out), "size": out.stat().st_size, "finished": time.time(),
                                   "rule1": not face_frames, "face_frames": face_frames[:20],
                                   "rule8": not flashes, "frozen": frozen,
                                   "caption_words": cap_words, "screen_texts": sorted(Canvas.seen),
                                   "talk_seconds_by_layout": {k: round(v / FPS, 1) for k, v in modes.items()}})
    Canvas.seen = None
    say(f"DONE {out}")


def cmd_scaffold(a):
    video = Path(a[0])
    jd = job_dir(video)
    p = jd / "scenes.py"
    if p.exists():
        say(f"EXISTS {p} (not overwritten)")
        return
    p.write_text(SCAFFOLD, encoding="utf-8")
    say(f"WROTE {p}")


SCAFFOLD = '''# -*- coding: utf-8 -*-
# scenes.py: the story of this reel as code. Every color, size, curve and duration comes from the
# style file (the tokens block). Every time comes from words.json (after checking it against burned captions).
# Rules the kit checks for you: nothing on the face (rule 1), no flashing (rule 8).
import json
from pathlib import Path
from kit import (Canvas, W, H, clamp01, seg, back, ease_out_cubic, ease_in_cubic, ease_in_out_cubic, expo_in,
                 bezier, spring, iris, half, current_word, caption_chunks, rand, hexrgb, on_twos, torn, morph, punch)

JOB = Path(__file__).parent
FACE = json.loads((JOB / "face.json").read_text(encoding="utf-8"))
BAND = json.loads((JOB / "band.json").read_text(encoding="utf-8"))["band"]      # [top, bottom] in px
WORDS = json.loads((JOB / "words.json").read_text(encoding="utf-8"))["words"]   # [{"w","s","e"}]
MATERIAL = JOB / "material"   # real pictures from kit web / kit add: c.shot(str(MATERIAL / "name.png"), x0, y0, x1, y1, ...)

# ---- tokens: copy them from the style file (the tokens block), nowhere else
BG = hexrgb("#fffbf1")
INK = hexrgb("#1a1a1a")
PRIMARY = hexrgb("#b9a7f0")
ACCENT = hexrgb("#efd9a8")
WARM = hexrgb("#ff6c4c")
RADIUS = 21        # the style's corner radius
BORDER = 0         # the style's outline width, 0 = no outline
SHADOW = None      # (-14, 14) only if the style has block shadows

# END = 30.0   # set this only if the closing needs time after the last word (seconds)

# ---- the story table, one row per idea. t = the onset of the word the visual lands on.
# (fill from the approved story table; one idea at a time, clean face between ideas)
SCENES = [
    # dict(name="card", t=2.20, until=3.40),
]
FULLSCREEN = [
    # (hide_at, show_at, (540, 900))   moments where the speaker is hidden and the screen explains.
    # hide_at and show_at are word onsets. The third value is the dot where the iris closes.
]
# Styles that never hide the speaker, when band.json says "none": a clean cut instead of the iris,
# return {"mode": "hidden", "bg": BG} between hide_at and show_at.
HALF = [
    # (open_at, close_at, bg)   only when band.json says "none" (the face fills the frame) and, in an overlay style,
    # "owner": "half" (he agreed to it for this video; "kept" means he stays full screen), only for an idea that has
    # something to show. layout returns half(t, open_at, close_at, FACE, bg). On the panel: a real picture in a frame
    # that runs off the bottom (c.shot, y1=H + 60), or the key word as big type (punch) on a colour panel
    # (bg = a token colour, not BG). Nothing drawn for itself, and nothing on the full frame while he talks.
]


def layout(t):
    """Where the video is at time t. See the style file for which modes this style uses."""
    for hide_at, show_at, dot in FULLSCREEN:
        if hide_at - 0.25 <= t < (show_at + 0.35 if show_at is not None else float("inf")):
            return iris(t, hide_at, show_at, FACE["center"], dot, BG, INK)
    for open_at, close_at, bg in HALF:
        if open_at - 0.15 <= t < close_at + 0.25:
            return half(t, open_at, close_at, FACE, bg)
    return {"mode": "full", "bg": BG, "panel_top": H}


def draw(t, c):
    """Everything above the video at time t. c is a Canvas (1080x1920 coordinates)."""
    top, bottom = BAND
    mid = (top + bottom) / 2
    for s in SCENES:
        if s["t"] - 0.4 <= t < s["until"] + 0.4:
            p_in = seg(t, s["t"] - 0.15, s["t"] + 0.25)          # enters just before its word
            p_out = seg(t, s["until"], s["until"] + 0.27)         # leaves faster than it came
            k = back(p_in) * (1 - expo_in(p_out))
            if k > 0:
                # an example; replace with the visual of the story table: a real picture in a frame
                # (c.shot(str(MATERIAL / "name.png"), ...)), or the spoken key word as big type:
                punch(c, t, "מילה", s["t"], top, bottom, INK, until=s["until"])
'''


# ----------------------------------------------------------------------------- sound

def _pink(n, seed):
    import numpy as np
    rng = np.random.default_rng(seed)
    x = rng.standard_normal(n)
    X = np.fft.rfft(x)
    f = np.arange(len(X))
    f[0] = 1
    y = np.fft.irfft(X / np.sqrt(f), n)
    return y / (np.abs(y).max() + 1e-9)


def _svf_bandpass(x, fc, q=1.2):
    """State variable band-pass with a per-sample center frequency array."""
    import numpy as np
    low = band = 0.0
    out = np.empty_like(x)
    damp = 1.0 / q
    for i in range(len(x)):
        f = 2 * math.sin(math.pi * min(fc[i], SR / 6) / SR)
        high = x[i] - low - damp * band
        band += f * high
        low += f * band
        out[i] = band
    return out


def _norm(x, peak_db=-3.0):
    import numpy as np
    m = np.abs(x).max()
    return x / m * (10 ** (peak_db / 20)) if m > 0 else x


def synth(name):
    """Returns (mono float array at SR, peak offset in seconds). All sounds made in code, no licenses."""
    import numpy as np
    t = lambda d: np.arange(int(d * SR)) / SR
    if name == "whoosh":
        d = 0.8; tt = t(d); p = tt / d
        fc = np.where(p < 0.5, 300 * (2500 / 300) ** (p / 0.5), 2500 * (900 / 2500) ** ((p - 0.5) / 0.5))
        y = _svf_bandpass(_pink(len(tt), 1), fc, 1.4) * np.sin(np.pi * p) ** 2
        return _norm(y), 0.4
    if name == "riser":
        d = 1.5; tt = t(d); p = tt / d
        fc = 200 * (6000 / 200) ** p
        y = _svf_bandpass(_pink(len(tt), 2), fc, 2.0) * p ** 2
        y[-int(0.004 * SR):] *= np.linspace(1, 0, int(0.004 * SR))
        return _norm(y), d
    if name == "sub":
        d = 0.6; tt = t(d)
        f = 70 * (32 / 70) ** np.clip(tt / 0.45, 0, 1)
        ph = 2 * np.pi * np.cumsum(f) / SR
        env = np.minimum(tt / 0.005, 1) * np.exp(-tt / 0.15)
        return _norm(np.sin(ph) * env), 0.005
    if name == "tick":
        tt = t(0.06)
        y = (np.sin(2 * np.pi * 900 * tt) + 0.25 * np.sin(2 * np.pi * 1800 * tt)) * np.exp(-tt / 0.012)
        return _norm(y), 0.0
    if name == "tick-high":
        tt = t(0.06)
        y = (np.sin(2 * np.pi * 1350 * tt) + 0.25 * np.sin(2 * np.pi * 2700 * tt)) * np.exp(-tt / 0.012)
        return _norm(y), 0.0
    if name == "knock":
        tt = t(0.12)
        y = np.sin(2 * np.pi * 180 * tt) * np.exp(-tt / 0.025)
        y[:int(0.01 * SR)] += _pink(int(0.01 * SR), 3) * 0.5
        return _norm(y), 0.0
    if name == "pop":
        tt = t(0.09)
        f = 500 + 600 * np.clip(tt / 0.07, 0, 1)
        y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt / 0.025)
        return _norm(y), 0.01
    if name == "click":
        tt = t(0.02)
        y = _pink(len(tt), 4) * np.exp(-tt / 0.003) + 0.3 * np.sin(2 * np.pi * 2000 * tt) * np.exp(-tt / 0.004)
        return _norm(y), 0.0
    if name == "chime":
        tt = t(1.0)
        y = sum(a * np.sin(2 * np.pi * f * tt) for f, a in ((1320, 1), (1980, 0.5), (2640, 0.25)))
        return _norm(y * np.minimum(tt / 0.003, 1) * np.exp(-tt / 0.3)), 0.003
    if name == "scratch":
        d = 0.35; tt = t(d)
        fc = 1500 + 2000 * (0.5 + 0.5 * np.sin(2 * np.pi * 18 * tt))
        y = _svf_bandpass(_pink(len(tt), 5), fc, 1.5) * np.sin(np.pi * tt / d) ** 0.5
        return _norm(y), 0.05
    if name == "stamp":
        tt = t(0.3)
        f = 90 * (50 / 90) ** np.clip(tt / 0.2, 0, 1)
        y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt / 0.07)
        n = _pink(len(tt), 6) * np.exp(-tt / 0.02)
        return _norm(y + 0.4 * n), 0.0
    die(f"unknown sound {name}")


SOUNDS = ["whoosh", "riser", "sub", "tick", "tick-high", "knock", "pop", "click", "chime", "scratch", "stamp"]


def cmd_sfx(a):
    import numpy as np
    import wave
    d = STUDIO / "sfx"
    d.mkdir(parents=True, exist_ok=True)
    index = {}
    for n in SOUNDS:
        y, pk = synth(n)
        with wave.open(str(d / f"{n}.wav"), "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes((np.clip(y, -1, 1) * 32767).astype("<i2").tobytes())
        index[n] = {"peak": pk, "dur": round(len(y) / SR, 3)}
        say(f"SOUND {n:10s} {len(y) / SR:.2f}s  peak at {pk:.3f}s")
    save_json(d / "index.json", index)
    say(f"LIBRARY {d}  (listen: kit.py open {d / 'whoosh.wav'})")


def _read_audio(path, dur=None):
    import numpy as np
    cmd = [ffmpeg_exe(), "-v", "error", "-i", str(path), "-vn", "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"]
    raw = subprocess.run(cmd, capture_output=True).stdout
    x = np.frombuffer(raw, np.float32).reshape(-1, 2).copy() if raw else np.zeros((0, 2), np.float32)
    if dur is not None:
        n = int(dur * SR)
        x = x[:n] if len(x) >= n else np.vstack([x, np.zeros((n - len(x), 2), np.float32)])
    return x


def _write_wav(path, x):
    import numpy as np
    import wave
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())


def loudness(path):
    """Integrated loudness (LUFS) and true peak (dBTP), measured by ffmpeg's EBU R128 meter."""
    import re
    p = subprocess.run([ffmpeg_exe(), "-hide_banner", "-nostats", "-i", str(path), "-filter_complex", "ebur128=peak=true",
                        "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace").stderr
    tail = p[p.rfind("Summary:"):]
    i = re.search(r"I:\s+(-?[\d.]+|-inf) LUFS", tail)
    tp = re.search(r"Peak:\s+(-?[\d.]+|-inf) dBFS", tail)
    f = lambda m: float(m.group(1)) if m and m.group(1) != "-inf" else -99.0
    return f(i), f(tp)


def _pad(dur, chord_every=4.8, swell_at=None, swell_db=6, swell_s=2.0):
    import numpy as np
    tt = np.arange(int(dur * SR)) / SR
    chords = [(220.0, 277.18, 329.63), (196.0, 246.94, 293.66), (174.61, 220.0, 261.63), (196.0, 261.63, 329.63)]
    y = np.zeros_like(tt)
    for k in range(int(dur / chord_every) + 1):
        a, b = k * chord_every, (k + 1) * chord_every + 1.0
        m = (tt >= a) & (tt < b)
        if not m.any():
            continue
        lt = tt[m] - a
        env = np.minimum(lt / 1.0, 1) * np.minimum(np.maximum((b - tt[m]) / 1.0, 0), 1)
        for f in chords[k % len(chords)]:
            y[m] += env * (np.sin(2 * np.pi * f * tt[m]) + 0.3 * np.sin(2 * np.pi * f * 2.003 * tt[m])) / 3
    if swell_at is not None:
        g = 10 ** (swell_db / 20)
        ramp = np.clip((tt - swell_at) / max(swell_s, 0.1), 0, 1)
        y *= 1 + (g - 1) * ramp
    return np.stack([y, y * 0.98], 1).astype(np.float32)


def cmd_mix(a):
    import numpy as np
    video, cues_p = Path(a[0]), Path(a[1])
    jd = job_dir(video)
    spec = load_json(cues_p)
    info = probe(video)
    dur = float(spec.get("end", info["duration"]))
    lib = STUDIO / "sfx"
    if not (lib / "index.json").exists():
        cmd_sfx([])
    index = load_json(lib / "index.json")
    say("reading the voice, placing the sounds, measuring loudness (under a minute)")
    voice = _read_audio(video, dur)
    seen, problems = {}, []
    sfx = np.zeros_like(voice)
    toy = sorted({L["sound"] for c in spec.get("cues", []) for L in (c.get("layers") or [{"sound": c["sound"]}])}
                 & {"chime", "tick-high", "pop"})
    if toy:
        say(f"NOTE {', '.join(toy)}: pitched sounds read as toys. Replace with knock, sub or stamp, or leave the beat silent.")
    for c in spec.get("cues", []):
        layers = c.get("layers") or [{"sound": c["sound"]}]
        sig = json.dumps(sorted((L["sound"], L.get("repeat", 1), L.get("pitch", 0)) for L in layers))
        if sig in seen and not spec.get("allow_repeat"):
            problems.append(f"rule 6: '{c.get('name', sig)}' repeats the sound of '{seen[sig]}'. Make each beat its own sound.")
        seen[sig] = c.get("name", sig)
        for L in layers:
            y, pk = synth(L["sound"])
            st = float(L.get("pitch", 0))
            if st:
                # a different pitch is a different sound (rich styles): resample by 2^(semitones/12)
                import numpy as np
                r = 2 ** (st / 12)
                idx = np.arange(0, len(y) - 1, r)
                y, pk = np.interp(idx, np.arange(len(y)), y), pk / r
            g = 10 ** (L.get("db", -10) / 20)
            n_rep, every = int(L.get("repeat", 1)), float(L.get("every", 0.045))
            for r in range(n_rep):
                start = c["t"] + L.get("offset", 0) + r * every - pk
                i0 = int(round(start * SR))
                j0 = max(0, -i0)
                i0 = max(0, i0)
                n = min(len(y) - j0, len(sfx) - i0)
                if n > 0:
                    sfx[i0:i0 + n] += (y[j0:j0 + n] * g)[:, None]
    bed_spec = spec.get("bed", {"type": "pad", "under_lu": 17})
    tmp = jd / "_voice.wav"
    _write_wav(tmp, voice)
    lv, _ = loudness(tmp)
    bed = np.zeros_like(voice)
    lb = -99.0
    if bed_spec.get("type", "pad") != "none":
        bed = _pad(dur, bed_spec.get("chord_every", 4.8), bed_spec.get("swell_after"), bed_spec.get("swell_db", 6), bed_spec.get("swell_s", 2.0))
        _write_wav(tmp, bed * 0.5)
        lb0, _ = loudness(tmp)
        target = lv - float(bed_spec.get("under_lu", 17))
        bed = bed * 0.5 * 10 ** ((target - lb0) / 20)
        _write_wav(tmp, bed)
        lb, _ = loudness(tmp)
    raw = voice + sfx + bed
    rawp = jd / "_mix_raw.wav"
    _write_wav(rawp, raw * 0.5)
    ff = ffmpeg_exe()
    p1 = subprocess.run([ff, "-hide_banner", "-i", str(rawp), "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
                        capture_output=True, text=True, encoding="utf-8", errors="replace").stderr
    m = json.loads(p1[p1.rfind("{"):p1.rfind("}") + 1])
    out = jd / "mix.wav"
    af = (f"loudnorm=I=-14:TP=-1.5:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:"
          f"measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true,"
          f"aresample={SR}")
    subprocess.run([ff, "-v", "error", "-y", "-i", str(rawp), "-af", af, "-ar", str(SR), str(out)], check=True)
    li, tp = loudness(out)
    tmp.unlink(missing_ok=True)
    gap = lv - lb if lb > -98 else None
    say(f"voice {lv:.1f} LUFS   bed {lb:.1f} LUFS   gap {gap:.1f} LU" if gap is not None else f"voice {lv:.1f} LUFS   no bed")
    say(f"final {li:.1f} LUFS   true peak {tp:.1f} dBTP   cues {len(spec.get('cues', []))} in {dur:.1f}s")
    if gap is not None and gap < 12:
        problems.append(f"rule 10: the bed is only {gap:.1f} LU under the voice, it must be at least 12")
    if tp > -1.0:
        problems.append(f"rule 10: true peak {tp:.1f} dBTP is above -1. Lower the loudest cue db and mix again")
    for pr in problems:
        say("PROBLEM " + pr)
    save_json(jd / "mix.json", {"ok": not problems, "cues": len(spec.get("cues", [])), "gap": gap,
                                "true_peak": tp, "at": time.time()})
    if problems:
        say("MIX NOT READY: fix the problems above in cues.json and run mix again")
        sys.exit(2)
    say(f"MIX {out}")


# ----------------------------------------------------------------------------- delivery

def cmd_verify(a):
    from PIL import Image, ImageDraw
    import numpy as np
    video = Path(a[0])
    info = probe(video)
    p = subprocess.run([ffmpeg_exe(), "-hide_banner", "-i", str(video)], capture_output=True, text=True, encoding="utf-8", errors="replace").stderr
    ok = True
    say("checking the delivered file (size, codec, loudness, frames)")
    say(f"file {video}  {video.stat().st_size / 1e6:.1f} MB  {info['duration']:.2f}s  {info['width']}x{info['height']}")
    if (info["width"], info["height"]) != (W, H):
        ok = False; say("PROBLEM size is not 1080x1920")
    if "h264" not in p:
        ok = False; say("PROBLEM video is not h264")
    li = tp = None
    if not info["has_audio"]:
        ok = False; say("PROBLEM no audio in the delivered file")
    else:
        li, tp = loudness(video)
        say(f"loudness {li:.1f} LUFS   true peak {tp:.1f} dBTP")
        if tp > -1.0:
            ok = False; say("PROBLEM true peak above -1 dBTP")
    ts = [float(x) for x in a[a.index("--at") + 1:]] if "--at" in a else [info["duration"] * k / 7 for k in range(1, 7)]
    outd = Path(STUDIO / "jobs" / re.sub(r"-animated(-\d+)?$", "", video.stem) / "delivered")
    outd.mkdir(parents=True, exist_ok=True)
    sheet = Image.new("RGB", (270 * min(6, len(ts)), 504 * math.ceil(len(ts) / 6)), (20, 20, 20))
    d = ImageDraw.Draw(sheet)
    for i, t in enumerate(ts):
        cmd = [ffmpeg_exe(), "-v", "error", "-ss", f"{t:.3f}", "-i", str(video), "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
        raw = subprocess.run(cmd, capture_output=True).stdout
        if len(raw) >= info["width"] * info["height"] * 3:
            im = Image.fromarray(np.frombuffer(raw[:info["width"] * info["height"] * 3], np.uint8).reshape(info["height"], info["width"], 3))
            im.save(outd / f"d_{t:07.2f}.png")
            x, y = (i % 6) * 270, (i // 6) * 504
            sheet.paste(im.resize((270, 480)), (x, y + 24))
            d.text((x + 6, y + 6), f"{t:.2f}s", fill=(255, 255, 255))
    sp = outd / "sheet.png"
    sheet.save(sp)
    save_json(outd / "verify.json", {"file": str(video), "size": video.stat().st_size, "ok": ok, "lufs": li,
                                     "true_peak": tp, "frames_at": [round(t, 2) for t in ts], "at": time.time()})
    say(f"DELIVERED FRAMES {sp}")
    say("FILE OK" if ok else "FILE HAS PROBLEMS")


def cmd_remux(a):
    """Swap only the sound of an already rendered MP4 (after a sound note), without rendering the video again."""
    out, mix = Path(a[0]), Path(a[1])
    tmp = out.with_name(out.stem + ".remux.mp4")
    r = subprocess.run([ffmpeg_exe(), "-v", "error", "-y", "-i", str(out), "-i", str(mix), "-map", "0:v", "-map", "1:a",
                        "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", str(tmp)])
    if r.returncode != 0 or not tmp.exists():
        die("could not replace the sound")
    tmp.replace(out)
    say(f"NEW SOUND IN {out}")


def cmd_wait(a):
    """Wait for a background job: returns within about 90 seconds with its latest line.
    Prints READY when the marker appears, STUCK when the log has not changed for 5 minutes."""
    log, marker = Path(a[0]).expanduser(), a[1]
    t0 = time.time()
    last = ""
    while time.time() - t0 < 90:
        if log.exists():
            txt = log.read_text(encoding="utf-8", errors="replace")
            lines = [l for l in txt.replace("\r", "\n").split("\n") if l.strip()]
            last = lines[-1] if lines else ""
            if marker in txt:
                say(last)
                say("READY")
                return
            if "Traceback" in txt or "PROBLEM" in txt:
                say("\n".join(lines[-5:]))
                say("FAILED")
                sys.exit(2)
            if time.time() - log.stat().st_mtime > 300:
                say(last)
                say("STUCK: nothing new in the log for 5 minutes")
                sys.exit(3)
        time.sleep(5)
    say(last)
    say("STILL RUNNING (run the same wait command again)")


# ----------------------------------------------------------------------------- commands: the story check

STORY_THRESHOLDS = {
    "step": 0.2,          # seconds between sampled moments
    "min_px": 4000,       # overlay pixels (outside the caption rows) that count as "a visual is on screen"
    "hook_by": 0.3,       # the first visual lands within this many seconds of the first spoken word
    "max_gap": 3.0,       # longest stretch of talk with nothing on screen but the face and captions
    "presence": {"overlay": 85, "iris": 60, "split": 0, "window": 0},   # % of the talk the speaker is on screen
    "max_full": {"overlay": 1, "iris": 2, "split": 9, "window": 9},     # full-screen moments while talking
    "max_full_len": 1.5,  # a full-screen card this short is not counted against presence
    "max_echo": 25,       # % of the visual time that may be a label repeating the caption, with no object
    "end_tail": 0.3,      # speech closer than this to the end of the file = the video was cut mid-sentence
    "text_hold": 1.2,     # seconds any text outside the captions stays whole on screen, so it can be read
    "material_min": 40,   # % of the visual time during the talk that shows real material, once material/ has 2+ pictures
}
HEB_PREFIX = "והבכלמש"


def _norm_word(w):
    w = unicodedata.normalize("NFKD", w)
    w = "".join(ch for ch in w if not unicodedata.combining(ch))
    return re.sub(r"[^\w%]", "", w.lower().replace("״", "").replace("׳", "").replace('"', "").replace("'", ""))


def _sourced(w, pool):
    if not w or len(w) <= 1 or w in pool:
        return True
    if w[0] in HEB_PREFIX and w[1:] in pool:
        return True
    return any(p[0] in HEB_PREFIX and p[1:] == w for p in pool if len(p) > 2)


_OBJECTS = ("rect", "circle", "line", "hand_ellipse", "image", "poly")


PIC_MIN_W = 240   # a picture narrower than this on a 1080 frame reads as an icon, not as the thing itself


def _record(c, rows):
    """Wrap one Canvas so a draw(t, c) call leaves a log: texts and drawn objects outside the caption rows.
    A card is the background of a label, so the shapes a card draws for itself are not objects."""
    log = {"texts": [], "objects": 0, "all": [], "pics": [], "tinfo": [], "shapes": [], "cards": [], "frames": [],
           "picbox": [], "imgs": []}
    depth = [0]

    def out_of_caps(y):
        return not rows or not (rows[0] <= y <= rows[1])

    def wrap(name):
        import inspect
        orig = getattr(c, name)
        sig = inspect.signature(orig)

        def f(*args, **kw):
            if depth[0] == 0:
                try:
                    v = sig.bind(*args, **kw).arguments
                    if name == "text":
                        txt = v.get("s")
                        if isinstance(txt, str) and txt.strip():
                            log["all"].append(txt)
                            if out_of_caps(float(v["y"])):
                                log["texts"].append(txt)
                    elif name == "rect":
                        if out_of_caps((float(v["y0"]) + float(v["y1"])) / 2):
                            log["objects"] += 1
                    if name in ("rect", "line", "poly", "circle", "hand_ellipse") and float(v.get("alpha", 1.0)) > 0.05:
                        # a shape drawn for itself, not the frame of a card, a picture or a word
                        if name == "rect":
                            bx = (float(v["x0"]), float(v["y0"]), float(v["x1"]), float(v["y1"]))
                        elif name in ("line", "poly"):
                            pts = [(float(q[0]), float(q[1])) for q in v["points"]]
                            bx = (min(q[0] for q in pts), min(q[1] for q in pts), max(q[0] for q in pts), max(q[1] for q in pts)) \
                                if pts else (0, 0, 0, 0)
                        elif name == "circle":
                            r_ = float(v["r"])
                            bx = (float(v["cx"]) - r_, float(v["cy"]) - r_, float(v["cx"]) + r_, float(v["cy"]) + r_)
                        else:
                            bx = (float(v["cx"]) - float(v["rx"]), float(v["cy"]) - float(v["ry"]),
                                  float(v["cx"]) + float(v["rx"]), float(v["cy"]) + float(v["ry"]))
                        if out_of_caps((bx[1] + bx[3]) / 2):
                            log["shapes"].append((name, bx))
                    if name == "card" and float(v.get("alpha", 1.0)) > 0.05 and float(v.get("scale", 1.0)) > 0:
                        sc = float(v.get("scale", 1.0))
                        cx, cy = (float(v["x0"]) + float(v["x1"])) / 2, (float(v["y0"]) + float(v["y1"])) / 2
                        hw, hh = (float(v["x1"]) - float(v["x0"])) / 2 * sc, (float(v["y1"]) - float(v["y0"])) / 2 * sc
                        log["cards"].append((cx - hw, cy - hh, cx + hw, cy + hh))
                    if name == "shot" and float(v.get("alpha", 1.0)) > 0.05 and float(v.get("scale", 1.0)) > 0:
                        sc = float(v.get("scale", 1.0))
                        cx, cy = (float(v["x0"]) + float(v["x1"])) / 2, (float(v["y0"]) + float(v["y1"])) / 2
                        hw, hh = (float(v["x1"]) - float(v["x0"])) / 2 * sc, (float(v["y1"]) - float(v["y0"])) / 2 * sc
                        log["frames"].append((cx - hw, cy - hh, cx + hw, cy + hh))
                        log["objects"] += 1
                    elif name == "line":
                        pts = [tuple(q) for q in v["points"]]
                        if pts and out_of_caps(sum(float(q[1]) for q in pts) / len(pts)):
                            log["objects"] += 1
                    elif name == "poly":
                        pts = [tuple(q) for q in v["points"]]
                        if len(pts) >= 3 and out_of_caps(sum(float(q[1]) for q in pts) / len(pts)):
                            log["objects"] += 1
                    elif name in ("circle", "hand_ellipse"):
                        if out_of_caps(float(v["cy"])):
                            log["objects"] += 1
                    elif name == "image":
                        if out_of_caps(float(v["cy"])):
                            log["objects"] += 1
                        if float(v.get("alpha", 1.0)) > 0.05:
                            w2 = float(v["w"]) * float(v.get("scale", 1.0))
                            log["imgs"].append((str(v.get("path", "")), float(v["cx"]), float(v["cy"]), w2))
                        w = float(v["w"]) * float(v.get("scale", 1.0))
                        if w >= PIC_MIN_W and 0 <= float(v["cy"]) <= 1600 and 0 <= float(v["cx"]) <= W \
                                and float(v.get("alpha", 1.0)) > 0.3:
                            log["pics"].append(str(v.get("path", "")))
                except (KeyError, IndexError, TypeError, ValueError):
                    pass
            depth[0] += 1
            try:
                r = orig(*args, **kw)
            finally:
                depth[0] -= 1
            if depth[0] == 0 and name == "text" and r:
                try:
                    v = sig.bind(*args, **kw).arguments
                    txt = v.get("s")
                    if isinstance(txt, str) and txt.strip() and float(v.get("alpha", 1.0)) > 0.05:
                        log["tinfo"].append({"s": txt, "y": float(v["y"]), "size": float(v["size"]),
                                             "box": tuple(float(q) for q in r), "cap": not out_of_caps(float(v["y"]))})
                except (KeyError, TypeError, ValueError):
                    pass
            if depth[0] == 0 and name == "shot" and r:
                log["picbox"].append(tuple(float(q) for q in r))
                # the picture inside the frame, as drawn: wide enough, and on the screen above y 1600
                bx0, by0, bx1, by1 = r
                vis_w = min(bx1, W) - max(bx0, 0)
                try:
                    al = float(sig.bind(*args, **kw).arguments.get("alpha", 1.0))
                except TypeError:
                    al = 1.0
                if vis_w >= PIC_MIN_W and by0 < 1600 and by1 > 0 and al > 0.3:
                    log["pics"].append(str(sig.bind(*args, **kw).arguments.get("path", "")))
            return r
        setattr(c, name, f)

    for n in _OBJECTS + ("text", "card", "shot"):
        wrap(n)
    return log


def cmd_story(a):
    """Measure the story before any render: hook, empty stretches, how much the speaker is on screen,
    full-screen moments, the closing, and every word written on screen against what was said or answered."""
    import ast
    import numpy as np
    T = STORY_THRESHOLDS
    video = Path(a[0])
    jd = job_dir(video)
    i = a.index("--presence") if "--presence" in a else -1
    presence = a[i + 1] if 0 <= i < len(a) - 1 else "overlay"
    if presence not in T["presence"]:
        die("--presence is overlay, iris, split or window (axis 1 of the style)")
    scenes = load_scenes(video)
    wj = load_json(jd / "words.json")
    if not wj or not wj.get("words"):
        die("no words.json, run transcribe first")
    words = wj["words"]
    band = load_json(jd / "band.json", {}) or {}
    cap = band.get("captions_top") or band.get("captions_y")
    rows = (int(cap) - 10, int(cap + 0.11 * H)) if cap else None
    if not band.get("captions_top") and band.get("captions_y"):
        cy_ = float(band["captions_y"])          # split and window: captions_y is the middle of the caption line
        rows = (int(cy_ - 0.03 * H), int(cy_ + 0.03 * H))   # one caption line; band.json's band starts below it
    first_s, last_e = words[0]["s"], words[-1]["e"]
    end = getattr(scenes, "END", None)
    end = float(end) if end else float(probe(video)["duration"])
    samples, logs, on_full, strip, lays = [], [], [], [], []
    base_bg = tuple(getattr(scenes, "BG", ()) or ())
    n = int(end / T["step"] + 1e-6)
    for i in range(n + 1):
        t = i * T["step"]
        L = scenes.layout(t)
        mode = L.get("mode", "full")
        if mode == "iris":
            seen = L.get("r", 0) >= 300 and L.get("alpha", 1) > 0.5
        else:
            seen = mode in ("full", "split", "window")
        c = Canvas()
        log = _record(c, rows)
        scenes.draw(t, c)
        ov = c.result()
        px = 0
        if ov is not None:
            al = ov[..., 3] > 25
            if rows:
                al[max(0, rows[0]):min(H, rows[1])] = False
            px = int(al.sum())
        samples.append((round(t, 2), seen, px >= T["min_px"]))
        low = 0
        if ov is not None and mode == "full":
            al2 = ov[..., 3] > 25
            if rows:
                al2[max(0, rows[0]):] = False      # captions and everything under them are not "on the face frame"
            low = int(al2.sum())
        on_full.append(mode == "full" and low >= T["min_px"])
        logs.append(log)
        # the part of the frame under the captions while the half-frame panel is open: the video, the panel's own
        # colour (a colour card), or what is drawn there; empty base background does not count
        fr = None
        if rows and mode == "split" and str(band.get("rule", "")).startswith("none"):
            hv = int(L.get("h", H))
            y_a = max(rows[1], 0)
            if hv < H - 20 and y_a < H - 20:
                pbg = tuple(L.get("bg", ()) or ())
                if base_bg and pbg and tuple(round(float(q)) for q in pbg[:3]) != tuple(round(float(q)) for q in base_bg[:3]):
                    fr = 1.0
                else:
                    cov = np.zeros((H - y_a, W), bool)
                    if ov is not None:
                        cov |= ov[y_a:H, :, 3] > 25
                    if hv > y_a:
                        cov[:hv - y_a] = True
                    fr = float(cov.mean())
        strip.append((fr, int(L.get("h", H)) if mode == "split" else None))
        lays.append(L)
    problems = []
    hook = next((t for t, _, v in samples if v), None)
    hook_dl = round(first_s + T["hook_by"], 2)
    # sampled every step seconds, so a visual that starts on time can be first seen up to one step later
    ok = hook is not None and hook <= hook_dl + T["step"] + 1e-6
    say(f"STORY hook: first visual at {hook if hook is not None else 'never'}s (first word at {first_s:.2f}s, needs to start by "
        f"{hook_dl}s, seen by {round(hook_dl + T['step'], 2)}s on the {T['step']}s grid)  {'OK' if ok else 'PROBLEM'}")
    if not ok:
        problems.append("hook")
    talk = [x for x in samples if first_s <= x[0] <= last_e]
    gap, worst, run0 = 0.0, (0, 0), None
    for t, _, v in talk:
        if not v and run0 is None:
            run0 = t
        if v and run0 is not None:
            if t - run0 > gap:
                gap, worst = t - run0, (run0, t)
            run0 = None
    if run0 is not None and last_e - run0 > gap:
        gap, worst = last_e - run0, (run0, last_e)
    ok = gap <= T["max_gap"]
    say(f"STORY longest stretch of talk with no visual: {gap:.1f}s ({worst[0]:.1f} to {worst[1]:.1f}), allowed {T['max_gap']}s  {'OK' if ok else 'PROBLEM'}")
    if not ok:
        problems.append("gap")
    fulls, r0 = [], None
    for t, s_, _ in talk + [(last_e + 1, True, False)]:
        if not s_ and r0 is None:
            r0 = t
        if s_ and r0 is not None:
            fulls.append((r0, min(t, last_e)))
            r0 = None
    allowed = T["max_full"][presence]
    if presence == "overlay" and str(band.get("rule", "")).startswith(("none", "kept")):
        allowed = 2  # no free band on camera: the band rule allows up to two full-screen moments
    # the allowed full-screen moments of up to max_full_len seconds do not count against presence,
    # so one card on the key line does not fail a short video
    short = sorted((y - x, x, y) for x, y in fulls if y - x <= T["max_full_len"] + T["step"] + 1e-6)[:allowed]
    exempt = [(x, y) for _, x, y in short]
    counted = [x for x in talk if not any(a_ <= x[0] < b_ for a_, b_ in exempt)]
    seen_pct = 100 * sum(1 for _, s_, _ in counted if s_) / max(1, len(counted))
    need = T["presence"][presence]
    ok = seen_pct >= need
    say(f"STORY speaker on screen {seen_pct:.0f}% of the talk, not counting up to {allowed} full-screen card(s) of "
        f"{T['max_full_len']}s or less ({presence} style needs {need}%)  {'OK' if ok else 'PROBLEM'}")
    if not ok:
        problems.append("presence")
    ok = len(fulls) <= allowed
    say(f"STORY full-screen moments while talking: {len(fulls)} " + " ".join(f"({x:.1f}-{y:.1f})" for x, y in fulls)
        + f", {presence} style allows {allowed}  {'OK' if ok else 'PROBLEM'}")
    if not ok:
        problems.append("full-screen")
    # the face fills the frame (band none): an element drawn on the full frame can only be small, and a small
    # element reads as an empty icon (round 3, 04.12). Every idea goes on a half-frame panel or a punch card.
    # the owner's answer to axis 1 wins over the footage (05.12): an overlay style moves to a half-frame or a split
    # only after he said yes to it for this video (band --owner half). Never silently.
    if presence in ("overlay", "iris"):
        moved = sorted({round(samples[i][0], 1) for i in range(len(samples))
                        if lays[i].get("mode") in ("split", "window") and first_s <= samples[i][0] <= last_e})
        rule_ = str(band.get("rule", ""))
        if rule_.startswith("none") and band.get("owner") != "half":
            problems.append("owner-choice")
            say(f"STORY PROBLEM the face fills the frame and the owner chose to stay full screen ({presence}). Ask him in one "
                "line: keep full screen with a small animation, or a half-frame for this video only. Then kit band "
                "... --owner keep (or --owner half) and run story again")
        elif moved and band.get("owner") != "half":
            problems.append("layout")
            say(f"STORY PROBLEM the video moves to a half-frame or a split at {moved[0]:.1f}s ({len(moved) * T['step']:.1f}s in all), "
                f"but the owner chose to stay full screen ({presence}) and did not agree to anything else. layout returns "
                '{"mode": "full"} (or the iris) while he talks')
        else:
            say(f"STORY layout follows the owner's answer ({'half-frame he agreed to' if band.get('owner') == 'half' else 'full screen'})  OK")
    if presence == "overlay" and str(band.get("rule", "")).startswith("none"):
        # until the last word starts: the closing card may land on the last word (axis 12)
        small = [samples[i][0] for i in range(len(samples)) if on_full[i] and first_s <= samples[i][0] < words[-1]["s"]]
        ok = not small
        say(f"STORY drawn on the full frame while he talks, with the face filling it: {len(small) * T['step']:.1f}s"
            + (f" (from {small[0]:.1f}s)" if small else "") + ", allowed 0: put the object on a half-frame panel, "
            "half(t, ...)  " + ("OK" if ok else "PROBLEM"))
        if not ok:
            problems.append("small-on-face")
    # real material: once the material folder has pictures, objects are built from them, not drawn
    mdir = jd / "material"
    pics = sorted(p.name for p in mdir.glob("*.png")) if mdir.is_dir() else []
    vis_talk = [(x, lg) for x, lg in zip(samples, logs) if x[2] and first_s <= x[0] <= last_e]
    def _real(lg):
        for q in lg["pics"]:
            try:
                rq = Path(q).resolve()
                if rq.parent == mdir.resolve() and rq.exists():
                    return True
            except (OSError, ValueError):
                pass
        return False
    real = sum(1 for _, lg in vis_talk if _real(lg))
    mat_pct = 100 * real / max(1, len(vis_talk))
    if len(pics) >= 2:
        ok = mat_pct >= T["material_min"]
        say(f"STORY real material on screen: {mat_pct:.0f}% of the visual time, from {len(pics)} pictures in material/ "
            f"(needs {T['material_min']}%)  {'OK' if ok else 'PROBLEM'}")
        if not ok:
            problems.append("material")
    else:
        say(f"STORY real material on screen: {mat_pct:.0f}% of the visual time; material/ has {len(pics)} picture(s), "
            "so an idea with no picture gets the key word as big type (punch) or the panel stays closed. "
            "Say in the story table and in the report which ideas got the word  NOTE")
    # rule 16: while he talks, nothing drawn for itself. A shape, a bar, a dot, an abstract timeline or progress bar
    # reads as a placeholder (round 5, 04.12). What may be on screen: a real picture from material/ (c.shot, c.image),
    # the spoken key word as big type (punch), and a card that carries words.
    talk = [i for i, x in enumerate(samples) if first_s <= x[0] <= last_e]
    def _meets(a_, b_, pad=6):
        return a_[0] < b_[2] + pad and b_[0] < a_[2] + pad and a_[1] < b_[3] + pad and b_[1] < a_[3] + pad
    drawn = []
    for i in talk:
        if samples[i][0] >= words[-1]["s"]:
            continue
        lg, Lx = logs[i], lays[i]
        why = []
        marks = [ti["box"] for ti in lg["tinfo"] if not ti["cap"]]   # a marker is on a word, never on a screenshot (10b)
        for n, bx in lg["shapes"]:
            if n == "rect":
                cw = max(0.0, min(bx[2], W) - max(bx[0], 0)) * max(0.0, min(bx[3], H) - max(bx[1], 0))
                if cw >= 0.5 * W * H:
                    continue          # a flat colour ground under a full-screen card
                if Lx.get("mode") == "window":
                    wx, wy, ww, wh = (float(Lx.get(k, 0)) for k in ("x", "y", "w", "h"))
                    if bx[0] <= wx + 2 and bx[1] <= wy + 2 and bx[2] >= wx + ww - 2 and bx[3] >= wy + wh - 2 \
                            and bx[0] >= wx - 60 and bx[1] >= wy - 60 and bx[2] <= wx + ww + 60 and bx[3] <= wy + wh + 60:
                        continue      # the frame of the speaker's window (axis 1d)
            if n in ("line", "hand_ellipse") and any(_meets(bx, m) for m in marks):
                continue              # a marker that circles, underlines or joins a word
            why.append(n)
        for b in lg["cards"]:
            if not any(b[0] <= ti["box"][0] + 2 and ti["box"][2] - 2 <= b[2] and b[1] - 2 <= (ti["box"][1] + ti["box"][3]) / 2 <= b[3] + 2
                       for ti in lg["tinfo"]) and not (rows and rows[0] - 6 <= b[1] and b[3] <= rows[1] + 6):
                why.append("empty card")
        for path, cx, cy, w2 in lg["imgs"]:
            try:
                ok_pic = Path(path).resolve().parent == mdir.resolve()
            except (OSError, ValueError):
                ok_pic = False
            if not ok_pic:
                why.append("picture not from material/")
        if why:
            drawn.append((samples[i][0], why[0]))
    ok = not drawn
    say(f"STORY drawn shapes while he talks: {len(drawn) * T['step']:.1f}s"
        + (f" (from {drawn[0][0]:.1f}s: {drawn[0][1]})" if drawn else "")
        + ", allowed 0: a real picture (c.shot), the key word as big type (punch), or the panel stays closed  "
        + ("OK" if ok else "PROBLEM"))
    if not ok:
        problems.append("drawn-shape")
    # rule 3: a caption never collides with a card, a picture or a word drawn above it
    hit = []
    if rows:
        r0, r1 = rows
        def crosses(y0, y1):   # an edge inside the caption rows; a card wholly behind them (a backdrop) is fine
            inside = r0 - 6 <= y0 and y1 <= r1 + 6
            return not inside and ((r0 < y0 < r1) or (r0 < y1 < r1))
        for i in talk:
            if samples[i][0] >= words[-1]["s"]:
                continue          # the closing card may land on the last word, with the captions stopped
            lg = logs[i]
            why = None
            for ti in lg["tinfo"]:
                if not ti["cap"] and ti["box"][1] < r1 and ti["box"][3] > r0:
                    why = f'the text "{ti["s"]}"'
            for b in lg["picbox"]:
                if b[1] < r0 + 4 and b[3] > r0 + 4:
                    why = "a picture"
            for b in lg["cards"] + lg["frames"]:
                if crosses(b[1], b[3]):
                    why = "the edge of a card or frame"
            if why:
                hit.append((samples[i][0], why))
    ok = not hit
    say(f"STORY captions collide with something drawn: {len(hit) * T['step']:.1f}s"
        + (f" (from {hit[0][0]:.1f}s: {hit[0][1]})" if hit else "") + f", allowed 0  {'OK' if ok else 'PROBLEM'}")
    if not ok:
        problems.append("caption-collision")
    # no empty strip: while the panel is open, what is under the captions is the material, a colour card or the video
    # only while the panel stands still: it rises and falls in a quarter second, with its content riding along
    def _still(i):
        hv = strip[i][1]
        return all(0 <= j < len(strip) and strip[j][1] == hv for j in (i - 1, i + 1))
    open_s = [(samples[i][0], strip[i][0]) for i in talk if strip[i][0] is not None and _still(i)]
    empty = [x for x, fr in open_s if fr < 0.5]
    if open_s:
        ok = not empty
        say(f"STORY empty strip under the captions while the panel is open: {len(empty) * T['step']:.1f}s"
            + (f" (from {empty[0]:.1f}s)" if empty else "")
            + ", allowed 0: a frame that runs off the bottom (c.shot), or a colour panel, half(..., bg=<colour>)  "
            + ("OK" if ok else "PROBLEM"))
        if not ok:
            problems.append("empty-strip")
    # the captions were proofread against a second listen (kit proof, kit fix ... done)
    pr = wj.get("proof") or {}
    pjf = load_json(jd / "proof.json") or {}
    ok = bool(pr.get("done")) and bool(pr.get("stamp")) and pr.get("stamp") == pjf.get("stamp")
    say(f"STORY captions proofread against a second listen: {'yes' if ok else 'no'}"
        + ("" if ok else " (run kit proof, decide every place with kit fix, then kit fix <video> done)")
        + f"  {'OK' if ok else 'PROBLEM'}")
    if not ok:
        problems.append("captions-proof")
    closing = any(v for t, _, v in samples if t > last_e)
    want = "--no-closing" not in a
    ok = closing or not want
    say(f"STORY closing visual after the last word ({last_e:.2f}s): {'yes' if closing else 'no'}  {'OK' if ok else 'PROBLEM'}")
    if not ok:
        problems.append("closing")
    # a label that only repeats the caption shown with it adds nothing: the viewer already reads it below
    echo = vis = 0
    for (t, _, v), log in zip(samples, logs):
        if not v or not (first_s <= t <= last_e):
            continue
        vis += 1
        small = [ti["s"] for ti in log["tinfo"] if not ti["cap"] and ti["size"] < KINETIC_MIN]
        if log["objects"] or not small:
            continue
        near = {_norm_word(w["w"]) for w in words if w["s"] < t + 0.5 and w["e"] > t - 1.5}
        said = [_norm_word(x) for txt in small for x in txt.split()]
        if said and all(_sourced(x, near) for x in said):
            echo += 1
    echo_pct = 100 * echo / max(1, vis)
    ok = echo_pct <= T["max_echo"]
    say(f"STORY labels that only repeat the caption, with no object: {echo_pct:.0f}% of the visual time "
        f"(allowed {T['max_echo']}%)  {'OK' if ok else 'PROBLEM'}")
    if not ok:
        problems.append("echo")
    # text that leaves before it can be read is noise: each text outside the captions stays whole text_hold seconds.
    # Typing (a text that grows) and counters (numbers only) are one text; a run still on at the end is fine.
    # After the last word there are no captions, so every text counts (a closing card may sit on the caption rows).
    def _key(x):
        return re.sub(r"\s+", " ", x).strip()
    # the last caption, still on screen after the last word, is a caption and not a closing text
    talk_idx = [i for i, x in enumerate(samples) if x[0] <= last_e]
    tail_caps = set()
    if talk_idx:
        lg = logs[talk_idx[-1]]
        tail_caps = {_key(x) for x in lg["all"]} - {_key(x) for x in lg["texts"]}
    runs, open_ = [], {}
    for idx, log in enumerate(logs + [{"texts": [], "all": []}]):
        late = idx < len(samples) and samples[idx][0] > last_e
        pool = log["texts"] + ([x for x in log["all"] if _key(x) not in tail_caps] if late else [])
        now = {_key(x) for x in pool if _key(x) and not re.fullmatch(r"[\d.,:%+\-\s]+", _key(x))}
        for k in list(open_):
            if k in now:
                continue
            grown = next((x for x in now if x != k and (x.startswith(k) or k.startswith(x))), None)
            if grown is not None and grown not in open_:
                open_[grown] = open_.pop(k)
                now.discard(grown)
                continue
            start = open_.pop(k)
            if idx < len(logs):
                runs.append((k, start, idx))
        for k in now:
            open_.setdefault(k, idx)
    short = [(k, i0 * T["step"], (i1 - i0) * T["step"]) for k, i0, i1 in runs
             if (i1 - i0) * T["step"] < T["text_hold"] - T["step"] + 1e-6]
    ok = not short
    say(f"STORY text outside the captions that leaves before {T['text_hold']}s: {len(short)}"
        + "".join(f' ("{k[:24]}" at {t0:.1f}s, {d:.1f}s)' for k, t0, d in short[:5]) + f"  {'OK' if ok else 'PROBLEM'}")
    if not ok:
        problems.append("text-hold")
    # a video that was cut out of a longer one often ends in the middle of a sentence
    src_dur = float(probe(video)["duration"])
    tail = src_dur - last_e
    ended = re.search(r"[.!?…]$", words[-1]["w"].strip()) is not None
    if wj.get("cut_at") or "--end-ok" in a or ended or tail >= T["end_tail"]:
        say(f"STORY the speech ends {tail:.2f}s before the end of the video  OK")
    else:
        problems.append("ending")
        say(f"STORY PROBLEM the speech runs to the last {tail:.2f}s of the video and the last word has no full stop, "
            "so the video may end mid-sentence. Read the last two lines of words.txt: if the last sentence is cut, "
            "run `kit cut` at the end of the last whole sentence and continue with the cut file; "
            "if it is complete, run story again with --end-ok")
    # every literal string written with c.text must come from the transcript or the owner's answers
    pool = {_norm_word(w["w"]) for w in words}
    ans = jd / "answers.md"
    if ans.exists():
        pool |= {_norm_word(x) for x in re.split(r"\s+", ans.read_text(encoding="utf-8-sig"))}
    else:
        say("STORY NOTE no answers.md in the job folder, words are checked against the transcript only")
    tree = ast.parse((jd / "scenes.py").read_text(encoding="utf-8-sig"))
    bad = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "text":
            for arg in node.args[:3]:
                if isinstance(arg, ast.Constant) and isinstance(arg.value, str):
                    for w in arg.value.split():
                        if not _sourced(_norm_word(w), pool):
                            bad.append((node.lineno, w))
    if bad:
        problems.append("words")
        say("STORY PROBLEM words on screen that were not said and not in the answers: "
            + ", ".join(f'line {n} "{w}"' for n, w in bad[:20]))
    else:
        say("STORY words on screen: all from the video or the answers  OK")
    say("STORY OK" if not problems else f"STORY NOT READY: {', '.join(problems)}")
    # kit summary reads this: what the story check really found, on which scenes.py
    save_json(jd / "story.json", {"ok": not problems, "problems": problems, "presence": presence,
                                  "seen_pct": round(seen_pct), "hook": hook, "first_word": first_s,
                                  "words_ok": not bad, "scenes_mtime": (jd / "scenes.py").stat().st_mtime,
                                  "at": time.time()})
    if problems:
        sys.exit(4)


def cmd_cut(a):
    """Cut the end of the video at a chosen second (the end of the last whole sentence), with a short fade on the sound.
    The original is never touched. The job folder of the cut file starts as a copy of the original's, with the words trimmed."""
    import shutil
    if len(a) < 2:
        die("usage: cut <video> <second>")
    video = Path(a[0])
    try:
        to = float(a[1].replace(",", "."))
    except ValueError:
        die(f"the second must be a number, like 28.7 (got {a[1]})")
    info = probe(video)
    if not 1.0 < to < info["duration"]:
        die(f"the cut must be between 1 and {info['duration']:.2f} seconds")
    out = free_name(STUDIO / "cut" / f"{video.stem}-cut.mp4")
    out.parent.mkdir(parents=True, exist_ok=True)
    fade = min(0.08, to / 10)
    cmd = [ffmpeg_exe(), "-v", "error", "-y", "-i", str(video), "-t", f"{to:.3f}",
           "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p"]
    if info["has_audio"]:
        cmd += ["-af", f"afade=t=out:st={to - fade:.3f}:d={fade:.3f}", "-c:a", "aac", "-b:a", "192k"]
    cmd += ["-movflags", "+faststart", str(out)]
    if subprocess.run(cmd).returncode != 0 or not out.exists():
        die("the cut failed")
    src = job_dir(video)
    if (STUDIO / "jobs" / out.stem).exists():
        die(f"a job folder for {out.stem} already exists and may hold your work. Remove or rename it first: {STUDIO / 'jobs' / out.stem}")
    dst = job_dir(out)
    for f in src.iterdir():
        if f.is_file() and (f.suffix in (".json", ".md") or f.name == "scenes.py"):
            shutil.copy2(f, dst / f.name)
    wj = load_json(src / "words.json")
    if wj and wj.get("words"):
        wj["words"] = [w for w in wj["words"] if w["e"] <= to + 0.05]
        wj["lines"] = [dict(l, end=min(l["end"], to)) for l in wj.get("lines", []) if l.get("start", 0) < to]
        wj["cut_at"] = to
        save_json(dst / "words.json", wj)
        (dst / "words.txt").write_text("\n".join(f"{w['s']:7.2f} {w['e']:7.2f}  {w['w']}" for w in wj["words"]),
                                       encoding="utf-8")
        last = wj["words"][-1]["w"] if wj["words"] else "(none)"
        say(f"CUT {out}  ({to:.2f}s, last word: {last}). From here on every command uses this file.")
    else:
        say(f"CUT {out}  ({to:.2f}s). No words.json was copied, run transcribe on the cut file.")


def cmd_open(a):
    p = str(Path(a[0]).resolve())
    if sys.platform.startswith("win"):
        os.startfile(p)
    elif sys.platform == "darwin":
        subprocess.run(["open", p])
    else:
        subprocess.run(["xdg-open", p])
    say(f"OPENED {p}")


# ----------------------------------------------------------------------------- commands: the report's gap lines

STORY_PROBLEM_HE = {
    "caption-collision": "משהו נוגע בכתוביות", "captions-proof": "הכתוביות לא הוגהו עד הסוף",
    "closing": "הסגירה בסוף לא לפי הסגנון", "drawn-shape": "צורות מצוירות בלי תוכן",
    "echo": "כרטיסים שרק חוזרים על הכתוביות", "empty-strip": "רקע ריק מתחת לכתוביות",
    "ending": "הסרטון אולי נגמר באמצע משפט", "full-screen": "יותר רגעי מסך מלא ממה שהסגנון מרשה",
    "gap": "קטע של יותר משלוש שניות בלי ויזואל", "hook": "הוויזואל הראשון מאחר",
    "layout": "המיקום שלך בסרטון לא כמו שבחרת", "material": "מעט מדי חומר אמיתי על המסך",
    "owner-choice": "לא נשאלת על המיקום, אף שהפנים ממלאות את המסך", "presence": "הפנים על המסך פחות ממה שהסגנון דורש",
    "small-on-face": "אלמנטים קטנים על הפריים המלא", "text-hold": "טקסט שיורד מהמסך לפני שאפשר לקרוא אותו",
    "words": "מילים על המסך שלא נאמרו ולא נכתבו בתשובות",
}
RUN_MAX_H = 6   # a start time older than this is not this run: the time line is left out


def _runs(tokens, want):
    """How many times the run of normalized words `want` appears in `tokens`."""
    k = len(want)
    return sum(1 for i in range(len(tokens) - k + 1) if k and tokens[i:i + k] == want)


def _toks(phrase):
    return [x for x in (_norm_word(y) for y in phrase.split()) if x]


def _drop_runs(seq, want):
    """seq with every run of `want` taken out (a gap left in its place, so nothing joins across it)."""
    out, i, k = [], 0, len(want)
    while i < len(seq):
        if k and seq[i:i + k] == want:
            out.append(None)
            i += k
        else:
            out.append(seq[i])
            i += 1
    return out


def _on_screen(phrase, seqs, besides=""):
    """True when the phrase is in the video: in the caption words or in any other text drawn on screen,
    not counting the places where it is only part of `besides` (the right words that contain it)."""
    want, other = _toks(phrase), _toks(besides)
    return bool(want) and any(_runs(_drop_runs(q, other) if other else q, want) for q in seqs)


def cmd_summary(a):
    """The gap lines of the report, from what the checks really found and what the render really drew.
    summary <video> <the MP4 the owner gets>. The model copies the lines between SUMMARY and END SUMMARY as they are."""
    if len(a) < 2:
        die("usage: summary <video> <the MP4 the owner gets>")
    video, mp4 = Path(a[0]), Path(a[1])
    if not mp4.exists():
        die(f"no file at {mp4}: give the MP4 the owner gets (the copy next to the original)")
    jd = job_dir(video)
    wj = load_json(jd / "words.json", {}) or {}
    pj = load_json(jd / "proof.json", {}) or {}
    st = load_json(jd / "story.json")
    rj = load_json(jd / "render.json")
    vj = load_json(jd / "delivered" / "verify.json")
    mj = load_json(jd / "mix.json")
    band = load_json(jd / "band.json", {}) or {}
    now_caps = [[w["w"], w["s"]] for w in wj.get("words", []) if not w.get("hide")]
    caps = [[str(c[0]), float(c[1])] for c in rj["caption_words"]] if rj else now_caps
    shown = [_toks(t) for t in (rj or {}).get("screen_texts", [])]
    cap_seq = [x for x in (_norm_word(w) for w, _ in caps) if x]
    # our captions are in the video only if the render really drew their words (not with burned captions, not 6d)
    drawn = {x for q in shown for x in q}
    ours = bool(cap_seq) and (not rj or sum(1 for x in cap_seq if x in drawn) >= 0.6 * len(cap_seq))
    seqs = ([cap_seq] if ours else []) + shown
    passed, failed, caught, open_ = [], [], [], []
    delivered = ""

    scenes_p = jd / "scenes.py"
    fresh = bool(st) and scenes_p.exists() and abs(st.get("scenes_mtime", 0) - scenes_p.stat().st_mtime) < 0.01
    if not fresh:
        failed.append("בדיקת הסיפור לא רצה על הגרסה האחרונה של הסצנות")
    else:
        probs = st.get("problems", [])
        if st.get("words_ok"):
            passed.append("כל מילה על המסך נאמרה בסרטון או נכתבה בתשובות")
        if "presence" not in probs:
            passed.append(f"הפנים על המסך {st.get('seen_pct')}% מזמן הדיבור")
        if st.get("hook") is not None and "hook" not in probs:
            passed.append(f"האנימציה מתחילה בשנייה {float(st['hook']):.1f}")
        failed += [STORY_PROBLEM_HE.get(x, x) for x in probs if x not in ("words",)]
        if not st.get("words_ok"):
            failed.append(STORY_PROBLEM_HE["words"])
    proof = wj.get("proof") or {}
    if proof.get("done") and (pj.get("sense") or {}).get("read"):
        passed.append("הכתוביות הוגהו מול הקשבה שנייה ונקראו כמשפטים")
    else:
        failed.append("הכתוביות לא הוגהו עד הסוף")
    if not rj:
        failed.append("אין רישום של הרינדור המלא, ולכן הפנים וההבזקים לא נבדקו")
    else:
        if rj.get("rule1"):
            passed.append("שום דבר לא מכסה את הפנים באף פריים")
        else:
            failed.append("בשניות " + ", ".join(f"{t:.1f}" for t in rj.get("face_frames", [])[:5]) + " משהו נוגע בפנים")
        if rj.get("rule8"):
            passed.append("אין הבזקים")
        else:
            failed.append("יש קפיצות בהירות מהירות")
        if [w for w, _ in now_caps] != [w for w, _ in caps]:
            failed.append("הכתוביות השתנו אחרי הרינדור, והסרטון עוד לא כולל את השינוי")
        if scenes_p.exists() and scenes_p.stat().st_mtime > float(rj.get("finished", 0)):
            failed.append("הסצנות השתנו אחרי הרינדור, והסרטון עוד לא כולל את השינוי")
    if mj and mj.get("ok"):
        passed.append(f"הקול הכי חזק והמצע {mj['gap']:.0f} דציבל מתחתיו" if mj.get("gap") is not None
                      else "הקול הכי חזק ואין מצע")
    elif mj:
        failed.append("הסאונד לא עבר את הבדיקה")
    after_render = not rj or (vj and float(vj.get("at", 0)) >= float(rj.get("finished", 0))
                                and mp4.stat().st_mtime >= float(rj.get("finished", 0)) - 1)
    if not vj or vj.get("size") != mp4.stat().st_size:
        failed.append("הקובץ שנמסר עצמו לא נבדק")
    elif not after_render:
        failed.append("הקובץ שנמסר לא נבדק אחרי הרינדור האחרון")
    elif vj.get("ok"):
        delivered = "את הקובץ שנמסר בדקתי עצמו: גודל, קידוד, סאונד ופריימים מתוכו."
    else:
        failed.append("בבדיקת הקובץ שנמסר נמצאה בעיה")

    # where the speaker is, against what he chose (axis 1)
    lay = None
    if st and rj:
        secs = rj.get("talk_seconds_by_layout", {})
        moved = secs.get("split", 0) + secs.get("window", 0)
        away = secs.get("hidden", 0) + secs.get("iris", 0)
        pres = st.get("presence")
        if pres in ("overlay", "iris"):
            name = "שכבה מעל" if pres == "overlay" else "איריס"
            if moved and band.get("owner") == "half":
                lay = (f"המיקום: בחרת {name}. הפנים ממלאות את המסך, ולכן בסרטון הזה, באישור שלך, "
                       f"{moved:.1f} שניות הן חצי מסך")
            elif moved:
                lay = f"המיקום: בחרת {name}, ובסרטון יש {moved:.1f} שניות של מסך מפוצל שלא אישרת"
                if STORY_PROBLEM_HE["layout"] not in failed:
                    failed.append(STORY_PROBLEM_HE["layout"])
            elif pres == "iris":
                lay = "המיקום: איריס, כמו שבחרת" + (f", עם {away:.1f} שניות במסך מלא" if away else "")
            else:
                lay = "המיקום: כמו שבחרת, במסך מלא לאורך כל הדיבור" + (
                    f", חוץ מ-{away:.1f} שניות של כרטיס במסך מלא" if away else "")
        else:
            name = {"split": "מסך מפוצל", "window": "חלון"}.get(pres, pres)
            lay = f"המיקום: {name}, כמו שבחרת"

    # what was caught on the way, counted only where the fix is really in the video
    changes = []
    for x in pj.get("suggestions", []):
        new = x.get("new") if x.get("decided") == "take" else x.get("text") if x.get("decided") == "text" else None
        if new is None or not x.get("old"):
            continue
        # where it was said: the caption words that start inside this place, in the video as rendered
        if not ours:
            break
        here = [[y for y in (_norm_word(w) for w, t in caps if x["s"] - 0.3 <= t <= x["e"] + 0.3) if y]]
        if new and _on_screen(new, here) and not _on_screen(x["old"], here, new):
            changes.append((x["old"], new))
    if changes:
        o, n_ = changes[0]
        caught.append(f'תיקנתי {len(changes)} מקומות בכתוביות, למשל "{o}" הפך ל"{n_}"' if len(changes) > 1
                      else f'תיקנתי מקום אחד בכתוביות: "{o}" הפך ל"{n_}"')
    merged = {}
    for r in pj.get("spelled", []):       # one line per phrase: a flag first and its fix later are one note
        m = merged.setdefault((r["wrong"], r.get("by") == "owner"), dict(r, applied=0))
        m["applied"] += int(r.get("applied") or 0)
        if r.get("right"):
            m["right"] = r["right"]
    for r in merged.values():
        still = _on_screen(r["wrong"], seqs, r.get("right", ""))
        fixed = bool(r.get("applied")) and not still and _on_screen(r.get("right", ""), seqs)
        if r.get("by") == "owner":
            open_.append(f'ביקשת לתקן "{r["wrong"]}": ' + ("תוקן" if fixed else "לא תוקן, זה עדיין בסרטון" if still
                         else "לא תוקן" + ("" if ours else ", כי הכתוביות בסרטון לא נכתבו כאן")))
        elif r.get("applied"):
            if fixed:
                caught.append(f'תיקנתי כתיב: "{r["wrong"]}" ל"{r["right"]}"')
            else:
                open_.append(f'הכתיב "{r["wrong"]}" עדיין לא תוקן בסרטון')
    dropped = load_json(jd / "material" / "dropped.json", []) or []
    k = sum(1 for d in dropped if d.get("why") == "words")
    if k:
        caught.append(f"{k} תמונות לא עלו כי היה עליהן משפט שלא נאמר בסרטון" if k > 1
                      else "תמונה אחת לא עלתה כי היה עליה משפט שלא נאמר בסרטון")
    k = sum(1 for d in dropped if d.get("why") in ("blurry", "unrelated"))
    if k:
        caught.append(f"{k} תמונות לא עלו כי היו מטושטשות או לא קשורות" if k > 1
                      else "תמונה אחת לא עלתה כי הייתה מטושטשת או לא קשורה")
    for q in proof.get("ask_owner", []):
        if any(w.get("hide") and abs(float(w["s"]) - float(q["at"])) < 0.05 for w in wj.get("words", [])):
            open_.append(f'בשנייה {float(q["at"]):.1f} שמעתי "{q["heard"]}" ולא הבנתי, ולכן זה לא בכתוביות. '
                         "מה נאמר שם? אתקן ואשלח שוב")

    # the time, only when this run measured it
    tline = None
    sp = STUDIO / "started-at"
    try:
        t0 = float(sp.read_text(encoding="utf-8").strip())
        dt = mp4.stat().st_mtime - t0
        if 0 < dt < RUN_MAX_H * 3600:
            m = round(dt / 60)
            tline = ("הזמן: " + ("פחות מדקה" if m < 1 else "דקה אחת" if m == 1 else f"{m} דקות")
                     + " מההודעה הראשונה ועד הקובץ, לפי השעון של המחשב, בלי לפתוח תוכנת עריכה.")
    except (OSError, ValueError):
        pass

    say("SUMMARY: copy the lines below, up to the closing line, into the report as they are (translate only if the "
        "owner writes in another language). Add nothing to them and drop nothing from them")
    say("מה בדקתי: " + (", ".join(passed) + "." if passed else "אף בדיקה לא רשומה כעוברת.") + (" " + delivered if delivered else ""))
    if failed:
        say("מה לא עבר: " + ", ".join(dict.fromkeys(failed)) + ".")
    if lay:
        say(lay + ".")
    say("מה נתפס בדרך: " + ("; ".join(caught) + "." if caught else "לא היה מה לתקן."))
    for line in open_:
        say(line + ".")
    if tline:
        say(tline)
    say("END SUMMARY")
    if failed or any("לא תוקן" in x for x in open_):
        say("SUMMARY HAS GAPS: the lines above say so. Fix them and run the steps again, or report them as they are")


COMMANDS = {
    "doctor": cmd_doctor, "font": cmd_font, "model": cmd_model, "info": cmd_info, "sheet": cmd_sheet,
    "frames": cmd_frames, "face": cmd_face, "band": cmd_band, "palette": cmd_palette, "transcribe": cmd_transcribe,
    "strip": cmd_strip, "scaffold": cmd_scaffold, "render": cmd_render, "sfx": cmd_sfx, "mix": cmd_mix,
    "verify": cmd_verify, "remux": cmd_remux, "wait": cmd_wait, "open": cmd_open, "story": cmd_story,
    "cut": cmd_cut, "web": cmd_web, "add": cmd_add, "proof": cmd_proof, "fix": cmd_fix,
    "drop": cmd_drop, "crop": cmd_crop, "sense": cmd_sense, "summary": cmd_summary,
}

if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in COMMANDS:
        print(__doc__)
        sys.exit(1)
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    COMMANDS[sys.argv[1]](sys.argv[2:])
