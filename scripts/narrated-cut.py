#!/usr/bin/env python3
"""Builds the narrated variant of the demo from the SAME recorded frames as media/worldkeepers-demo.mp4.

Edits (all disclosed on the new end card and in docs/DEMO_STORYBOARD.md):
  - HOLD: a frame is held longer so a fast caption can be read (time slowed, never sped up)
  - TRIM: identical frames during a transaction wait are removed
  - the end card is replaced by a longer one with the updated disclosures
Narration: free and local. Default Festival text2wave with the CMU ARCTIC SLT HTS voice (FSS-02 cut);
a config may choose "pico" (SVOX Pico, pico2wave, en-US) instead. See docs/DEMO_STORYBOARD.md.
Usage: narrated-cut.py <recording dir with timeline.txt> <end-card.png> <out.mp4> [config.json]
  config.json (optional) replaces HOLDS, TRIMS, END_SECS, LINES and VOICE; without it the FSS-02 values below are used.
"""
import json, os, subprocess, sys, tempfile, wave

REC, ENDCARD, OUT = sys.argv[1:4]
CFG = json.load(open(sys.argv[4])) if len(sys.argv) > 4 else {}
HOLDS = [(19.0, 2.5), (64.0, 2.5), (70.5, 1.5), (89.5, 3.5)]          # (original time, extra seconds)
TRIMS = [(38.6, 41.0), (52.6, 54.6), (78.2, 81.4), (91.3, 93.3)]       # original [start, end) of waiting frames
END_SECS = 12.0
# (original time the line starts, narration). Times refer to the ORIGINAL 114 s cut.
LINES = [
    (0.3, "Worldkeepers."),
    (5.8, "Halden needs power for eight days."),
    (9.4, "One of three seasons is sealed on chain. Each day is checked against it."),
    (15.1, "Three tools. Insurance, a P M A M M prediction market, pays if a heat wave hits by day five."),
    (21.2, "The price hedge, a Percolator perpetual, follows the price of energy and materials."),
    (29.0, "Grid units prevent blackouts, but only from the next day."),
    (33.0, "One treasury holds every credit."),
    (42.0, "Day two rules out a mild season."),
    (46.0, "One more unit. It protects from day three."),
    (56.0, "Day three. The heat wave. Halden goes dark."),
    (62.0, "Every reveal is a transaction, checked against the sealed root."),
    (68.0, "The world settles the insurance. Twenty five staked, fifty paid."),
    (72.2, "Energy prices rose by forty percent. The hedge closes with a gain."),
    (84.8, "Fifteen in, about thirty one back."),
    (88.0, "Closing the season pays the repair bill on chain. A treasury that cannot pay leaves the city dark."),
    (94.0, "Fully repaired."),
    (96.2, "The report shows what each decision did."),
    (102.0, "In the integrated test, only the city with both insurance and hedge repaired everything."),
    (114.6, "Recorded on a local validator, with test tokens and scripted counterparties."),
]
VOICE = "festival"
if CFG:
    HOLDS = [tuple(h) for h in CFG["holds"]]; TRIMS = [tuple(t) for t in CFG["trims"]]
    END_SECS = float(CFG["end_secs"]); LINES = [tuple(l) for l in CFG["lines"]]; VOICE = CFG.get("voice", "festival")

# ---- read the original timeline (concat demuxer: file / duration pairs, last file repeated)
lines = open(os.path.join(REC, "timeline.txt")).read().split("\n")
frames = [(lines[i].split("'")[1], float(lines[i + 1].split()[1])) for i in range(0, len(lines) - 2, 2)]
starts, t = [], 0.0
for _, d in frames: starts.append(t); t += d
orig_total = t

def new_time(x):
    """Map an original time to the edited timeline."""
    y = x
    for s, e in TRIMS: y -= max(0.0, min(x, e) - s) if x > s else 0.0
    for h, extra in HOLDS: y += extra if x > h else 0.0
    if x >= orig_total - 7.0: pass  # end card starts at the same mapped point
    return y

out, end_card_start = [], None
for (f, d), s in zip(frames, starts):
    if "card" in f and s >= orig_total - 7.01:  # original end card -> replaced
        end_card_start = s; break
    keep = d
    for a, b in TRIMS:  # remove the overlap of this frame with trimmed ranges
        keep -= max(0.0, min(s + d, b) - max(s, a))
    if keep <= 0.0005: continue
    for h, extra in HOLDS:
        if s <= h < s + d: keep += extra
    out.append((f, keep))
out.append((ENDCARD, END_SECS))
total = sum(d for _, d in out)

tmp = tempfile.mkdtemp()
tl = os.path.join(tmp, "timeline.txt")
with open(tl, "w") as fh:
    for f, d in out: fh.write(f"file '{os.path.abspath(f)}'\nduration {d:.3f}\n")
    fh.write(f"file '{os.path.abspath(out[-1][0])}'\n")

# ---- narration
clips, report = [], []
for i, (ot, text) in enumerate(LINES):
    wav = os.path.join(tmp, f"n{i:02d}.wav"); txt = wav + ".txt"
    open(txt, "w").write(text)
    if VOICE == "pico": subprocess.run(["pico2wave", "-l", "en-US", "-w", wav, text], check=True)
    else: subprocess.run(["text2wave", "-o", wav, "-eval", "(voice_cmu_us_slt_arctic_hts)", txt], check=True)
    with wave.open(wav) as w: dur = w.getnframes() / w.getframerate()
    at = new_time(ot) if ot < end_card_start else (total - END_SECS) + 0.6
    clips.append((wav, at, dur)); report.append((round(at, 2), round(dur, 2), text))
overlaps = [(a, b) for a, b in zip(report, report[1:]) if a[0] + a[1] > b[0] - 0.15]
if overlaps or report[-1][0] + report[-1][1] > total:
    print("NARRATION DOES NOT FIT:", overlaps, report[-1]); sys.exit(3)

inputs = sum([["-i", c[0]] for c in clips], [])
filt = "".join(f"[{i + 1}:a]adelay={int(c[1] * 1000)}|{int(c[1] * 1000)},aresample=48000[a{i}];" for i, c in enumerate(clips))
filt += "".join(f"[a{i}]" for i in range(len(clips))) + f"amix=inputs={len(clips)}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,apad,atrim=0:{total:.3f}[aout]"
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", tl, *inputs, "-filter_complex", filt,
                "-map", "0:v", "-map", "[aout]", "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-crf", "20", "-preset", "medium",
                "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-movflags", "+faststart", "-t", f"{total:.3f}", OUT], check=True)
print(f"original {orig_total:.1f} s -> narrated cut {total:.1f} s")
for r in report: print(r)
