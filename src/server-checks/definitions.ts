// Says how a site's MCP server presents abilities, for whoever writes a scenario: the definition an agent is
// given is what a scenario evaluates, and it can differ from the ability's source and from site to site. It
// is plain code: the tools are read before it.

import { type LookupTools, lookupToolNames, toolOf } from '../mcp-server.ts';
import type { ListedTool } from './types.ts';

/** What `site definitions` prints, and the abilities that were asked for and that the server has no tool for. */
export interface DefinitionLines {
  lines: string[];
  missing: string[];
}

function onOneLine(text: string | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * The definitions of `abilities` as the server's tools give them, each as JSON under its ability's name: what
 * an agent reads before it chooses and calls the tool. An ability is named as a pack lists it, or by its
 * tool's name. With no ability named, every tool of the server on one line, with its description, to find the
 * abilities an agent could take for one another.
 */
export function definitionLines(tools: ListedTool[], abilities: string[], lookup: LookupTools | undefined): DefinitionLines {
  const lookupTools = new Set(lookupToolNames(lookup));
  const own = tools.filter((tool) => !lookupTools.has(tool.name));
  if (own.length === 0 && tools.length > 0) {
    const names = tools.map((tool) => `\`${tool.name}\``).join(', ');
    return {
      lines: [`The site's MCP server runs abilities through ${names}, so its list of tools shows no ability's definition. Read the ability where it is registered, or run it as one tool per ability.`],
      missing: abilities,
    };
  }
  if (abilities.length === 0) {
    return {
      lines: [
        `The site's MCP server presents ${own.length} ${own.length === 1 ? 'ability' : 'abilities'} as tools. A tool is named after its ability, with \`/\` written as \`-\`.`,
        ...own.map((tool) => `  ${tool.name}: ${onOneLine(tool.description) || '(no description)'}`),
      ],
      missing: [],
    };
  }
  const byName = new Map(own.map((tool) => [tool.name, tool]));
  const lines: string[] = [];
  const missing: string[] = [];
  for (const ability of abilities) {
    const tool = byName.get(toolOf(ability));
    if (tool === undefined) {
      missing.push(ability);
      continue;
    }
    const { name, ...definition } = tool;
    lines.push(`${ability} (tool \`${name}\`), as the site's MCP server presents it:`, JSON.stringify(definition, null, 2));
  }
  if (missing.length > 0) {
    lines.push(
      `The site's MCP server has no tool for: ${missing.join(', ')}. Name an ability as its pack lists it, such as \`namespace/name\`. Without a name, this command lists every tool of the server. An ability that is not there can't be run on this site.`,
    );
  }
  return { lines, missing };
}
