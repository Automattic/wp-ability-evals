// The operators of `expect.site`: a key that starts with `$` says that an item or a field's value is more
// than a plain value. The rules of a story file, the site check and `verify` all read them, so how each is
// told apart from a plain value is said once, here.

import { isRecord, isText, isTextList } from '../files/shape.ts';
import type { ExpectedItem, SiteExpectation } from './types.ts';

/** On an item: the agent should create it, and its key in the file is a label. */
export const NEW = '$new';
/** As a field's value: the field's text must contain every text of the list. */
export const CONTAINS = '$contains';

/** Whether a key is an operator's, and not a field's. */
export function isOperator(key: string): boolean {
  return key.startsWith('$');
}

/** Whether what is written for a field is an operator: a mapping with a `$` key is always one, and never a plain value. */
export function isOperatorValue(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && Object.keys(value).some(isOperator);
}

/** Whether `expect.site` marks the item as one the agent should create. */
export function isNew(item: ExpectedItem | 'removed' | undefined): item is ExpectedItem {
  return item !== undefined && item !== 'removed' && item[NEW] === true;
}

/** The fields an expected item names, without the operator that marks it as new. */
export function fieldsOf(item: ExpectedItem): Record<string, unknown> {
  return Object.fromEntries(Object.entries(item).filter(([name]) => !isOperator(name)));
}

/** The texts a field must contain, or nothing when the field is expected to equal a plain value. */
export function containsOf(expected: unknown): string[] | undefined {
  return isRecord(expected) && isTextList(expected[CONTAINS]) ? expected[CONTAINS] : undefined;
}

export const REF = '$ref';
export const MEMBERS = '$members';
type Reference = { $ref: [string, string] };

function isReference(value: unknown): value is Reference {
  return isRecord(value) && Object.keys(value).length === 1 && isTextList(value[REF]) && value[REF].length === 2;
}

/** A single key, or an exact unordered list of keys with at least one reference. */
export function relationship(value: unknown): Reference | (Reference | string)[] | undefined {
  if (isReference(value)) return value;
  const list = isRecord(value) && Object.keys(value).length === 1 ? value[MEMBERS] : undefined;
  if (!Array.isArray(list) || !list.some(isReference) || !list.every((v) => isText(v) || isReference(v))) return undefined;
  if (new Set(list.map((v) => JSON.stringify(v))).size !== list.length) return undefined;
  return list;
}

/** Visit targets first, so even a chain within one entity type can be written or matched in order. */
export function referenceOrder(site: SiteExpectation) {
  const levels: [string, string, ExpectedItem | 'removed'][][] = [];
  const problems: string[] = [];
  const visiting = new Set<string>();
  const depth = new Map<string, number>();
  function visit(type: string, key: string, item: ExpectedItem | 'removed'): number {
    const id = JSON.stringify([type, key]);
    const known = depth.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) {
      problems.push(`Break the reference cycle at expect.site.${type}.${key}`);
      return 0;
    }
    visiting.add(id);
    let level = 0;
    if (item !== 'removed') {
      for (const [field, value] of Object.entries(item)) {
        const link = relationship(value);
        if (!link) continue;
        for (const member of Array.isArray(link) ? link : [link]) {
          if (typeof member === 'string') continue;
          const [target, label] = member[REF];
          const found = site[target]?.[label];
          if (isNew(found)) level = Math.max(level, 1 + visit(target, label, found));
          else problems.push(`expect.site.${type}.${key}.${field} must reference a $new item. Check ${target}.${label}`);
        }
      }
    }
    visiting.delete(id);
    depth.set(id, level);
    (levels[level] ??= []).push([type, key, item]);
    return level;
  }
  for (const [type, items] of Object.entries(site)) {
    for (const [key, item] of Object.entries(items)) visit(type, key, item);
  }
  return { levels, problems };
}
