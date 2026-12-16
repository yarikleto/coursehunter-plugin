# Maintain the catalog

Work in a separate clone and run one refresh process at a time. Learners receive catalog updates when they update the plugin from the marketplace. Search and site generation use the bundled snapshot. Check for new listings monthly and recheck popular courses before a release.

## Preview and apply updates

```sh
cd plugins/coursehunter/skills/coursehunter-plan
python3 refresh.py --limit 30
python3 refresh.py --limit 30 --apply
python3 refresh.py --slug raspredelennye-sistemy --apply
python3 ch.py stats
python3 ch.py show raspredelennye-sistemy --lessons 30
python3 catalog.py > graph.json
```

The first refresh command compares the sitemap with the index and lists candidates. With `--apply`, it fetches public listings with at least one second between requests. Repeat `--slug` to refresh multiple existing entries. Listings removed from the sitemap stay in the snapshot. A fetch, parse, or index validation failure leaves the previous snapshot intact. Fix the issue and rerun the command. Each listing has its own `fetched` date. The maximum date is the most recent fetch of any listing.

The file `data/courses.jsonl.gz` contains one JSON record per course. Changes to a title, lesson list, categories, or update date invalidate the previous annotation. The refresh tool estimates levels and assigns tags using rules in `data/skills.json` and `data/technologies.json`. It runs without an external language model. Recently updated records may lack `summary`, `format`, `prerequisites`, or `interview_value` until they are annotated again. Use full-text search alongside filters on those fields.

## Quality checks

- Compare new tags with the title, syllabus, and language. Primary tags indicate substantial coverage of a topic. Secondary tags indicate partial coverage. Check short names in context because a category can cover more than a specific course teaches.
- Map new categories to topics in `data/taxonomy.json`. When adding a skill, put existing prerequisite IDs in `requires` and verify the order with `ch.py path ID --outline`. Changes to tagging rules apply to new and updated listings. Existing tags remain in the snapshot.
- The `catalog.py` export has `nodes` and `edges`. ID prefixes distinguish skills, skill groups, technologies, topics, categories, sources, and courses. Use `prerequisite_of` for study order. The `related` edge identifies similar material.
- From the repository root, run `python3 -m unittest discover -s tests -v`, `claude plugin validate .`, and `claude plugin validate plugins/coursehunter`. Try the example prompts in both agents. Use the latest fetch date and counts from `ch.py stats` to update [the graph badges](assets/graph.svg) and their alt text in the [project README](../README.md). Check the [guide statistics](README.md#catalog-and-graph) against the graph export. Update the version in both plugin manifests. Package the tracked files, leaving the local cache, graph exports, and personal study data in the workspace.
