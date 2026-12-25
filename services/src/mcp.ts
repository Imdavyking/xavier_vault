import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { json, runTool, tools } from './tools.ts';

const server = new McpServer({ name: 'xavier', version: '1.0.0' });

for (const [name, tool] of Object.entries(tools)) {
  server.registerTool(name, { description: tool.description, inputSchema: tool.schema }, async (input: unknown) => {
    try {
      return { content: [{ type: 'text' as const, text: json(await runTool(name, input ?? {})) }] };
    } catch (error) {
      return { content: [{ type: 'text' as const, text: (error as Error).message }], isError: true };
    }
  });
}

await server.connect(new StdioServerTransport());
