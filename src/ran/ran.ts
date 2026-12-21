// Decides, from saved trials, which changed scenarios every agent has run, and says it in lines a person or
// an agent can act on. It is plain code: reading git and the results folder happens before it.

import type { Scenario } from '../scenarios/types.ts';
import type { ChangedScenarios, RanScenario, SavedTrial, SiteTrials } from './types.ts';

function counted(count: number, noun: string, plural = `${noun}s`): string {
  return `${count} ${count === 1 ? noun : plural}`;
}

/**
 * What the saved trials show about each scenario. A scenario ran when, on one site, every agent has at least
 * `trials` judged trials of it as it is now. Whether those trials passed is not asked: a scenario that fails
 * because of an ability was still run.
 */
export function ranScenarios(scenarios: Scenario[], saved: SavedTrial[], agents: string[], trials: number): RanScenario[] {
  return scenarios.map(({ id }) => {
    const own = saved.filter((trial) => trial.scenarioId === id);
    const sites: SiteTrials[] = [...new Set(own.map((trial) => trial.site))].map((site) => {
      const onSite = own.filter((trial) => trial.site === site);
      const tallies = agents.map((agent) => {
        const byAgent = onSite.filter((trial) => trial.agent === agent);
        return { agent, trials: byAgent.length, passed: byAgent.filter((trial) => trial.pass).length };
      });
      return { site, runs: [...new Set(onSite.map((trial) => trial.run))].sort(), agents: tallies, complete: tallies.every((tally) => tally.trials >= trials) };
    });
    return { scenarioId: id, sites, ran: sites.some((site) => site.complete) };
  });
}

function siteLine({ site, runs, agents }: SiteTrials): string {
  const tallies = agents.map(({ agent, trials, passed }) => `${agent} ${passed} of ${counted(trials, 'trial')} passed`).join(', ');
  return `on ${site}: ${tallies} (${runs.length === 1 ? 'run' : 'runs'} ${runs.join(', ')})`;
}

/**
 * The lines `ran` prints: each changed scenario with the trials found for it, the scenarios that were
 * removed, then what is missing and the command that runs it. `since` is the commit as the person named it.
 */
export function ranLines({ base, removed }: ChangedScenarios, results: RanScenario[], agents: string[], trials: number, since: string): string[] {
  const compared = `${since} (compared with ${base.slice(0, 7)}, where this branch left it)`;
  const lines: string[] = [];
  if (results.length === 0) {
    lines.push(`No scenario was added or changed since ${compared}.`);
  } else {
    lines.push(`${counted(results.length, 'scenario')} added or changed since ${compared}:`);
    for (const { scenarioId, sites, ran } of results) {
      const complete = sites.filter((site) => site.complete);
      const shown = ran ? complete : sites;
      const found = shown.length === 0 ? 'no saved trial that was judged ran it as it is now' : shown.map(siteLine).join('; ');
      lines.push(`  ${ran ? 'ran    ' : 'NOT RUN'}  ${scenarioId}  ${found}`);
    }
  }
  if (removed.length > 0) {
    lines.push(`Note: ${counted(removed.length, 'scenario')} of ${since} ${removed.length === 1 ? 'is' : 'are'} no longer in the packs: ${removed.join(', ')}. Say what covers ${removed.length === 1 ? 'its story' : 'their stories'} now when sharing the change.`);
  }
  const missing = results.filter((result) => !result.ran);
  if (missing.length === 0) {
    if (results.length > 0) lines.push(`Every one was run as it is now by ${agents.join(' and ')}, ${counted(trials, 'trial')} each on one site. That it ran says nothing on whether it passed: read the trials.`);
    return lines;
  }
  const filters = missing.map((result) => `--filter ${result.scenarioId}`).join(' ');
  lines.push(
    `${missing.length} of ${counted(results.length, 'scenario')} ${missing.length === 1 ? 'was' : 'were'} not run as ${missing.length === 1 ? 'it is' : 'they are'} now by every agent, ${counted(trials, 'trial')} each on one site. No agent has shown that such a scenario can be done or failed as written, so it is not ready to share.`,
    `Run ${missing.length === 1 ? 'it' : 'them'} on a site whose packs have ${missing.length === 1 ? 'it' : 'them'}: \`wp-ability-evals run --site <name> ${agents.map((agent) => `--agent ${agent}`).join(' ')} ${filters}\`. That spends the agents' plan or API credit. Read the results, then run this command again.`,
    'A trial counts when it was judged, passed or failed. One that could not be judged or was not run does not, and neither does a trial of a run that did not end or of the scenario as it was before it changed.',
  );
  return lines;
}
