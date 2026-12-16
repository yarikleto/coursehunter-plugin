#!/usr/bin/env python3
"""study-site build tool.

  build.py init <site>          create the folder layout (data/, state/) for a new site
  build.py validate <site> [--topic ID]     check plan.json and question banks, then rebuild questions/index.json
  build.py ids <site>                       list every item/task id in plan.json (to keep ids stable on updates)

Exit code 1 when validation finds errors (each printed as `ERROR <file>: <message>`).
"""
import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path

ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")
COLORS = {"teal", "blue", "violet", "pink", "amber"}
KINDS = {"course", "project", "practice", "reading", "milestone"}


def load(path, errors):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except FileNotFoundError:
        errors.append(f"ERROR {path}: missing")
    except json.JSONDecodeError as e:
        errors.append(f"ERROR {path}: invalid JSON: {e}")
    return None


def check_plan(site, errors):
    path = site / "data" / "plan.json"
    plan = load(path, errors)
    if plan is None:
        return None
    mode = plan.get("mode", "scheduled")
    if mode not in ("scheduled", "self-paced"):
        errors.append(f"ERROR {path}: 'mode' must be 'scheduled' or 'self-paced', got {mode!r}")
    gstyle = plan.get("gradingStyle", "practice")
    if gstyle not in ("practice", "interview", "cs-rigor"):
        errors.append(f"ERROR {path}: 'gradingStyle' must be 'practice', 'interview' or 'cs-rigor', got {gstyle!r}")
    req = ("id", "title", "weeks", "topics") if mode == "self-paced" else ("id", "title", "start", "weeks", "topics")
    for k in req:
        if k not in plan:
            errors.append(f"ERROR {path}: missing key '{k}'")
    if mode == "scheduled":
        try:
            date.fromisoformat(plan.get("start", ""))
        except (TypeError, ValueError):
            errors.append(f"ERROR {path}: expected ISO start date")
    seen = set()

    def add_id(i, where):
        if not isinstance(i, str) or not ID_RE.match(i):
            errors.append(f"ERROR {path}: bad id {i!r} at {where}")
        elif i in seen:
            errors.append(f"ERROR {path}: duplicate id {i!r} at {where}")
        else:
            seen.add(i)

    for p in plan.get("phases", []):
        if p.get("color") and p["color"] not in COLORS:
            errors.append(f"ERROR {path}: phase {p.get('id')} colour {p['color']!r} not in {sorted(COLORS)}")
        if "elective" in p and not isinstance(p["elective"], bool):
            errors.append(f"ERROR {path}: phase {p.get('id')} 'elective' must be boolean")
    topic_ids = set()
    for t in plan.get("topics", []):
        add_id(t.get("id"), "topics")
        topic_ids.add(t.get("id"))
        if t.get("color") and t["color"] not in COLORS:
            errors.append(f"ERROR {path}: topic {t.get('id')} colour {t['color']!r} not in {sorted(COLORS)}")
    if not plan.get("weeks"):
        errors.append(f"ERROR {path}: at least one week/module is required")
    for number, w in enumerate(plan.get("weeks", []), 1):
        if mode == "scheduled" and plan.get("hoursPerWeek"):
            hours = sum(it["hours"] for it in w.get("items", [])
                        if not it.get("optional") and isinstance(it.get("hours"), (int, float)))
            budget = plan["hoursPerWeek"]
            if not isinstance(budget, (int, float)) or hours > budget + 0.0001:
                errors.append(f"ERROR {path}: week {number} requires {hours:g} h, budget {budget} h")
        if not w.get("title") or not w.get("items") or w.get("n") != number:
            errors.append(f"ERROR {path}: expected unit {number} with a title and items")
        if not isinstance(w.get("n"), int):
            errors.append(f"ERROR {path}: week without integer 'n'")
        for it in w.get("items", []):
            add_id(it.get("id"), f"week {w.get('n')}")
            if it.get("kind") not in KINDS:
                errors.append(f"ERROR {path}: item {it.get('id')} kind {it.get('kind')!r} not in {sorted(KINDS)}")
            if not it.get("title"):
                errors.append(f"ERROR {path}: item {it.get('id')} has no title")
            if not isinstance(it.get("hours"), (float, int)) or it["hours"] <= 0:
                errors.append(f"ERROR {path}: {it.get('id')} needs positive study hours")
            if it.get("kind") in ("project", "practice") and not it.get("how"):
                errors.append(f"ERROR {path}: {it.get('id')} needs a concrete assignment in how")
            if it.get("kind") == "course" and not it.get("url"):
                errors.append(f"ERROR {path}: course {it.get('id')} needs a URL")
            if "optional" in it and not isinstance(it["optional"], bool):
                errors.append(f"ERROR {path}: item {it.get('id')} 'optional' must be boolean")
            for tk in it.get("tasks", []) or []:
                if not tk.get("title"):
                    errors.append(f"ERROR {path}: task without title")
                add_id(tk.get("id"), f"tasks of {it.get('id')}")
            for tp in it.get("topics", []) or []:
                if tp not in topic_ids:
                    errors.append(f"ERROR {path}: item {it.get('id')} names unknown topic {tp!r}")
    def check_links(value):
        if isinstance(value, list):
            for child in value:
                check_links(child)
        if isinstance(value, dict):
            url = value.get("url")
            if url and not str(url).startswith(("https://", "http://", "/files/")):
                errors.append(f"ERROR {path}: unsupported URL {url!r}")
            for child in value.values():
                check_links(child)
    check_links(plan)
    return plan


