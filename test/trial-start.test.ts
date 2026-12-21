// An agent must only work on a site that starts as its scenario says: as the run's marked start plus the
// scenario's starting content. A trial on any other site would be judged against the wrong start, so it
// stops before the agent runs, with what differs. The hooks and the site reading around it need a real site
// and are checked by hand.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dateInstructions } from '../src/agents/content.ts';
import type { AgentTask } from '../src/agents/types.ts';
import type { SiteState } from '../src/entities/types.ts';
import { SiteNotResetError } from '../src/errors.ts';
import { createGiven } from '../src/hooks/create-given.ts';
import { startProblem, startTrial } from '../src/hooks/start-trial.ts';
import type { Hooks } from '../src/hooks/types.ts';
import { runTrial } from '../src/runner/run-trial.ts';
import type { StartingContent } from '../src/scenarios/types.ts';
import { scenarioProblems } from '../src/scenarios/validate.ts';
import { createWpEnvSite } from '../src/sites/wp-env.ts';

const HELLO = { title: 'Hello world!', status: 'publish', content: 'Welcome.' };
// The site as read once, right after the run marked its start.
const MARKED_START: SiteState = { posts: { 'hello-world': HELLO } };
const GIVEN: StartingContent = { posts: { 'summer-sale': { title: 'Summer sale', status: 'draft' } } };
// The draft as the site reports it once it was created: with every field, also those `given` does not name.
const DRAFT = { title: 'Summer sale', status: 'draft', content: '' };
const WITH_CREATE_GIVEN: Hooks = { beforeTrial: [createGiven()] };

const CASES: { name: string; found: SiteState; hooks: Hooks; problem: string | undefined }[] = [
  {
    name: 'accepts a site that is its marked start plus the starting content',
    found: { posts: { 'hello-world': HELLO, 'summer-sale': DRAFT } },
    hooks: WITH_CREATE_GIVEN,
    problem: undefined,
  },
  {
    name: 'names a given item that is missing, and the hook that creates it when the project has no before-trial hook',
    found: MARKED_START,
    hooks: {},
    problem:
      "The site could not be prepared: posts summer-sale: expected, but not found. No `beforeTrial` hook is set, so nothing put the scenario's `given` on the site: add `createGiven()`, which comes with the package, to `hooks.beforeTrial` in evals.config.ts",
  },
  {
    name: 'names a given item that is missing without that hint when the project has a before-trial hook',
    found: MARKED_START,
    hooks: WITH_CREATE_GIVEN,
    problem: 'The site could not be prepared: posts summer-sale: expected, but not found',
  },
  {
    name: 'names a given item with a wrong field',
    found: { posts: { 'hello-world': HELLO, 'summer-sale': { ...DRAFT, status: 'publish' } } },
    hooks: WITH_CREATE_GIVEN,
    problem: 'The site could not be prepared: posts summer-sale: status is "publish", expected "draft"',
  },
  {
    name: 'names a leftover item that is neither in the marked start nor in the starting content',
    found: { posts: { 'hello-world': HELLO, 'summer-sale': DRAFT, 'old-news': { title: 'Old news', status: 'publish', content: '' } } },
    hooks: WITH_CREATE_GIVEN,
    problem: "The site could not be prepared: posts old-news: on the site, but neither at its marked start nor in the scenario's `given`",
  },
];

for (const { name, found, hooks, problem } of CASES) {
  test(`the comparison before a trial ${name}`, () => {
    assert.equal(startProblem(MARKED_START, found, GIVEN, hooks), problem);
  });
}

