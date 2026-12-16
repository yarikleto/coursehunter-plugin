"""Maintainer command. Refresh public CourseHunter metadata in the release snapshot."""
import argparse
import gzip
import html
import json
import os
import re
import sqlite3
import tempfile
import time
import urllib.request
import urllib.error
from pathlib import Path

from catalog import DATA, SNAPSHOT, build, read_courses
from catalog_docs import checkout_root, rendered_docs, write_docs

BASE = "https://coursehunter.net"
UA = "CourseHunter study catalog (metadata only)"
DELAY = 1.0


def fetch(url, tries=4):
    for i in range(tries):
        time.sleep(DELAY)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "gzip"})
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    body = gzip.decompress(body)
                return body.decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if e.code == 429 or e.code >= 500:
                time.sleep(10 * (i + 1))
                continue
            raise
        except OSError as error:
            if i + 1 == tries:
                raise RuntimeError(f"Failed to fetch {url}: {error}") from error
            time.sleep(5 * (i + 1))
    raise RuntimeError(f"Failed to fetch {url}")


def text(s):
    s = re.sub(r"<br\s*/?>|</p>|</li>|</h\d>|</div>", "\n", s or "")
    s = re.sub(r"<li[^>]*>", "- ", s)
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s).replace("\u2028", " ")
    lines = [" ".join(l.split()) for l in s.split("\n")]
    out, prev_blank = [], False
    for l in lines:
        if not l:
            if not prev_blank and out:
                out.append("")
            prev_blank = True
        else:
            out.append(l)
            prev_blank = False
    return "\n".join(out).strip()


def element_at(s, start, tag="div"):
    """Return the outer HTML of the <tag> element that opens at index start."""
    depth, i = 0, start
    pat = re.compile(rf"<(/?){tag}\b[^>]*>", re.I)
    for m in pat.finditer(s, start):
        depth += -1 if m.group(1) else 1
        if depth == 0:
            return s[start:m.end()]
    return s[start:]


def iso_minutes(d):
    m = re.match(r"PT(?:(\d+)H)?(?:(\d+)M)?", d or "")
    if not m:
        return None
    return int(m.group(1) or 0) * 60 + int(m.group(2) or 0)


def hms_seconds(t):
    parts = [int(p) for p in re.findall(r"\d+", t or "")]
    sec = 0
    for p in parts:
        sec = sec * 60 + p
    return sec if parts else None


