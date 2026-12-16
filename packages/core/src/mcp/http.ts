import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { createOptOutOsMcpServer, type OptOutOsMcpDeps } from "./server.js";

export const MCP_DEFAULT_MAX_HTTP_BODY_BYTES = 65_536;

export interface StatelessMcpHttpOptions {
  /** Maximum request body size in bytes (CVE-2026-111768 defense-in-depth). Default: 65536 (64 KiB). */
  maxRequestBodySize?: number;
}

/**
 * Handles a single Web-Standard HTTP Request against a fresh, stateless Tier 1
 * OptOutOS `McpServer` instance. Constructing a new server and transport per
 * request eliminates cross-session state leakage (CVE-2026-111767) and bounds
 * per-request memory cleanly.
 */
export async function handleStatelessMcpHttpRequest(
  request: Request,
  deps: OptOutOsMcpDeps,
  options: StatelessMcpHttpOptions = {},
): Promise<Response> {
  const maxRequestBodySize = options.maxRequestBodySize ?? MCP_DEFAULT_MAX_HTTP_BODY_BYTES;
  const server = createOptOutOsMcpServer(deps);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize,
  });

  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } finally {
    await transport.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}
