# Running OptOutOS in Docker / Rancher Desktop

OptOutOS ships a multi-stage `Dockerfile` and `compose.yml` designed for
single-host self-hosting on **Rancher Desktop**, **Docker Desktop**, Linux
Docker hosts, or **Synology Container Manager**.

The image is built on `mcr.microsoft.com/playwright:v1.66.0-noble`
(multi-arch `amd64` and `arm64`), includes the matching Playwright Chromium
binary and the SHA-256-verified Bitwarden Secrets Manager CLI (`bws` v2.1.0),
and runs strictly as the non-root `pwuser` with Chromium's sandbox intact.

## Quick start (HTTPS + encrypted store by default)

```bash
docker compose up -d --build
```

Open **https://127.0.0.1:4173** in your browser. On first launch:
- **Encryption in transit:** OptOutOS automatically generates and persists an
  ECDSA P-256 self-signed TLS certificate in `/data/tls/server.crt` +
  `server.key` (valid 365 days, auto-renewed within 30 days of expiry or when
  new SANs are added). Accept the one-time browser warning (or bring a
  Let's Encrypt / internal-CA certificate as shown below).
- **Encryption at rest:** Choose a passphrase to initialize
  `/data/household.enc.json` (`AES-256-GCM` + `scrypt`) inside the
  `optoutos-data` Docker volume, or connect Bitwarden Secrets Manager.

> **Why Rancher Desktop / home NAS works — and why cloud VPS/Kubernetes does not:**
> People-search brokers aggressively block datacenter IP ranges. Running
> OptOutOS on your workstation or home NAS keeps requests on your residential
> IP and avoids exposing household PII to shared infrastructure.

## Out-of-container config & zero-breakage upgrades

OptOutOS keeps **all persistent state outside the container image**:

1. **Encrypted household store, Web UI settings, audit logs, and TLS certs** all live under `/data` (`household.enc.json`, `household.enc.json.runs.jsonl`, and `/data/tls/`). Settings changed in the Web UI **Settings** modal are encrypted inside `household.enc.json`, so container rebuilds never lose them.
2. **Host-specific deployment config** (bind-mounted data directory, LAN publish host/port, `OPTOUTOS_ALLOWED_ORIGIN`, solver URLs, `BWS_ACCESS_TOKEN`) belongs in an untracked, `chmod 600` `.env` file beside `compose.yml` (copy from `.env.example`).
   - By default `compose.yml` mounts the named `optoutos-data` Docker volume at `/data`.
   - Set `OPTOUTOS_DATA_DIR=/path/to/your/data` in `.env` to bind-mount an existing NAS/host directory instead — no forked `compose.nas.yml` required.
   - If you also need extra host-specific Compose keys (such as an external Docker network to reach an already-running FlareSolverr container, or a read-only `/certs` mount), place only those overrides in an untracked `compose.override.yml`, which Docker Compose automatically merges on top of `compose.yml`.

With `.env` (and optional `compose.override.yml`) in place, upgrading OptOutOS using the prebuilt multi-arch GHCR image (`ghcr.io/optoutos/optoutos:latest`, or a commit-pinned `sha-<7char>` tag) is:

```bash
docker compose pull
docker compose up -d
```

*(Or build locally from source with `git pull --ff-only && docker compose up -d --build`.)*

### Verifying image provenance & signatures

Every published GHCR multi-arch OCI digest is signed with **keyless Sigstore Cosign** (GitHub Actions OIDC + Rekor transparency log) and carries a **GitHub SLSA build provenance attestation**:

```bash
# Verify SLSA provenance with GitHub CLI
gh attestation verify oci://ghcr.io/optoutos/optoutos:latest --owner OptOutOS

# Verify keyless Cosign signature
cosign verify ghcr.io/optoutos/optoutos:latest \
  --certificate-identity-regexp='^https://github\.com/OptOutOS/optoutos/\.github/workflows/publish-ghcr\.yml@refs/(heads/main|tags/v.*)$' \
  --certificate-oidc-issuer='https://token.actions.githubusercontent.com'
```

## Bitwarden Secrets Manager mode (recommended)

Pass `BWS_ACCESS_TOKEN` and `OPTOUTOS_BWS_SECRET_ID` at runtime (via your
shell environment or an untracked, `chmod 600` `.env` file — never bake
secrets into the image):

```bash
BWS_ACCESS_TOKEN=... OPTOUTOS_BWS_SECRET_ID=... docker compose up -d --build
```

In BWS mode, your encrypted household record never touches the container's
disk; only the non-PII `.runs.jsonl` audit log is written to `/data`.

## Built-in anti-bot solver & optional FlareSolverr sidecar

OptOutOS ships with a **built-in on-demand `patchright` solver** enabled out of
the box (`OPTOUTOS_BUILTIN_SOLVER=1` default). The container image includes
`Xvfb` and reuses `/ms-playwright` Chromium — no extra sidecar containers or
idle RAM are needed for `thatsthem`, `advancedbackgroundchecks`, `beenverified`,
`searchpeoplefree`, `spokeo`, or `infotracer`. Disable it anytime via
`OPTOUTOS_BUILTIN_SOLVER=0` in `.env` (passed through by `compose.yml`) or the
Web UI **Settings** modal.

> **Linux kernel requirement (`>= 3.17`):** Headed Chromium under `Xvfb` inside
> the `mcr.microsoft.com/playwright:v1.66.0-noble` (Ubuntu 24.04 / glibc 2.39)
> image calls glibc's `arc4random()`, which requires the `getrandom(2)` syscall
> introduced in **Linux kernel 3.17**. On older NAS kernels (for example,
> Synology DS916+ running Linux 3.10), headless Playwright search works normally,
> while headed Chromium aborts at startup (`Fatal glibc error: cannot get entropy
> for arc4random`). OptOutOS automatically detects Linux `< 3.17` with glibc
> `>= 2.36`, reports the built-in solver as unavailable (`Kernel <3.17`), and
> skips it without launching Chromium. On those hosts, use the internal
> `--profile flaresolverr` sidecar (whose base image uses an older glibc) for
> Cloudflare JS challenges such as `advancedbackgroundchecks`.

If you prefer an external FlareSolverr / Byparr sidecar override, enable the
internal-only `flaresolverr` profile (no ports published to the host):

```bash
FLARESOLVERR_URL=http://flaresolverr:8191 docker compose --profile flaresolverr up -d --build
```

## Recurring scheduled checks

`@optoutos/core` retains the tested `runScheduledChecks()` scheduling engine
and `.runs.jsonl` non-PII audit logger (`docs/SCHEDULING.md`) for future
in-app Web UI scheduling and MCP integration. The standalone `optoutos-cli`
service was removed so OptOutOS ships a single hardened Web UI container.

## Encryption in transit, NAS / LAN access, and Let's Encrypt

By default, OptOutOS enforces **both** encryption at rest (`AES-256-GCM` +
`scrypt` or Bitwarden Secrets Manager) and encryption in transit (HTTPS with a
persisted self-signed ECDSA P-256 certificate in `/data/tls`, `TLSv1.2+`).
`compose.yml` publishes on `127.0.0.1:4173` (`OPTOUTOS_PUBLISH_HOST=127.0.0.1`)
until you opt into LAN publishing.

### Option 1: Direct NAS / LAN HTTPS with auto-generated self-signed cert (zero extra setup)

```bash
OPTOUTOS_PUBLISH_HOST=0.0.0.0 \
OPTOUTOS_WEB_PORT=4173 \
OPTOUTOS_ALLOWED_ORIGIN=https://<nas-ip>:4173 \
  docker compose up -d --build
```

OptOutOS automatically includes the hostname/IP from `OPTOUTOS_ALLOWED_ORIGIN`
(plus any comma-separated entries in `OPTOUTOS_TLS_SANS`) in the certificate's
Subject Alternative Names and persists the key pair in `/data/tls/` so your
browser does not prompt again across restarts or image rebuilds. You can set
`OPTOUTOS_WEB_PORT` to any free host port (keep the port in
`OPTOUTOS_ALLOWED_ORIGIN` matching the URL you open).

### Option 2: Zero-warning Let's Encrypt on a private LAN (DNS-01 challenge)

Let's Encrypt **cannot** issue certificates for private RFC 1918 IP addresses
(`192.168.x.x`, `10.x.x.x`, `172.16–31.x.x`). To get a browser-trusted green
padlock on your LAN without opening any port to the internet, issue a cert for
a domain you own (for example `optout.<yourdomain>` resolving to `<nas-ip>` in
your local DNS) via **DNS-01**, then choose either pattern:

1. **Mount the Let's Encrypt cert directly into OptOutOS** (for certs renewed by
   Synology DSM, `acme.sh`, or certbot; also enables `Strict-Transport-Security`):
   ```bash
   OPTOUTOS_PUBLISH_HOST=0.0.0.0 \
   OPTOUTOS_ALLOWED_ORIGIN=https://optout.<yourdomain>:4173 \
   OPTOUTOS_TLS_CERT=/certs/fullchain.pem \
   OPTOUTOS_TLS_KEY=/certs/privkey.pem \
     docker compose up -d --build
   ```
   *(Mount your host certificate directory read-only at `/certs:ro` in a local
   `compose.override.yml`.)*
