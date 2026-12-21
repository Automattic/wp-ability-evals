// `ran` is what stops a scenario that no agent has run from being shared. A mistake here either lets such a
// scenario through or asks for runs that were already made, so these tests hold what counts as changed and
// which saved trials count for it.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { changedSince } from '../src/ran/changed.ts';
import { ranScenarios } from '../src/ran/ran.ts';
import { savedTrialsOf } from '../src/ran/saved.ts';
import type { SavedTrial } from '../src/ran/types.ts';
import type { RunResult, TrialResult } from '../src/results/types.ts';
import { mergeRuns } from '../src/results/merge.ts';
import { runFolder, writeRunFile, writeTrial } from '../src/results/write.ts';
import { loadStories } from '../src/scenarios/load.ts';
import type { Scenario } from '../src/scenarios/types.ts';

const AGENTS = ['claude-code', 'codex'];

/** `count` judged trials of one agent on one site, the first `passed` of them passing. */
function trialsOf(agent: string, site: string, count: number, passed: number): SavedTrial[] {
  return Array.from({ length: count }, (_, index) => ({ scenarioId: 'posts/a/one', site, run: `run-on-${site}`, agent, pass: index < passed }));
}

test('a scenario ran only when every agent has the full number of judged trials on one site, passed or not', () => {
  const scenario: Scenario = { id: 'posts/a/one', request: 'One', kind: 'read', expect: {} };

  // Every trial of one agent failed: the scenario was still run.
  const failing = [...trialsOf('claude-code', 'local', 3, 3), ...trialsOf('codex', 'local', 3, 0)];
  assert.deepEqual(ranScenarios([scenario], failing, AGENTS, 3), [
    {
      scenarioId: 'posts/a/one',
      ran: true,
      sites: [
        {
          site: 'local',
          runs: ['run-on-local'],
          complete: true,
          agents: [
            { agent: 'claude-code', trials: 3, passed: 3 },
            { agent: 'codex', trials: 3, passed: 0 },
          ],
        },
      ],
    },
  ]);

  // Codex has three trials too, but two on one site and one on another: on neither did both agents run it in full.
  const split = [...trialsOf('claude-code', 'local', 3, 3), ...trialsOf('codex', 'local', 2, 2), ...trialsOf('codex', 'staging', 1, 1)];
  const [result] = ranScenarios([scenario], split, AGENTS, 3);
  assert.equal(result?.ran, false);
  assert.deepEqual(
    result?.sites.map(({ site, complete }) => ({ site, complete })),
    [
      { site: 'local', complete: false },
      { site: 'staging', complete: false },
    ],
  );
});

