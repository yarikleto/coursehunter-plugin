"""Offline checks for the packaged plugin. Run with python3 -m unittest discover -s tests."""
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
SEARCH = SKILLS / "coursehunter-plan"
SITE = SKILLS / "study-site"
sys.path.insert(0, str(SEARCH))
import catalog
import catalog_docs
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

    def test_goal_without_resume(self):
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

    def test_graph(self):
        graph = json.loads(self.run_tool(SEARCH / "catalog.py"))
        nodes = {node["id"] for node in graph["nodes"]}
        self.assertEqual(len(nodes), len(graph["nodes"]))
        self.assertGreaterEqual(sum(n.startswith("course:") for n in nodes), 6867)
        for edge in graph["edges"]:
            self.assertIn(edge["from"], nodes)
            self.assertIn(edge["to"], nodes)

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

    def test_study_site(self):
        target = self.folder / "study site"
        shutil.copytree(SITE / "example", target)
        tool = SITE / "scripts/build.py"
        self.run_tool(tool, "init", target)
        self.assertIn("OK", self.run_tool(tool, "validate", target))
        self.assertIn("SQL joins", self.run_tool(SITE / "scripts/status.py", target))
        path = target / "data/plan.json"
        plan = json.loads(path.read_text())
        plan.update(mode="scheduled", start="2026-12-14", hoursPerWeek=0.5)
        path.write_text(json.dumps(plan))
        self.assertIn("budget", self.run_tool(tool, "validate", target, ok=False))
        plan["hoursPerWeek"] = 0.75
        path.write_text(json.dumps(plan))
        self.run_tool(tool, "validate", target)
        plan["weeks"][0]["items"][0]["questions"] = ["joins-999"]
        path.write_text(json.dumps(plan))
        self.assertIn("unknown question", self.run_tool(tool, "validate", target, ok=False))

    def test_study_publication(self):
        site = self.folder / "publication"
        shutil.copytree(SITE / "example", site)
        tool = SITE / "scripts/build.py"
        self.run_tool(tool, "validate", site, "--strict")
        path = site / "data/plan.json"
        index = site / "data/questions/index.json"
        plan = json.loads(path.read_text())
        plan.update(mode="scheduled", start="2026-12-14", end="2026-12-20",
                    hoursPerWeek=0.75, dailyNewQuestions=0)
        week = plan["weeks"][0]
        week["start"] = plan["start"]
        path.write_text(json.dumps(plan))
        self.run_tool(tool, "validate", site, "--strict")
        index.write_text("untouched")
        project = week["items"][-1]
        project.pop("tasks")
        project["questions"] = ["joins-002"]
        project["topics"] = []
        week.pop("goal")
        week["start"] = "2026-12-15"
        path.write_text(json.dumps(plan))
        output = self.run_tool(tool, "validate", site, "--strict", ok=False)
        for expected in ("missing goal", "expected start", "observable tasks", "undeclared item topic",
                         "missing required open", "no assignment links this question"):
            self.assertIn(expected, output)
        self.assertEqual(index.read_text(), "untouched")
        self.run_tool(tool, "validate", site)
        plan["dailyNewQuestions"] = -1
        plan["links"] = [{"title": "Missing", "url": "/files/missing.md"}]
        path.write_text(json.dumps(plan))
        output = self.run_tool(tool, "validate", site, "--strict", ok=False)
        self.assertIn("dailyNewQuestions", output)
        self.assertIn("missing or unsafe material", output)

    def test_study_quiz_rejects_invalid_keys(self):
        site = self.folder / "bad keys"
        shutil.copytree(SITE / "example", site)
        bank = site / "data/questions/joins.json"
        data = json.loads(bank.read_text())
        data["questions"][0]["answer"] = [1, 1]
        data["questions"][1]["answer"] = [False]
        bank.write_text(json.dumps(data))
        output = self.run_tool(SITE / "scripts/build.py", "validate", site, "--topic", "joins", ok=False)
        self.assertIn("duplicate answer index", output)
        self.assertIn("option indices", output)

    def test_feedback_is_for_latest_attempt(self):
        site = self.folder / "feedback"
        shutil.copytree(SITE / "example", site)
        state = site / "state"
        state.mkdir()
        tool = SITE / "scripts/feedback.py"
        answers = {"joins-003": [{"at": "first"}, {"at": "second"}]}
        (state / "answers.json").write_text(json.dumps(answers))
        review = state / "review.json"
        for stamp, merged in [("second", 1), ("first", 0), (None, 0)]:
            review.write_text(json.dumps({"joins-003": {"forAt": stamp, "score": 9}}))
            self.assertIn(f"merged {merged}", self.run_tool(tool, "add", site, review))
        self.assertEqual(json.loads(self.run_tool(tool, "pending", site)), [])