def parse(slug, s):
    c = {"slug": slug, "url": f"{BASE}/course/{slug}"}
    ld = None
    for m in re.finditer(r'<script type="application/ld\+json">(.*?)</script>', s, re.S):
        try:
            d = json.loads(m.group(1))
        except Exception:
            continue
        if isinstance(d, dict) and d.get("@type") == "Course":
            ld = d
            break
    h1 = re.search(r'<h1 class="raw-title">(.*?)</h1>', s, re.S)
    c["title"] = text(h1.group(1)) if h1 else (ld or {}).get("name")
    sub = re.search(r'<p class="raw-description">(.*?)</p>', s, re.S)
    c["title_original"] = text(sub.group(1)) if sub else None

    # sources / authors
    srcs = []
    for cr in (ld or {}).get("creator", []) or []:
        sid = (cr.get("@id") or "").rsplit("/", 1)[-1]
        srcs.append({"slug": sid or None, "name": cr.get("name")})
    if not srcs:
        for m in re.finditer(r'class="raw-source-item" href="#([^"]+)" title="([^"]*)"', s):
            srcs.append({"slug": m.group(1), "name": html.unescape(m.group(2))})
    c["sources"] = srcs

    # info box
    info = {}
    for m in re.finditer(r'<div class="course-box-title">(.*?)</div>(.*?)</div></div>', s, re.S):
        key = text(m.group(1))
        info.setdefault(key, m.group(2))
    cats = []
    for m in re.finditer(r'<a class="course-box-value" href="https://coursehunter\.net/category/([^"]+)" title="([^"]*)"', s):
        cats.append({"slug": m.group(1), "name": html.unescape(m.group(2))})
    if not cats:
        bc = re.search(r'href="https://coursehunter\.net/category/([^"]+)"><span itemprop="name">Категория ([^<]*)<', s)
        if bc:
            cats.append({"slug": bc.group(1), "name": html.unescape(bc.group(2))})
    c["categories"] = cats
    c["language"] = text(info.get("Язык")) or None
    c["lang"] = (ld or {}).get("inLanguage")
    c["duration_text"] = text(info.get("Продолжительность")) or None
    c["duration_min"] = iso_minutes(((ld or {}).get("hasCourseInstance") or {}).get("courseWorkload"))
    lc = text(info.get("Количество уроков"))
    c["lessons_count_text"] = lc or None
    c["date_added"] = (ld or {}).get("datePublished")
    c["date_updated"] = (ld or {}).get("dateModified")
    c["free"] = (ld or {}).get("isAccessibleForFree")
    rating = (ld or {}).get("aggregateRating") or {}
    c["rating"] = float(rating["ratingValue"]) if rating.get("ratingValue") else None
    c["rating_count"] = int(rating["ratingCount"]) if rating.get("ratingCount") else 0
    vt = re.search(r'class="raw-rating-on"[^>]*data-text="\+(\d+)/-(\d+)"', s)
    c["likes"], c["dislikes"] = (int(vt.group(1)), int(vt.group(2))) if vt else (None, None)
    about = (ld or {}).get("about") or {}
    c["about"] = about.get("name") if isinstance(about, dict) else None

    # description (full, from the page body)
    i = s.find('<div class="book-wrap-description')
    c["description"] = text(element_at(s, i)) if i >= 0 else (ld or {}).get("description")
    c["text_only"] = "полностью в текстовом формате" in (c["description"] or "")

    # lessons
    lessons = []
    for m in re.finditer(r'<li class="lessons-item ([^"]*)"[^>]*data-index="(\d+)"[^>]*>(.*?)</li>', s, re.S):
        body = m.group(3)
        name = re.search(r'<div class="lessons-name">(.*?)</div>', body, re.S)
        dur = re.search(r'<span class="lessons-duration">(.*?)(?:<svg|</span>)', body, re.S)
        kind = m.group(1).replace("lessons-item-", "").strip()
        lessons.append({
            "n": int(m.group(2)),
            "title": text(name.group(1)) if name else None,
            "seconds": hms_seconds(text(dur.group(1))) if dur else None,
            "kind": kind or None,
        })
    c["lessons"] = lessons
    # Related courses in the same category
    i = s.find("Другие материалы")
    rel = []
    if i >= 0:
        j = s.find("</aside>", i)
        rel = re.findall(r'href="https://coursehunter\.net/course/([^"]+)"', s[i:j])
    c["related"] = list(dict.fromkeys(x for x in rel if x != slug))

    c["fetched"] = time.strftime("%Y-%m-%d")
    return c


def sitemap_slugs():
    idx = fetch(f"{BASE}/sitemap-index.xml") or ""
    slugs = []
    for loc in re.findall(r"<loc>([^<]+/sitemap/course[^<]*\.xml)</loc>", idx):
        if not loc.startswith(BASE + "/"):
            continue
        sm = fetch(loc)
        if not sm:
            raise ValueError(f"Missing sitemap {loc}")
        slugs += re.findall(r"<loc>https://coursehunter\.net/course/([^<]+)</loc>", sm)
    return list(dict.fromkeys(slugs))


BEGINNER = re.compile(r"для начинающих|[сc] нуля|beginner|основы|fundamentals|introduction|введение|basics|crash course|для новичков|getting started|первые шаги|from scratch|zero to|\b101\b|essentials|для чайников|начальн\w* уров|азы", re.I)
ADVANCED = re.compile(r"advanced|продвинут|в глубину|глубок|internals|изнутри|под капотом|deep dive|expert|эксперт|senior|mastery|мастерств|professional|профессиональн|production|high[- ]?load|высоконагруж|масштабир|at scale", re.I)
D_BEGIN = re.compile(r"для начинающих|[сc] нуля|без опыта|не требуется (опыт|знани)|опыт не требуется|новичк|начинающ|no (prior )?(experience|knowledge) (is )?(required|needed)|complete beginner|beginners?\b|junior|джун|первых шагов|базов\w* уровн", re.I)
D_ADV = re.compile(r"опытн\w* (разработчик|инженер|специалист)|experienced (developer|engineer)|senior|сеньор|синьор|middle\+|мидл|продвинут\w* (уровн|разработчик)|уже (работа|знаком|име|использу|пишет|умеет)|already (know|familiar|use|work)|глубок\w* (понимани|погружени)|под капотом|изнутри|internals|under the hood|архитектор|tech lead|тимлид|staff", re.I)
NEEDS_KNOW = re.compile(r"знани|опыт|умени|понимани|familiar|experience|knowledge|understanding|уверенн", re.I)

