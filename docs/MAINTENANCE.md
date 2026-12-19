# Maintain the catalog

Open your fork's clone in Claude Code or Codex and use this prompt.

> Refresh the CourseHunter graph in this fork. Follow docs/MAINTENANCE.md, add up to 30 new courses, and report the changes and test results.

Run these commands from the repository root. Catalog refresh needs Python 3.10+ with SQLite FTS5 and network access to CourseHunter. The search index and graph export are derived from the checked-in catalog snapshot.

## Refresh workflow

1. Check `git status --short` and keep any existing edits. Record the current counts and preview up to 30 new courses.

   ```sh
   catalog_dir=plugins/coursehunter/skills/coursehunter-graph
   git status --short
   python3 "$catalog_dir/ch.py" stats
   python3 "$catalog_dir/refresh.py" --limit 30
   ```

   A preview queries the public sitemap and leaves the snapshot unchanged. If it reports zero candidates, stop unless the task includes rechecking specific courses.

2. Apply the previewed courses or the specific courses requested. Replace the example arguments below with slugs from the preview or from existing CourseHunter URLs. Repeat `--slug` once per course. Run one batch at a time.

   ```sh
   python3 "$catalog_dir/refresh.py" --slug COURSE_SLUG --slug ANOTHER_COURSE_SLUG --apply
   ```

   The command prints the checked slugs, pauses at least one second between requests, and validates a candidate snapshot before replacing the current one. In a full checkout it also updates the README badge, its alt text, and the catalog summary in the guide. The date is the most recent fetch of any listing. Removed sitemap entries stay in the snapshot. A fetch, parse, or validation failure leaves the existing snapshot in place.

3. Inspect the courses printed by the refresh, verify their tags against the listing and lesson titles, and run the tests. Replace `COURSE_SLUG` with one of the checked slugs and repeat the inspection for the other changed courses.

   ```sh
   python3 "$catalog_dir/ch.py" show COURSE_SLUG --lessons 12
   python3 "$catalog_dir/ch.py" stats
   python3 -m unittest discover -s tests -v
   git diff --check
   git status --short
   ```

4. Summarize how many courses were added or rechecked, the before-and-after counts, the latest fetch date, and the verification results. Include any listings that failed or have uncertain tags. If the task also includes a release, follow the release steps below.

After editing graph data directly, or if a refresh was interrupted while writing docs, run `python3 "$catalog_dir/refresh.py" --sync-docs`. It regenerates the published statistics from the current local snapshot without a network request. The test suite checks that the published statistics match the graph.

## Review tags and prerequisites

The snapshot at `data/courses.jsonl.gz` has one JSON record per course. Changes to a title, lesson list, categories, or update date invalidate the previous annotation. The refresh tool estimates levels and assigns tags using rules in `data/skills.json` and `data/technologies.json`. The refresh command runs without an external language model. Recently updated records may lack `summary`, `format`, `prerequisites`, or `interview_value` until they are annotated again.

- Compare new tags with the title, syllabus, and language. Primary tags indicate substantial coverage of a topic. Secondary tags indicate partial coverage. Check short names in context because a category can cover more than a specific course teaches.
- Map new categories to topics in `data/taxonomy.json`. When adding a skill, put existing prerequisite IDs in `requires` and verify the order with `ch.py path ID --outline`. Updated tagging rules apply to new and changed listings. Existing tags remain in the snapshot.
- The graph export has `nodes` and `edges`. ID prefixes distinguish skills, skill groups, technologies, topics, categories, sources, and courses. Use `prerequisite_of` for prerequisite traversal. The `related` edge identifies similar material.

## Prepare a plugin release

Bump the version in both plugin manifests. Run `claude plugin validate .` and `claude plugin validate plugins/coursehunter`. Try the example prompts in Claude Code and Codex if both are available. Package tracked files only. Leave the local index, graph export, and personal study data in the workspace. Use your fork as the marketplace source when testing the release.
