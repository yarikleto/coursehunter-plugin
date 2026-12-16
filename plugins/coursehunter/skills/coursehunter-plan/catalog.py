"""Build the offline index and optional graph export from the portable catalog."""
import gzip
from graphlib import TopologicalSorter
import hashlib
import json
import os
import re
import sqlite3
import tempfile
from collections import Counter, defaultdict
from pathlib import Path

DATA = Path(__file__).resolve().parent / "data"
SNAPSHOT = DATA / "courses.jsonl.gz"


def read_courses(path=SNAPSHOT):
    with gzip.open(path, "rt", encoding="utf-8") as source:
        for line in source:
            yield json.loads(line)


def build(db, output=None, snapshot=SNAPSHOT, *, graph_stats=False):
    courses = list(read_courses(snapshot))
    tax = json.loads((DATA / "taxonomy.json").read_text(encoding="utf-8"))
    skills = json.loads((DATA / "skills.json").read_text(encoding="utf-8"))
    technologies = json.loads((DATA / "technologies.json").read_text(encoding="utf-8"))
    techs = [{"id": key, "group": group, "name": value[0]}
             for group, tags in technologies.items() for key, value in tags.items()]
    requirements = {skill["id"]: skill["requires"] for skill in skills["skills"]}
    ordered = list(TopologicalSorter(requirements).static_order())
    if len(ordered) != len(requirements) or len(requirements) != len(skills["skills"]):
        raise ValueError("Unknown or duplicate skill in prerequisites")
    by_slug = {c["slug"]: c for c in courses}
    if not courses or len(by_slug) != len(courses):
        raise ValueError("Empty catalog or duplicate course IDs")
    tech_ids = {tech["id"] for tech in techs}
    for slug, course in by_slug.items():
        if course["_skills"].keys() - requirements.keys() or course["_tech"].keys() - tech_ids:
            raise ValueError(f"Unknown tags for {slug}")
        for category in course["categories"]:
            tax["categories"].setdefault(category["slug"], {
                "name": category["name"], "topics": [],
            })
        if not re.fullmatch("[a-zA-Z0-9_-]+", slug) or course["url"] != "https://coursehunter.net/course/" + slug:
            raise ValueError(f"Invalid course URL for {slug}")
    rated = [c["rating"] for c in courses if c.get("rating") and c.get("rating_count")]
    prior = sum(rated) / len(rated) if rated else 4.0
    C = 10
    for c in courses:
        n = c.get("rating_count") or 0
        r = c.get("rating") or prior
        c["_score"] = round((r * n + prior * C) / (n + C), 3)
    db.executescript("""
    CREATE TABLE topics(slug TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE categories(slug TEXT PRIMARY KEY, name TEXT, topics TEXT, n_courses INT);
    CREATE TABLE topic_category(topic TEXT, category TEXT);
    CREATE TABLE skills(id TEXT PRIMARY KEY, grp TEXT, name TEXT, requires TEXT, n_primary INT, n_secondary INT);
    CREATE TABLE skill_requires(skill TEXT, requires TEXT);
    CREATE TABLE courses(slug TEXT PRIMARY KEY, title TEXT, title_original TEXT, url TEXT, lang TEXT, language TEXT,
      duration_min INT, hours REAL, lessons INT, lessons_kind TEXT, text_only INT, date_added TEXT, date_updated TEXT, free INT,
      rating REAL, rating_count INT, likes INT, dislikes INT, score REAL, level TEXT, level_basis TEXT, fetched TEXT,
      sources TEXT, categories TEXT, skills TEXT, tech TEXT,
      enriched INT, summary TEXT, format TEXT, skills_gained TEXT, prerequisites TEXT, tech_other TEXT,
      interview_value INT, level_reason TEXT);
    CREATE TABLE technologies(id TEXT PRIMARY KEY, grp TEXT, name TEXT, n_primary INT, n_secondary INT);
    CREATE TABLE course_tech(slug TEXT, tech TEXT, strength TEXT);
    CREATE TABLE lessons(slug TEXT, n INT, title TEXT, seconds INT, kind TEXT);
    CREATE TABLE course_category(slug TEXT, category TEXT);
    CREATE TABLE course_source(slug TEXT, source TEXT, source_name TEXT);
    CREATE TABLE course_skill(slug TEXT, skill TEXT, strength TEXT);
    CREATE TABLE related(slug TEXT, other TEXT);
    CREATE VIRTUAL TABLE courses_fts USING fts5(slug UNINDEXED, title, title_original, lessons, ai, tokenize='unicode61 remove_diacritics 2');
    """)
    cat_counts = Counter(x["slug"] for c in courses for x in c.get("categories") or [])
    for t in tax["topics"]:
        db.execute("INSERT INTO topics VALUES(?,?)", (t["slug"], t["name"]))
        for cs in t["categories"]:
            db.execute("INSERT INTO topic_category VALUES(?,?)", (t["slug"], cs))
    for slug, cat in tax["categories"].items():
        db.execute("INSERT INTO categories VALUES(?,?,?,?)", (slug, cat["name"], ",".join(cat["topics"]), cat_counts.get(slug, 0)))
    sk_counts = defaultdict(Counter)
    for c in courses:
        for sid, st in c["_skills"].items():
            sk_counts[sid][st] += 1
    for s in skills["skills"]:
        db.execute("INSERT INTO skills VALUES(?,?,?,?,?,?)", (s["id"], s["group"], s["name"], ",".join(s["requires"]), sk_counts[s["id"]]["primary"], sk_counts[s["id"]]["secondary"]))
        for r in s["requires"]:
            db.execute("INSERT INTO skill_requires VALUES(?,?)", (s["id"], r))
    tc = defaultdict(Counter)
    for c in courses:
        for k, v in c["_tech"].items():
            tc[k][v] += 1
    for t in techs:
        db.execute("INSERT INTO technologies VALUES(?,?,?,?,?)", (t["id"], t["group"], t["name"], tc[t["id"]]["primary"], tc[t["id"]]["secondary"]))
    for c in courses:
        kinds = Counter(l.get("kind") for l in c.get("lessons") or [])
        e = c["_llm"] or {}
        db.execute(f"INSERT INTO courses VALUES({','.join('?' * 34)})", (
            c["slug"], c["title"], c.get("title_original"), c["url"], c.get("lang"), c.get("language"),
            c.get("duration_min"), round((c.get("duration_min") or 0) / 60, 1), c["_lessons"],
            ",".join(k for k in kinds if k), int(bool(c.get("text_only"))), c.get("date_added"), c.get("date_updated"),
            int(bool(c.get("free"))), c.get("rating"), c.get("rating_count"), c.get("likes"), c.get("dislikes"),
            c["_score"], c["_level"], c["_level_basis"], c["fetched"],
            "; ".join(x["name"] or "" for x in c.get("sources") or []),
            ",".join(x["slug"] for x in c.get("categories") or []),
            ",".join(f"{k}{'' if v == 'primary' else '?'}" for k, v in c["_skills"].items()),
            ",".join(f"{k}{'' if v == 'primary' else '?'}" for k, v in c["_tech"].items()),
            int(bool(e)), e.get("summary"), e.get("format"), "\n".join(e.get("skills_gained") or []),
            "\n".join(e.get("prerequisites") or []), ", ".join(e.get("tech_other") or []),
            e.get("interview_value"), e.get("level_reason")))
        for k, v in c["_tech"].items():
            db.execute("INSERT INTO course_tech VALUES(?,?,?)", (c["slug"], k, v))
        for l in c.get("lessons") or []:
            db.execute("INSERT INTO lessons VALUES(?,?,?,?,?)", (c["slug"], l["n"], l.get("title"), l.get("seconds"), l.get("kind")))
        for x in c.get("categories") or []:
            db.execute("INSERT INTO course_category VALUES(?,?)", (c["slug"], x["slug"]))
        for x in c.get("sources") or []:
            db.execute("INSERT INTO course_source VALUES(?,?,?)", (c["slug"], x.get("slug"), x.get("name")))
        for k, v in c["_skills"].items():
            db.execute("INSERT INTO course_skill VALUES(?,?,?)", (c["slug"], k, v))
        for o in c.get("related") or []:
            if o in by_slug:
                db.execute("INSERT INTO related VALUES(?,?)", (c["slug"], o))
        db.execute("INSERT INTO courses_fts VALUES(?,?,?,?,?)", (
            c["slug"], c["title"], c.get("title_original") or "",
            "\n".join(l.get("title") or "" for l in c.get("lessons") or []),
            "\n".join([e.get("summary") or ""] + (e.get("skills_gained") or []) + (e.get("tech_other") or []))))
    for ix in ["lessons(slug)", "course_category(category)", "course_category(slug)", "course_source(source)",
               "course_skill(skill)", "course_skill(slug)", "course_tech(tech)", "course_tech(slug)", "related(slug)"]:
        db.execute(f"CREATE INDEX IF NOT EXISTS ix_{re.sub(r'[^a-z]', '_', ix)} ON {ix}")
    db.commit()

    if output is None and not graph_stats:
        return
    # ---------- graph.json ----------
    nodes, edges = [], []
    for t in tax["topics"]:
        nodes.append({"id": f"topic:{t['slug']}", "type": "topic", "name": t["name"]})
        for cs in t["categories"]:
            edges.append({"from": f"topic:{t['slug']}", "to": f"category:{cs}", "rel": "contains"})
    for slug, cat in tax["categories"].items():
        nodes.append({"id": f"category:{slug}", "type": "category", "name": cat["name"], "courses": cat_counts.get(slug, 0)})
    for g in skills["groups"]:
        nodes.append({"id": f"group:{g['id']}", "type": "skill-group", "name": g["name"]})
    for s in skills["skills"]:
        nodes.append({"id": f"skill:{s['id']}", "type": "skill", "name": s["name"], "group": s["group"],
                      "courses_primary": sk_counts[s["id"]]["primary"], "courses_secondary": sk_counts[s["id"]]["secondary"]})
        edges.append({"from": f"group:{s['group']}", "to": f"skill:{s['id']}", "rel": "contains"})
        for r in s["requires"]:
            edges.append({"from": f"skill:{r}", "to": f"skill:{s['id']}", "rel": "prerequisite_of"})
    for t in techs:
        nodes.append({"id": f"tech:{t['id']}", "type": "technology", "name": t["name"], "group": t["group"],
                      "courses_primary": tc[t["id"]]["primary"], "courses_secondary": tc[t["id"]]["secondary"]})
    sources = {}
    for c in courses:
        nodes.append({"id": f"course:{c['slug']}", "type": "course", "title": c["title"], "title_original": c.get("title_original"),
                      "lang": c.get("lang"), "hours": round((c.get("duration_min") or 0) / 60, 1), "lessons": c["_lessons"],
                      "rating": c.get("rating"), "votes": c.get("rating_count"), "score": c["_score"], "level": c["_level"],
                      "level_basis": c["_level_basis"], "added": c.get("date_added"),
                      "tech": [k for k, v in c["_tech"].items() if v == "primary"],
                      "skills": [k for k, v in c["_skills"].items() if v == "primary"],
                      "url": c["url"],
                      **({"summary": c["_llm"]["summary"], "format": c["_llm"]["format"], "skills_gained": c["_llm"]["skills_gained"],
                          "prerequisites": c["_llm"]["prerequisites"], "interview_value": c["_llm"]["interview_value"]} if c["_llm"] else {})})
        for k, v in c["_tech"].items():
            edges.append({"from": f"tech:{k}", "to": f"course:{c['slug']}", "rel": "taught_in", "strength": v})
        for x in c.get("categories") or []:
            edges.append({"from": f"category:{x['slug']}", "to": f"course:{c['slug']}", "rel": "contains"})
        for k, v in c["_skills"].items():
            edges.append({"from": f"skill:{k}", "to": f"course:{c['slug']}", "rel": "covered_by", "strength": v})
        for x in c.get("sources") or []:
            if x.get("slug"):
                sources.setdefault(x["slug"], x.get("name"))
                edges.append({"from": f"course:{c['slug']}", "to": f"source:{x['slug']}", "rel": "by"})
        for o in c.get("related") or []:
            if o in by_slug:
                edges.append({"from": f"course:{c['slug']}", "to": f"course:{o}", "rel": "related"})
    for k, v in sources.items():
        nodes.append({"id": f"source:{k}", "type": "source", "name": v})

    latest_fetch = max(c["fetched"] for c in courses)
    if output is not None:
        json.dump({"built": latest_fetch, "nodes": nodes, "edges": edges}, output, ensure_ascii=False)
    if graph_stats:
        return {
            "latest_fetch": latest_fetch,
            "courses": len(courses),
            "lessons": sum(len(c.get("lessons") or []) for c in courses),
            "skills": len(requirements),
            "technologies": len(techs),
            "nodes": len(nodes),
            "edges": len(edges),
        }


def index_path():
    digest = hashlib.sha256(Path(__file__).read_bytes())
    for path in sorted(DATA.iterdir()):
        if path.suffix in (".json", ".gz"):
            digest.update(path.read_bytes())
    cache = Path(os.environ.get("COURSEHUNTER_CACHE", ".coursehunter")).resolve()
    cache.mkdir(parents=True, exist_ok=True)
    if not (cache / ".gitignore").exists():
        (cache / ".gitignore").write_text("*\n", encoding="utf-8")
    path = cache / (digest.hexdigest()[:20] + ".sqlite")
    if path.exists():
        return path
    with tempfile.NamedTemporaryFile(dir=cache, delete=False) as temp:
        tmp = Path(temp.name)
    try:
        db = sqlite3.connect(tmp)
        try:
            build(db)
        finally:
            db.close()
        if not path.exists():
            os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)
    return path


if __name__ == "__main__":
    import sys
    build(sqlite3.connect(":memory:"), sys.stdout)