SECTION_KINDS = [
    ("requirements", re.compile(r"требовани|необходим\w* знани|что нужно знать|нужно уметь|до курса|prerequisit|requirements|предварительн|что (нужно|надо|важно) (знать|уметь)|ожидаем\w* (уровень|знани)|входн\w* (уровень|требов)", re.I)),
    ("audience", re.compile(r"для кого|кому |кому$|предназначен|будет полезен|будет полезно|подойд[её]т|audience|who (is|this)|для тех", re.I)),
    ("outcomes", re.compile(r"научит|навык|сможете|результат|получите|освоите|прокача|после (курса|прохождения|обучения|завершения)|what you.?ll learn|you will|умеет|будете уметь", re.I)),
    ("topics", re.compile(r"изучите|узнаете|тем[ыа]|программ|разбер|что входит|содержани|модул|в курсе|curriculum|syllabus|covers|включает", re.I)),
]


def sections(desc):
    """Split a description into bullet sections by heading kind."""
    out = {k: [] for k, _ in SECTION_KINDS}
    lines = (desc or "").split("\n")
    i = 0
    while i < len(lines):
        h = lines[i].strip()
        if h and not h.startswith("- ") and len(h) < 90 and i + 1 < len(lines):
            kind = next((k for k, rx in SECTION_KINDS if rx.search(h)), None)
            if kind:
                j, items = i + 1, []
                while j < len(lines) and (lines[j].startswith("- ") or (not lines[j].strip() and j + 1 < len(lines) and lines[j + 1].startswith("- "))):
                    if lines[j].startswith("- "):
                        items.append(lines[j][2:].strip())
                    j += 1
                if items:
                    out[kind] += items
                    i = j
                    continue
        i += 1
    return {k: v[:40] for k, v in out.items()}


def level_of(c, secs):
    t = f"{c['title']} {c.get('title_original') or ''}"
    tb, ta = bool(BEGINNER.search(t)), bool(ADVANCED.search(t))
    signals = []
    if tb and ta:
        return "all-levels", "title", ["title: beginner+advanced"]
    if tb:
        signals.append(("title: " + BEGINNER.search(t).group(0), -3))
    if ta:
        signals.append(("title: " + ADVANCED.search(t).group(0), +3))
    ctx = "\n".join(secs["audience"] + secs["requirements"]) or (c.get("description") or "")[:3000]
    for rx, w in ((D_BEGIN, -1), (D_ADV, +1)):
        seen = []
        for m in rx.finditer(ctx):
            k = m.group(0).lower()
            if k not in seen:
                seen.append(k)
        for k in seen[:2]:
            signals.append(("desc: " + k, w))
    req = " ".join(secs["requirements"])
    if req and NEEDS_KNOW.search(req) and not D_BEGIN.search(req):
        signals.append(("requirements listed", +1))
    s = sum(w for _, w in signals)
    basis = "title" if (tb or ta) else ("description" if signals else "default")
    lvl = "beginner" if s <= -2 else "advanced" if s >= 2 else "intermediate"
    if basis == "description" and abs(s) == 1:
        lvl = "beginner-intermediate" if s < 0 else "intermediate-advanced"
    return lvl, basis, [n for n, _ in signals]


def load_tech():
    t = json.loads((DATA / "technologies.json").read_text(encoding="utf-8"))
    out = []
    for g, items in t.items():
        if g.startswith("_"):
            continue
        for tid, (name, rx, cats) in items.items():
            out.append({"id": tid, "group": g, "name": name, "rx": re.compile(rx, re.I), "categories": set(cats)})
    return out


def tag_tech(c, techs):
    head = f"{c['title']} \n {c.get('title_original') or ''}"
    lessons = [l.get("title") or "" for l in c.get("lessons") or []]
    desc = c.get("description") or ""
    cats = {x["slug"] for x in c.get("categories") or []}
    out = {}
    for t in techs:
        if cats & t["categories"] or t["rx"].search(head):
            out[t["id"]] = "primary"
            continue
        lh = sum(1 for l in lessons if t["rx"].search(l))
        dh = len(t["rx"].findall(desc))
        if lh >= 2 or (lh >= 1 and dh >= 1) or dh >= 3:
            out[t["id"]] = "primary" if lh >= 2 else "secondary"
        elif dh >= 2:
            out[t["id"]] = "secondary"
    return out


def lessons_count(c):
    m = re.match(r"(\d+)", c.get("lessons_count_text") or "")
    return int(m.group(1)) if m else len(c.get("lessons") or [])


