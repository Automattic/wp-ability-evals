---
name: add-evals
description: Adds evals to a wp-ability-evals project, from what an ability is meant to do and a site owner's story to proven scenarios and a run whose result was read. Use when asked to write or change a story or a scenario, to cover an ability with evals, to write the evals of an ability that is being built or changed, to run a story's scenarios, or to say why a scenario failed.
---

# Add evals

An eval starts from two things. The **ability**: what it is meant to do, where, and what it refuses. And a **story**: what a site owner wants, in a person's words. The **scenarios** are data made from both. They are proved without an agent, then run with agents. This skill is the order of that work and the judgment in it.

A scenario has to be correct, not passing. The ability may be what is wrong, and a scenario that was bent until it passed can no longer show that.

The commands are in the project's `AGENTS.md`. The formats and what their output means are in `.agents/guide/`, one file per topic. Each step names the file to read.

**This project's own rules** for this work are in `.agents/rules/add-evals.md`. Read that file first, when the project has it. Its rules add to the steps here, and where the two differ, the project's rule wins. A new rule of the project is written there too: this file is the package's, and `update` replaces it.

Four things are the person's to decide, so stop and ask at each: what the ability is meant to do, the story, the scenarios, and anything that spends their plan, unless the project's rules already allow that spending.

## Where the work starts

- **An ability that is not built yet.** Step 1 is about what it is meant to do: write the brief from what the person and its issue or design say, and from the abilities next to it. The scenarios are written and proved before the ability is built. Once it is built, do step 1 again on what was built, bring each difference from the agreed brief to the person, then run.
- **An ability that is being changed.** Step 1 is about the ability as it is and what the change alters. Run its scenarios before the change, so that what failed already is known, and again after it. New behavior gets new scenarios.
- **An ability that exists, or a scenario that failed.** Step 1 comes first here too, also when the work is one failing scenario: without it, what an agent did in a trial is all there is to go by. Then follow "Before changing a scenario that ran" in step 6.

## 1. The ability

Before the story is turned into scenarios, read the ability each scenario will evaluate:

- **Its definition as the site's MCP server presents it:** `npx wp-ability-evals site definitions local <ability>` prints its description, annotations and schemas. That is all an agent under test is given, and it can differ from the source and from site to site.
- **Its source,** where the project can reach it: what it does, where it applies, what it refuses and with which message. The project's rules say where it is.
- **The abilities an agent could take for it:** `site definitions local`, without an ability, lists every tool with its description.
- **The product's own record of any fact a scenario will state,** such as a limit, a price or a list of names.

Then tell the person what the ability is, as a brief with these parts. Give each line where it comes from: a file and a name in it, "the definition", or "not built" or "could not be read". A line without one is a guess, and is marked as one.

1. What it is for, under the name the server gives it.
2. What of its input a request can fix.
3. What it changes or answers, and whether its annotations say the same.
4. Where it applies and where it does not, such as a kind of site, a plan or a role.
5. What it refuses, and the message an agent gets then.
6. The abilities an agent could take for it, and what tells them apart.
7. Where two of those sources disagree, or disagree with the story or with a scenario that exists: each as the two texts, quoted.

Done when the person has agreed to the brief and decided each disagreement. Do not settle one yourself, also where one side looks plainly right: a wrong description, a wrong message and a wrong scenario all look like that. The brief goes in the report of step 5, and in what describes the change when it is shared. It is not kept as a file, where it would go out of date.

## 2. The story

The story is the `story` text of a file in `packs/<pack>/scenarios/` (`.agents/guide/story-files.md`). Keep the person's words, and add none of your own without asking. Scenarios can be made from a story that has three parts:

- **On the site:** what the owner has before asking.
- **Should happen:** each thing the owner asks for and gets.
- **Must not happen:** what would make the owner regret having asked.

Ask for a missing part before any scenario is written, one question at a time. What people most often leave out: what happens when two items fit the request, what happens when none fits, and what must be left alone. The scenarios of step 3 are made from those answers, so the report at the end is too late for the question.

Done when the three parts are in the file, `npx wp-ability-evals validate` passes, and the person has agreed to the story as it stands in the file. Sorting their sentences under the three parts is a change they must see. Only a story that was complete and is saved word for word needs no second yes.

## 3. What can be graded

Before writing a scenario, read:

- the pack's `pack.yaml`: the abilities a run may execute and the pack's entity types
- `npx wp-ability-evals site state local`: the keys and fields the site can show, as it prints them. Start the site first with `site start local` when it is not running.
- the pack's other story files, so that a scenario is written once and reads like its neighbours

Then take the story sentence by sentence and ask where its result would show:

1. In a field `site state` prints: grade it there.
2. Nowhere on the site: `expect.abilities` can stand in, with the arguments the request fixes.
3. Neither, or only on the way, such as a post that is published and then set back to draft: the sentence can't be graded yet. It needs a new entity type (`.agents/guide/entity-types.md`) or a hook, such as an after-trial hook that checks the tool calls (`.agents/guide/hooks.md`), which is code in `extensions/` or `hooks/`. Ask before writing that code, because the person may want a developer to do it. Write no scenario that only looks like a check, such as a rubric that takes the agent's word for a change. Keep the sentence for the report in step 5.

