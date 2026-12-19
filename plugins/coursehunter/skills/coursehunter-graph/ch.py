#!/usr/bin/env python3
"""Query the local CourseHunter catalog. Read SKILL.md for examples.

Find courses:
  python3 ch.py tech kafka --level advanced              # a technology as the main subject (ids: ch.py techs)
  python3 ch.py skill sd-interview --lang en             # a skill-graph node (ids: ch.py skills)
  python3 ch.py search "event sourcing" --min-votes 10   # anything else: full-text, phrase hits first
  python3 ch.py search "system design" --min-interview 2 --format course --since 2024
Check one:
  python3 ch.py show linux-polnyy-kurs --watch 4,9,13 --json
  python3 ch.py show sistemnyy-dizayn-ekspress-kurs --watch 1-5,32-39   # duration of chosen lessons
  python3 ch.py related grokaem-redis
Traverse the graph:
  python3 ch.py path sd-interview --from system-design      # prerequisite chain
Browse: ch.py skills | techs [--group data] | categories [--topic backend] | stats
"""
import argparse
import difflib
import json
import re
import sqlite3
import sys

from catalog import index_path

LEVEL_ALIASES = {
    "beginner": ["beginner", "beginner-intermediate", "all-levels"],
    "intermediate": ["beginner-intermediate", "intermediate", "intermediate-advanced", "all-levels"],
    "advanced": ["advanced", "intermediate-advanced", "all-levels"],
}


def conn():
    c = sqlite3.connect(index_path().as_uri() + "?mode=ro", uri=True)
    c.row_factory = sqlite3.Row
    return c


def nonnegative_int(value):
    count = int(value)
    if count < 0:
        raise argparse.ArgumentTypeError("expected a nonnegative count")
    return count


def add_filters(p):
    p.add_argument("--lang", help="ru | en | ... (course language)")
    p.add_argument("--level", help="comma list: beginner, beginner-intermediate, intermediate, intermediate-advanced, advanced, all-levels; or broad: beginner|intermediate|advanced")
    p.add_argument("--tech", help="comma list of technology ids (all must match), e.g. react,typescript")
    p.add_argument("--skill", help="comma list of skill ids (all must match)")
    p.add_argument("--category", help="site category slug")
    p.add_argument("--topic", help="site topic slug (frontend, backend, ai, dev-ops, career, ...)")
    p.add_argument("--source", help="author/publisher name substring")
    p.add_argument("--primary", action="store_true", help="tech/skill must be primary (main subject), not just mentioned")
    p.add_argument("--min-rating", type=float)
    p.add_argument("--min-votes", type=int)
    p.add_argument("--since", help="added on or after YYYY or YYYY-MM")
    p.add_argument("--min-hours", type=float)
    p.add_argument("--max-hours", type=float)
    p.add_argument("--video-only", action="store_true", help="require video lessons or an advertised duration, excluding text-only listings")
    p.add_argument("--format", help="comma list: course, bootcamp-or-program, conference-or-talks, workshop, podcast-or-interviews, text-course, other")
    p.add_argument("--min-interview", type=int, help="interview_value >= N (0-3, LLM-rated usefulness for SWE interviews)")
    p.add_argument("--sort", default="best", choices=["best", "score", "date", "rating", "votes", "hours", "relevance"],
                   help="best (default) = quality x focus x mild recency: well-rated, recent courses centred on few technologies beat sprawling ones; "
                        "score = Bayesian rating only; relevance = text match only (search)")
    p.add_argument("--limit", type=nonnegative_int, default=25)
    p.add_argument("--json", action="store_true")


