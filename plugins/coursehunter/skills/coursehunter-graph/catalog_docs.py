"""Keep the project's published catalog statistics in sync with the graph."""
from datetime import date
from pathlib import Path
import re
from tempfile import TemporaryDirectory


def rendered_docs(root, stats):
    fetched = date.fromisoformat(stats["latest_fetch"])
    short_date = f"{fetched:%b} {fetched.day}, {fetched.year}"
    long_date = f"{fetched:%B} {fetched.day}, {fetched.year}"
    counts = {key: f"{value:,}" for key, value in stats.items() if key != "latest_fetch"}
    badge = f"Graph updated {short_date} · {counts['courses']} courses · {counts['lessons']} lessons"
    summary = (
        f"The catalog contains {counts['courses']} courses, {counts['lessons']} lesson records, "
        f"{counts['skills']} skills, and {counts['technologies']} technologies. "
        f"The graph has {counts['nodes']} nodes and {counts['edges']} edges. "
        f"The most recent listing fetch was {long_date}."
    )
    replacements = {
        "README.md": [(r'(src="docs/assets/graph\.svg" alt=")[^"]*(")', badge)],
        "docs/README.md": [
            (r"(<!-- catalog-stats:start -->\n)[\s\S]*?(\n<!-- catalog-stats:end -->)", summary),
        ],
        "docs/assets/graph.svg": [
            (r'(<title id="title">)[^<]*(</title>)', badge),
            (r'(<text id="graph-date"[^>]*>)[^<]*(</text>)', short_date),
            (r'(<tspan id="course-count"[^>]*>)[^<]*(</tspan>)', counts["courses"]),
            (r'(<tspan id="lesson-count"[^>]*>)[^<]*(</tspan>)', counts["lessons"]),
        ],
    }
    updates = {}
    for relative, fields in replacements.items():
        path = root / relative
        original = updated = path.read_text(encoding="utf-8")
        for pattern, value in fields:
            updated, matches = re.subn(pattern, lambda m: m[1] + value + m[2], updated)
            if matches != 1:
                raise ValueError(f"Expected one catalog stats field in {relative}: {pattern}")
        if updated != original:
            updates[path] = updated
    return updates


def write_docs(updates):
    for path, contents in updates.items():
        with TemporaryDirectory(dir=path.parent) as temp:
            staged = Path(temp) / path.name
            staged.write_text(contents, encoding="utf-8")
            staged.replace(path)
        print("Updated", path)


def checkout_root():
    # Marketplace downloads contain only the plugin. Update docs in a full checkout.
    root = Path(__file__).resolve().parent.parent.parent.parent.parent
    if (root / ".agents/plugins/marketplace.json").is_file():
        return root