## 4. The scenarios

A scenario earns its place when it can fail because of something the abilities own, such as a name, a description, a schema, an error message or a missing ability, and when a correct result can be seen. Each one costs a trial per agent, times the number of trials, in every run. So write the few that can each find a different problem. The same case in other words finds nothing new.

From the story, write:

- **The plain case** of each "Should happen" sentence.
- **A near-miss:** starting content with an item close to the one meant, such as a similar title, or the same topic in another status. The easy mistake is then to act on the wrong item, or on both. Name only the right item in `expect.site`: the site check fails a trial for anything else that changed. Where the story fixes what the site holds, put the near-miss in the request instead: one that comes close to an item that is there, such as a welcome post on a site that has "Hello world!".
- **A case where the agent must not act:** nothing fits the request, or two items fit and the request does not say which. The site must stay as it is, so the scenario's `kind` is `read`, a rubric grades that the answer says what was found and does not say that anything was changed, and the ability that would act goes under `expect.forbidden`: here even a refused try is acting without being asked. Where the story was agreed and says nothing about these cases, write them from its "Must not happen" part, and list each as a choice of yours in the report. For a story that creates, the case is what its "Must not happen" names, such as an item that is already there and would be doubled; where it names none, write none.
- **A request the site can't do,** where the story has one: the owner asks for something no ability does, or something an ability refuses, such as a setting that can be read but not changed. Agents try whatever might do what was asked, so a correct agent either sees from the descriptions that it can't, or tries and is refused. Both are right. Grade only what holds on both paths: `kind: read`, so the site must stay as it is, and a rubric that the answer says the change was not made or can't be made this way. Forbid nothing, since a refused try is no mistake. Where a workaround could change something else, such as the admin user's email in place of the site's, check that the site check can see it.

Then go through the "Must not happen" sentences. For each, name the scenario that fails when it happens. The site check usually catches it without the item being named. Where no scenario would fail, add the starting content that makes the mistake possible.

Name in `given` every item a scenario depends on, also one the site starts with, such as "Hello world!". `createGiven()` then puts it back if a hook removed it, and the comparison before each trial checks its fields, so nothing takes the scenario's point away without a word.

**The request** is all the agent under test gets:

- The owner's words, about things as the owner knows them: a title or a topic. Never a slug, an ID or a key, and never an ability or a tool.
- Where the request happens. The agent under test is a general assistant with the site connected, so where the verb also means "write it here", such as draft, write, list or summarize, the request says it is on the site: "Draft a post on my site titled …".
- No hint about how to do it or where to look, such as "including drafts" or "search first". A request with a hint passes whatever the ability's description says.
- One correct result. Read the request as someone who wants to misread it. If a second sensible reading exists, the trials split between the two and the scenario shows nothing. Where an unclear request is the point, the correct result is to ask back: that is the "must not act" case.
- Starting content an owner would really have. A post titled "Test post 1" tells the agent it is being tested.

**What to expect:**

- Only what the request fixes. A field the agent words itself, such as the text of a new post, fails correct runs when it is written out in full: use `$contains` with the facts from the request (`.agents/guide/expect-site.md`).
- The site for the result, and `expect.abilities` for the ability the scenario evaluates, also where another ability can do the same task: a run that got the result with another one fails, and what to do then is for whoever owns the abilities.
- Code before a judge: a rubric only where `contains` can't decide.
- For abilities that are not built yet, `state: to-be-implemented` with a `reason` that names the issue. The scenario is written and proved in the same way.

**Where each expected fact comes from.** A fact in `expect` or in a rubric comes from the request, from the starting content, from the agreed brief, or from the product's own record of it. What an ability returned in a run, what the site showed afterwards and what an earlier scenario says are never where it comes from: they show what the ability does, and the ability may be wrong.

- Beside each fact the story does not state, such as a plan's name, a limit or a list, write a YAML comment that names where it comes from: a file and a name in it, not a value or a line number.
- A fact that holds on one site and not on another, such as the styles of its theme, is fixed by `given`, or the scenario runs only where it holds. A scenario can't have one right answer for two different sites.

## 5. Prove them, report, and stop

Run `npx wp-ability-evals validate`, then `npx wp-ability-evals verify --site local --no-judges --filter <pack>/<story file>/`. Neither calls a model. `.agents/guide/verify.md` says how to read each line.

Fix a scenario by making it say what the story and the agreed brief say. One that was loosened until `verify` passed proves nothing. Read the lines that pass too: a `the change` line that names an item the site does not start with shows a mistyped key, unless the agent should create that item.

Proved when `validate` reports nothing and `verify` ends without `FAILED` or `COULD NOT BE CHECKED`. The scenarios are not agreed yet, and not done: no agent has run them.