def check_bank(site, topic, errors, warnings):
    path = site / "data" / "questions" / f"{topic}.json"
    bank = load(path, errors)
    if bank is None:
        return None
    if bank.get("topic") != topic:
        errors.append(f"ERROR {path}: 'topic' must be {topic!r}")
    qs = bank.get("questions")
    if not isinstance(qs, list) or not qs:
        errors.append(f"ERROR {path}: 'questions' must be a non-empty list")
        return None
    ids, texts = set(), set()
    counts = {"mcq": 0, "open": 0}
    for n, q in enumerate(qs):
        where = f"question #{n + 1} ({q.get('id')})"
        qid = q.get("id")
        if not isinstance(qid, str) or not re.match(rf"^{re.escape(topic)}-\d{{3}}$", qid):
            errors.append(f"ERROR {path}: {where}: id must look like {topic}-001")
        elif qid in ids:
            errors.append(f"ERROR {path}: {where}: duplicate id")
        ids.add(qid)
        if q.get("difficulty") not in (1, 2, 3):
            errors.append(f"ERROR {path}: {where}: difficulty must be 1, 2 or 3")
        if q.get("level") not in ("beginner", "intermediate", "advanced", "senior", "staff"):
            errors.append(f"ERROR {path}: {where}: invalid learner level")
        if "freq" in q and q["freq"] not in (1, 2, 3):
            errors.append(f"ERROR {path}: {where}: freq must be 1, 2 or 3")
        if "seenIn" in q and not (isinstance(q["seenIn"], list) and all(isinstance(s, str) for s in q["seenIn"])):
            errors.append(f"ERROR {path}: {where}: seenIn must be a list of strings")
        text = (q.get("q") or "").strip()
        if not text:
            errors.append(f"ERROR {path}: {where}: empty 'q'")
        norm = re.sub(r"\W+", " ", text.lower()).strip()
        if norm in texts:
            errors.append(f"ERROR {path}: {where}: duplicate question text")
        texts.add(norm)
        t = q.get("type")
        if t == "mcq":
            counts["mcq"] += 1
            opts, ans = q.get("options"), q.get("answer")
            if not isinstance(opts, list) or not 3 <= len(opts) <= 6 or not all(isinstance(o, str) and o.strip() for o in opts):
                errors.append(f"ERROR {path}: {where}: 'options' must be 3-6 non-empty strings")
                continue
            if len(set(o.strip().lower() for o in opts)) != len(opts):
                errors.append(f"ERROR {path}: {where}: duplicate options")
            if not isinstance(ans, list) or not ans or not all(isinstance(a, int) and 0 <= a < len(opts) for a in ans):
                errors.append(f"ERROR {path}: {where}: 'answer' must be a non-empty list of option indices")
            if not (q.get("explanation") or "").strip():
                errors.append(f"ERROR {path}: {where}: mcq needs an 'explanation'")
        elif t == "open":
            counts["open"] += 1
            if not (q.get("modelAnswer") or "").strip():
                errors.append(f"ERROR {path}: {where}: open needs a 'modelAnswer'")
            kp = q.get("keyPoints")
            if not isinstance(kp, list) or not 2 <= len(kp) <= 8 or not all(isinstance(k, str) and k.strip() for k in kp):
                errors.append(f"ERROR {path}: {where}: 'keyPoints' must be 2-8 strings")
        else:
            errors.append(f"ERROR {path}: {where}: type must be 'mcq' or 'open'")
    # balance warnings (not errors)
    mcq = [q for q in qs if q.get("type") == "mcq" and isinstance(q.get("answer"), list) and len(q["answer"]) == 1]
    if len(mcq) >= 8:
        pos = [q["answer"][0] for q in mcq]
        top = max(set(pos), key=pos.count)
        if pos.count(top) / len(pos) > 0.45:
            warnings.append(f"WARN {path}: {pos.count(top)}/{len(pos)} single-answer mcqs have the answer at index {top}; vary it")
        longest = sum(1 for q in mcq if len(q["options"][q["answer"][0]]) == max(len(o) for o in q["options"]))
        if longest / len(mcq) > 0.6:
            warnings.append(f"WARN {path}: the correct option is the longest in {longest}/{len(mcq)} mcqs; balance option lengths")
        shortest = sum(1 for q in mcq if len(q["options"][q["answer"][0]]) == min(len(o) for o in q["options"]))
        if shortest / len(mcq) > 0.45:
            warnings.append(f"WARN {path}: the correct option is the shortest in {shortest}/{len(mcq)} mcqs; over-padded distractors give it away")
    return {"topic": topic, "title": bank.get("title", topic), "count": len(qs), **counts,
            "popular": sum(1 for q in qs if q.get("freq") == 3), "ids": [q.get("id") for q in qs]}


