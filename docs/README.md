# CourseHunter plugin guide

[Installation](#installation) · [Skills](#skills) · [SQL demo](#try-the-sql-demo) · [Catalog and graph](#catalog-and-graph) · [Maintenance](MAINTENANCE.md) · [License](#license)

## Installation

You need Python 3.10+ with SQLite FTS5 and a version of Claude Code or Codex that supports plugins. Run the commands from any directory. To install from a local clone, replace `yarikleto/coursehunter-plugin` in the marketplace command with the absolute path to the repository.

### Claude Code

```sh
claude plugin marketplace add yarikleto/coursehunter-plugin
claude plugin install coursehunter@coursehunter-tools
```

For a single session, run `claude --plugin-dir "/path/to/coursehunter-plugin/plugins/coursehunter"` from your working directory. After installation, start a new session to use `/coursehunter:coursehunter-plan` and `/coursehunter:study-site`. [Claude Code documentation](https://code.claude.com/docs/en/plugin-marketplaces)

### Codex

```sh
codex plugin marketplace add yarikleto/coursehunter-plugin
codex plugin add coursehunter@coursehunter-tools
```

Start a new Codex session in your study folder. Ask the agent to use CourseHunter or open the skill picker with `$`. [Marketplace manifest](../.agents/plugins/marketplace.json) · [Codex documentation](https://developers.openai.com/codex/plugins/build/)

## Skills

> "I want to learn Kafka because orders are taking too long to process. Help me figure out whether Kafka would help."

The agent might ask how long orders wait in the queue and how long processing takes. If you have no timings, it can suggest a quick measurement. If an upstream API accounts for most of the delay, investigate that call first. If multiple consumers need to replay events independently, the agent can check your prerequisites, pick relevant lessons, and set a practical task to assess what you learned.

For a specific request like "Find two beginner Go courses in English," the agent can search immediately.

**coursehunter-plan** clarifies your goal, checks for gaps, and recommends a next step. When a course would help, the agent selects lessons based on coverage, level, language, and available time. Each step includes a way to check your understanding and decide when to move on. [Skill instructions](../plugins/coursehunter/skills/coursehunter-plan/SKILL.md) · [Example conversations](../plugins/coursehunter/skills/coursehunter-plan/examples.md)

- "I keep running out of time in 45-minute system design interviews. Help me figure out what to practice."
- "I can write SELECT queries but get confused by JOINs. My test is tomorrow and I have 90 minutes. Pick the relevant lessons and quiz me."
- "I want to build my first TypeScript project. I have four hours per week. Make a one-month plan with practice and clear criteria for skipping familiar topics."

**study-site** turns a learning goal or plan into a local app with assignments, acceptance criteria, checklists, notes, quizzes, spaced review, progress history, and feedback. It supports scheduled and self-paced study. The interface is in English. Learning materials and assignments default to English and can use the learner's requested language. [Skill instructions](../plugins/coursehunter/skills/study-site/SKILL.md)

- "Build a study app from this plan. Give each module an entry task and a follow-up exercise with fresh inputs."
- "Review my progress and revise the exercises where I keep making the same mistake."

## Try the SQL demo

Clone the repository if you installed through a marketplace. From the repository root, run this short SQL lesson with a diagnostic, four optional video segments, and an exercise on new data.

```sh
cp -R plugins/coursehunter/skills/study-site/example study-demo
python3 plugins/coursehunter/skills/study-site/scripts/server.py --site study-demo --port 8765
```

Open the app at the link below. Press Ctrl+C to stop it and use the same `--site` path to resume. The agent saves personal sites under `study-plans/site/<topic>` in your workspace. Each site keeps its plan and questions in `data/`, progress and answers in `state/`, and any materials served by the app in `materials/`. Copy the entire site directory to move it. [Open the local demo](http://127.0.0.1:8765/)

![SQL study plan with a completed prediction exercise, optional lessons, and a reporting task](assets/study-plan.png)

The app supports self-assessment and feedback from the agent on request. The optional `--grader` flag requires a separate `hbridge` installation. Automated grading sends the question, rubric, and answer to your selected Claude or Codex provider and may count against your usage limit.

## Catalog and graph

<!-- catalog-stats:start -->
The catalog contains 6,867 courses, 390,928 lesson records, 42 skills, and 173 technologies. The graph has 8,116 nodes and 93,918 edges. The most recent listing fetch was November 21, 2026.
<!-- catalog-stats:end -->

Editorial and automated tags distinguish primary and secondary coverage. Prerequisite links suggest a study order, and the agent checks recommendations against specific lessons. [CourseHunter](https://coursehunter.net/)

The download includes course metadata, lesson titles and durations, annotations, and graph relationships. Source catalog entries retain their original languages. Course videos, downloads, user comments, and roadmap.sh text are excluded. Watching a course may require a separate account and access. This is an independent project.

The first query builds a SQLite index of about 108 MiB in `.coursehunter/` under the working directory. Set `COURSEHUNTER_CACHE` to a separate directory to share the cache across projects. The index rebuilds automatically when the bundled data changes.

```sh
python3 plugins/coursehunter/skills/coursehunter-plan/ch.py stats
python3 plugins/coursehunter/skills/coursehunter-plan/ch.py path sd-interview --skip databases,networking --outline
python3 plugins/coursehunter/skills/coursehunter-plan/ch.py tech kafka --lang en --limit 3
python3 plugins/coursehunter/skills/coursehunter-plan/ch.py show sql-polnoe-rukovodstvo-mysql-postgresql-i-dr --watch 90-91,94-95 --lessons 0
```

[Catalog updates, graph export, and tests](MAINTENANCE.md)

## License

The code, agent instructions, and examples are licensed under MIT. Third-party course metadata and externally linked materials are excluded. [License](../LICENSE)