def where(a, extra=None):
    w, args = list(extra or []), []
    if a.lang:
        w.append("c.lang = ?"); args.append(a.lang)
    if a.level:
        lv = []
        for x in a.level.split(","):
            lv += LEVEL_ALIASES.get(x.strip(), [x.strip()])
        lv = sorted(set(lv))
        w.append(f"c.level IN ({','.join('?' * len(lv))})"); args += lv
    for kind, table, col in (("tech", "course_tech", "tech"), ("skill", "course_skill", "skill")):
        v = getattr(a, kind, None)
        if v:
            for t in v.split(","):
                q = f"EXISTS (SELECT 1 FROM {table} x WHERE x.slug = c.slug AND x.{col} = ?" + (" AND x.strength = 'primary')" if a.primary else ")")
                w.append(q); args.append(t.strip())
    if a.category:
        w.append("EXISTS (SELECT 1 FROM course_category x WHERE x.slug = c.slug AND x.category = ?)"); args.append(a.category)
    if a.topic:
        w.append("EXISTS (SELECT 1 FROM course_category x JOIN topic_category t ON t.category = x.category WHERE x.slug = c.slug AND t.topic = ?)"); args.append(a.topic)
    if a.source:
        w.append("c.sources LIKE ?"); args.append(f"%{a.source}%")
    if a.min_rating is not None:
        w.append("c.rating >= ?"); args.append(a.min_rating)
    if a.min_votes is not None:
        w.append("c.rating_count >= ?"); args.append(a.min_votes)
    if a.since:
        w.append("c.date_added >= ?"); args.append(a.since)
    if a.min_hours is not None:
        w.append("c.hours >= ?"); args.append(a.min_hours)
    if a.max_hours is not None:
        w.append("c.hours > 0 AND c.hours <= ?"); args.append(a.max_hours)
    if a.video_only:
        w.append("c.text_only = 0 AND (c.duration_min > 0 OR instr(',' || c.lessons_kind || ',', ',video,') > 0)")
    excl = getattr(a, "exclude", None)
    if excl:
        w.append(f"c.slug NOT IN ({','.join('?' * len(excl))})"); args += list(excl)
    if getattr(a, "format", None):
        f = [x.strip() for x in a.format.split(",")]
        w.append(f"c.format IN ({','.join('?' * len(f))})"); args += f
    if getattr(a, "min_interview", None) is not None:
        w.append("c.interview_value >= ?"); args.append(a.min_interview)
    return (" WHERE " + " AND ".join(w)) if w else "", args


# courses whose main subject is a handful of technologies rank above "everything" courses (bootcamps, 200-lesson megacourses)
# only sprawling courses (3+ main technologies) are pushed down; 0-2 count the same, so an untagged course gains nothing
FOCUS = "(1.0 / (1 + 0.12 * max(2, (SELECT count(*) FROM course_tech f WHERE f.slug = c.slug AND f.strength = 'primary'))))"
# mild recency: added in 2016 -> x0.8, 2025+ -> x1.0 (a 2017 React course with many votes shouldn't lead in 2026)
RECENCY = "(0.8 + 0.2 * min(1.0, max(0, CAST(substr(ifnull(c.date_added, '2016'), 1, 4) AS INT) - 2016) / 9.0))"
ORDER = {"best": f"c.score * {FOCUS} * {RECENCY} DESC, c.rating_count DESC", "score": "c.score DESC, c.rating_count DESC", "date": "c.date_added DESC", "rating": "c.rating DESC, c.rating_count DESC",
         "votes": "c.rating_count DESC", "hours": "c.hours DESC", "relevance": "rank"}


def fts_query(q):
    toks = re.findall(r"[\w+#.]+", q.lower())
    return " ".join(f'"{t}"*' for t in toks)


def line(r):
    rat = f"{r['rating']:.1f}/{r['rating_count']}" if r["rating"] else "-"
    hrs = f"{r['hours']}h" if r["hours"] else ("text course" if r["text_only"] else "?h")
    orig = f" [{r['title_original']}]" if r["title_original"] else ""
    tech = ",".join(t for t in (r["tech"] or "").split(",") if t and not t.endswith("?"))[:80]
    extra = f" · {r['format']} · iv={r['interview_value']}" if r["enriched"] else ""
    summ = f"\n    {r['summary']}" if r["summary"] else ""
    les = f"{r['lessons']} les" if r["lessons"] else "? les"
    return (f"{r['slug']}  {r['url']}\n    {r['title']}{orig}\n    {r['lang']} · {hrs} · {les} · ★{rat} · {r['level']}{extra} · "
            f"{r['date_added']} · {r['sources'][:40]}\n    tech: {tech}{summ}")


