// The site check: the site must have changed exactly as the scenario declares, and not at all otherwise.
// It compares the site before and after the trial, so a change the agent was not asked for fails too.
// The same comparison says, before a trial, whether the site starts as the scenario declares.
//
// A scenario names an item by its key, or marks it `$new` where the site chooses the key: such an item is
// found by its fields among the items that were created. Fields can also refer to the keys of those items.

import type { SiteState } from '../entities/types.ts';
import { containsOf, fieldsOf, isNew, referenceOrder, relationship, REF } from '../scenarios/operators.ts';
import type { SiteExpectation, StartingContent } from '../scenarios/types.ts';
import { textsMissingFrom } from './answer.ts';
import type { Check, CheckResult } from './types.ts';

/** How the two differences read that nothing declares. They read one way after a trial and another before it. */
interface Words {
  /** An item that is on the site now and was not before. */
  extra: string;
  /** An item that was on the site before and is not now. */
  gone: string;
}

const AFTER_A_TRIAL: Words = { extra: 'created, which the scenario does not expect', gone: 'removed' };
const BEFORE_A_TRIAL: Words = {
  extra: "on the site, but neither at its marked start nor in the scenario's `given`",
  gone: 'not found, but it was on the site at its marked start',
};

/** Whether a value is a number, or a text that reads as one. `true` and `false` are neither, though JavaScript would count them as 1 and 0. */
function readsAsNumber(value: unknown): boolean {
  if (typeof value === 'number') return !Number.isNaN(value);
  return typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value));
}

/**
 * A value a scenario expects against the one that was found: a field as the site reports it, or an argument
 * an ability ran with. A number matches its text: YAML reads 34.50 as a number, while a site may report "34.50".
 * Nothing else matches a value of another type, so `true` is not met by `1`.
 */
export function same(expected: unknown, found: unknown): boolean {
  if (readsAsNumber(expected) && readsAsNumber(found)) return Number(expected) === Number(found);
  return JSON.stringify(expected) === JSON.stringify(found);
}

function quoted(texts: string[]): string[] {
  return texts.map((text) => JSON.stringify(text));
}

/** A field's value as the text that `$contains` looks in: a text as it is, anything else as JSON. */
function asText(value: unknown): string {
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? '');
}

/** What is not as it should be in the fields of one item, one entry per field, without the item's name. */
function fieldDifferences(was: Record<string, unknown> | undefined, now: Record<string, unknown>, want: Record<string, unknown>, bindings: Map<string, string>): string[] {
  const differences: string[] = [];
  for (const field of new Set([...Object.keys(now), ...Object.keys(want)])) {
    // Of an item that was not on the site before, only the fields the scenario names are checked.
    if (was === undefined && !(field in want)) continue;
    // Only what the scenario writes can be an operator. A value the site reported before never is.
    const link = relationship(want[field]);
    if (link) {
      const actual = now[field];
      const keys = (Array.isArray(link) ? link : [link]).map((member) =>
        typeof member === 'string' ? member : bindings.get(JSON.stringify(member[REF])),
      );
      const matches = Array.isArray(link)
        ? Array.isArray(actual) && actual.length === keys.length && new Set(keys).size === keys.length && keys.every((key) => actual.includes(key))
        : actual === keys[0];
      if (keys.includes(undefined) || !matches) {
        differences.push(`${field} is ${JSON.stringify(actual)}, expected ${JSON.stringify(want[field])} (keys ${JSON.stringify(keys)})`);
      }
      continue;
    }
    const texts = field in want ? containsOf(want[field]) : undefined;
    if (texts !== undefined) {
      const missing = textsMissingFrom(asText(now[field]), texts);
      if (missing.length > 0) differences.push(`${field} does not contain ${quoted(missing).join(', ')}`);
      continue;
    }
    const target = field in want ? want[field] : was?.[field];
    if (!same(target, now[field])) differences.push(`${field} is ${JSON.stringify(now[field])}, expected ${JSON.stringify(target)}`);
  }
  return differences;
}

/** The fields a new item is expected with, as a reason names them: `status "draft", content containing "20%" and "July"`. */
function described(fields: Record<string, unknown>): string {
  const each = Object.entries(fields).map(([field, value]) => {
    const texts = containsOf(value);
    return texts === undefined ? `${field} ${JSON.stringify(value)}` : `${field} containing ${quoted(texts).join(' and ')}`;
  });
  return each.join(', ');
}

/**
 * Match referenced labels first. Only previously absent keys without a literal expectation are candidates.
 * A dependent item cannot disambiguate its target.
 *
 * A label stands for exactly one created item, and a created item for one label. Each label is decided on its
 * own, against every created item, so neither the order of the file nor the order of the site changes the
 * result. Where no item fits, several fit, or two labels are left with the same item, the reason names them.
 */
