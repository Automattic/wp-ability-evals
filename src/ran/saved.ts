// Reads, from the results folder, the saved trials that ran given scenarios as they are now. Only the trials
// of those scenarios are opened, so a results folder with many runs stays quick to read.

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { runFilePath } from '../results/read.ts';
import type { RunFile, TrialFile } from '../results/types.ts';
import type { Scenario } from '../scenarios/types.ts';
import { contentOf } from './changed.ts';
import type { SavedTrial } from './types.ts';

const RUN_FILE = 'run.json';

/**
 * Every saved trial that was judged and whose scenario, as its file holds it, is one of `scenarios` as it is
 * now. A trial that could not be judged or was not run shows nothing about a scenario, and neither does one
 * of a run that did not end: its folder has no `run.json`, so its site is not known. A trial that the folder
 * holds twice, as after `merge` copied its file into a merged run, is one trial.
 */
export async function savedTrialsOf(scenarios: Scenario[], resultsDir: string): Promise<SavedTrial[]> {
  // With no scenario to look for, no saved run is opened: one that can't be read then stops nothing.
  if (scenarios.length === 0 || !existsSync(resultsDir)) return [];
  const content = new Map(scenarios.map((scenario) => [scenario.id, contentOf(scenario)]));
  const found: SavedTrial[] = [];
  // `merge` copies a trial's file as it is, and no two trials have the same file: it holds what the agent did and how long it took.
  const seen = new Set<string>();
  const folders = (await readdir(resultsDir, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  for (const folder of folders) {
    // `runFilePath` gives no path for a file that is missing or that leads out of the run's folder.
    const runFile = runFilePath(resultsDir, folder, RUN_FILE);
    if (runFile === undefined) continue;
    const saved = JSON.parse(await readFile(runFile, 'utf8')) as RunFile;
    for (const { scenarioId, agent, error, notRun, pass, file } of saved.trials) {
      if (!content.has(scenarioId) || error !== undefined || notRun !== undefined) continue;
      const trialFile = runFilePath(resultsDir, folder, file);
      if (trialFile === undefined) continue;
      const text = await readFile(trialFile, 'utf8');
      const copy = createHash('sha256').update(text).digest('hex');
      if (seen.has(copy)) continue;
      seen.add(copy);
      const trial = JSON.parse(text) as TrialFile;
      if (contentOf(trial.scenario) === content.get(scenarioId)) found.push({ scenarioId, site: saved.site, run: folder, agent, pass });
    }
  }
  return found;
}