def out_rows(rows, a):
    if a.json:
        print(json.dumps([dict(r) for r in rows], ensure_ascii=False, indent=1))
    else:
        for r in rows:
            print(line(r))
        print(f"-- {len(rows)} shown")


def cmd_search(a):
    db = conn()
    for kind in ("tech", "skill", "category"):
        if getattr(a, kind, None):
            check_ids(db, kind, getattr(a, kind))
    w, args = where(a)
    if a.query:
        w = (w + " AND " if w else " WHERE ") + "courses_fts MATCH ?"
        query = a.query if a.raw else fts_query(a.query)
        if not query:
            sys.exit("Enter a word or technology tag")
        args.append(query)
        sql = f"SELECT c.*, bm25(courses_fts, 0, 10, 10, 1, 6) AS rank FROM courses_fts JOIN courses c ON c.slug = courses_fts.slug {w}"
    else:
        sql = f"SELECT c.*, 0 AS rank FROM courses c {w}"
        if a.sort == "relevance":
            a.sort = "best"
    if a.query and a.sort == "best":
        order = f"rank * (0.5 + c.score / 5.0) * {FOCUS} * {RECENCY}"  # bm25 is negative: bigger factor = better
    elif a.query and a.sort == "score":
        order = "rank * (0.5 + c.score / 5.0)"  # relevance weighted by quality
    else:
        order = ORDER[a.sort]
    if getattr(a, "min_interview", None) is not None and a.sort == "best":
        order = "c.interview_value DESC, " + order  # asked for interview prep: most direct prep first
    if getattr(a, "cmd", None) == "tech" and a.sort == "best":
        # Category tags can mark an integration as primary. Prefer explicit title matches.
        name = db.execute("SELECT name FROM technologies WHERE id = ?", (a.id,)).fetchone()
        if name:
            terms = {a.id.lower(), name[0].lower()}
            def in_title(title, original):
                text = f"{title} {original or ''}".lower()
                return int(any(re.search(r"(?<!\\w)" + re.escape(t) + r"(?!\\w)", text) for t in terms))
            db.create_function("in_title", 2, in_title)
            order = "in_title(c.title,c.title_original) DESC, " + order
    rows = []
    toks = re.findall(r"[\w+#.]+", a.query or "")
    if a.query and not a.raw and len(toks) > 1:
        # exact phrase hits first, then all-words hits
        pargs = args[:-1] + ['"' + " ".join(toks) + '"']
        rows = db.execute(f"{sql} ORDER BY {order} LIMIT ?", pargs + [a.limit]).fetchall()
    seen = {r["slug"] for r in rows}
    if len(rows) < a.limit:
        more = db.execute(f"{sql} ORDER BY {order} LIMIT ?", args + [a.limit * 2]).fetchall()
        rows += [r for r in more if r["slug"] not in seen][: a.limit - len(rows)]
    out_rows(rows, a)


def check_ids(db, kind, ids):
    """Exit with suggestions instead of silently returning nothing for a mistyped id."""
    table = {"tech": ("technologies", "id", "name"), "skill": ("skills", "id", "name"),
             "category": ("categories", "slug", "name")}[kind]
    rows = db.execute(f"SELECT {table[1]}, {table[2]} FROM {table[0]}").fetchall()
    known = {r[0] for r in rows}
    for i in [x.strip() for x in ids.split(",") if x.strip()]:
        if i not in known:
            low = i.lower()
            sugg = difflib.get_close_matches(low, known, n=5, cutoff=0.5)
            sugg += [r[0] for r in rows if low in (r[0] + " " + (r[1] or "")).lower() and r[0] not in sugg][:5]
            sys.exit(f"unknown {kind} id '{i}'. Did you mean: {', '.join(sugg) or '-'}? "
                     f"List all: ch.py {dict(tech='techs', skill='skills', category='categories')[kind]}")


def cmd_list_by(kind):
    def f(a):
        setattr(a, kind, getattr(a, "id"))
        a.query = None
        a.raw = False
        if kind in ("tech", "skill") and not a.secondary:
            a.primary = True
        cmd_search(a)
    return f


