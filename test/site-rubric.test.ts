// Exercise saved text independently of what the agent reports, without a model or site.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checksFor } from '../src/checks/registry.ts';
import type { CheckInput } from '../src/checks/types.ts';
import type { JudgeInput } from '../src/judge/types.ts';
import type { Scenario } from '../src/scenarios/types.ts';
import { scenarioProblems } from '../src/scenarios/validate.ts';
import type { Project } from '../src/project/types.ts';
import { verify } from '../src/verify/verify.ts';
import { changeToMake } from '../src/verify/steps.ts';

const content = { $rubric: 'Announces a postponement.', reference: 'The event is postponed.', wrong: 'The event is not postponed.' };
const equivalent = 'The event will take place later.';
const scenario: Scenario = {
  id: 'events/posts/postpone', kind: 'write', request: 'Announce the postponement.',
  expect: { site: { posts: { notice: { $new: true, status: 'draft', content } } } },
};

test('a field rubric requires two examples and cannot mix operators', () => {
  assert.deepEqual(scenarioProblems(scenario), []);
  for (const value of [{ $rubric: 'Explain.' }, { ...content, wrong: ' ' }, { ...content, $contains: ['event'] }, { ...content, extra: true }]) {
    assert.match(scenarioProblems({ ...scenario, expect: { site: { posts: { notice: { content: value } } } } }).join(), /notice.content/);
  }
  assert.deepEqual(changeToMake(scenario.expect.site!, {}), { posts: { notice: { status: 'draft', content: content.reference } } });
});

const calls: JudgeInput[] = [];
const input: CheckInput = {
  scenario, before: {}, after: {}, server: { name: 'wp' }, packs: [],
  transcript: { answer: content.reference, toolCalls: [], versions: { agent: '', model: '' }, raw: [] },
  judge: { name: 'local', judge: { family: 'fake', async grade(value) {
    calls.push(value);
    return { pass: [equivalent, content.reference].includes(value.answer), reason: 'Compared the announcement.' };
  } } },
};

async function check(posts: CheckInput['after'][string], overrides: Partial<CheckInput> = {}) {
  calls.length = 0;
  const trial = { ...input, after: { posts }, ...overrides };
  return Promise.all(checksFor(trial.scenario).map((run) => run(trial)));
}

test('only the saved text is graded, independently of a correct answer', async () => {
  for (const text of [equivalent, content.wrong, 'Doors open at noon.']) {
    const results = await check({ generated: { status: 'draft', content: text, other: 'hidden' } }, {
      scenario: { ...scenario, expect: { ...scenario.expect, answer: { rubric: 'Confirm the change.' } } },
    });
    assert.equal(results.find(({ check }) => check === 'answer-rubric')?.pass, true);
    assert.equal(results[0]?.pass, text === equivalent);
    assert.match(results[0]!.reason, /posts notice.*content/);
    assert.deepEqual(calls, [
      { request: scenario.request, rubric: content.$rubric, answer: text },
      { request: scenario.request, rubric: 'Confirm the change.', answer: content.reference },
    ]);
  }
});

test('missing, ambiguous or invalid items fail before grading', async () => {
  const post = { status: 'draft', content: equivalent };
  const invalid: CheckInput['after'][string][] = [{}, { a: post, b: post }, { a: { status: 'draft' } }, { a: { ...post, status: 'publish' } },
    ...[' ', null, 2, [equivalent]].map((content) => ({ a: { ...post, content } }))];
  for (const posts of invalid) {
    assert.equal((await check(posts))[0]?.pass, false);
    assert.equal(calls.length, 0);
  }
  await assert.rejects(check({ a: post }, { judge: undefined }), /judge/);
});

test('existing items require a changed field and preserve other fields', async () => {
  const before = { posts: { notice: { title: 'Event', content: 'Today' } } };
  const existing = { ...scenario, expect: { site: { posts: { notice: { content } } } } };
  for (const notice of [before.posts.notice, { content: equivalent, title: 'Edited' }, { content: equivalent }]) {
    assert.equal((await check({ notice }, { scenario: existing, before }))[0]?.pass, false);
    assert.equal(calls.length, 0);
  }
  assert.equal((await check({ notice: { title: 'Event', content: equivalent } }, { scenario: existing, before }))[0]?.pass, true);
  assert.equal(calls.length, 1);
});

test('verify writes plain text and distinguishes skipped, unavailable and incorrect grades', async () => {
  let state = {};
  const site = {
    packs: ['events'], start() {}, markStart() {}, reset() { state = {}; }, state: () => state,
    requestFor: () => 'Resolved request',
    apply(change: unknown) {
      assert.deepEqual(change, { posts: { notice: { status: 'draft', content: content.reference } } });
      state = change;
    },
  };
  async function prove(judges: boolean, local = input.judge!.judge) {
    calls.length = 0;
    state = {};
    const project = {
      dir: '.', packs: [{ name: 'events', entities: ['posts'], scenarios: [scenario] }],
      sites: { sample: { kind: 'memory', packs: site.packs } },
      config: { siteKinds: { memory: () => site }, hooks: {}, entityTypes: [], judges: { local } },
    } as unknown as Project;
    const result = await verify({ site: 'sample', judges }, project);
    return result.proofs[0]?.steps.map(({ outcome }) => outcome);
  }
  assert.deepEqual(await prove(false), ['pass', 'pass', 'pass', 'skipped']);
  assert.equal(calls.length, 0);
  assert.deepEqual(await prove(true), ['pass', 'pass', 'pass', 'pass']);
  assert.deepEqual(calls.map(({ request, answer }) => [request, answer]), [
    ['Resolved request', content.reference], ['Resolved request', content.wrong],
  ]);
  assert.deepEqual(await prove(true, { family: 'fake', async grade() { throw Error('offline'); } }), ['pass', 'pass', 'pass', 'unchecked']);
  assert.deepEqual(await prove(true, { family: 'fake', async grade() { return { pass: true, reason: 'Always passes' }; } }), ['pass', 'pass', 'pass', 'fail']);
});

test('two selected fields use the resolved request once per field, after all comparisons pass', async () => {
  const post = { title: equivalent, status: 'draft', content: content.wrong };
  const both = { ...scenario, expect: { site: { posts: { notice: { $new: true as const, title: content, content } } } } };
  const options = { scenario: both, request: 'Postpone event 42.' };
  const [site] = await check({ generated: post }, options);
  assert.equal(site?.pass, false);
  assert.deepEqual(calls.map(({ request, answer }) => [request, answer]), [
    [options.request, equivalent], [options.request, content.wrong],
  ]);
  assert.equal((await check({ generated: { ...post, content: '' } }, options))[0]?.pass, false);
  assert.equal(calls.length, 0);
  await assert.rejects(check({ generated: post }, {
    ...options, judge: { name: 'local', judge: { family: 'fake', async grade() { throw Error('offline'); } } },
  }), /offline/);
});

test('literal site data and substring expectations never activate grading', async () => {
  const before = { posts: { notice: { metadata: content, title: 'Event' } } };
  const legacy = { ...scenario, expect: { site: { posts: { notice: { title: { $contains: ['postponed'] } } } } } };
  for (const metadata of [content, { ...content, wrong: 'Changed' }]) {
    const [result] = await check({ notice: { metadata, title: content.reference } }, { scenario: legacy, before });
    assert.equal(result?.pass, metadata === content);
    assert.equal(calls.length, 0);
  }
});
