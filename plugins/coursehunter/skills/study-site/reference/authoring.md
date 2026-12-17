# Specialist workflow

The coordinator assigns IDs and owns the final plan, bank files and index. Give each worker only the relevant goals, prerequisites, time limits, language, level, topic IDs and [schema](schema.md). Share sanitized examples and verified sources. Keep personal files and learner answers out of authoring prompts. Workers return proposals and evidence to the coordinator. They do not edit shared files, contact the learner or spawn further agents.

## Resource verifier

Inspect each selected course with the sibling coursehunter-plan CLI. For each outcome return the exact title, slug and URL, provider, language, lesson numbers and titles, duration subtotal, prerequisite, access uncertainty and the point at which the learner can skip it. Verify a specific lesson range with `show SLUG --watch RANGE --lessons 0`. Distinguish listing evidence from content actually inspected. Prefer a short exercise alone if a course adds nothing. Report gaps explicitly.

## Assignment author

Use the verified scope. Find a realistic task in the supplied project context, syllabus or appropriate primary reference. Create original, small inputs. Return one item object per exercise and a private verification note with expected output, verification method, failing example and retry. Keep the solution out of the learner prompt.

- For code give runnable setup, invocation, expected output and a boundary case. Run safe examples on scratch inputs where possible.
- For design require a diagram or decision, constraints, failure mode and observable trade-off. For language practice give a situation, response time and concrete grading criteria.
- Start with a short diagnostic. Identify which resource a pass skips and which step a miss triggers. Include a changed-input check that defeats a memorized answer.

## Question author

Work from the same outcome and evidence as the assignment author. These two roles can run in parallel once scope is agreed. For large plans assign disjoint topic banks. Return the bank JSON, proposed item-to-question links and a short evidence note per answer. Use original questions and realistic distractors based on likely errors.

Each required outcome needs a check. Include an applied MCQ and an open transfer task per unit. Increase depth with consequential cases, not reworded duplicates. Give every open question a model answer and independent, observable key points. Explain the most plausible wrong answer. For interview mode add timed explanations and follow-ups. For rigorous technical subjects include assumptions, an invariant or derivation and a counterexample. Use `freq` for priority only. Do not invent interview history or source claims.

## Independent reviewer

Use a fresh worker. First provide just the prompts, inputs, options and constraints, withholding answer keys and model answers. Ask for the solution, evidence, assumptions, alternative valid answers and ambiguous cases. Then compare against the proposed keys, rubrics, tasks and source notes. Reproduce executable examples on disposable data. Check boundary cases and alternatives, including what a plausible wrong solution would produce.

Return specific affected IDs and corrections. Resolve disagreements using evidence, change ambiguous prompts and recheck. If the key cannot be verified, replace the question or identify the uncovered outcome. Do not claim independent review when the same worker authored and checked an answer.

## Coordinator

Reconcile prerequisites, item IDs, time estimates, question ownership and review load before merging. Map each required outcome to a task, pass criterion, linked question and fresh transfer check. Keep the evidence and solutions out of the initial interface. Verify that optional resources never block required work. Run the complete validation and browser checks in [study-site](../SKILL.md#4-verify-and-launch).