def select_lessons(lessons, spec):
    """Resolve one-based catalog positions, preserving the first occurrence of each."""
    by_number = {row["n"]: row for row in lessons}
    wanted = {}
    for part in spec.split(","):
        m = re.fullmatch(r"\s*(\d+)\s*(?:-\s*(\d+))?\s*", part)
        if not m:
            sys.exit(f"bad --watch part '{part}' (use e.g. 1-5,12)")
        lo, hi = int(m[1]), int(m[2] or m[1])
        if not 1 <= lo <= hi or hi - lo >= len(lessons):
            sys.exit(f"Invalid or unavailable lesson range: {part}")
        for n in range(lo, hi + 1):
            if n not in by_number:
                sys.exit(f"Missing catalog lesson: {n}")
            wanted[n] = by_number[n]
    return list(wanted.values())


def cmd_show(a):
    db = conn()
    r = db.execute("SELECT * FROM courses WHERE slug = ?", (a.slug,)).fetchone()
    if not r:
        sys.exit("no such slug; try: ch.py search <words>")
    d = dict(r)
    les = db.execute("SELECT n, title, seconds, kind FROM lessons WHERE slug = ? ORDER BY n", (a.slug,)).fetchall()
    matches = [l for l in les if not a.match or a.match.casefold() in (l["title"] or "").casefold()]
    sel = select_lessons(les, a.watch) if a.watch is not None else []
    tot = sum(l["seconds"] or 0 for l in sel)
    rel = db.execute("SELECT c.slug, c.title, c.rating, c.rating_count FROM related r JOIN courses c ON c.slug = r.other WHERE r.slug = ?", (a.slug,)).fetchall()
    if a.json:
        # An explicit selection is independent of the preview limit and title filter.
        rows = sel if a.watch else matches[:a.lessons]
        print(json.dumps({
            "course": d,
            "lessons": [dict(l) for l in rows],
            "available": len(les),
            "matched": len(matches),
            "knownSeconds": sum(l["seconds"] or 0 for l in rows),
            "unknownDurations": sum(not l["seconds"] for l in rows),
            "related": [x["slug"] for x in rel],
        }, ensure_ascii=False))
        return
    print(f"# {d['title']}" + (f"  [{d['title_original']}]" if d["title_original"] else ""))
    print(d["url"])
    for k in ["sources", "categories", "lang", "language", "hours", "lessons", "lessons_kind", "text_only", "rating", "rating_count",
              "likes", "dislikes", "score", "level", "level_basis", "fetched", "format", "interview_value",
              "date_added", "date_updated", "free"]:
        if k == "hours" and d["text_only"]:
            print("hours: unknown (text course: a downloadable archive, no lesson list or duration on the site)")
        elif k == "hours" and not d["hours"]:
            print("hours: unknown")
        elif k == "lessons" and d["text_only"] and not d["lessons"]:
            print("lessons: unknown (text course)")
        else:
            print(f"{k}: {d[k]}")
    if d["summary"]:
        print("summary:", d["summary"])
    print("tech:", d["tech"], " (? = only mentioned)")
    if d["tech_other"]:
        print("tech_other:", d["tech_other"])
    print("skills:", d["skills"])
    for k, title in (("skills_gained", "Expected skills (inferred)"), ("prerequisites", "Prerequisites (inferred)")):
        if d[k]:
            print(f"\n## {title}\n" + "\n".join("- " + x for x in d[k].split("\n")))
    if les:
        print(f"\n## Lessons ({len(les)})")
        if a.match:
            print(f"Matching lesson titles: {len(matches)}")
        for l in matches[: a.lessons]:
            dur = f"{l['seconds']//3600}:{l['seconds']%3600//60:02d}:{l['seconds']%60:02d}" if l["seconds"] else ""
            print(f"{l['n']:>3}. {l['title']}  {dur}")
        if len(matches) > a.lessons:
            print(f"   … {len(matches) - a.lessons} more (--lessons N)")
        free = [l["n"] for l in les if re.search(r"\(youtube\)|\bfree\b|бесплатн", l["title"] or "", re.I)]
        if free:
            print(f"   note: {len(free)} lessons are marked as free/YouTube (author's public copies): {', '.join(map(str, free[:30]))}")
    if a.watch:
        print(f"\n## Watch {a.watch}: {len(sel)} lessons, {tot // 3600}h {tot % 3600 // 60:02d}m {tot % 60:02d}s"
              + (f" (unknown duration for {sum(1 for l in sel if not l['seconds'])})" if any(not l['seconds'] for l in sel) else ""))
        for l in sel:
            print(f"{l['n']:>3}. {l['title']}")
    if rel:
        print("\n## Related courses from CourseHunter")
        for x in rel:
            print(f"- {x['slug']}: {x['title']} ★{x['rating']}/{x['rating_count']}")


