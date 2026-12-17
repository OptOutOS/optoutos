#!/usr/bin/env node
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

const readEnv = (suffix: string): string | undefined =>
  process.env[`ABROGARE_${suffix}`] !== undefined
    ? process.env[`ABROGARE_${suffix}`]
    : process.env[`OPTOUTOS_${suffix}`];

const port = Number(readEnv("WEB_PORT") || 4173);
const tlsOff = (readEnv("TLS") || "auto").trim().toLowerCase() === "off";
const isCustomCert = Boolean(readEnv("TLS_CERT")?.trim());

// In default self-signed TLS mode, Node's native NODE_EXTRA_CA_CERTS appends the
// container's persisted server.crt (or a user-supplied private CA bundle) to the
// OpenSSL root trust store without reading certificate files in JavaScript.
// For custom FQDN certs (e.g. Let's Encrypt without a 127.0.0.1 SAN), allow the
// loopback-only probe while keeping verified TLS in default self-signed mode.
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
