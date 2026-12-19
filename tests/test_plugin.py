"""Offline checks for the packaged plugin. Run with python3 -m unittest discover -s tests."""
import argparse
import gzip
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SKILLS = ROOT / "plugins/coursehunter/skills"
SEARCH = SKILLS / "coursehunter-graph"
sys.path.insert(0, str(SEARCH))
import catalog
import catalog_docs
import ch
import refresh


class PluginTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.folder = Path(temp.name) / "empty workspace"
        cls.folder.mkdir()

    def run_tool(self, script, *args, ok=True):
        result = subprocess.run(
            [sys.executable, script, *args], cwd=self.folder,
            env=dict(os.environ, COURSEHUNTER_CACHE=str(self.folder / "cache")),
            capture_output=True, text=True, encoding="utf-8",
        )
        self.assertEqual(result.returncode == 0, ok, result.stderr or result.stdout)
        return result.stdout

    def test_search_and_dependencies(self):
        cli = SEARCH / "ch.py"
        path = json.loads(self.run_tool(cli, "path", "sd-interview", "--skip", "system-design",
                                       "--outline", "--json"))
        self.assertEqual(path, ["sd-interview"])
        courses = json.loads(self.run_tool(cli, "tech", "kafka", "--lang", "en", "--limit", "3", "--json"))
        self.assertIn("kafka", courses[0]["title_original"].lower())
        self.assertTrue(all(c["lang"] == "en" for c in courses))
        self.assertIn("sql-polnoe-rukovodstvo", self.run_tool(cli, "search", "left join", "--tech", "sql"))
        slug = "sql-polnoe-rukovodstvo-mysql-postgresql-i-dr"
        card = self.run_tool(cli, "show", slug, "--watch", "90-91,94-95", "--match", "LEFT JOIN")
        self.assertIn("4 lessons, 0h 18m 27s", card)
        self.run_tool(cli, "show", slug, "--watch", "999999", ok=False)

    def test_lesson_search_with_primary_technology(self):
        cli = SEARCH / "ch.py"
        hits = json.loads(self.run_tool(cli, "search", "consumer group", "--tech", "kafka",
                                       "--primary", "--lang", "en", "--limit", "3", "--json"))
        self.assertEqual(len(hits), 3)
        for hit in hits:
            self.assertIn("kafka", hit["tech"].split(","))
            self.assertEqual(hit["lang"], "en")
            card = json.loads(self.run_tool(cli, "show", hit["slug"], "--match",
                                           "consumer group", "--lessons", "1", "--json"))
            self.assertEqual(len(card["lessons"]), 1)
            lesson = card["lessons"][0]
            self.assertIn("consumer group", lesson["title"].casefold())
            self.assertGreater(lesson["n"], 0)
            self.assertGreater(lesson["seconds"], 0)

    def test_graph(self):
        graph = json.loads(self.run_tool(SEARCH / "catalog.py"))
        nodes = {node["id"] for node in graph["nodes"]}
        self.assertEqual(len(nodes), len(graph["nodes"]))
        self.assertGreaterEqual(sum(n.startswith("course:") for n in nodes), 6867)
        for edge in graph["edges"]:
            self.assertIn(edge["from"], nodes)
            self.assertIn(edge["to"], nodes)

    def test_refresh_tags_in_context(self):
        # Titles and descriptions can contain short names inside unrelated words.
        cases = [
            ("_tech", "rails", "Ruby on Rails", "LLM Gateways and Guardrails"),
            ("_tech", "pwa", "Offline apps with Service Workers", "Testing with Mock Service Worker"),
            ("_skills", "networking", "The OSI model", "Composing a design proposal"),
            ("_skills", "db-internals", "PostgreSQL изнутри", "Протокол изнутри"),
            ("_skills", "ai-system-design", "Agentic System Design Interview", "System Design, Visually Explained"),
            ("_skills", "ai-system-design", "Проектирование ML-систем", "System Design в иллюстрации"),
        ]
        for field, tag, positive, negative in cases:
            for title, expected in ((positive, "primary"), (negative, None)):
                with self.subTest(tag=tag, title=title):
                    metadata = {"@type": "Course", "name": title, "inLanguage": "en"}
                    page = f'<script type="application/ld+json">{json.dumps(metadata)}</script>'
                    course = refresh.prepare(refresh.parse("sample", page))
                    self.assertEqual(course[field].get(tag), expected)

    def test_published_catalog_stats(self):
        with sqlite3.connect(":memory:") as db:
            stats = catalog.build(db, graph_stats=True)
        stale = catalog_docs.rendered_docs(ROOT, stats)
        self.assertFalse(stale, f"Run refresh.py --sync-docs. Stale files: {list(stale)}")

    def test_refresh_and_rollback(self):
        snapshot = self.folder / "small.jsonl.gz"
        course = next(catalog.read_courses())
        with gzip.open(snapshot, "wt") as stream:
            stream.write(json.dumps(course) + "\n")
        docs_root = self.folder / "checkout"
        (docs_root / "docs/assets").mkdir(parents=True)
        public_files = ("README.md", "docs/README.md", "docs/assets/graph.svg")
        for path in public_files:
            shutil.copyfile(ROOT / path, docs_root / path)
        page = '<script type="application/ld+json">{"@type":"Course","name":"Kafka","inLanguage":"en"}</script>'
        with patch.object(refresh, "fetch", return_value=page):
            refresh.refresh(["sample"], snapshot, docs_root=docs_root)
        new = {c["slug"]: c for c in catalog.read_courses(snapshot)}
        self.assertEqual(new[course["slug"]], course)
        self.assertEqual(new["sample"]["_tech"]["kafka"], "primary")
        docs_before = {path: (docs_root / path).read_bytes() for path in public_files}
        self.assertIn(b"2 courses", docs_before["README.md"])
        self.assertIn(b"2 courses", docs_before["docs/README.md"])
        self.assertIn(b"2 courses", docs_before["docs/assets/graph.svg"])
        before = snapshot.read_bytes()
        with patch.object(refresh, "fetch", side_effect=[page, "<html>error</html>"]):
            with self.assertRaises(ValueError):
                refresh.refresh(["other", "invalid"], snapshot, docs_root=docs_root)
        self.assertEqual(snapshot.read_bytes(), before)
        self.assertEqual({path: (docs_root / path).read_bytes() for path in public_files}, docs_before)

    def test_machine_readable_graph(self):
        cli = SEARCH / "ch.py"
        for kind in ["skills", "techs", "categories", "stats"]:
            self.assertTrue(json.loads(self.run_tool(cli, kind, "--json")))
        data = json.loads(self.run_tool(cli, "show", "linux-polnyy-kurs", "--watch",
                                        "13,4,9,4", "--lessons", "0", "--json"))
        self.assertEqual([r["n"] for r in data["lessons"]], [13, 4, 9])
        self.assertEqual(data["knownSeconds"], 779)
        self.assertEqual(data["unknownDurations"], 0)
        self.assertEqual(data["course"]["url"], "https://coursehunter.net/course/linux-polnyy-kurs")
        filtered = json.loads(self.run_tool(cli, "show", "linux-polnyy-kurs", "--match", "bash",
                                             "--lessons", "1", "--json"))
        self.assertEqual(len(filtered["lessons"]), 1)
        self.assertGreaterEqual(filtered["matched"], 2)
        self.assertEqual(filtered["lessons"][0]["n"], 9)
        for bad in ["", "4,", "0", "2-1", "1-99999999", "9999", "2,a"]:
            self.run_tool(cli, "show", "linux-polnyy-kurs", "--watch", bad, "--json", ok=False)

    def test_package_exposes_only_graph(self):
        self.assertEqual([p.parent.name for p in SKILLS.glob("*/SKILL.md")], ["coursehunter-graph"])
        manifests = [json.loads((SKILLS.parent / folder / "plugin.json").read_text())
                     for folder in (".claude-plugin", ".codex-plugin")]
        self.assertEqual(manifests[0]["version"], manifests[1]["version"])
        for manifest in manifests:
            self.assertEqual(manifest["name"], "coursehunter")

    def test_result_limits(self):
        cli = SEARCH / "ch.py"
        for args in [("search", "event sourcing", "--limit"), ("tech", "kafka", "--limit"),
                     ("path", "sd-interview", "--per-skill"), ("show", "linux-polnyy-kurs", "--lessons")]:
            with self.subTest(args=args):
                self.run_tool(cli, *args, "-1", "--json", ok=False)
        self.assertEqual(json.loads(self.run_tool(cli, "search", "--limit", "0", "--json")), [])
        info = json.loads(self.run_tool(cli, "show", "linux-polnyy-kurs", "--lessons", "0", "--json"))
        self.assertEqual(info["lessons"], [])
        self.assertGreater(info["available"], 0)

    def test_video_filter(self):
        parser = argparse.ArgumentParser()
        ch.add_filters(parser)
        where, params = ch.where(parser.parse_args(["--video-only"]))
        with sqlite3.connect(":memory:") as db:
            db.execute("CREATE TABLE courses(slug, text_only, duration_min, lessons_kind)")
            db.executemany("INSERT INTO courses VALUES(?,?,?,?)", [
                ("missing", 0, 0, ""), ("text", 1, 0, ""), ("recording", 0, 0, "video"),
                ("duration", 0, 5, ""), ("mixed", 0, 0, "slides,video"),
            ])
            slugs = {slug for slug, in db.execute("SELECT slug FROM courses c" + where, params)}
        self.assertEqual(slugs, {"recording", "duration", "mixed"})
