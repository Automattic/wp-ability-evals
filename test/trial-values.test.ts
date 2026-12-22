// Exercise trial setup through both callers with a recording agent and a strict judge.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Config } from '../src/config/types.ts';
import type { JudgeInput } from '../src/judge/types.ts';
import { runTrial } from '../src/runner/run-trial.ts';
import type { Scenario } from '../src/scenarios/types.ts';
import type { Site } from '../src/sites/types.ts';
import { verify } from '../src/verify/verify.ts';

const red = '{{trial:code:tickets:first}}';
const blue = '{{trial:code:tickets:second}}';
const url = '{{trial:desk}}';
const given = { tickets: { first: { title: 'Red' }, second: { title: 'Blue' } } };
const scenario: Scenario = {
  id: 'help/tickets/find', kind: 'read', request: 'Where are my tickets?', given,
  expect: { answer: {
    contains: [red, blue, url], rubric: `Red ${red}, Blue ${blue} at ${url}`,
    reference: `Red ${red}, Blue ${blue} at ${url}`, wrong: `Red ${blue}, Blue ${red} at ${url}`,
  } },
};

function fixture(item: Scenario, code: string) {
  const requests: string[] = [];
  const grades: JudgeInput[] = [];
  const lookups: string[] = [];
  const correct = `Red ${code}, Blue T-0002 at https://desk.example`;
  const mcpServer = { name: 'desk', url: 'https://desk.example', headers: {} };
  let seeded = false;
  const site: Site = {
    name: 'desk', packs: ['help'], async start() { return mcpServer; }, async markStart() {},
    async stop() {}, async remove() {}, async reset() { seeded = false; }, async apply() { seeded = true; },
    async state(): ReturnType<Site['state']> { return seeded ? { tickets: { ...given.tickets, first: { title: 'Red', id: 531 } } } : {}; },
    requestFor({ request }) { return 'Please: ' + request; },
  };
  const hooks = { beforeTrial: [() => site.apply(given)] };
  const resolveTrialValue: Config['resolveTrialValue'] = async ({ name, entity }) => {
    assert.ok(seeded);
    lookups.push(name);
    if (name === 'desk' && !entity) return [mcpServer.url];
    if (name !== 'code' || entity?.type !== 'tickets') return [];
    return [entity.key === 'first' ? code : 'T-0002'];
  };
  const packs = [{ name: 'help', title: 'Help', dir: '.', stories: [], scenarios: [item], entities: ['tickets'], abilities: { reads: [], writes: [] } }];
  const judge = { family: 'strict', async grade(input: JudgeInput) {
    grades.push(input);
    return { pass: input.answer === correct && input.rubric === correct, reason: 'exact comparison' };
  } };
  const input = {
    scenario: item, site, packs, hooks, resolveTrialValue, markedStart: {}, trial: 1, agentName: 'reader', timeoutMs: 1000,
    run: { startedAt: '', site: 'desk', agents: ['reader'], trialsPerScenario: 1 }, mcpServer, judge: { name: 'strict', judge },
    agent: { family: 'reader', async run({ request }: { request: string }) {
      requests.push(request);
      return { answer: correct, toolCalls: [], versions: { agent: '', model: '' }, raw: {} };
    } },
  };
  const project = {
    dir: '.', packs, sites: { desk: { kind: 'fake', packs: ['help'] } },
    config: { hooks, resolveTrialValue, judges: { strict: judge }, siteKinds: { fake: () => site }, entityTypes: [],
      packs: [], sitesDir: '.', resultsDir: '.', agents: {}, trials: 1, trialTimeoutMs: 1000 },
  };
  return { input, project, requests, grades, lookups, correct };
}

test('each reset binds once per reference, with independent simultaneous trials and no answer hints', async () => {
  const original = structuredClone(scenario);
  await Promise.all(['T-0042', 'T-0073'].map(async (code) => {
    const f = fixture(scenario, code);
    const result = await runTrial(f.input);
    assert.ok(result.pass, JSON.stringify(result));
    assert.deepEqual(f.requests, ['Please: Where are my tickets?']);
    assert.deepEqual(f.grades, [{ request: scenario.request, rubric: f.correct, answer: f.correct }]);
    assert.deepEqual(f.lookups, ['code', 'code', 'desk']);
    assert.equal(result.site?.before.tickets?.first?.id, 531);
    const reply = f.input.agent.run;
    f.input.agent.run = async task => ({ ...await reply(task), answer: f.correct.replace('desk.', 'other.') });
    assert.equal((await runTrial(f.input)).pass, false);
  }));
  assert.deepEqual(scenario, original);
});

