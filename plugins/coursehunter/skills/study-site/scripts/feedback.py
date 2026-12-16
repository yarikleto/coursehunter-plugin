#!/usr/bin/env python3
"""Grade-mode helper: list free-text answers that have no feedback yet, and merge agent feedback.

  feedback.py pending <site> [--topic ID] [--limit N]   -> JSON array of ungraded latest answers with the question,
                                                          model answer and key points (what a grader needs)
  feedback.py add <site> <feedback.json>                -> merge {qid: {...}} into state/feedback.json

A feedback entry (see reference/schema.md):
  {"forAt": "<answer.at>", "score": 0-10, "verdict": "...", "good": [...], "missing": [...], "wrong": [...],
   "better": "markdown"}
"""
import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path


def read(path, default):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default


def questions(site):
    out = {}
    for f in (site / "data" / "questions").glob("*.json"):
        if f.stem == "index":
            continue
        bank = read(f, {})
        for q in bank.get("questions", []):
            out[q["id"]] = (bank.get("topic", f.stem), q)
    return out


def cmd_pending(site, topic, limit):
    answers = read(site / "state" / "answers.json", {})
    feedback = read(site / "state" / "feedback.json", {})
    qmap = questions(site)
    rows = []
    for qid, arr in answers.items():
        if not arr or qid not in qmap:
            continue
        last = arr[-1]
        if feedback.get(qid, {}).get("forAt") == last.get("at"):
            continue
        t, q = qmap[qid]
        if topic and t != topic:
            continue
        rows.append({"qid": qid, "topic": t, "question": q.get("q"), "level": q.get("level"),
                     "keyPoints": q.get("keyPoints"), "modelAnswer": q.get("modelAnswer"),
                     "followUps": q.get("followUps"), "answer": last.get("text"), "answerAt": last.get("at"),
                     "selfGrade": last.get("self"), "pointsTicked": last.get("points"), "attempts": len(arr)})
    rows.sort(key=lambda r: r["answerAt"])
    if limit:
        rows = rows[:limit]
    print(json.dumps(rows, ensure_ascii=False, indent=1))
    print(f"{len(rows)} pending", file=sys.stderr)


def cmd_add(site, src):
    new = read(src, None)
    if not isinstance(new, dict):
        sys.exit(f"{src}: expected a JSON object {{qid: feedback}}")
    answers = read(site / "state" / "answers.json", {})
    path = site / "state" / "feedback.json"
    cur = read(path, {})
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    n = 0
    for qid, fb in new.items():
        arr = answers.get(qid)
        if not arr:
            print(f"skip {qid}: no answer", file=sys.stderr)
            continue
        fb.setdefault("forAt", arr[-1]["at"])
        if not any(a.get("at") == fb["forAt"] for a in arr):
            print(f"skip {qid}: forAt {fb['forAt']} matches no answer", file=sys.stderr)
            continue
        if not isinstance(fb.get("score"), (int, float)) or not 0 <= fb["score"] <= 10:
            print(f"skip {qid}: score must be 0-10", file=sys.stderr)
            continue
        fb["at"] = now
        cur[qid] = fb
        n += 1
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(cur, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)
    print(f"merged {n} feedback entr{'y' if n == 1 else 'ies'} into {path}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("pending"); p.add_argument("site"); p.add_argument("--topic"); p.add_argument("--limit", type=int)
    a = sub.add_parser("add"); a.add_argument("site"); a.add_argument("file")
    args = ap.parse_args()
    site = Path(args.site).expanduser().resolve()
    if args.cmd == "pending":
        cmd_pending(site, args.topic, args.limit)
    else:
        cmd_add(site, args.file)


if __name__ == "__main__":
    main()
