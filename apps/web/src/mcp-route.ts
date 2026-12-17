import { createHash, timingSafeEqual } from "node:crypto";
import type { Hono } from "hono";
import {
  MCP_DEFAULT_MAX_HTTP_BODY_BYTES,
  handleStatelessMcpHttpRequest,
  readAppEnv,
  type AbrogareMcpDeps,
} from "@abrogare/core";

export const MCP_MIN_BEARER_TOKEN_LENGTH = 32;
export const MCP_MAX_ALLOWED_BODY_BYTES = 262_144;

export interface McpHttpConfig {
  enabled: boolean;
  token: string | null;
  maxBodyBytes: number;
}

function parseBoolFlag(raw: string | undefined): boolean {
  if (!raw) return false;
  const v = raw.trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

export function parseMcpHttpConfig(env: NodeJS.ProcessEnv = process.env): McpHttpConfig {
  const enabled = parseBoolFlag(readAppEnv("MCP_ENABLED", env));
  const rawToken = readAppEnv("MCP_TOKEN", env)?.trim() || null;
  const parsedBytes = Number.parseInt(readAppEnv("MCP_MAX_BODY_BYTES", env) ?? "", 10);
  const maxBodyBytes =
    Number.isFinite(parsedBytes) &&
    parsedBytes >= 1024 &&
    parsedBytes <= MCP_MAX_ALLOWED_BODY_BYTES
      ? parsedBytes
      : MCP_DEFAULT_MAX_HTTP_BODY_BYTES;
  return { enabled, token: rawToken, maxBodyBytes };
}

function sha256Bytes(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Verifies an HTTP `Authorization: Bearer <token>` header against the expected
 * MCP bearer token using constant-time SHA-256 digest comparison (avoids both
 * timing side-channels and token-length leakage).
 */
export function verifyMcpBearerToken(
  authHeader: string | undefined,
  expectedToken: string | null,
): boolean {
  if (!authHeader || !expectedToken || expectedToken.length < MCP_MIN_BEARER_TOKEN_LENGTH) {
    return false;
  }
  const spaceIdx = authHeader.indexOf(" ");
  if (spaceIdx <= 0) return false;
  const scheme = authHeader.slice(0, spaceIdx).trim().toLowerCase();
  if (scheme !== "bearer") return false;
  const provided = authHeader.slice(spaceIdx + 1).trim();
  if (!provided) return false;
  return timingSafeEqual(sha256Bytes(provided), sha256Bytes(expectedToken));
}

async function readBoundedBody(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; body: Uint8Array } | { ok: false }> {
  const clHeader = request.headers.get("content-length");
  if (clHeader !== null) {
    const declared = Number.parseInt(clHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false };
    }
  }

  const stream = request.body;
  if (!stream) {
    return { ok: true, body: new Uint8Array(0) };
  }

  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return { ok: false };
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, body: combined };
}

/**
 * Mounts the opt-in, Bearer-authenticated, stateless Tier 1 MCP Streamable HTTP
 * endpoint at `/mcp` (Spec 004 AC-5). OFF by default (`404`); never accepts Web
 * UI session cookies; constructs a fresh `McpServer` + transport per request.
 */
export function registerMcpRoute(
  app: Hono,
  resolveDeps: () => AbrogareMcpDeps,
  configOverride?: Partial<McpHttpConfig>,
): void {
  const resolveConfig = (): McpHttpConfig => {
    const fromEnv = parseMcpHttpConfig(process.env);
    if (!configOverride) return fromEnv;
    return {
      enabled: configOverride.enabled ?? fromEnv.enabled,
      token: configOverride.token !== undefined ? configOverride.token : fromEnv.token,
      maxBodyBytes: configOverride.maxBodyBytes ?? fromEnv.maxBodyBytes,
    };
  };

  app.all("/mcp", async (c) => {
    c.header("Cache-Control", "no-store");
    const cfg = resolveConfig();

    if (!cfg.enabled) {
      return c.json({ error: "Not found" }, 404);
    }

    if (!cfg.token || cfg.token.length < MCP_MIN_BEARER_TOKEN_LENGTH) {
      return c.json(
        {
          error:
            "MCP HTTP endpoint is misconfigured: ABROGARE_MCP_TOKEN must be at least 32 characters.",
        },
        503,
      );
    }

    const authHeader = c.req.header("authorization");
    if (!verifyMcpBearerToken(authHeader, cfg.token)) {
      c.header("WWW-Authenticate", 'Bearer realm="abrogare-mcp"');
      return c.json({ error: "Unauthorized. Valid MCP Bearer token required." }, 401);
    }

    const method = c.req.method.toUpperCase();
    if (method !== "POST") {
      c.header("Allow", "POST");
      return c.json(
        { error: "Method not allowed. Abrogare /mcp operates in stateless POST mode." },
        405,
      );
    }

    const bounded = await readBoundedBody(c.req.raw, cfg.maxBodyBytes);
    if (!bounded.ok) {
      return c.json(
        { error: `Payload too large. Maximum MCP request body is ${cfg.maxBodyBytes} bytes.` },
        413,
      );
    }

    const headers = new Headers(c.req.raw.headers);
    headers.delete("authorization");
    headers.delete("cookie");
    const forwarded = new Request(c.req.raw.url, {
      method: "POST",
      headers,
      body: Buffer.from(bounded.body),
    });

    const response = await handleStatelessMcpHttpRequest(forwarded, resolveDeps(), {
      maxRequestBodySize: cfg.maxBodyBytes,
    });
    const finalHeaders = new Headers(response.headers);
    finalHeaders.set("Cache-Control", "no-store");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: finalHeaders,
    });
  });
}
