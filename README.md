<p align="center">
  <img src="docs/assets/coursehunter.svg" width="100%" alt="CourseHunter course graph for agents">
</p>
<p align="center">
  <a href="docs/README.md#catalog-and-graph"><img src="docs/assets/graph.svg" alt="Graph updated Nov 21, 2026 · 6,867 courses · 390,928 lessons"></a>
</p>

# CourseHunter graph

Search course and lesson metadata offline from Claude Code, Codex, or any program that reads JSON. Look up prerequisites, find courses that cover a technology, and retrieve the exact lesson positions, titles and durations behind a match.

[Install the plugin](docs/README.md#installation) · [Query reference](docs/README.md#queries) · [Maintain the snapshot](docs/MAINTENANCE.md)

## Install

**Upgrading from 1.x?** The 2.0 plugin ships only the graph. [Keep a copy of the 1.x trainer and update your CLI paths](docs/README.md#upgrading-from-1x) before upgrading.

### Claude Code

```sh
claude plugin marketplace add yarikleto/coursehunter-plugin
claude plugin install coursehunter@coursehunter-tools
```

### Codex

```sh
codex plugin marketplace add yarikleto/coursehunter-plugin
codex plugin add coursehunter@coursehunter-tools
```

Start a new session after installing. See [installation](docs/README.md#installation) to use a local checkout.

## Try it

From a checkout, use Python 3.10+ with SQLite FTS5. The first query creates a local index.

```sh
graph=plugins/coursehunter/skills/coursehunter-graph
python3 "$graph/ch.py" search "event sourcing" --limit 3 --json
python3 "$graph/ch.py" path sd-interview --outline --json
python3 "$graph/ch.py" show linux-polnyy-kurs --watch 4,9,13 --json
```

An agent can also call the [coursehunter-graph skill](plugins/coursehunter/skills/coursehunter-graph/SKILL.md).

> Find three English courses that teach Kafka as a primary subject and have an indexed lesson with “consumer group” in its title. For each course, return its URL and the first matching lesson's number, title and duration.

The plugin provides metadata and graph tools. The calling project owns its curriculum, UI and user data. Course videos remain with their providers and may require an account.
