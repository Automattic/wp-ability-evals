// Finds the scenarios a project added, changed or removed since an earlier commit, by reading that commit's
// story files from git. What counts as a scenario's content is decided here, in one place, because the saved
// trials are compared with it too.

import { posix, relative } from 'node:path';
import { NotComparedError, messageOf } from '../errors.ts';
import { parseYaml } from '../files/read.ts';
import { isRecord, isText } from '../files/shape.ts';
import type { Pack } from '../packs/types.ts';
import { run } from '../process.ts';
import { storyFileName, withStoryGiven } from '../scenarios/load.ts';
import type { Scenario, StartingContent } from '../scenarios/types.ts';
import type { ChangedScenarios } from './types.ts';

const SCENARIOS_FOLDER = 'scenarios';

/** The value with the keys of every mapping in it sorted, so that two files that say the same compare equal. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])]));
}

/**
 * What agents and checks get of a scenario, as one text to compare: its request, kind, starting content and
 * expectation. Its `state` and `reason` are left out, because they say what a failure means and change
 * nothing an agent is given or a check reads.
 */
export function contentOf(scenario: Scenario): string {
  const { state: _state, reason: _reason, ...content } = scenario;
  return JSON.stringify(sorted(content));
}

/** The scenarios of a story file's content at the base, each with its story's `given`. A file that is not a story file has none. */
function scenariosIn(text: string): Scenario[] {
  let content: unknown;
  try {
    content = parseYaml(text);
  } catch {
    return [];
  }
  if (!isRecord(content) || !Array.isArray(content.scenarios)) return [];
  const given = isRecord(content.given) ? (content.given as StartingContent) : undefined;
  return content.scenarios.filter((item): item is Scenario => isRecord(item) && isText(item.id)).map((scenario) => withStoryGiven(scenario, given));
}

/**
 * The scenarios of `packs` that the commit where the current branch left `since` does not have as they are
 * now, and the ids it has that the packs no longer have. The project's files are read as they are on disk,
 * committed or not. A pack outside the repository is left out: nothing in it can have changed here. A pack
 * is read at the base from the folder it is in now, so one that was moved since has only new scenarios.
 * Throws `NotComparedError` when git can't name that commit.
 */
export async function changedSince(packs: Pick<Pack, 'dir' | 'scenarios'>[], since: string, projectDir: string): Promise<ChangedScenarios> {
  const git = (args: string[], cwd: string, verbatim = false): Promise<string> => run('git', args, { cwd, verbatim });
  let root: string;
  let base: string;
  try {
    root = await git(['rev-parse', '--show-toplevel'], projectDir);
    base = await git(['merge-base', since, 'HEAD'], root);
  } catch (error) {
    throw new NotComparedError(since, messageOf(error));
  }

  const inRepository = packs.filter((pack) => !relative(root, pack.dir).startsWith('..'));
  const before = new Map<string, string>();
  for (const pack of inRepository) {
    // Joined, so that a pack in the repository's own folder gives `scenarios/` and not `/scenarios/`.
    const folder = `${posix.join(relative(root, pack.dir).replaceAll('\\', '/'), SCENARIOS_FOLDER)}/`;
    // Nothing is listed for a folder the base does not have: every scenario of that pack is new. `-z` gives
    // each path as it is: without it git puts a path with other than plain letters in quotes. Only the files
    // that are story files on disk count, so a file that was hidden at the base had no scenario there.
    const files = (await git(['ls-tree', '-z', '--name-only', base, '--', folder], root)).split('\0').filter((file) => storyFileName(posix.basename(file)) !== undefined);
    for (const file of files) {
      // As it is, because the blank lines a file ends with can be part of its last value.
      for (const scenario of scenariosIn(await git(['show', `${base}:${file}`], root, true))) before.set(scenario.id, contentOf(scenario));
    }
  }

  const now = inRepository.flatMap((pack) => pack.scenarios);
  const ids = new Set(now.map((scenario) => scenario.id));
  return {
    base,
    changed: now.filter((scenario) => before.get(scenario.id) !== contentOf(scenario)),
    removed: [...before.keys()].filter((id) => !ids.has(id)),
  };
}
