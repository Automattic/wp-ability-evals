// A folder's key is chosen by the site. Check the entire path and its use by documents.
import assert from 'node:assert/strict';
import test from 'node:test';
import { siteCheckOf } from '../src/checks/site.ts';
import { scenarioProblems } from '../src/scenarios/validate.ts';
import type { SiteExpectation } from '../src/scenarios/types.ts';
import { changesToMake, labelInUseStep } from '../src/verify/steps.ts';

const ref = (label: string) => ({ $ref: ['folders', label] });
const expected: SiteExpectation = {
  documents: { note: { folders: { $members: ['saved', ref('leaf')] } } },
  folders: {
    leaf: { $new: true, title: 'Poetry', parent: ref('root') },
    root: { $new: true, title: 'Books', parent: '' },
  },
};
const before = { documents: { note: { folders: ['saved'] } } };
const folders = { a: { title: 'Poetry', parent: '01' }, '01': { title: 'Books', parent: '' } };
const after = { documents: { note: { folders: ['a', 'saved'] } }, folders };
const problems = (site: SiteExpectation) => scenarioProblems({ id: 'a/b/c', kind: 'write', request: 'File it', expect: { site } });

test('references use exact new keys in any declaration order and require exactly the listed members', () => {
  assert.deepEqual(problems(expected), []);
  assert.equal(siteCheckOf(before, after, expected).pass, true);
  for (const keys of [['a'], ['a', 'a', 'saved'], ['saved', '01'], ['saved', 'leaf'], ['saved', 'a', 'other']]) {
    assert.equal(siteCheckOf(before, { folders, documents: { note: { folders: keys } } }, expected).pass, false);
  }
  for (const changed of [{ a: folders.a }, { ...folders, b: folders['01'] }, { ...folders, a: { ...folders.a, parent: '1' } }]) {
    assert.equal(siteCheckOf(before, { ...after, folders: changed }, expected).pass, false);
  }
  const literal = { ...expected, documents: { note: { folders: ['saved', 'a'] } } };
  assert.equal(siteCheckOf(before, after, literal).pass, false);
});

test('reject invalid, cyclic and missing targets before a trial', () => {
  for (const parent of [ref('missing'), ref('leaf'), { $ref: 'leaf' }, { $ref: ['folders', 'leaf'], extra: true }]) {
    assert.ok(problems({ folders: { leaf: { $new: true, parent } } }).length);
  }
  assert.match(problems({ folders: {
    leaf: { $new: true, parent: ref('root') },
    root: { $new: true, parent: ref('leaf') },
  } }).join(), /cycle/);
  for (const $members of [[ref('leaf'), ref('leaf')], ['a', 'a', ref('leaf')], [ref('leaf'), 1]]) {
    assert.ok(problems({ ...expected, documents: { note: { folders: { $members } } } }).length);
  }
  assert.ok(problems({ folders: { leaf: { $new: true, parent: ref('root') }, root: { title: 'Books' } } }).length);
});

test('new dependents cannot select one of several targets or reuse an existing target', () => {
  const site: SiteExpectation = { ...expected, documents: { note: { $new: true, folders: { $members: [ref('leaf'), 'saved'] } } } };
  assert.equal(siteCheckOf({}, after, site).pass, true);
  assert.equal(siteCheckOf({ folders: { a: folders.a } }, after, site).pass, false);
  assert.equal(siteCheckOf({}, { ...after, folders: { ...folders, b: folders.a } }, site).pass, false);
  assert.equal(siteCheckOf({}, { ...after, documents: { ...after.documents, copy: after.documents.note } }, site).pass, false);
});

test('verification writes plain keys in dependency order without changing the scenario', () => {
  assert.deepEqual(changesToMake(expected, before), [
    { folders: { root: { title: 'Books', parent: '' } } },
    { folders: { leaf: { title: 'Poetry', parent: 'root' } } },
    { documents: { note: { folders: ['saved', 'leaf'] } } },
  ]);
  assert.equal(siteCheckOf(before, after, expected).pass, true);
});

test('writers receive targets first even when grouping by type would move a dependent ahead', () => {
  const mixed = { ...expected, documents: { other: { title: 'Other' }, ...expected.documents } };
  const writes = changesToMake(mixed, before);
  const index = (type: string, key: string) => writes.findIndex((write) => write[type]?.[key] !== undefined);
  assert.ok(index('folders', 'root') < index('folders', 'leaf'));
  assert.ok(index('folders', 'leaf') < index('documents', 'note'));
});

test('verification keeps a literal membership distinct from a new item with the same label', () => {
  const site: SiteExpectation = {
    documents: { note: { folders: { $members: ['leaf', ref('leaf')] }, primary: ref('leaf') } },
    folders: { leaf: { $new: true, title: 'Poetry' } },
  };
  const existing = { leaf: { title: 'Books' }, 'leaf-2': { title: 'Music' } };
  for (const folders of [{}, existing]) {
    const start = { ...before, folders };
    assert.equal(labelInUseStep(start, site), undefined);
    const [creation, assignment] = changesToMake(site, start);
    const [key] = Object.keys(creation!.folders!);
    assert.ok(key && key !== 'leaf' && !Object.hasOwn(folders, key));
    assert.deepEqual(assignment, { documents: { note: { folders: ['leaf', key], primary: key } } });
    const result = { folders: { ...folders, [key]: { title: 'Poetry' } }, documents: { note: { folders: [key, 'leaf'], primary: key } } };
    assert.equal(siteCheckOf(start, result, site).pass, true);
  }
});
