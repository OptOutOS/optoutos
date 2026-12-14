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

## Security model & NAS / LAN access (Synology / homelab)

By default, `compose.yml` publishes on `127.0.0.1:4173` (`OPTOUTOS_PUBLISH_HOST=127.0.0.1`),
and `apps/web` accepts state-changing API requests only from `localhost` / `127.0.0.1`
origins unless `OPTOUTOS_ALLOWED_ORIGIN` is explicitly set.

To serve OptOutOS directly on your NAS / LAN IP (and any host port you want):

```bash
OPTOUTOS_PUBLISH_HOST=0.0.0.0 \
OPTOUTOS_WEB_PORT=4173 \
OPTOUTOS_ALLOWED_ORIGIN=http://<nas-ip>:4173 \
  docker compose up -d --build
```

You can also bind `OPTOUTOS_PUBLISH_HOST` to your NAS's specific LAN IP instead
of `0.0.0.0`, and set `OPTOUTOS_WEB_PORT` to any free host port (just keep the
port in `OPTOUTOS_ALLOWED_ORIGIN` matching the URL you open in your browser).

> **Tradeoff to know before using plaintext LAN HTTP:**
> `OPTOUTOS_ALLOWED_ORIGIN` keeps cross-site CSRF and DNS-rebinding protection
> intact (arbitrary websites still receive `403`), and rejects wildcards, paths,
> and trailing slashes. However, OptOutOS holds an unlocked household session
> in memory with no separate user login, and plaintext `http://` sends your
> unlock passphrase and decrypted PII unencrypted over that LAN segment.
> Click **Lock** when done, keep it on a trusted homelab VLAN (never exposed to
> the internet), and prefer fronting it with HTTPS + auth when convenient:

- **HTTPS reverse proxy (Synology Reverse Proxy / Caddy / Traefik / Tailscale Serve):**
  Keep `OPTOUTOS_PUBLISH_HOST=127.0.0.1`, proxy HTTPS to `127.0.0.1:4173`, and set:
  ```bash
  OPTOUTOS_ALLOWED_ORIGIN=https://<your-fqdn>
  ```
- **SSH local port-forward (zero extra config):**
  ```bash
  ssh -N -L 4173:127.0.0.1:4173 user@<nas-ip>
  ```
  Then open `http://127.0.0.1:4173` on your workstation.

## Container runtime notes

- **Shared memory (`shm_size: "1gb"`):** Docker's default 64 MB `/dev/shm`
  crashes headless Chromium tabs. Keep `shm_size: "1gb"` (or `--shm-size=1g`
  for raw `docker run`).
- **Zombie reaping (`init: true`):** ensures short-lived Chromium child
  processes are cleanly reaped between runs.
- **Email deletion links (`mailto:`):** rendered client-side in your browser,
  so clicking **Open in Mail App ↗** still opens your workstation's local
  email client even when the container runs on a NAS.