def cmd_validate(site, only):
    errors, warnings = [], []
    plan = check_plan(site, errors)
    topics = [t["id"] for t in (plan or {}).get("topics", []) if t.get("id")]
    qdir = site / "data" / "questions"
    files = {p.stem for p in qdir.glob("*.json") if p.stem != "index"} if qdir.exists() else set()
    for extra in sorted(files - set(topics)):
        warnings.append(f"WARN {qdir / (extra + '.json')}: not listed in plan.json topics (ignored by the app)")
    banks = []
    if only and only not in topics:
        errors.append(f"ERROR: unknown topic {only}")
    for t in topics:
        if only and t != only:
            continue
        if t not in files:
            errors.append(f"ERROR {qdir}: missing question bank for topic {t!r}")
            continue
        b = check_bank(site, t, errors, warnings)
        if b:
            banks.append(b)
    if not only and plan:
        known = {i for b in banks for i in b["ids"]}
        for w in plan.get("weeks", []):
            for it in w.get("items", []):
                for q in it.get("questions", []) or []:
                    if q not in known:
                        errors.append(f"ERROR {site / 'data' / 'plan.json'}: item {it.get('id')} names unknown question {q!r}")
    if not only and not errors:
        qdir.mkdir(parents=True, exist_ok=True)
        index = {"generated": date.today().isoformat(),
                 "banks": [{k: b[k] for k in ("topic", "title", "count", "mcq", "open", "popular")} for b in banks]}
        (qdir / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")
    for w in warnings:
        print(w)
    for e in errors:
        print(e)
    total = sum(b["count"] for b in banks)
    print(f"{'FAILED' if errors else 'OK'}: {len(banks)} bank(s), {total} question(s), "
          f"{len(errors)} error(s), {len(warnings)} warning(s)")
    if only and not errors:
        print("(single-topic check: index.json not rebuilt; run validate without --topic when all banks are in)")
    return 1 if errors else 0


def cmd_init(site):
    (site / "data" / "questions").mkdir(parents=True, exist_ok=True)
    (site / "state").mkdir(parents=True, exist_ok=True)
    (site / "materials").mkdir(parents=True, exist_ok=True)
    gi = site / ".gitignore"
    if not gi.exists():
        gi.write_text("state/\nmaterials/\n", encoding="utf-8")
    print(f"created {site} (now write data/plan.json — see reference/schema.md)")
    return 0


def cmd_ids(site):
    errors = []
    plan = load(site / "data" / "plan.json", errors)
    if plan is None:
        print("\n".join(errors))
        return 1
    for w in plan.get("weeks", []):
        for it in w.get("items", []):
            print(f"w{w.get('n')}\t{it.get('id')}\t{it.get('title')}")
            for tk in it.get("tasks", []) or []:
                print(f"w{w.get('n')}\t  {tk.get('id')}\t{tk.get('title')}")
    return 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    v = sub.add_parser("validate"); v.add_argument("site"); v.add_argument("--topic")
    i = sub.add_parser("init"); i.add_argument("site")
    d = sub.add_parser("ids"); d.add_argument("site")
    a = ap.parse_args()
    site = Path(a.site).expanduser().resolve()
    if a.cmd == "validate":
        sys.exit(cmd_validate(site, a.topic))
    if a.cmd == "init":
        sys.exit(cmd_init(site))
    sys.exit(cmd_ids(site))


if __name__ == "__main__":
    main()
