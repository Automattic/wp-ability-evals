// Reads, from the results folder, the saved trials that ran given scenarios as they are now. Only the trials
// of those scenarios are opened, so a results folder with many runs stays quick to read.

import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { RunFile, TrialFile } from '../results/types.ts';
import type { Scenario } from '../scenarios/types.ts';
import { contentOf } from './changed.ts';
import type { SavedTrial } from './types.ts';

const RUN_FILE = 'run.json';

/**
 * Every saved trial that was judged and whose scenario, as its file holds it, is one of `scenarios` as it is
 * now. A trial that could not be judged or was not run shows nothing about a scenario, and neither does one
 * of a run that did not end: its folder has no `run.json`, so its site is not known.
 */
export async function savedTrialsOf(scenarios: Scenario[], resultsDir: string): Promise<SavedTrial[]> {
  if (!existsSync(resultsDir)) return [];
  const content = new Map(scenarios.map((scenario) => [scenario.id, contentOf(scenario)]));
  const found: SavedTrial[] = [];
  const folders = (await readdir(resultsDir, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  for (const folder of folders) {
    const runFile = join(resultsDir, folder, RUN_FILE);
    if (!existsSync(runFile)) continue;
    const saved = JSON.parse(await readFile(runFile, 'utf8')) as RunFile;
    for (const { scenarioId, agent, error, notRun, pass, file } of saved.trials) {
      if (!content.has(scenarioId) || error !== undefined || notRun !== undefined) continue;
      const trialFile = join(resultsDir, folder, file);
      if (!existsSync(trialFile)) continue;
      const trial = JSON.parse(await readFile(trialFile, 'utf8')) as TrialFile;
      if (contentOf(trial.scenario) === content.get(scenarioId)) found.push({ scenarioId, site: saved.site, run: folder, agent, pass });
    }
  }
  return found;
}