def tag_skills(c, skills):
    head = f"{c['title']} \n {c.get('title_original') or ''}".lower()
    lessons = [(l.get("title") or "").lower() for l in c.get("lessons") or []]
    desc = (c.get("description") or "").lower()
    cats = {x["slug"] for x in c.get("categories") or []}
    out = {}
    for s in skills["skills"]:
        if cats & set(s.get("categories", [])):
            out[s["id"]] = "primary"
            continue
        rx = s.get("_rx")
        if not rx:
            continue
        if rx.search(head):
            out[s["id"]] = "primary"
            continue
        lh = sum(1 for l in lessons if rx.search(l))
        dh = len(rx.findall(desc))
        if lh >= 2 or dh >= 3 or (lh >= 1 and dh >= 2):
            out[s["id"]] = "secondary"
    return out


def prepare(course, previous=None):
    if not course["title"] or not (course["lang"] or course["categories"]):
        raise ValueError("Unrecognized CourseHunter page")
    if previous and previous["lessons"] and not course["lessons"]:
        raise ValueError("Missing lesson list on a previously indexed video course")
    course["_lessons"] = lessons_count(course)
    course["text_only"] = bool(course["text_only"] or
                               (not course["duration_min"] and not course["lessons"] and
                                "текстов" in (course["description"] or "").lower()))
    unchanged = previous and all(previous.get(k) == course.get(k)
                                 for k in ("title", "title_original", "categories", "lessons", "date_updated"))
    if unchanged:
        for key in ("_tech", "_skills", "_level", "_level_basis", "_llm", "text_only"):
            course[key] = previous[key]
    else:
        skills = json.loads((DATA / "skills.json").read_text(encoding="utf-8"))
        for skill in skills["skills"]:
            if skill.get("title_re"):
                skill["_rx"] = re.compile(skill["title_re"], re.I)
        course["_level"], course["_level_basis"], _ = level_of(course, sections(course["description"]))
        course["_tech"] = tag_tech(course, load_tech())
        course["_skills"] = tag_skills(course, skills)
        course["_llm"] = None
    for key in ("description", "about", "duration_text", "lessons_count_text"):
        course.pop(key)
    return course


def refresh(slugs, snapshot=SNAPSHOT, *, docs_root=None):
    with tempfile.TemporaryDirectory(dir=snapshot.parent) as temp:
        candidate = Path(temp) / snapshot.name
        original = snapshot.stat().st_mtime_ns
        courses = {c["slug"]: c for c in read_courses(snapshot)}
        for slug in slugs:
            if not re.fullmatch("[a-zA-Z0-9_-]+", slug):
                raise ValueError(f"Bad slug: {slug}")
            page = fetch(f"{BASE}/course/{slug}")
            if not page:
                raise ValueError(f"No course page: {slug}")
            courses[slug] = prepare(parse(slug, page), courses.get(slug))
            print("Checked", slug, flush=True)
        with gzip.open(candidate, "wt", encoding="utf-8", compresslevel=6) as stream:
            for slug in sorted(courses):
                stream.write(json.dumps(courses[slug], ensure_ascii=False, separators=(",", ":")) + "\n")
        with sqlite3.connect(":memory:") as test_db:
            stats = build(test_db, snapshot=candidate, graph_stats=docs_root is not None)
        updates = rendered_docs(docs_root, stats) if docs_root is not None else {}
        if snapshot.stat().st_mtime_ns != original:
            raise RuntimeError("The catalog changed during refresh. Retry with the latest snapshot.")
        os.replace(candidate, snapshot)
        write_docs(updates)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--slug", action="append", help="update this course (repeatable)")
    parser.add_argument("--limit", type=int, default=30, help="maximum new courses per batch")
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--apply", action="store_true", help="save the validated snapshot and sync docs in a checkout")
    action.add_argument("--sync-docs", action="store_true", help="regenerate catalog statistics without fetching courses")
    args = parser.parse_args()
    docs_root = checkout_root()
    if args.sync_docs:
        if docs_root is None:
            parser.error("--sync-docs requires a full repository checkout")
        with sqlite3.connect(":memory:") as db:
            stats = build(db, graph_stats=True)
        write_docs(rendered_docs(docs_root, stats))
        return
    if args.limit < 1:
        parser.error("--limit must be positive")
    if args.slug:
        todo = list(dict.fromkeys(args.slug))
    else:
        known = {c["slug"] for c in read_courses()}
        slugs = sitemap_slugs()
        if not slugs:
            parser.error("Empty sitemap. Check the source format.")
        todo = [slug for slug in slugs if slug not in known][:args.limit]
    print(f"{len(todo)} candidates", *todo, sep="\n")
    if args.apply and todo:
        refresh(todo, docs_root=docs_root)


if __name__ == "__main__":
    main()
