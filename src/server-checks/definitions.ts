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
 * abilities an agent could take for one another: the tools that are abilities, then the lookup tools, each
 * with what it does. An ability behind lookup tools has no definition in the list, so it is named as missing.
 */
export function definitionLines(tools: ListedTool[], abilities: string[], lookup: LookupTools | undefined): DefinitionLines {
  const runs = new Set(lookup?.runTools.map((one) => one.tool));
  const lookupNames = new Set(lookupToolNames(lookup));
  const own = tools.filter((tool) => !lookupNames.has(tool.name));
  const behind = tools.filter((tool) => lookupNames.has(tool.name));
  const described = (tool: ListedTool): string => onOneLine(tool.description) || '(no description)';

  if (abilities.length === 0) {
    const ownLines = [
      `The site's MCP server presents ${own.length} ${own.length === 1 ? 'ability' : 'abilities'} as tools. A tool is named after its ability, with \`/\` written as \`-\`.`,
      ...own.map((tool) => `  ${tool.name}: ${described(tool)}`),
    ];
    const lookupLines = [
      `${own.length === 0 ? 'The site\'s MCP server has' : 'It also has'} ${behind.length} lookup ${behind.length === 1 ? 'tool' : 'tools'}, which find, describe or run abilities that have no tool of their own. The list of tools shows no definition of such an ability: read it where it is registered.`,
      ...behind.map((tool) => `  ${tool.name} (${runs.has(tool.name) ? 'runs abilities' : 'finds or describes abilities'}): ${described(tool)}`),
    ];
    return { lines: [...(own.length > 0 || behind.length === 0 ? ownLines : []), ...(behind.length > 0 ? lookupLines : [])], missing: [] };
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
    const named = 'Name an ability as its pack lists it, such as `namespace/name`. Without a name, this command lists every tool of the server.';
    const lookupNamesText = behind.map((tool) => `\`${tool.name}\``).join(', ');
    lines.push(
      behind.length === 0
        ? `The site's MCP server has no tool for: ${missing.join(', ')}. ${named} An ability that is not there can't be run on this site.`
        : `The site's MCP server has no tool of its own for: ${missing.join(', ')}. ${named} The server also has the lookup ${behind.length === 1 ? 'tool' : 'tools'} ${lookupNamesText}, so such an ability may still be there, without a definition in the list of tools: read it where it is registered.`,
    );
  }
  return { lines, missing };
}
