import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Reads an Abrogare environment variable by suffix (`ABROGARE_<SUFFIX>`),
 * falling back seamlessly to the legacy `OPTOUTOS_<SUFFIX>` name when the
 * `ABROGARE_*` variable is not set in `env`.
 *
 * When `ABROGARE_<SUFFIX>` IS explicitly defined (even as an empty string),
 * it takes strict precedence over `OPTOUTOS_<SUFFIX>`.
 */
export function readAppEnv(
  suffix: string,
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  const primaryKey = `ABROGARE_${suffix}`;
  if (env[primaryKey] !== undefined) {
    return env[primaryKey];
  }
  const legacyKey = `OPTOUTOS_${suffix}`;
  return env[legacyKey];
}

/**
 * Resolves the default local data directory (`~/.abrogare`), honoring an
 * explicit `ABROGARE_DATA_DIR` (or legacy `OPTOUTOS_DATA_DIR`) override first
 * so native desktop wrappers can isolate persistent state inside the OS
 * per-user app-data directory across upgrades.
 *
 * To preserve zero-friction upgrades for existing OptOutOS installs, if
 * `~/.abrogare` does not exist yet while `~/.optoutos` already exists on disk,
 * this keeps using `~/.optoutos` until the user explicitly migrates.
 */
export function resolveDefaultDataDir(
  homeDir: string = homedir(),
  pathExists: (path: string) => boolean = existsSync,
  env: Record<string, string | undefined> = process.env,
): string {
  const configured = readAppEnv("DATA_DIR", env)?.trim();
  if (configured) {
    return configured;
  }
  const primaryDir = join(homeDir, ".abrogare");
  if (pathExists(primaryDir)) {
    return primaryDir;
  }
  const legacyDir = join(homeDir, ".optoutos");
  if (pathExists(legacyDir)) {
    return legacyDir;
  }
  return primaryDir;
}
