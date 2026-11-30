"""Build out/report.html, the local listening page. Stdlib only.

    python run.py report              # then open scripts/voice-clone/out/report.html

One self-contained file with relative paths to the clips (out/<machine>/...) and to the
friend's prepared references (recordings/prepared/...). It stays on this machine: never
publish or upload it; it points at biometric data.

Rows are target line × reference, each with the friend's real reference pinned on top; cells
are engine/mode clips. "Blind" shuffles the cells and hides names and metrics. Ratings (two
1-5 scores per clip) live in the browser's localStorage; "Export ratings" downloads them as
JSON and "Reveal" shows names plus average ratings per engine. "Unrated only" hides clips
that already have both ratings, for a later round.

    python report.py --root out/pretrained/<speaker> --by-line <ref>

builds <root>/report.html for the pretrained pipeline (pretrained.py report): one group per
line with every candidate in it, under the speaker's real reference <ref>.
"""

import csv
import html
import json
import os
import sys
from pathlib import Path

VC = Path(__file__).resolve().parent
OUT = VC / "out"
REF_ORDER = {"short": 0, "full": 1, "5s": 2, "3s": 3}


def read_csv(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8") as f:
        return list(csv.DictReader(f))


def num(v):
    try:
        return round(float(v), 3)
    except (TypeError, ValueError):
        return None


def main(argv: list[str]) -> int:
    global OUT
    lines_file, manifest_path, pin = VC / "lines.json", VC / "recordings" / "prepared" / "manifest.json", None
    if argv:
        if len(argv) not in (2, 4) or argv[0] != "--root" or (len(argv) == 4 and argv[2] != "--by-line"):
            sys.exit("usage: report.py [--root <dir> [--by-line <ref>]]")
        OUT = (VC / argv[1]).resolve()
        lines_file, manifest_path = OUT / "lines.json", OUT / "refs.json"
        pin = argv[3] if len(argv) == 4 else None
    rel = lambda p: Path(os.path.relpath(VC / p, OUT)).as_posix()  # noqa: E731
    lines = json.loads(lines_file.read_text(encoding="utf-8"))["lines"]
    refs = json.loads(manifest_path.read_text(encoding="utf-8"))["refs"] if manifest_path.exists() else {}
    rows = read_csv(OUT / "results.csv")
    if not rows:
        # Not scored yet: list the clips straight from the engines' results.
        for f in sorted(OUT.glob("*/*/results.jsonl")):
            for ln in f.read_text(encoding="utf-8").splitlines():
                if ln.strip():
                    r = json.loads(ln)
                    r.update(gen_seconds=r.get("gen_s"), audio_seconds=r.get("audio_s"))
                    rows.append(r)
    baselines = read_csv(OUT / "baselines.csv")

    clips, failures = [], []
    for r in rows:
        item = {
            "path": r["path"], "src": rel(r["path"]), "engine": r["engine"],
            "mode": r["mode"], "machine": r["machine"], "device": r.get("device") or "",
            "ref": r["ref"], "line": r["line"], "take": int(r.get("take") or 1),
            "similarity": num(r.get("similarity")), "sim_ref": num(r.get("sim_ref")),
            "wer": num(r.get("wer")), "cer": num(r.get("cer")), "rtf": num(r.get("rtf")),
            "gen": num(r.get("gen_seconds")), "dur": num(r.get("audio_seconds")), "asr": r.get("asr") or "",
        }
        if r.get("status") == "ok" and (VC / r["path"]).exists():
            clips.append(item)
        elif r.get("status") != "ok":
            failures.append({**item, "error": r.get("error") or ""})

    ref_info = {
        name: {"src": rel(ref["files"]["native"]), "seconds": ref["seconds"], "lang": ref["lang"],
               "kind": ref["kind"], "noisy": ref.get("noisy", False)}
        for name, ref in refs.items() if ref.get("files", {}).get("native")
    }
    data = {
        "lines": [{"id": l["id"], "lang": l["lang"], "text": l["text"]} for l in lines],
        "refs": ref_info, "clips": clips, "failures": failures, "baselines": baselines,
        "refOrder": REF_ORDER, "pin": pin,
    }
    payload = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    page = TEMPLATE.replace("__DATA__", payload)
    (OUT / "report.html").write_text(page, encoding="utf-8")
    print(f"Wrote {os.path.relpath(OUT, VC)}/report.html: {len(clips)} clips, {len(failures)} failures "
          f"(open {html.escape(str(OUT / 'report.html'))})")
    return 0


TEMPLATE = r"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Voice Clone Lab</title>
<style>
:root {
  --bg: #f6f5f2; --card: #ffffff; --ink: #1c1b19; --muted: #6b6862; --line: #e2dfd8;
  --accent: #1f6f5c; --accent-ink: #ffffff; --chip: #eeece6; --real: #fff4db; --warn: #9a3b1b;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #141412; --card: #1d1c1a; --ink: #edeae3; --muted: #a29e95; --line: #33312d;
    --accent: #4fb89b; --accent-ink: #0d1f1a; --chip: #2a2926; --real: #2e2817; --warn: #f08a63;
  }
}
:root[data-theme="dark"] {
  --bg: #141412; --card: #1d1c1a; --ink: #edeae3; --muted: #a29e95; --line: #33312d;
  --accent: #4fb89b; --accent-ink: #0d1f1a; --chip: #2a2926; --real: #2e2817; --warn: #f08a63;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink);
  font: 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
main { max-width: 1280px; margin: 0 auto; padding: 16px; }
h1 { font-size: 22px; margin: 4px 0 4px; }
h2 { font-size: 16px; margin: 0; }
p { margin: 4px 0; }
.muted { color: var(--muted); font-size: 13px; }
.bar { position: sticky; top: 0; z-index: 5; background: var(--bg); padding: 10px 0;
  display: flex; flex-wrap: wrap; gap: 8px; align-items: center; border-bottom: 1px solid var(--line); }
button, select { font: inherit; border: 1px solid var(--line); background: var(--card); color: var(--ink);
  border-radius: 8px; padding: 6px 10px; cursor: pointer; min-height: 36px; }
button[aria-pressed="true"] { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
.base { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0; }
.chip { background: var(--chip); border-radius: 999px; padding: 3px 10px; font-size: 12px; }
section.group { background: var(--card); border: 1px solid var(--line); border-radius: 12px;
  padding: 14px; margin: 14px 0; }
.ghead { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; }
.linetext { font-size: 13px; color: var(--muted); margin: 6px 0 10px; }
.real { background: var(--real); border-radius: 10px; padding: 8px 10px; margin-bottom: 10px;
  display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; }
audio { width: 100%; height: 36px; }
.real audio { flex: 1 1 240px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
.cell { border: 1px solid var(--line); border-radius: 10px; padding: 10px; display: flex;
  flex-direction: column; gap: 6px; }
.label { font-weight: 600; font-size: 14px; }
.metrics { font-size: 12px; color: var(--muted); }
.asr { font-size: 12px; color: var(--muted); font-style: italic; }
.rate { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; font-size: 12px; }
.rate span { flex: 1 0 100%; color: var(--muted); }
.rate button { min-width: 36px; min-height: 32px; padding: 2px 0; }
.blind .metrics, .blind .asr, .blind .real-name { display: none; }
table { border-collapse: collapse; width: 100%; font-size: 13px; }
th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line); }
.scroll { overflow-x: auto; }
.fail { color: var(--warn); font-size: 13px; }
[hidden] { display: none !important; }
</style>
</head>
<body>
<main id="app">
  <h1>Voice clone lab</h1>
  <p class="muted">Local only. These clips are a real person's voice: don't upload or share this page.
    Rate each clip, then export. Numbers are a guide; your ears decide.</p>
  <div class="base" id="baselines"></div>
  <div class="bar">
    <button id="blind" aria-pressed="false">Blind</button>
    <button id="unrated" aria-pressed="false">Unrated only</button>
    <select id="lang" aria-label="Language"><option value="">All languages</option>
      <option value="hi">Hindi lines</option><option value="en">English lines</option></select>
    <select id="kind" aria-label="Reference"><option value="">All references</option>
      <option value="short">Short (~10 s)</option><option value="full">Full (~25 s)</option>
      <option value="5s">5 s cut</option><option value="3s">3 s cut</option></select>
    <button id="reveal">Reveal</button>
    <button id="export">Export ratings</button>
    <span class="muted" id="count"></span>
  </div>
  <section class="group" id="summary" hidden>
    <h2>Average ratings per engine</h2>
    <div class="scroll"><table id="sumtable"></table></div>
  </section>
  <div id="groups"></div>
  <section class="group" id="failures" hidden><h2>Failed clips</h2><div id="faillist"></div></section>
</main>
<script id="data" type="application/json">__DATA__</script>
<script>
(() => {
  const D = JSON.parse(document.getElementById("data").textContent);
  const KEY = "voice-clone-lab-ratings-v1", SEEDKEY = "voice-clone-lab-shuffle";
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  let ratings = store.get(KEY, {});
  let seed = store.get(SEEDKEY, null);
  if (seed === null) { seed = Math.floor(Math.random() * 1e9); store.set(SEEDKEY, seed); }
  let blind = false, unratedOnly = false;
  const isRated = (c) => { const r = ratings[c.path] || {}; return !!(r.like && r.natural); };
  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") n.className = v; else if (k === "text") n.textContent = v; else n.setAttribute(k, v);
    }
    kids.flat().forEach((c) => c != null && n.append(c));
    return n;
  };
  const name = (c) => `${c.engine} · ${c.mode}` + (c.device ? ` · ${c.device}` : "") + ` · t${c.take}`;
  const lineOf = Object.fromEntries(D.lines.map((l) => [l.id, l]));
  const rand = (s) => () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);

  // Baselines strip: one chip per kind of pair, as a range; the pairs are in the tooltip.
  const kinds = new Map();
  for (const b of D.baselines) {
    const k = b.what.startsWith("same person") ? "Real voice vs real voice" : "A different speaker";
    if (!kinds.has(k)) kinds.set(k, []);
    kinds.get(k).push(b);
  }
  for (const [k, bs] of kinds) {
    const v = bs.map((b) => +b.similarity);
    $("baselines").append(el("span", { class: "chip", text: `${k}: ${Math.min(...v).toFixed(2)}–${Math.max(...v).toFixed(2)}`,
      title: bs.map((b) => `${(+b.similarity).toFixed(3)}  ${b.a} vs ${b.b} (${b.what})`).join("\n") }));
  }
  if (D.baselines.length) $("baselines").prepend(el("span", { class: "muted", text: "Similarity scale (ECAPA):" }));

  // Group clips by line × reference.
  const groups = new Map();
  for (const c of D.clips) {
    const k = `${c.line}|${D.pin ?? c.ref}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  const lineIdx = Object.fromEntries(D.lines.map((l, i) => [l.id, i]));
  const refKey = (r) => { const m = D.refs[r] || {}; return `${m.lang}|${D.refOrder[m.kind] ?? 9}|${r}`; };
  const keys = [...groups.keys()].sort((a, b) => {
    const [la, ra] = a.split("|"), [lb, rb] = b.split("|");
    return (lineIdx[la] - lineIdx[lb]) || refKey(ra).localeCompare(refKey(rb));
  });

  function rateRow(c, field, label) {
    const row = el("div", { class: "rate" }, el("span", { text: label }));
    for (let v = 1; v <= 5; v++) {
      const b = el("button", { "aria-pressed": String((ratings[c.path] || {})[field] === v), text: String(v),
        "aria-label": `${label}: ${v}` });
      b.onclick = () => {
        const r = (ratings[c.path] = ratings[c.path] || {});
        r[field] = r[field] === v ? undefined : v;
        store.set(KEY, ratings);
        row.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(+x.textContent === r[field])));
        updateCount();
      };
      row.append(b);
    }
    return row;
  }

  function render() {
    const lang = $("lang").value, kind = $("kind").value;
    const root = $("groups");
    root.replaceChildren();
    document.body.classList.toggle("blind", blind);
    const rng = rand(seed);
    for (const k of keys) {
      const [lineId, refName] = k.split("|");
      const line = lineOf[lineId], ref = D.refs[refName] || {};
      if (lang && line.lang !== lang) continue;
      if (kind && ref.kind !== kind) continue;
      let cells = groups.get(k).slice().sort((a, b) => name(a).localeCompare(name(b)));
      if (unratedOnly) cells = cells.filter((c) => !isRated(c));
      if (!cells.length) continue;
      if (blind) cells = cells.map((c) => [rng(), c]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
      const sec = el("section", { class: "group" },
        el("div", { class: "ghead" }, el("h2", { text: `${lineId}  ←  ${refName}` }),
          el("span", { class: "muted", text: `${ref.lang === "hi" ? "Hindi" : "English"} reference${ref.seconds ? `, ${(+ref.seconds).toFixed(1)} s` : ""}` })),
        el("p", { class: "linetext", text: line.text }));
      if (ref.src) {
        sec.append(el("div", { class: "real" }, el("strong", { text: "Real voice" }),
          el("span", { class: "muted", text: refName }), el("audio", { controls: "", preload: "none", src: ref.src })));
      }
      const grid = el("div", { class: "grid" });
      cells.forEach((c, i) => {
        const label = blind ? `Clip ${String.fromCharCode(65 + i)}` : name(c);
        const m = [];
        if (c.similarity != null) m.push(`sim ${c.similarity.toFixed(2)}`);
        if (c.wer != null) m.push(`WER ${c.wer.toFixed(2)}`);
        if (c.cer != null) m.push(`CER ${c.cer.toFixed(2)}`);
        if (c.dur != null) m.push(`${c.dur.toFixed(1)} s`);
        if (c.gen != null) m.push(`gen ${c.gen.toFixed(0)} s`);
        if (c.rtf != null) m.push(`RTF ${c.rtf.toFixed(1)}`);
        grid.append(el("div", { class: "cell" },
          el("div", { class: "label", text: label }),
          el("audio", { controls: "", preload: "none", src: c.src }),
          el("div", { class: "metrics", text: m.join(" · ") }),
          c.asr ? el("div", { class: "asr", text: `Whisper: ${c.asr}` }) : null,
          rateRow(c, "like", "Sounds like them"),
          rateRow(c, "natural", line.lang === "hi" ? "Hindi sounds natural" : "English sounds natural")));
      });
      sec.append(grid);
      root.append(sec);
    }
    if (!root.children.length) root.append(el("p", { class: "muted", text: "No clips match." }));
  }

  function updateCount() {
    const n = D.clips.filter((c) => ratings[c.path] && (ratings[c.path].like || ratings[c.path].natural)).length;
    $("count").textContent = `${n} / ${D.clips.length} clips rated`;
  }

  function summary() {
    const by = new Map();
    for (const c of D.clips) {
      const k = `${c.engine} · ${c.mode}${c.device ? " · " + c.device : ""}`;
      if (!by.has(k)) by.set(k, { like: [], natural: [], sim: [], err: [], n: 0 });
      const g = by.get(k), r = ratings[c.path] || {};
      g.n++;
      if (r.like) g.like.push(r.like);
      if (r.natural) g.natural.push(r.natural);
      if (c.similarity != null) g.sim.push(c.similarity);
      const e = c.wer ?? c.cer; if (e != null) g.err.push(e);
    }
    const avg = (a, d = 2) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(d) : "–");
    const t = $("sumtable");
    t.replaceChildren(el("tr", {}, ...["Engine · mode", "Clips", "Like them (1–5)", "Natural (1–5)", "Rated", "Avg sim", "Avg WER/CER"].map((h) => el("th", { text: h }))));
    const score = (g) => (g.like.length ? g.like.reduce((x, y) => x + y, 0) / g.like.length : -1);
    [...by.entries()].sort((a, b) => score(b[1]) - score(a[1]) || a[0].localeCompare(b[0])).forEach(([k, g]) => {
      t.append(el("tr", {}, ...[k, g.n, avg(g.like), avg(g.natural), g.like.length, avg(g.sim, 3), avg(g.err, 3)].map((v) => el("td", { text: String(v) }))));
    });
    $("summary").hidden = false;
  }

  $("blind").onclick = () => { blind = !blind; $("blind").setAttribute("aria-pressed", String(blind)); $("summary").hidden = true; render(); };
  $("reveal").onclick = () => { blind = false; $("blind").setAttribute("aria-pressed", "false"); render(); summary(); $("summary").scrollIntoView({ behavior: "smooth" }); };
  $("unrated").onclick = () => { unratedOnly = !unratedOnly; $("unrated").setAttribute("aria-pressed", String(unratedOnly)); render(); };
  $("lang").onchange = render;
  $("kind").onchange = render;
  $("export").onclick = () => {
    const out = D.clips.filter((c) => ratings[c.path]).map((c) => ({
      path: c.path, engine: c.engine, mode: c.mode, machine: c.machine, device: c.device, ref: c.ref,
      line: c.line, take: c.take, like: ratings[c.path].like ?? null, natural: ratings[c.path].natural ?? null,
      similarity: c.similarity, wer: c.wer, cer: c.cer,
    }));
    const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), ratings: out }, null, 1)], { type: "application/json" });
    const a = el("a", { href: URL.createObjectURL(blob), download: `voice-clone-ratings-${Date.now()}.json` });
    document.body.append(a); a.click(); a.remove();
  };

  if (D.failures.length) {
    $("failures").hidden = false;
    for (const f of D.failures) $("faillist").append(el("p", { class: "fail", text: `${f.engine} · ${f.mode} · ${f.ref} → ${f.line} t${f.take}: ${f.error}` }));
  }
  render();
  updateCount();
})();
</script>
</body>
</html>
"""

if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