2. **Terminate HTTPS at your reverse proxy (Synology Reverse Proxy / Caddy / Traefik / Tailscale Serve):**
   Keep `OPTOUTOS_PUBLISH_HOST=127.0.0.1`, set `OPTOUTOS_TLS=off` (plaintext
   only over container loopback), set `OPTOUTOS_ALLOWED_ORIGIN=https://optout.<yourdomain>`,
   and proxy HTTPS to `http://127.0.0.1:4173`.

### Option 3: SSH local port-forward (zero LAN exposure)

```bash
ssh -N -L 4173:127.0.0.1:4173 user@<nas-ip>
```

Then open `https://127.0.0.1:4173` on your workstation.

> **Session note:** OptOutOS keeps an unlocked household session in memory with
> no separate user login. Always click **Lock** when finished, and never expose
> port `4173` to the public internet.

## Container runtime notes

- **Shared memory (`shm_size: "1gb"`):** Docker's default 64 MB `/dev/shm`
  crashes headless Chromium tabs. Keep `shm_size: "1gb"` (or `--shm-size=1g`
  for raw `docker run`).
- **Zombie reaping (`init: true`):** ensures short-lived Chromium child
  processes are cleanly reaped between runs.
- **Email deletion links (`mailto:`):** rendered client-side in your browser,
  so clicking **Open in Mail App ↗** still opens your workstation's local
  email client even when the container runs on a NAS.
