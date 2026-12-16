#!/usr/bin/env python3
"""Print a short progress report for a study site (for the agent to read before advising).

  status.py <site>
"""
import json
import sys
from datetime import date
from pathlib import Path


def read(path, default):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    site = Path(sys.argv[1]).expanduser().resolve()
    plan = read(site / "data" / "plan.json", None)
    if not plan:
        sys.exit(f"no plan.json in {site}")
    prog = read(site / "state" / "progress.json", {})
    items, srs, activity = prog.get("items", {}), prog.get("srs", {}), prog.get("activity", {})
    done = lambda i: items.get(i, {}).get("done")
    today = date.today()
    self_paced = plan.get("mode", "scheduled") == "self-paced"
    elective_weeks = {
        n
        for p in plan.get("phases", [])
        if p.get("elective")
        for n in range(p["weeks"][0], p["weeks"][1] + 1)
    }

    def mod_hours(w):
        req_items = [it for it in w["items"] if not it.get("optional")]
        pool = req_items if req_items else w["items"]
        wt = wd = 0.0
        for it in pool:
            h = it.get("hours") or 1
            tasks = it.get("tasks") or []
            frac = 1.0 if done(it["id"]) else (sum(1 for t in tasks if done(t["id"])) / len(tasks) if tasks else 0.0)
            wt += h
            wd += h * frac
        return wt, wd

    stats_by_n = {w["n"]: mod_hours(w) for w in plan["weeks"]}
    if self_paced:
        core_inc = [w["n"] for w in plan["weeks"] if w["n"] not in elective_weeks and stats_by_n[w["n"]][0] > 0 and stats_by_n[w["n"]][1] < stats_by_n[w["n"]][0]]
        el_inc = [w["n"] for w in plan["weeks"] if w["n"] in elective_weeks and stats_by_n[w["n"]][0] > 0 and stats_by_n[w["n"]][1] < stats_by_n[w["n"]][0]]
        cw = core_inc[0] if core_inc else (el_inc[0] if el_inc else len(plan["weeks"]))
        unit = "module"
        print(f"# {plan['title']} — {today.isoformat()} (self-paced, {unit} {cw} of {len(plan['weeks'])})")
    else:
        start = date.fromisoformat(plan["start"])
        cw = max(0, min(len(plan["weeks"]), (today - start).days // 7 + 1)) if today >= start else 0
        unit = "week"
        print(f"# {plan['title']} — {today.isoformat()} ({unit} {cw} of {len(plan['weeks'])})")

    tot = dn = el_tot = el_dn = 0.0
    for w in plan["weeks"]:
        wt, wd = stats_by_n[w["n"]]
        is_el = w["n"] in elective_weeks
        if is_el:
            el_tot += wt; el_dn += wd
        else:
            tot += wt; dn += wd
        flag = " <- now" if w["n"] == cw else (" [elective]" if is_el else "")
        if self_paced or w["n"] <= max(cw, 1) + 1:
            open_items = [it["title"] for it in w["items"] if not it.get("optional") and not done(it["id"])]
            show_open = (w["n"] == cw or wd > 0) if self_paced else (w["n"] <= cw)
            print(f"{unit} {w['n']:>2}: {wd:5.1f}/{wt:5.1f} h{flag}" + (f"  open: {'; '.join(open_items[:4])}" if open_items and show_open else ""))
    if elective_weeks:
        print(f"core: {dn:.0f}/{tot:.0f} h ({(dn / tot * 100 if tot else 0):.0f}%) · electives: {el_dn:.0f}/{el_tot:.0f} h")
    else:
        print(f"plan: {dn:.0f}/{tot:.0f} h ({(dn / tot * 100 if tot else 0):.0f}%)")
    qmap = {}
    for f in (site / "data" / "questions").glob("*.json"):
        if f.stem == "index":
            continue
        for q in read(f, {}).get("questions", []):
            qmap[q["id"]] = f.stem
    by = {}
    for qid, topic in qmap.items():
        s = srs.get(qid)
        b = by.setdefault(topic, {"total": 0, "seen": 0, "mastered": 0, "due": 0, "lapses": 0})
        b["total"] += 1
        if s:
            b["seen"] += 1
            b["lapses"] += s.get("lapses", 0)
            if s.get("interval", 0) >= 21:
                b["mastered"] += 1
            if s.get("due", "9999") <= today.isoformat():
                b["due"] += 1
    print("topics (seen/total, mastered, due, lapses):")
    for t, b in sorted(by.items(), key=lambda kv: -kv[1]["lapses"]):
        print(f"  {t:<22} {b['seen']:>3}/{b['total']:<3} mastered {b['mastered']:>3}  due {b['due']:>3}  lapses {b['lapses']:>3}")
    last7 = [activity.get(date.fromordinal(today.toordinal() - i).isoformat(), {}) for i in range(7)]
    print(f"last 7 days: {sum(a.get('reviews', 0) for a in last7)} answers, "
          f"{sum(a.get('minutes', 0) for a in last7):.0f} min, {sum(1 for a in last7 if a.get('reviews') or a.get('items'))} active days")
    answers = read(site / "state" / "answers.json", {})
    fb = read(site / "state" / "feedback.json", {})
    pending = sum(1 for q, arr in answers.items() if arr and fb.get(q, {}).get("forAt") != arr[-1].get("at"))
    print(f"open answers: {len(answers)} questions answered, {pending} waiting for grading")
    algo = prog.get("algo", {})
    if plan.get("algo"):
        print(f"{plan['algo'].get('label', 'algo')}: {algo.get('solved', 0)}/{plan['algo'].get('target')}")


if __name__ == "__main__":
    main()
