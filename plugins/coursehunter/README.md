# CourseHunter graph

Use the `coursehunter-graph` skill to search the bundled catalog offline. It returns course URLs, lesson numbers, titles, durations, skill prerequisites and technology coverage. Your agent can read the results as JSON and use them in its own application.

Install from a terminal with Claude Code.

```sh
claude plugin marketplace add yarikleto/coursehunter-plugin
claude plugin install coursehunter@coursehunter-tools
```

Or install with Codex.

```sh
codex plugin marketplace add yarikleto/coursehunter-plugin
codex plugin add coursehunter@coursehunter-tools
```

Start a new session to use the installed skill. To use the current checkout, launch Claude Code with `claude --plugin-dir /path/to/coursehunter-plugin/plugins/coursehunter`.

You need Python 3.10 or later with SQLite FTS5. Run these commands from this directory to try the CLI directly.

```sh
python3 skills/coursehunter-graph/ch.py stats --json
python3 skills/coursehunter-graph/ch.py search "event sourcing" --limit 3 --json
python3 skills/coursehunter-graph/ch.py show linux-polnyy-kurs --watch 4,9,13 --json
```

The first query builds a local search index. Set `COURSEHUNTER_CACHE` to choose a writable cache directory. Course videos stay on the provider's site. See the [skill reference](skills/coursehunter-graph/SKILL.md) for more queries.