function newItems(before: SiteState, after: SiteState, expected: SiteExpectation) {
  const bindings = new Map<string, string>();
  const fitting = new Map<string, Set<string>>();
  const onlyFitOf = new Map<string, { type: string; key: string; names: string[] }>();
  const { levels, problems: differences } = referenceOrder(expected);
  for (const [type, name, item] of levels.flat()) {
    if (!isNew(item)) continue;
    const created = Object.entries(after[type] ?? {}).filter(([key]) =>
      before[type]?.[key] === undefined && (expected[type]?.[key] === undefined || isNew(expected[type]?.[key])),
    );
    const fields = fieldsOf(item);
    const tried = created.map(([key, found]) => ({ key, misfits: fieldDifferences(undefined, found, fields, bindings) }));
    const fits = tried.filter(({ misfits }) => misfits.length === 0).map(({ key }) => key);
    const accounted = fitting.get(type) ?? new Set<string>();
    for (const key of fits) accounted.add(key);
    fitting.set(type, accounted);
    const [only] = fits;
    if (fits.length > 1) {
      differences.push(`${type} ${name}: expected one new item with ${described(fields)}, but ${fits.length} created items fit: ${fits.join(', ')}`);
    } else if (only !== undefined) {
      bindings.set(JSON.stringify([type, name]), only);
      const id = JSON.stringify([type, only]);
      const match = onlyFitOf.get(id) ?? { type, key: only, names: [] };
      match.names.push(name);
      onlyFitOf.set(id, match);
    } else {
      const others = tried.map(({ key, misfits }) => `${key} (${misfits.join(', ')})`);
      const among = others.length > 0 ? ` among the created items: ${others.join(', ')}` : '';
      differences.push(`${type} ${name}: expected a new item with ${described(fields)}, but found none${among}`);
    }
  }
  for (const { type, key, names } of onlyFitOf.values()) {
    if (names.length > 1) {
      differences.push(`${type} ${key}: the only created item that fits each of the new items ${names.join(', ')}, and a created item can be only one of them`);
    }
  }
  return { fitting, differences, bindings };
}

/**
 * Every difference between the site before and after a trial that `expected` does not account for, one line
 * each. Anything the scenario does not name must be unchanged, items created or removed included. `words`
 * is how an item reads that appeared or went without being named.
 */
export function siteDifferences(before: SiteState, after: SiteState, expected: SiteExpectation = {}, words: Words = AFTER_A_TRIAL): string[] {
  const { fitting, differences, bindings } = newItems(before, after, expected);
  for (const type of new Set([...Object.keys(before), ...Object.keys(after), ...Object.keys(expected)])) {
    const was = before[type] ?? {};
    const now = after[type] ?? {};
    const items = Object.entries(expected[type] ?? {});
    // The key of an item marked `$new` is a label, which is not looked for on the site: the item is found by its fields.
    const want = Object.fromEntries(items.filter(([, item]) => !isNew(item)));
    for (const key of new Set([...Object.keys(was), ...Object.keys(now), ...Object.keys(want)])) {
      const label = `${type} ${key}`;
      const [itemWas, itemNow, itemWant] = [was[key], now[key], want[key]];
      if (itemWant === 'removed') {
        // An item in the trash counts as removed: that is how WordPress removes most things.
        if (itemWas === undefined) differences.push(`${label}: expected removed, but it was not on the site before`);
        else if (itemNow !== undefined && itemNow.status !== 'trash') differences.push(`${label}: expected removed, but it is still there`);
      } else if (itemNow === undefined) {
        differences.push(itemWas === undefined ? `${label}: expected, but not found` : `${label}: ${words.gone}`);
      } else if (itemWas === undefined && itemWant === undefined) {
        // A created item that fits an item marked `$new` is accounted for: it is that item, or named where the fit is not one to one.
        if (!fitting.get(type)?.has(key)) differences.push(`${label}: ${words.extra}`);
      } else {
        differences.push(...fieldDifferences(itemWas, itemNow, itemWant ?? {}, bindings).map((difference) => `${label}: ${difference}`));
      }
    }
  }
  return differences;
}

/**
 * Every difference between the site as a trial finds it and the start its scenario declares, one line each.
 * The site must be as it was read at its marked start, plus the scenario's starting content. Of a `given`
 * item only the named fields count. Anything else must be as at the marked start: an item that neither
 * names is a difference, and so is one of the marked start that is gone or changed. Starting content holds
 * plain values only, so nothing here is found by its fields or compared by what it contains.
 */
export function startDifferences(markedStart: SiteState, found: SiteState, given: StartingContent = {}): string[] {
  return siteDifferences(markedStart, found, given, BEFORE_A_TRIAL);
}

/**
 * What the site check finds for two readings of a site and the change a scenario declares, which is none
 * for a scenario that expects the site to stay as it is. A trial is checked with it, and so is a scenario
 * that `verify` proves without an agent.
 */
export function siteCheckOf(before: SiteState, after: SiteState, expected: SiteExpectation | undefined): CheckResult {
  const differences = siteDifferences(before, after, expected);
  const asExpected = expected === undefined ? 'The site did not change' : 'The site changed exactly as expected';
  return { check: 'site', pass: differences.length === 0, reason: differences.length > 0 ? differences.join('; ') : asExpected };
}

export const siteChangedAsExpected: Check = ({ scenario, before, after }) => siteCheckOf(before, after, scenario.expect.site);
