# Running OptOutOS in Docker / Rancher Desktop

OptOutOS ships a multi-stage `Dockerfile` and `compose.yml` designed for
single-host self-hosting on **Rancher Desktop**, **Docker Desktop**, Linux
Docker hosts, or **Synology Container Manager**.

The image is built on `mcr.microsoft.com/playwright:v1.66.0-noble`
(multi-arch `amd64` and `arm64`), includes the matching Playwright Chromium
binary and the SHA-256-verified Bitwarden Secrets Manager CLI (`bws` v2.1.0),
and runs strictly as the non-root `pwuser` with Chromium's sandbox intact.

## Quick start (local encrypted store)

```bash
docker compose up -d --build
```

Open **http://127.0.0.1:4173** in your browser. On first launch, choose a
passphrase to initialize `/data/household.enc.json` inside the `optoutos-data`
Docker volume.

> **Why Rancher Desktop / home NAS works — and why cloud VPS/Kubernetes does not:**
> People-search brokers aggressively block datacenter IP ranges. Running
> OptOutOS on your workstation or home NAS keeps requests on your residential
> IP and avoids exposing household PII to shared infrastructure.

## Bitwarden Secrets Manager mode (recommended)

Pass `BWS_ACCESS_TOKEN` and `OPTOUTOS_BWS_SECRET_ID` at runtime (via your
shell environment or an untracked, `chmod 600` `.env` file — never bake
secrets into the image):

```bash
BWS_ACCESS_TOKEN=... OPTOUTOS_BWS_SECRET_ID=... docker compose up -d --build
```

In BWS mode, your encrypted household record never touches the container's
disk; only the non-PII `.runs.jsonl` audit log is written to `/data`.

## Optional FlareSolverr sidecar (`advancedbackgroundchecks`)

Enable the internal-only `flaresolverr` profile (no ports published to the
host):

```bash
FLARESOLVERR_URL=http://flaresolverr:8191 docker compose --profile flaresolverr up -d --build
```

## One-shot CLI & recurring `schedule-run`

Use the `cli` profile for one-shot commands or scheduled re-checks (driven by
host cron, Windows Task Scheduler, or Synology Task Scheduler):

```bash
# List registered brokers
docker compose --profile cli run --rm optoutos-cli list-brokers

# Dry-run scheduled re-check (local encrypted store)
docker compose --profile cli run --rm optoutos-cli \
  schedule-run --store /data/household.enc.json

# Dry-run scheduled re-check (BWS mode)
BWS_ACCESS_TOKEN=... OPTOUTOS_BWS_SECRET_ID=... \
  docker compose --profile cli run --rm optoutos-cli \
  schedule-run --bws-secret-id "$OPTOUTOS_BWS_SECRET_ID"
```

## Security model & remote NAS access (Synology / homelab)

By default, `compose.yml` publishes the Web UI **strictly on host loopback**
(`127.0.0.1:4173:4173`), and `apps/web` accepts state-changing API requests
only from `localhost` / `127.0.0.1` origins.

**Never expose port `4173` directly on a LAN or the internet.** OptOutOS keeps
an unlocked household session in memory with no separate user login. If you
run the container on a Synology NAS or Linux homelab box, choose one of these
two safe access patterns:

1. **SSH local port-forward (simplest — zero config changes):**
   ```bash
   ssh -N -L 4173:127.0.0.1:4173 user@your-nas
   ```
   Then browse to `http://127.0.0.1:4173` on your workstation.
2. **TLS reverse proxy with authentication (Authelia, Authentik, Tailscale Serve, or mTLS):**
   Keep the container port bound to `127.0.0.1:4173:4173`, proxy to it over
   HTTPS behind your auth layer, and set the exact HTTPS origin:
   ```bash
   OPTOUTOS_ALLOWED_ORIGIN=https://optout.example.test
   ```
   `OPTOUTOS_ALLOWED_ORIGIN` fails closed on startup if given a wildcard,
   trailing slash, path, or non-localhost plaintext `http://` URL.

## Container runtime notes

- **Shared memory (`shm_size: "1gb"`):** Docker's default 64 MB `/dev/shm`
  crashes headless Chromium tabs. Keep `shm_size: "1gb"` (or `--shm-size=1g`
  for raw `docker run`).
- **Zombie reaping (`init: true`):** ensures short-lived Chromium child
  processes are cleanly reaped between runs.
- **Email deletion links (`mailto:`):** rendered client-side in your browser,
  so clicking **Open in Mail App ↗** still opens your workstation's local
  email client even when the container runs on a NAS.