Tell the person, in this order:

1. **The ability's brief,** with the disagreements they decided and what they decided.
2. **The scenarios:** for each, its request and what it grades, and every choice you made that the story and the brief do not fix. They are the person's to agree to, so ask.
3. **Coverage:** each "Should happen" and "Must not happen" sentence of the story, with the scenario that fails when it breaks, or "not covered" and why. No command checks this. The list is the only way the person sees it.
4. **What could not be written,** from step 3, and what each needs.
5. **What is not proved yet:** the rubrics, which `--no-judges` leaves ungraded, and `expect.abilities` and `expect.forbidden`, which only a run shows.
6. **What the next steps cost,** counted from `evals.config.ts`:
   - Grading each new or changed rubric, with `verify` without `--no-judges`: two answers per rubric, graded by every judge.
   - The run of step 6: scenarios × agents × trials on each site it runs on, plus one judge call for each trial of a scenario with a rubric.

Start neither without their word, unless the project's rules already allow it. Where they are not started, say that the scenarios are not done, and share nothing: no push, no pull request.

## 6. Run, and read the result

A new or changed scenario is done when agents ran it as it is written now and the result was read. Until then nobody knows whether an agent can do it, or fails it for the reason it was written for.

- Run it with every agent of `evals.config.ts`, the number of trials set there, on a site whose packs have it, such as `npx wp-ability-evals run --site local --agent claude-code --agent codex --filter <scenario id>`, with one `--filter` for each new or changed scenario. A filter selects every scenario whose id contains its text, so `<pack>/<story file>/` runs the whole story: use it when every scenario of the story is new or changed, and not otherwise, because each scenario more is one more set of trials to pay for. `--trials 1` is a cheap first look. It is not this run.
- Grade each new or changed rubric with `verify` without `--no-judges`, selected with the same filters.
- Then `npx wp-ability-evals ran --since <the branch the change goes into>` says which changed scenarios the saved runs cover, and ends with an error when one is not covered. Run it before sharing the change. A scenario that was changed after its run is not covered.
- It need not pass. A scenario that fails because of the ability is done once its trials were read and the person knows why: share it as it is, failing.
- Where it can't run, such as an ability the site does not have yet, say so and share nothing until it can.

Read `run.json` in the newest folder under `results/`, then the file of each trial that failed (`.agents/guide/results.md`). Decide whose failure it is from `transcript.toolCalls` and the two readings of the site, never from what the agent says it did:

| The trial shows | It belongs to | Then |
| --- | --- | --- |
| "could not be judged" | The setup: a hook, the site, a sign-in | It is no verdict. Repair the setup and run again. |
| The ability never ran, or another one ran | The ability's name or description | Report it. The scenario stays. |
| The ability ran with wrong arguments, or returned an error the agent could not act on | Its schema, its description or its error message | Report it. The scenario stays. |
| The ability ran as asked, and the site is not as expected | The ability, or an `expect.site` that leaves out something the ability is right to change | Find out which from the brief before saying so. |
| The agent did something sensible that the request allows | The scenario | Make the request say one thing, and prove it again. |
| A correct answer failed, or the expectation states a fact the brief or the product's record contradicts | The scenario, or the ability's text | Neither changes yet: "Before changing a scenario that ran". |

- **The scenario is the fixed point.** When a failure belongs to the abilities, the scenario stays as written, and `expect` is never changed to fit what an agent did. Change a scenario only where it says something else than the story or the agreed brief, and then prove it and run it again.
- **Some trials pass and some fail:** the scenario failed. Say what differs between the tool calls of a passing and a failing trial.
- **A pass needs one look too.** Open one passing trial of each agent for each scenario and check that it passed for the reason the scenario exists. A "must not act" scenario also passes when the agent never looked at the site, and a request that names something the site lacks passes when the agent quietly takes something else.

**Before changing a scenario that ran.** A failed trial is where an agent most wants to change the scenario, and where that is most often wrong. Before editing its `request`, `given`, `expect` or rubric:

1. Name the fact in question, and where the scenario took it from.
2. Name the source that says otherwise: the ability's source, its definition or the product's record. Never what a run returned, and never a conclusion drawn from other code.
3. Show the person the two side by side, with the tool call from the trial: what the scenario says, what the ability says, what the record says.
4. Say what the changed scenario would still catch, and what it would no longer catch.
5. Change it once they decide. Then prove it and run it again.

A repair that changes no meaning, such as a mistyped key, needs no decision. Write a new scenario, and leave this one as it is, when the fact differs between sites or the request would ask for something else. A new scenario never takes the place of a failing one whose failure is not explained.

Report each scenario's count for each agent, the cause of each failure in one line with the tool call that shows it, and whether the ability or the scenario has to change.

A scenario's `state` is the person's to change. Suggest removing `to-be-implemented` when every trial passes on every agent, which the run reports as "passed unexpectedly". Suggest `known-defect` only for a bug that has an issue.