test('a trial whose site can not be reset stops before its before-trial hooks, and says so', async () => {
  const ran: string[] = [];
  const hooks: Hooks = {
    beforeTrial: [
      function createTheDrafts() {
        ran.push('createTheDrafts');
      },
    ],
  };
  // A wp-env site that was never started, so it can't go back to its marked start.
  const site = createWpEnvSite({ name: 'local', file: { kind: 'wp-env', packs: ['core'], wpEnv: {} }, projectDir: '/project', workDir: '/project/.wp-ability-evals/sites/local', entityTypes: [] });
  const context = {
    site,
    run: { startedAt: '2026-11-19T07:33:53.788Z', site: 'local', agents: ['claude-code'], trialsPerScenario: 5 },
    scenario: { id: 'core/site/which-php-version', request: 'Which PHP version does my site run on?', kind: 'read' as const, expect: { answer: { contains: ['8.3'] } } },
    agent: 'claude-code',
    trial: 1,
  };

  await assert.rejects(startTrial(hooks, context, MARKED_START), (error: unknown) => {
    assert.ok(error instanceof SiteNotResetError);
    assert.equal(error.message, 'Site local could not be put back at its marked start: Site local is not running. Start it with `wp-ability-evals site start local`.');
    return true;
  });

  assert.deepEqual(ran, []);
});

test('the fixture hook and agent share the site date without changing the request or the next trial', async () => {
  const site = createWpEnvSite({ name: 'local', file: { kind: 'wp-env', packs: [], wpEnv: {} }, projectDir: '.', workDir: '.', entityTypes: [] });
  site.reset = async () => {};
  site.state = async () => MARKED_START;
  const request = 'What did I publish yesterday?';
  const dates: (string | undefined)[] = [];
  const tasks: AgentTask[] = [];
  for (const context of [{ referenceDate: '2024-02-29', reportingDays: 7 }, {}]) {
    await runTrial({
      site, markedStart: MARKED_START, packs: [], trial: 1, timeoutMs: 1000, agentName: 'reader',
      run: { startedAt: '2025-01-01T00:00:00Z', site: site.name, agents: ['reader'], trialsPerScenario: 1 },
      scenario: { id: 'content/posts/yesterday', request, kind: 'read', expect: {}, ...context },
      hooks: { beforeTrial: [({ scenario }) => { dates.push(scenario.referenceDate); }] },
      mcpServer: { name: 'wp', url: 'http://localhost', headers: {} },
      agent: { family: 'reader', async run(task) {
        tasks.push(task);
        return { answer: 'Nothing.', toolCalls: [], versions: { agent: 'reader', model: 'reader' }, raw: [] };
      } },
    });
  }
  assert.deepEqual(dates, ['2024-02-29', undefined]);
  assert.deepEqual(tasks.map(task => task.request), [request, request]);
  assert.deepEqual(tasks.map(task => task.referenceDate), dates);
  assert.deepEqual(tasks.map(task => task.reportingDays), [7, undefined]);
  assert.ok(tasks[1] && !Object.hasOwn(tasks[1], 'referenceDate'));
});

test('a reference date must be a real calendar day without a time or offset', () => {
  const scenario = { id: 'content/posts/yesterday', request: 'What did I publish yesterday?', kind: 'read', expect: { abilities: ['core/list-posts'] } };
  assert.deepEqual(scenarioProblems({ ...scenario, referenceDate: '2024-02-29' }), []);
  for (const referenceDate of ['2023-02-29', '2024-13-01', '2024-2-1', '2024-02-29T00:00:00Z', null, 1]) {
    assert.match(scenarioProblems({ ...scenario, referenceDate }).join(), /referenceDate.*YYYY-MM-DD/);
  }
});

test('the default reporting period includes today and counts local calendar days', () => {
  const scenario = { id: 'content/posts/recent', request: 'What did I publish?', kind: 'read', expect: { abilities: ['core/list-posts'] } };
  const dated = { ...scenario, referenceDate: '2024-03-01' };
  assert.deepEqual(scenarioProblems({ ...dated, reportingDays: 2 }), []);
  for (const reportingDays of [0, -1, 1.5, '2', null, 1e20]) {
    assert.match(scenarioProblems({ ...dated, reportingDays }).join(), /reportingDays/);
  }
  assert.match(scenarioProblems({ ...scenario, reportingDays: 2 }).join(), /referenceDate/);
  assert.match(dateInstructions('2024-03-01', 2), /2024-02-29 through 2024-03-01/);
  assert.match(dateInstructions('2025-01-01', 1), /2025-01-01 through 2025-01-01/);
  assert.doesNotMatch(dateInstructions('2024-03-01'), /through/);
});