test('a failed lookup stops both callers before grading and a later trial decorates only the resolved request', async () => {
  const item = { ...scenario, request: `Find ${red}` };
  const f = fixture(item, 'T-0042');
  for (const values of [[], ['a', 'b'], [''], [red]]) {
    const resolveTrialValue = async () => values;
    assert.match((await runTrial({ ...f.input, resolveTrialValue })).error ?? '', /trial:code/);
    const result = await verify({ site: 'desk', judges: true }, { ...f.project, config: { ...f.project.config, resolveTrialValue } });
    assert.deepEqual(result.proofs[0]?.steps.map(s => s.step), ['start']);
  }
  assert.deepEqual(f.requests, []);
  assert.equal(f.grades.length, 0);
  assert.ok((await runTrial(f.input)).pass);
  assert.deepEqual(f.requests, ['Please: Find T-0042']);
  assert.equal(f.grades[0]?.request, 'Find T-0042');
  assert.equal(item.request, `Find ${red}`);
});

test('verify resolves swapped controls and still checks contains without judges', async () => {
  const f = fixture(scenario, 'T-0042');
  for (const judges of [false, true]) {
    const result = await verify({ site: 'desk', judges }, f.project);
    assert.deepEqual(result.proofs[0]?.steps.map(s => s.outcome), ['pass', 'pass', 'pass', judges ? 'pass' : 'skipped']);
    assert.equal(f.grades.length, judges ? 2 : 0);
  }
  assert.deepEqual(f.grades.map(g => g.answer), [f.correct, 'Red T-0002, Blue T-0042 at https://desk.example']);
  assert.equal(f.lookups.length, 6);
});

test('rejects malformed or undeclared references and missing resolvers before the agent runs', async () => {
  for (const request of ['{{trial:code:tickets}}', '{{trial:code:tickets:first', '{{trial:code:tickets:constructor}}', '{{trial:code:unknown:first}}']) {
    const f = fixture({ ...scenario, request }, 'T-0042');
    assert.match((await runTrial(f.input)).error ?? '', /Malformed|declared/);
    assert.deepEqual(f.lookups, []);
    assert.deepEqual(f.requests, []);
  }
  const f = fixture(scenario, 'T-0042');
  assert.match((await runTrial({ ...f.input, resolveTrialValue: undefined })).error ?? '', /resolveTrialValue/);
});

test('literal text needs no lookup and its answer remains verifiable after a reset failure', async () => {
  const request = 'Find first, 531 and {{other}}';
  const f = fixture({ ...scenario, request, expect: { answer: { contains: ['Red'], reference: 'Red' } } }, 'T-0042');
  assert.ok((await runTrial(f.input)).pass);
  assert.deepEqual(f.requests, ['Please: ' + request]);
  assert.deepEqual(f.lookups, []);
  f.input.site.reset = async () => { throw new Error('offline'); };
  const result = await verify({ site: 'desk', judges: false }, f.project);
  assert.deepEqual(result.proofs[0]?.steps.map(s => s.step), ['start', 'contains']);
  f.project.packs[0]!.scenarios = [scenario];
  const failed = await verify({ site: 'desk', judges: true }, f.project);
  assert.deepEqual(failed.proofs[0]?.steps.map(s => s.step), ['start']);
  assert.deepEqual(f.grades, []);
});

test('successive resets refresh the display code without changing site checks or interpreting the reply', async () => {
  const item = { ...scenario, request: `Find ${red}`, expect: { answer: { contains: [red] } } };
  const f = fixture(item, 'unused');
  const codes = ['T-0042', 'T-0073', 'T-0073'];
  f.input.resolveTrialValue = async () => [codes.shift()!];
  const reply = f.input.agent.run;
  f.input.agent.run = async task => ({ ...await reply(task), answer: 'T-0042 ' + red });
  assert.ok((await runTrial(f.input)).pass);
  const stale = await runTrial(f.input);
  assert.equal(stale.checks.find(c => c.check === 'answer-contains')?.pass, false);
  assert.deepEqual(f.requests, ['Please: Find T-0042', 'Please: Find T-0073']);
  const state = f.input.site.state;
  f.input.agent.run = async task => {
    f.input.site.state = async () => ({ tickets: { ...given.tickets, first: { title: red, id: 531 } } });
    return { ...await reply(task), answer: 'T-0073' };
  };
  const changed = await runTrial(f.input);
  f.input.site.state = state;
  assert.equal(changed.pass, false);
  assert.equal(changed.site?.after.tickets?.first?.title, red);
});