- **CIS Docker & DISA STIG hardening:** `compose.yml` ships with `cap_drop: [ALL]`,
  `read_only: true` + `noexec,nosuid` `/tmp` tmpfs, `pids_limit: 512`, `mem_limit: 2g`,
  `no-new-privileges:true`, strict CSP/clickjacking headers, `HttpOnly; SameSite=Strict; Secure`
  session cookies, and a 15-minute inactivity auto-lock (`OPTOUTOS_SESSION_IDLE_MINUTES`).
  See [SECURITY_BENCHMARKS.md](./SECURITY_BENCHMARKS.md) for the full control matrix.
- **Cloudflare solver fallback (Byparr):** if Chrome-based FlareSolverr hits upstream
  Cloudflare Turnstile timeouts (e.g., `FlareSolverr/FlareSolverr#1835`), switch to the
  Camoufox/Firefox drop-in profile without changing OptOutOS code:
  ```bash
  FLARESOLVERR_URL=http://byparr:8191 docker compose --profile byparr up -d
  ```
  You can also raise `FLARESOLVERR_TIMEOUT_MS` (default `90000`) on slower NAS CPUs.
- **Opt-in MCP Streamable HTTP endpoint (`POST /mcp`):** OFF by default (`404`).
  To expose the Tier 1 PII-free MCP server to a LAN AI assistant (such as Hermes
  Agent), set `OPTOUTOS_MCP_ENABLED=1` and a `>= 32`-character random
  `OPTOUTOS_MCP_TOKEN` in `.env` (never expose port `4173` to the public internet).
  See [docs/MCP.md](./MCP.md) for full client configuration and security controls.
