#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { dirname, join } from "node:path";

const port = Number(process.env.OPTOUTOS_WEB_PORT || 4173);
const tlsOff = (process.env.OPTOUTOS_TLS || "auto").trim().toLowerCase() === "off";

function resolveLocalCert(): string | undefined {
  const customCert = process.env.OPTOUTOS_TLS_CERT?.trim();
  if (customCert && existsSync(customCert)) return readFileSync(customCert, "utf8");
  const tlsDir =
    process.env.OPTOUTOS_TLS_DIR?.trim() ||
    join(dirname(process.env.OPTOUTOS_WEB_STORE_PATH || "/data/household.enc.json"), "tls");
  const autoCert = join(tlsDir, "server.crt");
  return existsSync(autoCert) ? readFileSync(autoCert, "utf8") : undefined;
}

const isCustomCert = Boolean(process.env.OPTOUTOS_TLS_CERT?.trim());

const req = tlsOff
  ? httpRequest(
      { host: "127.0.0.1", port, path: "/api/unlock/status", method: "GET", timeout: 4000 },
      (res) => {
        res.resume();
        process.exit(res.statusCode && res.statusCode >= 200 && res.statusCode < 300 ? 0 : 1);
      },
    )
  : httpsRequest(
      {
        host: "127.0.0.1",
        port,
        path: "/api/unlock/status",
        method: "GET",
        timeout: 4000,
        // Verify against our own persisted self-signed cert; for custom domain certs
        // (e.g. Let's Encrypt FQDN without 127.0.0.1 SAN), loopback hostname verification
        // would mismatch, so allow loopback probe only in custom-cert mode.
        ca: isCustomCert ? undefined : resolveLocalCert(),
        rejectUnauthorized: !isCustomCert,
      },
      (res) => {
        res.resume();
        process.exit(res.statusCode && res.statusCode >= 200 && res.statusCode < 300 ? 0 : 1);
      },
    );

req.on("timeout", () => {
  req.destroy();
  process.exit(1);
});
req.on("error", () => {
  process.exit(1);
});
req.end();
