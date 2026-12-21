// What `ran` reports. A proof needs no agent, so it never shows whether agents were given a scenario as it is
// written now: only saved trials show that. `ran` finds the scenarios added or changed since a commit and
// says which of them every agent has run, so that a scenario no agent has run is not shared by mistake.

import type { Scenario } from '../scenarios/types.ts';

/** How a project's scenarios differ from those of an earlier commit. */
export interface ChangedScenarios {
  /** The commit the project is compared with: where the current branch left the commit that was named. */
  base: string;
  /** Scenarios the base does not have, or has with another request, kind, starting content or expectation. */
  changed: Scenario[];
  /** Ids of scenarios the base has and the project's packs no longer have. */
  removed: string[];
}

/** One saved trial that was judged and ran a scenario as it is now. */
export interface SavedTrial {
  scenarioId: string;
  /** The site of the trial's run. */
  site: string;
  /** The name of the run's folder in the results folder. */
  run: string;
  agent: string;
  pass: boolean;
}

/** The judged trials one agent has of a scenario as it is now, on one site. */
export interface AgentTrials {
  agent: string;
  trials: number;
  passed: number;
}

/** The judged trials of a scenario as it is now on one site, from every ended run on it. */
export interface SiteTrials {
  site: string;
  /** The run folders the trials are in, the oldest first. */
  runs: string[];
  /** One entry per agent of the project's settings, in their order, also for an agent with no trial. */
  agents: AgentTrials[];
  /** True when every agent has at least the settings' number of trials on this site. */
  complete: boolean;
}

/** What the saved trials show about one changed scenario. */
export interface RanScenario {
  scenarioId: string;
  /** Each site with a judged trial of the scenario as it is now. */
  sites: SiteTrials[];
  /** True when on at least one site every agent ran it the settings' number of times. Trials on different sites do not add up. */
  ran: boolean;
}