def cmd_related(a):
    db = conn()
    rows = db.execute("""SELECT c.* FROM related r JOIN courses c ON c.slug = r.other WHERE r.slug = ?
                         UNION SELECT c.* FROM related r JOIN courses c ON c.slug = r.slug WHERE r.other = ?""", (a.slug, a.slug)).fetchall()
    a.json = getattr(a, "json", False)
    out_rows(rows, a)


def cmd_skills(a):
    db = conn()
    rows = db.execute("SELECT * FROM skills ORDER BY grp, id")
    if a.json:
        return out_rows(rows, a)
    for r in rows:
        print(f"{r['grp']:<11} {r['id']:<20} primary={r['n_primary']:<4} mention={r['n_secondary']:<4} requires=[{r['requires']}]  {r['name']}")


def cmd_techs(a):
    db = conn()
    q = "SELECT * FROM technologies" + (" WHERE grp = ?" if a.group else "") + " ORDER BY grp, n_primary DESC"
    rows = db.execute(q, (a.group,) if a.group else ())
    if a.json:
        return out_rows(rows, a)
    for r in rows:
        print(f"{r['grp']:<9} {r['id']:<22} primary={r['n_primary']:<4} mention={r['n_secondary']:<4} {r['name']}")


def cmd_categories(a):
    db = conn()
    if a.topic:
        rows = db.execute("SELECT c.* FROM categories c JOIN topic_category t ON t.category = c.slug WHERE t.topic = ? ORDER BY n_courses DESC", (a.topic,))
    else:
        rows = db.execute("SELECT * FROM categories ORDER BY n_courses DESC")
    if a.json:
        return out_rows(rows, a)
    for r in rows:
        print(f"{r['slug']:<40} {r['n_courses']:>5}  [{r['topics']}]  {r['name']}")
    if not a.topic:
        print("\ntopics:", ", ".join(r["slug"] for r in db.execute("SELECT slug FROM topics")))


def prereq_order(db, target, known=()):
    req = {}
    for r in db.execute("SELECT skill, requires FROM skill_requires"):
        req.setdefault(r["skill"], []).append(r["requires"])
    order, seen = [], set(known)
    def visit(s):
        if s in seen:
            return
        seen.add(s)
        for p in req.get(s, []):
            visit(p)
        order.append(s)
    for t in target.split(","):
        visit(t.strip())
    return order


def cmd_path(a):
    db = conn()
    check_ids(db, "skill", a.skill_id)
    drop = set()
    if a.skip:
        check_ids(db, "skill", a.skip)
        drop = {x.strip() for x in a.skip.split(",")}
    steps = prereq_order(db, a.skill_id, drop)
    if a.start:
        check_ids(db, "skill", a.start)
        if a.start not in steps:
            sys.exit(f"--from {a.start} is not in the chain: {', '.join(steps)}")
        steps = steps[steps.index(a.start):]
    names = {r["id"]: r["name"] for r in db.execute("SELECT id, name FROM skills")}
    a.primary = True
    a.limit = a.per_skill
    a.exclude = set()  # a course shown at an earlier step is not repeated
    if not a.json:
        print("chain: " + " -> ".join(steps))
    elif a.outline:
        print(json.dumps(steps))
    if a.outline:
        return
    result = []
    for i, s in enumerate(steps, 1):
        if not a.json:
            print(f"\n=== Skill {i}: {names.get(s, s)} ({s}) ===")
        a.skill = s
        w, args = where(a)
        order = ORDER[a.sort if a.sort in ORDER and a.sort != "relevance" else "best"]
        if a.min_interview is not None and a.sort == "best":
            order = "c.interview_value DESC, " + order
        rows = db.execute(f"SELECT c.* FROM courses c {w} ORDER BY {order} LIMIT ?",
                          args + [a.limit]).fetchall()
        if a.json:
            result.append({"skill": s, "courses": [dict(r) for r in rows]})
        else:
            out_rows(rows, a)
        a.exclude |= {r["slug"] for r in rows}
    if a.json:
        print(json.dumps(result, ensure_ascii=False))


