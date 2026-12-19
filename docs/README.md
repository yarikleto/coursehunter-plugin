# CourseHunter plugin guide

[Installation](#installation) · [Queries](#queries) · [Catalog and graph](#catalog-and-graph) · [Maintenance](MAINTENANCE.md) · [License](#license)

## Installation

You need Python 3.10+ with SQLite FTS5 and a version of Claude Code or Codex that supports plugins. Run the commands from any directory. To install from a local clone, replace `yarikleto/coursehunter-plugin` in the marketplace command with the absolute path to the repository.

### Claude Code

```sh
claude plugin marketplace add yarikleto/coursehunter-plugin
claude plugin install coursehunter@coursehunter-tools
```

For a single session, run `claude --plugin-dir "/path/to/coursehunter-plugin/plugins/coursehunter"` from your working directory. After installation, start a new session to use `/coursehunter:coursehunter-graph`. [Claude Code documentation](https://code.claude.com/docs/en/plugin-marketplaces)

### Codex

```sh
codex plugin marketplace add yarikleto/coursehunter-plugin
codex plugin add coursehunter@coursehunter-tools
```

Start a new Codex session in your working directory. Ask the agent to use CourseHunter or open the skill picker with `$`. [Marketplace manifest](../.agents/plugins/marketplace.json) · [Codex documentation](https://developers.openai.com/codex/plugins/build/)

## Queries

Use [coursehunter-graph](../plugins/coursehunter/skills/coursehunter-graph/SKILL.md) to return catalog evidence. The CLI also works directly from a checkout. Every query supports `--json`.

```sh
graph=plugins/coursehunter/skills/coursehunter-graph
python3 "$graph/ch.py" stats --json
python3 "$graph/ch.py" skills --json
python3 "$graph/ch.py" techs --group data --json
python3 "$graph/ch.py" categories --topic backend --json
python3 "$graph/ch.py" tech kafka --lang en --limit 3 --json
python3 "$graph/ch.py" path sd-interview --skip databases,networking --outline --json
python3 "$graph/ch.py" show linux-polnyy-kurs --watch 4,9,13 --json
python3 "$graph/ch.py" related linux-polnyy-kurs --json
```

To find an actual lesson on Kafka consumer groups, combine a text search with a primary technology filter. Then check the matching titles on each course. For example, the second command inspects one result.

```sh
python3 "$graph/ch.py" search "consumer group" --tech kafka --primary --lang en --limit 3 --json
python3 "$graph/ch.py" show polnoe-prakticheskoe-rukovodstvo-po-apache-kafka --match "consumer group" --lessons 1 --json
```

`show --json` returns the `course` metadata, a `lessons` array and `related` slugs. The course's advertised lesson count can exceed `available`, the number of indexed rows. Each lesson has a one-based position `n`, `title`, `seconds` and `kind`. `--match` filters the preview and `--lessons` limits it to 60 rows by default. `matched` counts matches before that limit. An explicit `--watch` selection takes precedence over preview filters, preserving the requested order and removing duplicates. Missing positions fail. `knownSeconds` and `unknownDurations` cover the returned rows.

`path --outline` traverses prerequisite edges. Omit `--outline` to include primary course matches per skill. Use `search` to query lesson text, course titles and summaries. The `--video-only` filter excludes text courses and requires either a video lesson or a published duration. Check `show --json` for indexed lesson positions before selecting a range. Use `--help` on each command to see available filters.

### Export

```sh
python3 "$graph/catalog.py" > graph.json
```

Process the exported `nodes` and `edges` locally. Each edge has `from`, `to` and `rel`. The prefix in a node ID distinguishes a skill, group, topic, technology, category, course or source. Use `show` for individual lessons.

### Upgrading from 1.x

The 2.x package exposes one skill, `coursehunter-graph`. Change CLI paths from `skills/coursehunter-plan/ch.py` to `skills/coursehunter-graph/ch.py`. Keep plans, question banks and progress in your project.

If you use the 1.x planner or study site, save a local copy of both skill directories outside the plugin cache before updating. You can also recover the [1.x planner and trainer from the last 1.x commit](https://github.com/yarikleto/coursehunter-plugin/tree/3722fd97b9ff2931798986a232d8096fa02289af/plugins/coursehunter/skills). That snapshot contains the tools. Your own study data stays in your workspace.

For an existing GitHub marketplace installation, run the commands for your client and start a new session.

**Codex**

```sh
codex plugin marketplace upgrade coursehunter-tools
codex plugin add coursehunter@coursehunter-tools
```

**Claude Code**

```sh
claude plugin marketplace update coursehunter-tools
claude plugin update coursehunter@coursehunter-tools
```

## Catalog and graph

<!-- catalog-stats:start -->
The catalog contains 6,897 courses, 391,603 lesson records, 42 skills, and 173 technologies. The graph has 8,154 nodes and 94,435 edges. The most recent listing fetch was December 19, 2026.
<!-- catalog-stats:end -->

Editorial and automated tags distinguish primary and secondary coverage. Prerequisite links are inferred dependencies. Inspect the lesson titles before relying on a match. [CourseHunter](https://coursehunter.net/)

The download includes course metadata, lesson titles and durations, annotations, and graph relationships. Source catalog entries retain their original languages. Course videos, downloads, user comments, and roadmap.sh text are excluded. Watching a course may require a separate account and access. This is an independent project.

The first query builds a SQLite index of about 108 MiB in `.coursehunter/` under the working directory. Set `COURSEHUNTER_CACHE` to a separate directory to share the cache across projects. The index rebuilds automatically when the bundled data changes.

[Catalog updates, graph export, and tests](MAINTENANCE.md)

## License

The code, agent instructions, and examples are licensed under MIT. Third-party course metadata and externally linked materials are excluded. [License](../LICENSE)
