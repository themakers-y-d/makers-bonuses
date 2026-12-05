#!/usr/bin/env python3
"""Tests for the report lines of the reel style builder (`kit.py summary`) and the commands that feed it.

The report to the owner says what was checked, what was caught and fixed, what is still not fixed and how long it
took. In a measured run (05.12) the model wrote "fixed" about a caption that stayed wrong in the video, and a time it
never measured. Now kit prints those lines from what the checks recorded and what the render really drew, and the
model copies them. These tests build a job folder by hand and check that every line is true to it:
• a caption the owner flagged that is still in the rendered captions is "not fixed";
• a spelling fix counts only once the render has it; captions changed after the render are said;
• a split screen the owner did not agree to is said, one he agreed to is said as his choice;
• the time line is there only when this run's start time was recorded;
• band asks for the owner's answer when the face fills the frame, and records it.

Runs with any Python 3.8+ and no libraries (summary, band, and fix spell/owner touch only json files).
Usage: python test_style_summary.py [<path to kit.py>]
"""
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

KIT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / "skills/style-maker/kit.py"
fails = 0


def check(name, cond, detail=""):
    global fails
    print(("PASS " if cond else "FAIL ") + name + (f"  ({detail})" if detail and not cond else ""))
    fails += 0 if cond else 1


def kit(studio, *args):
    env = dict(os.environ, REEL_STUDIO=str(studio), PYTHONIOENCODING="utf-8", PYTHONUTF8="1")
    r = subprocess.run([sys.executable, str(KIT)] + [str(x) for x in args], capture_output=True, text=True,
                       encoding="utf-8", env=env)
    return r.returncode, r.stdout + r.stderr


def save(p, data):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


SPOKEN = "וזה היה העבודה הכי קשה לאורכי וידאו . ועכשיו זה קל"
WORDS = [{"w": w, "s": round(i * 0.5, 2), "e": round(i * 0.5 + 0.4, 2), "p": 0.9} for i, w in enumerate(SPOKEN.split())]


def chunks(caps, burned=False):
    """What the render drew: our captions three words at a time, or nothing of ours when the captions are burned."""
    ws = [c[0] for c in caps]
    return [] if burned else [" ".join(ws[i:i + 3]) for i in range(0, len(ws), 3)]


def rendered(jd, words, burned=False):
    r = json.loads((jd / "render.json").read_text(encoding="utf-8"))
    r["caption_words"] = [[x["w"], x["s"]] for x in words if not x.get("hide")]
    r["screen_texts"] = chunks(r["caption_words"], burned)
    save(jd / "render.json", r)


def job(studio, *, owner_flag=False, layout=None, band_owner=None, started=600, render_caps=None, mp4_size=1000,
        verified_size=1000, hidden=False, presence="overlay", burned=False, verified_late=True):
    """A finished job: proof done, story and render recorded, the delivered file verified."""
    video = studio / "in" / "reel.mp4"
    jd = studio / "jobs" / "reel"
    words = [dict(w) for w in WORDS]
    ask = []
    if hidden:
        words[2]["hide"] = True
        ask = [{"at": words[2]["s"], "heard": words[2]["w"], "why": "לא מילה במקומה"}]
    save(jd / "words.json", {"words": words, "proof": {"done": True, "open": 0, "changed": 1, "stamp": "s1",
                                                      "ask_owner": ask}})
    sugg = [{"n": 1, "kind": "replace", "old": "וזה היה עכשיו", "new": "וזה היה", "s": 0.0, "e": 0.9,
             "decided": "take", "from": 0, "to": 2, "new_words": []}]
    spelled = [{"wrong": "לאורכי", "right": "", "by": "owner", "applied": 0}] if owner_flag else []
    save(jd / "proof.json", {"suggestions": sugg, "base": words, "stamp": "s1", "spelled": spelled,
                             "sense": {"base": words, "read": True}})
    (jd / "scenes.py").write_text("# scenes\n", encoding="utf-8")
    save(jd / "story.json", {"ok": True, "problems": [], "presence": presence, "seen_pct": 92, "hook": 0.2,
                             "first_word": 0.0, "words_ok": True, "scenes_mtime": (jd / "scenes.py").stat().st_mtime})
    caps = render_caps if render_caps is not None else [[w["w"], w["s"]] for w in words if not w.get("hide")]
    finished = time.time() + 1
    save(jd / "render.json", {"out": "x", "rule1": True, "face_frames": [], "rule8": True, "frozen": 0,
                              "finished": finished, "caption_words": caps, "screen_texts": chunks(caps, burned),
                              "talk_seconds_by_layout": layout or {"full": 6.0}})
    save(jd / "mix.json", {"ok": True, "cues": 9, "gap": 17.2})
    save(jd / "band.json", {"rule": "none: ..." if band_owner else "normal", "owner": band_owner})
    mp4 = studio / "out" / "reel-animated.mp4"
    mp4.parent.mkdir(parents=True, exist_ok=True)
    mp4.write_bytes(b"0" * mp4_size)
    os.utime(mp4, (finished + 2, finished + 2))
    save(jd / "delivered" / "verify.json", {"file": str(mp4), "size": verified_size, "ok": True,
                                            "at": finished + (1 if verified_late else -60)})
    sa = studio / "started-at"
    if started is None:
        sa.unlink(missing_ok=True) if hasattr(sa, "unlink") else None
    else:
        sa.write_text(str(mp4.stat().st_mtime - started), encoding="utf-8")
    return video, mp4, jd


