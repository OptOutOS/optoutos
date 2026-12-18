# Abrogare Model Context Protocol (MCP) Server

Abrogare includes a **Tier 1, strictly PII-free** [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server so local AI assistants (Hermes Agent, Claude Desktop, and other MCP clients) can monitor household broker coverage, inspect non-PII audit logs, run search-only due checks, and triage broker email replies **without ever seeing household PII or gaining authority to submit opt-outs or send emails**.

## Privacy & Security Boundary

Abrogare enforces a hard two-tier boundary for AI integrations (Spec `004`):

- **Tier 1 (shipped, default-safe, zero PII):**
  - Household members are mapped deterministically to opaque keys (`person_1`, `person_2`, ...) and 8-character reference prefixes — never real names, emails, phones, addresses, dates of birth, notes, or full UUIDs.
  - Email request status strips `replyAlias`, `messageId`, `lastReplyMessageId`, and `brokerTicketId`.
  - Check results return aggregate counts and coarse score bands (`high`, `medium`, `low`, `none`) — never candidate names, ages, locations, relatives, or person-bearing listing URLs.
  - `abrogare_run_due_checks` hardcodes `dryRun: true` and never calls `adapter.optOut()` or sends emails.
  - Every tool response passes through `assertNoPiiInMcpOutput()`, which inspects the serialized output against every personal identifier and vault credential in the unlocked household store (plus any email address outside registered broker compliance addresses) and fails closed with `pii_boundary_blocked` if any PII token appears.
- **Tier 2 (intentionally excluded from MCP):**
  - Candidate match review, opt-out submission, removal-email sending, household PII editing, and credential/settings changes remain exclusively in the local HTTPS Web UI.

## Exposed Tools (Tier 1)

| Tool | Works while locked? | Purpose |
| --- | --- | --- |
| `abrogare_list_brokers` | Yes | Lists registered Tier A broker adapters (capabilities, compliance emails, cadence) plus safe aggregate Tier B / custom `catalogSummary` counts. |
| `abrogare_get_system_status` | Yes | Reports vault lock state, built-in/external solver readiness, and boolean SMTP/IMAP readiness (no URLs or secrets). |
| `abrogare_get_dashboard_summary` | No (`vault_locked`) | Summarizes per-opaque-person Tier A broker coverage, due checks, aggregate Tier B / custom `registryRequests` counts, overdue statutory email deadlines, and non-PII built-in `scheduler` status + `duePairsCount`. |
| `abrogare_get_audit_log` | Yes (with log path) | Reads recent entries from the non-PII `.runs.jsonl` audit log using opaque person keys (redacting any `custom-*` broker slug to `"custom_broker"`). |
| `abrogare_run_due_checks` | No (`vault_locked`) | Runs search-only (`dryRun: true`) due checks and returns candidate counts + confidence bands only. |
| `abrogare_sync_email_replies` | No (`vault_locked`) | Polls configured IMAPS inbox and returns non-PII request state transitions keyed by `personKey`, `brokerId`, and `ref`. |

## Transport 1: Local `stdio` (`abrogare-mcp`, Recommended)

`abrogare-mcp` communicates strictly over `stdin`/`stdout` with **zero open network ports**. Pass vault credentials strictly via environment variables (CLI flags such as `--passphrase` or `--token` are rejected).

### Example MCP Client Configuration (Hermes / Claude Desktop)

With Bitwarden Secrets Manager (recommended):

```json
{
  "command": "node",
  "args": ["/path/to/abrogare/apps/web/dist/mcp-cli.js"],
  "env": {
    "BWS_ACCESS_TOKEN": "${BWS_ACCESS_TOKEN}",
    "ABROGARE_BWS_SECRET_ID": "${ABROGARE_BWS_SECRET_ID}"
  }
}
```

With a local AES-256-GCM household store:

```json
{
  "command": "node",
  "args": ["/path/to/abrogare/apps/web/dist/mcp-cli.js", "--store", "/path/to/household.enc.json"],
  "env": {
    "ABROGARE_PASSPHRASE": "${ABROGARE_PASSPHRASE}"
  }
}
```

If neither unlock env var is set, `abrogare-mcp` starts cleanly in locked mode where `abrogare_list_brokers` and `abrogare_get_system_status` remain available and vault tools fail closed with `vault_locked`.

## Transport 2: Opt-In HTTPS Streamable HTTP (`POST /mcp`, for LAN / Docker)

For remote or LAN Docker deployments running `@abrogare/web`, an optional stateless Streamable HTTP MCP endpoint is available at `POST /mcp`. It is **OFF by default** (`404 Not Found`).

### Enabling `/mcp` Safely

Set **both** environment variables:

```bash
ABROGARE_MCP_ENABLED=1
ABROGARE_MCP_TOKEN="$(openssl rand -hex 32)"   # Required: >= 32 characters
```

### Hardening Controls Enforced on `/mcp`

- **Off by default:** Returns `404` unless `ABROGARE_MCP_ENABLED=1`.
- **Fail-closed token requirement:** Returns `503` if enabled with a missing or `< 32`-character token.
- **Dedicated Bearer authentication:** Requires `Authorization: Bearer <ABROGARE_MCP_TOKEN>` verified via constant-time SHA-256 digest comparison (`401` otherwise). Never accepts Web UI session cookies (`Path=/api`).
- **Stateless per-request isolation:** Constructs a fresh `McpServer` and `WebStandardStreamableHTTPServerTransport` per HTTP request and closes both in `finally` (eliminates cross-session state leakage per `CVE-2026-111767`).
- **Bounded request & tool inputs:** Built on `@modelcontextprotocol/server >= 2.5.0` with `maxToolInputElements: 1000` and a strict `64 KiB` (`ABROGARE_MCP_MAX_BODY_BYTES`) request body cap (`413 Payload Too Large`, mitigating `CVE-2026-111768`).
- **HTTPS by default:** Inherits `@abrogare/web`'s TLS termination and `Cache-Control: no-store` headers.