def cmd_stats(a):
    db = conn()
    one = lambda q: db.execute(q).fetchone()[0]
    if a.json:
        counts = {name: one(f"select count(*) from {name}") for name in
                  ("courses", "lessons", "skills", "technologies", "categories", "topics")}
        counts["latest_fetch"] = one("select max(fetched) from courses")
        print(json.dumps(counts))
        return
    print("courses:", one("select count(*) from courses"), " hours:", one("select round(sum(hours)) from courses"))
    print("by lang:", [tuple(r) for r in db.execute("select lang, count(*) from courses group by lang order by 2 desc")])
    print("by level:", [tuple(r) for r in db.execute("select level, count(*) from courses group by level order by 2 desc")])
    print("by year added:", [tuple(r) for r in db.execute("select substr(date_added,1,4), count(*) from courses group by 1 order by 1")])
    print("rated:", one("select count(*) from courses where rating_count > 0"), " lessons:", one("select count(*) from lessons"), " latest fetch:", one("select max(fetched) from courses"))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    p = sp.add_parser("search", help="full-text search (title, original title, LLM summary/skills, lessons) + filters")
    p.add_argument("query", nargs="?")
    p.add_argument("--raw", action="store_true", help="pass query to FTS5 as is (OR, NEAR, phrases)")
    add_filters(p); p.set_defaults(f=cmd_search)
    for kind in ("tech", "skill", "category"):
        p = sp.add_parser(kind, help=f"courses for one {kind}")
        p.add_argument("id")
        p.add_argument("--secondary", action="store_true", help="include courses that only mention it")
        add_filters(p); p.set_defaults(f=cmd_list_by(kind))
    p = sp.add_parser("path", help="prerequisite chain for skill(s) with top courses at each step")
    p.add_argument("skill_id", help="skill id or comma list")
    p.add_argument("--per-skill", type=nonnegative_int, default=3)
    p.add_argument("--from", dest="start", help="start the chain at this skill (drop the earlier prerequisites)")
    p.add_argument("--outline", action="store_true", help="only show the prerequisite chain")
    p.add_argument("--skip", help="already demonstrated skills, pruning their prerequisite branches")
    add_filters(p); p.set_defaults(f=cmd_path)
    p = sp.add_parser("show", help="full card of one course")
    p.add_argument("slug")
    p.add_argument("--match", help="filter lesson titles by substring, keeping original numbers")
    p.add_argument("--lessons", type=nonnegative_int, default=60)
    p.add_argument("--watch", help="lesson numbers to watch, e.g. 1-5,12,20-25: prints them with the total duration")
    p.add_argument("--json", action="store_true", help="return metadata and selected lessons in request order")
    p.set_defaults(f=cmd_show)
    p = sp.add_parser("related", help="site's 'similar courses' links, both directions")
    p.add_argument("slug"); p.add_argument("--json", action="store_true"); p.set_defaults(f=cmd_related)
    for name, handler, help_text in [
        ("skills", cmd_skills, "skill graph nodes with counts"),
        ("techs", cmd_techs, "technology tags with counts"),
        ("categories", cmd_categories, "site categories"),
        ("stats", cmd_stats, "catalog counts"),
    ]:
        p = sp.add_parser(name, help=help_text)
        p.add_argument("--json", action="store_true")
        if name == "techs":
            p.add_argument("--group")
        if name == "categories":
            p.add_argument("--topic")
        p.set_defaults(f=handler)
    a = ap.parse_args()
    try:
        a.f(a)
    except (sqlite3.Error, OSError, ValueError) as error:
        sys.exit(f"CourseHunter: {error}")


if __name__ == "__main__":
    main()
