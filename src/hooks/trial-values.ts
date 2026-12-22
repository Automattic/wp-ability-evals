// Bind only authored request and answer text. Never interpret site readings or agent output.
import { SiteNotPreparedError } from '../errors.ts';
import type { Scenario } from '../scenarios/types.ts';
import type { Site } from '../sites/types.ts';
import type { TrialValueResolver } from './types.ts';

const MARKER = '{{trial:';

export function needsTrialValues({ request, expect: { answer } }: Scenario): boolean {
  return [request, answer?.rubric, answer?.reference, answer?.wrong, ...(answer?.contains ?? [])].some(text => text?.includes(MARKER));
}

export async function resolveTrialValues(scenario: Scenario, site: Site, resolve?: TrialValueResolver): Promise<Scenario> {
  if (!needsTrialValues(scenario)) return scenario;
  const values = new Map<string, string>();

  async function lookup(token: string, match: RegExpExecArray): Promise<string> {
    const [, name, type, key] = match;
    const entity = type && key ? { type, key } : undefined;
    const given = scenario.given ?? {};
    if (entity && (!Object.hasOwn(given, entity.type) || !Object.hasOwn(given[entity.type]!, entity.key))) {
      throw new SiteNotPreparedError(`${token} must name an item declared in given`);
    }
    if (!resolve) throw new SiteNotPreparedError(`Set resolveTrialValue in evals.config.ts to supply ${token}`);
    const matches = await resolve({ site, name: name!, entity });
    if (!Array.isArray(matches) || matches.length !== 1 || typeof matches[0] !== 'string' || !matches[0].trim() || matches[0].includes(MARKER)) {
      throw new SiteNotPreparedError(`Missing, ambiguous or unresolved value for ${token}. Return exactly one non-empty string from resolveTrialValue`);
    }
    return matches[0];
  }

  async function bind(text: string): Promise<string> {
    const [literal = '', ...parts] = text.split(MARKER);
    let result = literal;
    for (const part of parts) {
      const match = /^([\w-]+)(?::([\w-]+):([^{}:]+))?\}\}/.exec(part);
      if (!match) throw new SiteNotPreparedError('Malformed trial reference. Use {{trial:name}} or {{trial:name:type:key}}');
      const token = MARKER + match[0];
      let value = values.get(token);
      if (value === undefined) {
        value = await lookup(token, match);
        values.set(token, value);
      }
      result += value + part.slice(match[0].length);
    }
    return result;
  }

  const request = await bind(scenario.request);
  const answer = scenario.expect.answer;
  if (!answer) return { ...scenario, request };
  const bound = { ...answer };
  for (const field of ['rubric', 'reference', 'wrong'] as const) {
    if (answer[field] !== undefined) bound[field] = await bind(answer[field]);
  }
  if (answer.contains) {
    bound.contains = [];
    for (const text of answer.contains) bound.contains.push(await bind(text));
  }
  return { ...scenario, request, expect: { ...scenario.expect, answer: bound } };
}