const git = (cwd: string, ...args: string[]): Promise<unknown> =>
  promisify(execFile)('git', ['-c', 'user.name=Site Owner', '-c', 'user.email=owner@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd });

/** A story file with the scenarios named, each asking what `requests` says for it. */
function storyFile(pack: string, file: string, given: string, requests: Record<string, string>, extra: Record<string, string> = {}): string {
  const scenarios = Object.entries(requests)
    .map(([slug, request]) => `  - id: ${pack}/${file}/${slug}\n    request: ${request}\n    kind: read\n${extra[slug] ?? ''}    expect:\n      answer:\n        contains: [draft]\n`)
    .join('');
  return `story: A site owner asks about their drafts.\ngiven:\n  posts:\n    summer-sale: { title: ${given}, status: draft }\nscenarios:\n${scenarios}`;
}

test('changedSince names what was added, changed and removed since the branch left the commit, and nothing else', async (t) => {
  // The real path: git prints it, and on a Mac the temporary folder is behind a link.
  const repo = await realpath(await mkdtemp(join(tmpdir(), 'evals-ran-')));
  t.after(() => rm(repo, { recursive: true, force: true }));
  // A folder name that git prints in quotes unless it is asked not to.
  const packDir = join(repo, 'packs', 'contenu-édité');
  const drafts = join(packDir, 'scenarios', 'drafts.yaml');
  const pages = join(packDir, 'scenarios', 'pages.yaml');
  await mkdir(join(packDir, 'scenarios'), { recursive: true });

  const requests = { one: 'List my drafts.', two: 'Count my drafts.', three: 'Name my oldest draft.', five: 'Is there a draft about a sale?' };
  await writeFile(drafts, storyFile('content', 'drafts', 'Summer sale', requests));
  await writeFile(pages, storyFile('content', 'pages', 'Summer sale', { home: 'Which draft is newest?' }));
  // A hidden file is no story file, so its scenario is not in the pack yet.
  const parked = storyFile('content', 'parked', 'Summer sale', { later: 'Which draft is shortest?' });
  await writeFile(join(packDir, 'scenarios', '.parked.yaml'), parked);
  // A second pack, in the repository's own folder, whose story file ends with blank lines that its last value keeps.
  await mkdir(join(repo, 'scenarios'));
  await writeFile(
    join(repo, 'scenarios', 'notes.yaml'),
    'story: A site owner keeps notes.\nscenarios:\n  - id: site/notes/latest\n    kind: read\n    expect:\n      answer:\n        contains: [note]\n    request: |+\n      Which note is newest?\n\n',
  );
  await git(repo, 'init', '-q', '-b', 'main');
  await git(repo, 'add', '.');
  await git(repo, 'commit', '-q', '-m', 'Scenarios');

  // Someone else changes a scenario on `main` after this branch left it: that is not this branch's change.
  await git(repo, 'checkout', '-q', '-b', 'work');
  await git(repo, 'checkout', '-q', 'main');
  await writeFile(drafts, storyFile('content', 'drafts', 'Summer sale', { ...requests, five: 'Is any draft about a sale?' }));
  await git(repo, 'commit', '-q', '-am', 'Reword');
  await git(repo, 'checkout', '-q', 'work');

  // On the branch, not committed: `one` asks something else, `two` only gets a state, `three` goes, `four` is new,
  // and the story of `pages.yaml` starts with another title, which every scenario of that file starts from.
  const known = '    state: known-defect\n    reason: The count leaves out private drafts, issue 12.\n';
  await writeFile(drafts, storyFile('content', 'drafts', 'Summer sale', { one: 'List every draft.', two: requests.two, five: requests.five, four: 'Which draft is longest?' }, { two: known }));
  await writeFile(pages, storyFile('content', 'pages', 'Winter sale', { home: 'Which draft is newest?' }));
  // The hidden file gets a story file's name: its scenario is in the pack for the first time.
  await rename(join(packDir, 'scenarios', '.parked.yaml'), join(packDir, 'scenarios', 'parked.yaml'));

  const { scenarios } = await loadStories(packDir, 'content');
  const atRoot = await loadStories(repo, 'site');
  assert.equal(atRoot.scenarios[0]?.request, 'Which note is newest?\n\n');
  const packs = [
    { dir: packDir, scenarios },
    { dir: repo, scenarios: atRoot.scenarios },
  ];
  const { changed, removed } = await changedSince(packs, 'main', repo);
  assert.deepEqual(
    changed.map((scenario) => scenario.id),
    ['content/drafts/one', 'content/drafts/four', 'content/pages/home', 'content/parked/later'],
  );
  assert.deepEqual(removed, ['content/drafts/three']);
});

test('savedTrialsOf counts only judged trials that ran the scenario as it is now', async (t) => {
  const results = await mkdtemp(join(tmpdir(), 'evals-ran-results-'));
  t.after(() => rm(results, { recursive: true, force: true }));
  const now: Scenario = { id: 'posts/a/one', request: 'List every draft.', kind: 'read', expect: { answer: { contains: ['draft'] } } };
  const before: Scenario = { ...now, request: 'List my drafts.' };
  const trial = (agent: string, number: number, more: Partial<TrialResult> = {}): TrialResult => ({ scenarioId: now.id, agent, trial: number, pass: true, checks: [], durationMs: 1000, ...more });
  const save = async (startedAt: string, scenario: Scenario, trials: TrialResult[]): Promise<string> => {
    const run: RunResult = {
      startedAt,
      site: 'local',
      agents: AGENTS,
      trialsPerScenario: 1,
      serverChecks: { outcome: 'compared', onSite: [], missing: [], inNoPack: [] },
      mcpServer: { name: 'wordpress' },
      models: [],
      scenarios: [scenario],
      trials,
      verdicts: [],
    };
    const dir = runFolder(results, startedAt);
    for (const one of trials) await writeTrial(dir, scenario, one);
    await writeRunFile(dir, run);
    return dir;
  };

  // A run of the scenario as it was before it changed, then one of it as it is now, in a state that changed since.
  await save('2026-11-23T03:00:00.000Z', before, [trial('claude-code', 1), trial('codex', 1)]);
  const latest = await save('2026-11-24T03:00:00.000Z', { ...now, state: 'known-defect', reason: 'Issue 12.' }, [
    trial('claude-code', 1, { pass: false, checks: [{ check: 'answer', pass: false, reason: 'no draft named' }] }),
    trial('claude-code', 2, { pass: false, error: 'The agent timed out.' }),
    trial('codex', 1, { pass: false, notRun: 'The ability is not built yet.' }),
  ]);

  // Merged into the same folder, the run is there twice: its one judged trial is still one trial.
  await mergeRuns({ sources: [latest], resultsDir: results, startedAt: '2026-11-25T03:00:00.000Z' });

  // A run whose `run.json` names a trial file outside its own folder: that file is not read.
  const elsewhere = await mkdtemp(join(tmpdir(), 'evals-ran-elsewhere-'));
  t.after(() => rm(elsewhere, { recursive: true, force: true }));
  await writeFile(join(elsewhere, 'trial.json'), JSON.stringify({ ...trial('codex', 1, { durationMs: 2000 }), scenario: now }));
  const pointing = join(results, '2026-11-26T03-00-00Z');
  await mkdir(pointing);
  const outside = { scenarioId: now.id, agent: 'codex', trial: 1, pass: true, file: relative(pointing, join(elsewhere, 'trial.json')) };
  await writeFile(join(pointing, 'run.json'), JSON.stringify({ site: 'local', trials: [outside] }));

  assert.deepEqual(await savedTrialsOf([now], results), [{ scenarioId: 'posts/a/one', site: 'local', run: '2026-11-24T03-00-00Z', agent: 'claude-code', pass: false }]);

  // With no scenario to look for, a run file that can't be read is not opened.
  await mkdir(join(results, 'cut-short'));
  await writeFile(join(results, 'cut-short', 'run.json'), '{"site": "local", "trials": [');
  assert.deepEqual(await savedTrialsOf([], results), []);
});