def summary(studio, video, mp4):
    code, out = kit(studio, "summary", video, mp4)
    body = out.split("END SUMMARY")[0]
    return code, out, body


with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)

    # 1) the 05.12 case: the owner flagged "לאורכי" and it is still in the rendered captions
    st = root / "a"
    video, mp4, jd = job(st, owner_flag=True)
    code, out, body = summary(st, video, mp4)
    check("summary runs", code == 0 and "END SUMMARY" in out, out[-400:])
    check("a flagged caption still in the video is not fixed", 'ביקשת לתקן "לאורכי": לא תוקן, זה עדיין בסרטון' in body, body)
    check("gaps are announced after the lines", "SUMMARY HAS GAPS" in out)
    check("the proof change in the video is counted", 'תיקנתי מקום אחד בכתוביות: "וזה היה עכשיו" הפך ל"וזה היה"' in body, body)
    check("checks that passed are listed", "הכתוביות הוגהו" in body and "שום דבר לא מכסה את הפנים" in body
          and "המצע 17 דציבל" in body and "הפנים על המסך 92%" in body, body)
    check("the time line is measured: 10 minutes", "הזמן: 10 דקות" in body, body)
    check("full screen as chosen", "המיקום: כמו שבחרת, במסך מלא" in body, body)

    # 2) the owner's flag fixed with fix owner, then rendered: fixed; before the render: still in the video
    code, out = kit(st, "fix", video, "owner", "לאורכי", "לעורכי")
    check("fix owner with the right words applies them", code == 0 and "FIXED" in out, out)
    w = json.loads((jd / "words.json").read_text(encoding="utf-8"))["words"]
    check("words.json has the right spelling", any(x["w"] == "לעורכי" for x in w) and not any(x["w"] == "לאורכי" for x in w))
    code, out, body = summary(st, video, mp4)
    check("not rendered yet: still not fixed", 'ביקשת לתקן "לאורכי": לא תוקן' in body, body)
    check("captions changed after the render are said", "הכתוביות השתנו אחרי הרינדור" in body, body)
    rendered(jd, w)
    code, out, body = summary(st, video, mp4)
    check("rendered: the owner's flag is fixed", 'ביקשת לתקן "לאורכי": תוקן' in body and "לא תוקן" not in body, body)
    check("rendered: no note about changed captions", "הכתוביות השתנו" not in body, body)

    # 3) fix spell: only an exact word, recorded, kept by a second fix done
    st = root / "b"
    video, mp4, jd = job(st)
    code, out = kit(st, "fix", video, "spell", "לאורקי", "לעורכי")
    check("spell of a word that is not there fails and records nothing", code != 0 and
          json.loads((jd / "proof.json").read_text(encoding="utf-8"))["spelled"] == [], out)
    code, out = kit(st, "fix", video, "spell", "לאורכי", "לעורכי")
    check("spell applies", code == 0 and "FIXED" in out, out)
    code, out, body = summary(st, video, mp4)
    check("a spelling fix not yet rendered is not claimed", 'הכתיב "לאורכי" עדיין לא תוקן בסרטון' in body
          and "תיקנתי כתיב" not in body, body)
    code, out = kit(st, "fix", video, "done")
    w = json.loads((jd / "words.json").read_text(encoding="utf-8"))["words"]
    check("fix done again keeps the spelling", code == 0 and any(x["w"] == "לעורכי" for x in w), out)
    rendered(jd, w)
    code, out, body = summary(st, video, mp4)
    check("a rendered spelling fix is claimed", 'תיקנתי כתיב: "לאורכי" ל"לעורכי"' in body, body)

    # 4) layout: a split the owner did not agree to, and one he did
    st = root / "c"
    video, mp4, jd = job(st, layout={"full": 3.0, "split": 2.4})
    code, out, body = summary(st, video, mp4)
    check("a split he did not agree to is said", "2.4 שניות של מסך מפוצל שלא אישרת" in body
          and "המיקום שלך בסרטון לא כמו שבחרת" in body, body)
    st = root / "d"
    video, mp4, jd = job(st, layout={"full": 3.0, "split": 2.4}, band_owner="half")
    code, out, body = summary(st, video, mp4)
    check("a half-frame he agreed to is said as his choice", "באישור שלך, 2.4 שניות הן חצי מסך" in body
          and "לא כמו שבחרת" not in body, body)

    st = root / "d2"
    video, mp4, jd = job(st, layout={"full": 3.0, "split": 2.4}, presence="iris")
    code, out, body = summary(st, video, mp4)
    check("iris: a split he did not agree to is said", "בחרת איריס, ובסרטון יש 2.4 שניות של מסך מפוצל שלא אישרת" in body, body)

    # 4b) burned captions: nothing of ours to fix, so neither the proof nor an owner flag is claimed as fixed
    st = root / "i"
    video, mp4, jd = job(st, burned=True)
    code, out = kit(st, "fix", video, "owner", "לאורכי", "לעורכי")
    w = json.loads((jd / "words.json").read_text(encoding="utf-8"))["words"]
    rendered(jd, w, burned=True)
    code, out, body = summary(st, video, mp4)
    check("burned captions: an owner flag is not called fixed", 'ביקשת לתקן "לאורכי": לא תוקן' in body
          and ": תוקן" not in body, body)
    check("burned captions: no proof change is claimed", "תיקנתי" not in body, body)

    # 4c) the owner's words not found as written: not fixed, even though the wrong words are not on screen as typed
    st = root / "j"
    video, mp4, jd = job(st)
    code, out = kit(st, "fix", video, "owner", "לאורקי", "לעורכי")
    check("owner words not found are said", "NOT FOUND" in out, out)
    code, out, body = summary(st, video, mp4)
    check("a flag whose fix was not applied is not fixed", 'ביקשת לתקן "לאורקי": לא תוקן' in body, body)

    # 4d) the delivered file was verified before the last render
    st = root / "k"
    video, mp4, jd = job(st, verified_late=False)
    code, out, body = summary(st, video, mp4)
    check("a file verified before the last render is said", "הקובץ שנמסר לא נבדק אחרי הרינדור האחרון" in body, body)

    # 5) time only when measured in this run; the delivered file must be the verified one; hidden words are asked
    st = root / "e"
    video, mp4, jd = job(st, started=None, verified_size=999, hidden=True)
    (st / "started-at").unlink() if (st / "started-at").exists() else None
    code, out, body = summary(st, video, mp4)
    check("no start time: no time line", "הזמן" not in body, body)
    check("a file that is not the verified one is said", "הקובץ שנמסר עצמו לא נבדק" in body, body)
    check("a hidden word is asked", 'שמעתי "העבודה" ולא הבנתי' in body, body)
    st = root / "f"
    video, mp4, jd = job(st, started=8 * 3600)
    code, out, body = summary(st, video, mp4)
    check("a start time from an older run: no time line", "הזמן" not in body, body)

    # 6) a story check that ran before the last change of the scenes is not counted
    st = root / "g"
    video, mp4, jd = job(st)
    time.sleep(0.05)
    (jd / "scenes.py").write_text("# scenes, changed\n", encoding="utf-8")
    os.utime(jd / "scenes.py", (time.time() + 5, time.time() + 5))
    code, out, body = summary(st, video, mp4)
    check("a stale story check is not counted", "בדיקת הסיפור לא רצה על הגרסה האחרונה" in body
          and "האנימציה מתחילה" not in body, body)

    # 7) band: the face fills the frame, the owner's answer is asked and recorded
    st = root / "h"
    jd = st / "jobs" / "reel"
    save(jd / "face.json", {"box": [200, 170, 880, 1320], "forbid": [180, 150, 900, 1332], "center": [540, 745]})
    code, out = kit(st, "band", st / "in" / "reel.mp4", "--captions-top", "80")
    b = json.loads((jd / "band.json").read_text(encoding="utf-8"))
    check("face fills the frame: band asks for the owner's answer", "ASK THE OWNER" in out and b.get("owner") is None
          and b["rule"].startswith("none"), out)
    code, out = kit(st, "band", st / "in" / "reel.mp4", "--captions-top", "80", "--owner", "keep")
    b = json.loads((jd / "band.json").read_text(encoding="utf-8"))
    check("owner keeps full screen: rule kept, recorded, no question", b["rule"].startswith("kept") and b["owner"] == "keep"
          and "ASK THE OWNER" not in out and b["band"][0] == 1352, json.dumps(b, ensure_ascii=False))
    code, out = kit(st, "band", st / "in" / "reel.mp4", "--captions-top", "80", "--owner", "half")
    b = json.loads((jd / "band.json").read_text(encoding="utf-8"))
    check("owner agrees to the half-frame: rule none, recorded", b["rule"].startswith("none") and b["owner"] == "half")
    code, out = kit(st, "band", st / "in" / "reel.mp4", "--owner", "maybe")
    check("an unknown owner answer is refused", code != 0)

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
