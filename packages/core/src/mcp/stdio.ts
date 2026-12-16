import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { createOptOutOsMcpServer, type OptOutOsMcpDeps } from "./server.js";

/**
 * Starts the OptOutOS Tier 1 PII-free MCP server over process stdin/stdout
 * (zero open network ports). Operational logs must go to stderr only so stdout
 * remains strictly valid JSON-RPC 2.0 frames.
 */
export async function startOptOutOsStdioMcpServer(deps: OptOutOsMcpDeps): Promise<{
  close: () => Promise<void>;
}> {
  const server = createOptOutOsMcpServer(deps);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  return {
    close: async () => {
      await server.close();
      await transport.close();
    },
  };
}
