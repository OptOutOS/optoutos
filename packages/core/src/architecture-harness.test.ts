import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs"]);
const ROOT_RSLINT_CONFIGS = [
  "rslint.config.ts",
  "rslint.config.js",
  "rslint.config.mjs",
  "rslint.config.cjs",
];
const CANONICAL_GOVERNANCE_DOCS = [
  "AGENTS.md",
  "CONTRIBUTING.md",
  "specs/README.md",
  "docs/AI_SDLC.md",
];
const KNOWN_ROOT_FILES = new Set([
  "AGENTS.md",
  "CONTRIBUTING.md",
  "THREAT_MODEL.md",
  "SECURITY.md",
  "README.md",
  "Dockerfile",
  "compose.yml",
  "package.json",
  "package-lock.json",
  "rslint.shared.ts",
  ".gitleaks.toml",
]);
const REPO_DIR_PREFIXES = [
  "packages/",
  "apps/",
  "docs/",
  "specs/",
  ".github/",
  ".githooks/",
];

export interface WorkspaceInfo {
  /** Normalized POSIX path relative to repo root, e.g. "apps/web". */
  dir: string;
  /** Package name from package.json, e.g. "@optoutos/web". */
  name: string;
  /** Dependency map merged across dep sections. */
  deps: string[];
}

export interface SourceFileEntry {
  /** Normalized POSIX path relative to repo root. */
  relPath: string;
  content: string;
}

function toPosix(pathValue: string): string {
  return pathValue.replace(/\\/g, "/");
}

function discoverWorkspaces(repoRoot: string): WorkspaceInfo[] {
  const workspaces: WorkspaceInfo[] = [];
  for (const parent of ["packages", "apps"]) {
    const parentAbs = resolve(repoRoot, parent);
    if (!existsSync(parentAbs)) continue;
    for (const entry of readdirSync(parentAbs).sort()) {
      const dirAbs = resolve(parentAbs, entry);
      const pkgPath = resolve(dirAbs, "package.json");
      if (!statSync(dirAbs).isDirectory() || !existsSync(pkgPath)) continue;
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
        name?: string;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        peerDependencies?: Record<string, string>;
        optionalDependencies?: Record<string, string>;
      };
      const deps = [
        ...Object.keys(pkg.dependencies ?? {}),
        ...Object.keys(pkg.devDependencies ?? {}),
        ...Object.keys(pkg.peerDependencies ?? {}),
        ...Object.keys(pkg.optionalDependencies ?? {}),
      ];
      workspaces.push({
        dir: `${parent}/${entry}`,
        name: pkg.name ?? `${parent}/${entry}`,
        deps,
      });
    }
  }
  return workspaces;
}

interface ScanToken {
  kind: "ident" | "string" | "punct" | "regex";
  value: string;
  line: number;
}

const REGEX_PRECEDING_KEYWORDS = new Set([
  "return",
  "throw",
  "case",
  "in",
  "of",
  "typeof",
  "void",
  "delete",
  "new",
  "await",
  "yield",
  "else",
  "do",
]);

function canStartRegexLiteral(prev: ScanToken | undefined): boolean {
  if (!prev) return true;
  if (prev.kind === "ident") {
    return REGEX_PRECEDING_KEYWORDS.has(prev.value);
  }
  if (prev.kind === "punct") {
    return ![")", "]", "}", "`", "++", "--"].includes(prev.value);
  }
  return false;
}

function tokenizeForImports(source: string): ScanToken[] {
  const tokens: ScanToken[] = [];
  // Tracks brace depth inside active `${ ... }` template interpolations.
  const templateExprBraceStack: number[] = [];
  let i = 0;
  let line = 1;
  const n = source.length;

  function scanTemplateRest(isHead: boolean, startLine: number): void {
    let staticVal = "";
    while (i < n) {
      const c = source[i]!;
      if (c === "\\" && i + 1 < n) {
        staticVal += source[i + 1]!;
        if (source[i + 1] === "\n") line += 1;
        i += 2;
        continue;
      }
      if (c === "$" && source[i + 1] === "{") {
        i += 2;
        templateExprBraceStack.push(0);
        tokens.push({ kind: "punct", value: "${", line });
        return;
      }
      if (c === "`") {
        i += 1;
        if (isHead) {
          tokens.push({ kind: "string", value: staticVal, line: startLine });
        } else {
          tokens.push({ kind: "punct", value: "`", line });
        }
        return;
      }
      if (c === "\n") line += 1;
      staticVal += c;
      i += 1;
    }
  }

  while (i < n) {
    const ch = source[i]!;
    const next = source[i + 1];

    if (ch === "\n") {
      line += 1;
      i += 1;
      continue;
    }
    if (ch === " " || ch === "\t" || ch === "\r") {
      i += 1;
      continue;
    }
    // Line comment
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < n && source[i] !== "\n") i += 1;
      continue;
    }
    // Block comment
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") line += 1;
        i += 1;
      }
      i += 2;
      continue;
    }
    // Regex literal
    if (ch === "/" && canStartRegexLiteral(tokens[tokens.length - 1])) {
      const startLine = line;
      i += 1;
      let inCharClass = false;
      while (i < n && source[i] !== "\n") {
        const rc = source[i]!;
        if (rc === "\\" && i + 1 < n) {
          i += 2;
          continue;
        }
        if (rc === "[") {
          inCharClass = true;
        } else if (rc === "]") {
          inCharClass = false;
        } else if (rc === "/" && !inCharClass) {
          i += 1;
          while (i < n && /[a-z]/i.test(source[i]!)) i += 1;
          break;
        }
        i += 1;
      }
      tokens.push({ kind: "regex", value: "/.../", line: startLine });
      continue;
    }
    // Single or double quoted string
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const startLine = line;
      i += 1;
      let val = "";
      while (i < n && source[i] !== quote) {
        if (source[i] === "\\" && i + 1 < n) {
          val += source[i + 1]!;
          if (source[i + 1] === "\n") line += 1;
          i += 2;
          continue;
        }
        if (source[i] === "\n") line += 1;
        val += source[i]!;
        i += 1;
      }
      i += 1;
      tokens.push({ kind: "string", value: val, line: startLine });
      continue;
    }
    // Template literal (emits static templates as string tokens, and tokenizes `${ ... }` expressions)
    if (ch === "`") {
      const startLine = line;
      i += 1;
      scanTemplateRest(true, startLine);
      continue;
    }
    // Track braces when inside a `${ ... }` template expression
    if (ch === "{" && templateExprBraceStack.length > 0) {
      templateExprBraceStack[templateExprBraceStack.length - 1] =
        templateExprBraceStack[templateExprBraceStack.length - 1]! + 1;
      tokens.push({ kind: "punct", value: "{", line });
      i += 1;
      continue;
    }
    if (ch === "}" && templateExprBraceStack.length > 0) {
      const depth = templateExprBraceStack[templateExprBraceStack.length - 1]!;
      if (depth === 0) {
        templateExprBraceStack.pop();
        tokens.push({ kind: "punct", value: "}", line });
        i += 1;
        scanTemplateRest(false, line);
        continue;
      }
      templateExprBraceStack[templateExprBraceStack.length - 1] = depth - 1;
      tokens.push({ kind: "punct", value: "}", line });
      i += 1;
      continue;
    }
    // Identifier
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      while (i < n && /[A-Za-z0-9_$]/.test(source[i]!)) i += 1;
      tokens.push({ kind: "ident", value: source.slice(start, i), line });
      continue;
    }
    // Numeric literal (prevent trailing `/` after a number from being parsed as regex)
    if (/[0-9]/.test(ch)) {
      const start = i;
      while (i < n && /[0-9A-Za-z._]/.test(source[i]!)) i += 1;
      tokens.push({ kind: "ident", value: source.slice(start, i), line });
      continue;
    }
    // Punctuation
    tokens.push({ kind: "punct", value: ch, line });
    i += 1;
  }

  return tokens;
}

export function extractImportSpecifiers(source: string): Array<{ line: number; specifier: string }> {
  const tokens = tokenizeForImports(source);
  const results: Array<{ line: number; specifier: string }> = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    if (tok.kind !== "ident") continue;

    // Avoid property access like `obj.import("...")` or `obj.require("...")`
    const prev = tokens[i - 1];
    if (prev && prev.kind === "punct" && prev.value === ".") continue;

    if (tok.value === "import" || tok.value === "require") {
      const next = tokens[i + 1];
      // Dynamic import("...") or require("...")
      if (next?.kind === "punct" && next.value === "(") {
        const arg = tokens[i + 2];
        if (arg?.kind === "string") {
          results.push({ line: arg.line, specifier: arg.value });
        }
        continue;
      }
      // Side-effect import "..."
      if (tok.value === "import" && next?.kind === "string") {
        results.push({ line: next.line, specifier: next.value });
        continue;
      }
    }

    if (tok.value === "import" || tok.value === "export") {
      // Scan forward until `from "<specifier>"`, stopping at statement boundary `;`
      let depth = 0;
      for (let j = i + 1; j < tokens.length; j += 1) {
        const t = tokens[j]!;
        if (t.kind === "punct") {
          if (t.value === "{" || t.value === "(") depth += 1;
          else if (t.value === "}" || t.value === ")") depth = Math.max(0, depth - 1);
          else if (t.value === ";" && depth === 0) break;
        }
        if (depth === 0 && t.kind === "ident" && t.value === "from") {
          const spec = tokens[j + 1];
          if (spec?.kind === "string") {
            results.push({ line: spec.line, specifier: spec.value });
          }
          break;
        }
        // Stop if another top-level declaration keyword appears without `from`
        if (
          depth === 0 &&
          t.kind === "ident" &&
          (t.value === "const" ||
            t.value === "let" ||
            t.value === "var" ||
            t.value === "function" ||
            t.value === "class" ||
            t.value === "interface" ||
            t.value === "enum")
        ) {
          break;
        }
      }
    }
  }

  return results;
}

export function findLayeringViolations(
  workspaces: WorkspaceInfo[],
  sourceFiles: SourceFileEntry[],
): string[] {
  const violations: string[] = [];
  const appWorkspaces = workspaces.filter((ws) => ws.dir.startsWith("apps/"));
  const appNameToDir = new Map(appWorkspaces.map((ws) => [ws.name, ws.dir]));

  for (const ws of workspaces) {
    const isApp = ws.dir.startsWith("apps/");
    const isCore = ws.dir === "packages/core";
    if (!isApp && !isCore) continue;

    for (const dep of ws.deps) {
      const targetAppDir = appNameToDir.get(dep);
      if (targetAppDir && targetAppDir !== ws.dir) {
        violations.push(
          `${ws.dir}/package.json: forbidden dependency '${dep}' (${targetAppDir})`,
        );
      }
    }
  }

  for (const file of sourceFiles) {
    const normPath = toPosix(file.relPath);
    const owner = workspaces.find((ws) => normPath.startsWith(`${ws.dir}/`));
    if (!owner) continue;
    const isApp = owner.dir.startsWith("apps/");
    const isCore = owner.dir === "packages/core";
    if (!isApp && !isCore) continue;

    for (const { line, specifier } of extractImportSpecifiers(file.content)) {
      for (const [appName, appDir] of appNameToDir.entries()) {
        if (appDir === owner.dir) continue;
        if (specifier === appName || specifier.startsWith(`${appName}/`)) {
          violations.push(
            `${normPath}:${line}: forbidden cross-layer import '${specifier}' (${appDir})`,
          );
        }
      }

      if (specifier.startsWith(".")) {
        const resolved = posix.normalize(posix.join(posix.dirname(normPath), specifier));
        for (const appWs of appWorkspaces) {
          if (appWs.dir === owner.dir) continue;
          if (resolved === appWs.dir || resolved.startsWith(`${appWs.dir}/`)) {
            violations.push(
              `${normPath}:${line}: forbidden relative cross-layer import '${specifier}' -> '${resolved}'`,
            );
          }
        }
      }
    }
  }

  return violations;
}

export function hasSharedRslintImport(configSource: string): boolean {
  return extractImportSpecifiers(configSource).some((imp) =>
    /(?:^|\/)rslint\.shared(?:\.[cm]?[tj]s)?$/.test(imp.specifier),
  );
}

export function findRslintIsolationViolations(
  repoRoot: string,
  workspaces: Array<{ dir: string }>,
): string[] {
  const violations: string[] = [];
  for (const rootCfg of ROOT_RSLINT_CONFIGS) {
    if (existsSync(resolve(repoRoot, rootCfg))) {
      violations.push(
        `root ${rootCfg} must not exist — a single root config silently drops type-aware rules`,
      );
    }
  }
  for (const ws of workspaces) {
    const tsconfigPath = resolve(repoRoot, ws.dir, "tsconfig.json");
    const rslintPath = resolve(repoRoot, ws.dir, "rslint.config.ts");
    if (!existsSync(tsconfigPath)) {
      violations.push(`${ws.dir}: missing local tsconfig.json`);
    }
    if (!existsSync(rslintPath)) {
      violations.push(`${ws.dir}: missing local rslint.config.ts`);
      continue;
    }
    const content = readFileSync(rslintPath, "utf8");
    if (!hasSharedRslintImport(content)) {
      violations.push(`${ws.dir}/rslint.config.ts: must import shared rules from rslint.shared.ts`);
    }
  }
  return violations;
}

function stripYamlComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (quote) {
      if (ch === quote && line[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]!))) {
      return line.slice(0, i);
    }
  }
  return line;
}

export function hasRootVerifyCiStep(ciYamlContent: string): boolean {
  const lines = ciYamlContent.split(/\r?\n/);
  let inJobs = false;
  for (const rawLine of lines) {
    const stripped = stripYamlComment(rawLine);
    if (!stripped.trim()) continue;
    const indent = stripped.length - stripped.trimStart().length;
    const trimmed = stripped.trim();
    if (indent === 0) {
      inJobs = trimmed === "jobs:";
      continue;
    }
    if (!inJobs) continue;
    if (/^(?:-\s+)?run:\s*["']?npm run verify["']?$/.test(trimmed)) {
      return true;
    }
  }
  return false;
}

export function findCiParityViolations(
  ciYamlContent: string,
  workspaces: Array<{ dir: string }>,
): string[] {
  if (hasRootVerifyCiStep(ciYamlContent)) {
    return [];
  }
  const coveredDirs = new Set<string>();
  const lines = ciYamlContent.split(/\r?\n/);
  let inJobs = false;
  let inJobDefaultsRun = false;
  let defaultsRunIndent = -1;

  for (const rawLine of lines) {
    const stripped = stripYamlComment(rawLine);
    if (!stripped.trim()) continue;

    const indent = stripped.length - stripped.trimStart().length;
    const trimmed = stripped.trim();

    if (indent === 0) {
      inJobs = trimmed === "jobs:";
      inJobDefaultsRun = false;
      defaultsRunIndent = -1;
      continue;
    }
    if (!inJobs) continue;

    if (inJobDefaultsRun && indent <= defaultsRunIndent) {
      inJobDefaultsRun = false;
      defaultsRunIndent = -1;
    }

    if (trimmed === "run:" && indent >= 4) {
      // Matches job-level `defaults:\n  run:\n    working-directory: ...`
      inJobDefaultsRun = true;
      defaultsRunIndent = indent;
      continue;
    }

    if (inJobDefaultsRun) {
      const match = /^working-directory:\s*["']?([^\s"']+)["']?$/.exec(trimmed);
      if (match?.[1]) {
        coveredDirs.add(toPosix(match[1]).replace(/\/+$/, ""));
      }
    }
  }

  const violations: string[] = [];
  for (const ws of workspaces) {
    if (!coveredDirs.has(ws.dir)) {
      violations.push(`.github/workflows/ci.yml: missing CI job for workspace '${ws.dir}'`);
    }
  }
  return violations;
}

export function extractRepoRelativeDocPaths(
  markdownContent: string,
): Array<{ line: number; path: string }> {
  const found: Array<{ line: number; path: string }> = [];
  const lines = markdownContent.split(/\r?\n/);
  let inFence = false;

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith("```")) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;

    for (const match of rawLine.matchAll(/`([^`\n]+)`/g)) {
      const token = (match[1] ?? "").trim();
      if (!token || /\s/.test(token) || token.includes("://")) continue;
      if (/[*<>]/.test(token) || token.includes("...") || /(?:^|\/)NNN-/.test(token)) {
        continue;
      }

      const clean = token.replace(/#.*$/, "").replace(/:\d+$/, "").replace(/\/+$/, "");
      if (!clean) continue;

      const isKnownRoot = KNOWN_ROOT_FILES.has(clean);
      const hasRepoPrefix = REPO_DIR_PREFIXES.some((prefix) => clean.startsWith(prefix));
      if (isKnownRoot || hasRepoPrefix) {
        found.push({ line: idx + 1, path: clean });
      }
    }
  });

  return found;
}

export function findBrokenDocPaths(repoRoot: string, docRelPaths: string[]): string[] {
  const violations: string[] = [];
  for (const docRelPath of docRelPaths) {
    const absDoc = resolve(repoRoot, docRelPath);
    if (!existsSync(absDoc)) {
      violations.push(`${docRelPath}: canonical governance doc is missing`);
      continue;
    }
    const content = readFileSync(absDoc, "utf8");
    for (const { line, path } of extractRepoRelativeDocPaths(content)) {
      if (!existsSync(resolve(repoRoot, path))) {
        violations.push(`${docRelPath}:${line}: referenced path does not exist ('${path}')`);
      }
    }
  }
  return violations;
}

function listTrackedWorkspaceSources(repoRoot: string): SourceFileEntry[] {
  const tracked = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard"],
    { cwd: repoRoot, encoding: "utf8" },
  )
    .split(/\r?\n/)
    .filter(Boolean);

  const files: SourceFileEntry[] = [];
  for (const rawRel of tracked) {
    const relPath = toPosix(rawRel);
    if (!relPath.startsWith("packages/") && !relPath.startsWith("apps/")) continue;
    if (relPath.includes("/dist/") || relPath.includes("/__fixtures__/")) continue;
    if (!SOURCE_EXTENSIONS.has(extname(relPath).toLowerCase())) continue;
    const abs = resolve(repoRoot, relPath);
    if (!existsSync(abs)) continue;
    files.push({ relPath, content: readFileSync(abs, "utf8") });
  }
  return files;
}

const BANNED_CAPTCHA_DEPENDENCY_PATTERNS = [
  /2captcha/i,
  /anti[-_]?captcha/i,
  /capsolver/i,
  /rucaptcha/i,
  /deathbycaptcha/i,
  /nopecha/i,
  /plugin-recaptcha/i,
];

export function findBannedAntiBotDependencies(
  manifests: Array<{ relPath: string; deps: string[] }>,
): string[] {
  const violations: string[] = [];
  for (const manifest of manifests) {
    for (const pkgName of manifest.deps) {
      if (BANNED_CAPTCHA_DEPENDENCY_PATTERNS.some((re) => re.test(pkgName))) {
        violations.push(
          `${manifest.relPath}: forbidden third-party CAPTCHA-solving dependency '${pkgName}'`,
        );
      }
    }
  }
  return violations;
}

function walkFilesRelative(rootDir: string, prefix = ""): string[] {
  if (!existsSync(rootDir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(rootDir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = resolve(rootDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFilesRelative(full, rel));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files;
}

export function findDistPollutionViolations(
  repoRoot: string,
  workspaces: Array<{ dir: string }>,
): string[] {
  const violations: string[] = [];
  for (const ws of workspaces) {
    const tsconfigPath = resolve(repoRoot, ws.dir, "tsconfig.json");
    if (existsSync(tsconfigPath)) {
      const tsconfig = JSON.parse(readFileSync(tsconfigPath, "utf8")) as {
        exclude?: string[];
      };
      const excludes = tsconfig.exclude ?? [];
      if (!excludes.some((pat) => pat.includes(".test.ts"))) {
        violations.push(`${ws.dir}/tsconfig.json: exclude must omit '*.test.ts' from dist/`);
      }
      if (
        ws.dir === "packages/core" &&
        !excludes.some((pat) => pat.includes("__test-"))
      ) {
        violations.push(
          `${ws.dir}/tsconfig.json: exclude must omit '__test-*.ts' helpers from dist/`,
        );
      }
    }

    const distDir = resolve(repoRoot, ws.dir, "dist");
    for (const rel of walkFilesRelative(distDir)) {
      if (/(?:^|\/)(?:__test-.*|.*\.test\.[^/]+|.*-harness\.[^/]+)$/i.test(rel)) {
        violations.push(`${ws.dir}/dist/${rel}: test/harness artifact leaked into production dist/`);
      }
    }
  }
  return violations;
}

export function hasCiFrontendSyntaxCheck(ciYamlContent: string): boolean {
  if (hasRootVerifyCiStep(ciYamlContent)) {
    return true;
  }
  const lines = ciYamlContent.split(/\r?\n/);
  for (const rawLine of lines) {
    const stripped = stripYamlComment(rawLine).trim();
    if (/node\s+--check\s+(?:apps\/web\/)?public\/app\.js\b/.test(stripped)) {
      return true;
    }
  }
  return false;
}

describe("architecture and AI SDLC harness", () => {
  it("AC-1: detects cross-app dependencies, cross-app imports, and core-to-app imports", () => {
    const workspaces: WorkspaceInfo[] = [
      { dir: "packages/core", name: "@optoutos/core", deps: ["@optoutos/web"] },
      { dir: "apps/cli", name: "@optoutos/cli", deps: ["@optoutos/core", "@optoutos/web"] },
      { dir: "apps/web", name: "@optoutos/web", deps: ["@optoutos/core"] },
    ];
    const sources: SourceFileEntry[] = [
      {
        relPath: "apps/web/src/bad.ts",
        content: [
          'import { run } from "@optoutos/cli";',
          'export {',
          '  helper,',
          '} from "../../cli/src/index.js";',
        ].join("\n"),
      },
      {
        relPath: "packages/core/src/bad.ts",
        content: [
          'const s = await import("../../../apps/cli/src/cli.js");',
          "const t = await import(`@optoutos/web`);",
          'const u = `prefix-${await import("@optoutos/cli")}`;',
        ].join("\n"),
      },
      {
        relPath: "apps/cli/src/ok.ts",
        content: [
          '// Comment mentioning import x from "@optoutos/web" is fine',
          'const sampleString = \'import { x } from "@optoutos/web";\';',
          'const pattern = /import "@optoutos\\/web"/;',
          'import { x } from "@optoutos/core";',
        ].join("\n"),
      },
    ];

    const violations = findLayeringViolations(workspaces, sources);
    expect(violations).toEqual([
      "packages/core/package.json: forbidden dependency '@optoutos/web' (apps/web)",
      "apps/cli/package.json: forbidden dependency '@optoutos/web' (apps/web)",
      "apps/web/src/bad.ts:1: forbidden cross-layer import '@optoutos/cli' (apps/cli)",
      "apps/web/src/bad.ts:4: forbidden relative cross-layer import '../../cli/src/index.js' -> 'apps/cli/src/index.js'",
      "packages/core/src/bad.ts:1: forbidden relative cross-layer import '../../../apps/cli/src/cli.js' -> 'apps/cli/src/cli.js'",
      "packages/core/src/bad.ts:2: forbidden cross-layer import '@optoutos/web' (apps/web)",
      "packages/core/src/bad.ts:3: forbidden cross-layer import '@optoutos/cli' (apps/cli)",
    ]);
  });

  it("AC-1: enforces strict workspace layering across the live repository", () => {
    const workspaces = discoverWorkspaces(REPO_ROOT);
    expect(workspaces.map((ws) => ws.dir)).toEqual(["packages/core", "apps/cli", "apps/web"]);

    const sources = listTrackedWorkspaceSources(REPO_ROOT);
    expect(sources.length).toBeGreaterThan(20);
    const violations = findLayeringViolations(workspaces, sources);
    expect(violations, violations.join("\n")).toEqual([]);
  });

  it("AC-2: detects missing or comment-only Rslint configs and enforces live Rslint isolation", () => {
    expect(hasSharedRslintImport("// rslint.shared.ts\nexport default [];")).toBe(false);
    expect(
      hasSharedRslintImport('import { sharedRslintConfig } from "../../rslint.shared.ts";\nexport default sharedRslintConfig;'),
    ).toBe(true);

    const missingViolations = findRslintIsolationViolations(REPO_ROOT, [
      { dir: "apps/nonexistent-workspace" },
    ]);
    expect(missingViolations).toEqual([
      "apps/nonexistent-workspace: missing local tsconfig.json",
      "apps/nonexistent-workspace: missing local rslint.config.ts",
    ]);

    const workspaces = discoverWorkspaces(REPO_ROOT);
    const liveViolations = findRslintIsolationViolations(REPO_ROOT, workspaces);
    expect(liveViolations, liveViolations.join("\n")).toEqual([]);
  });

  it("AC-3: detects workspaces omitted or only commented in CI and enforces live CI workspace parity", () => {
    const syntheticCi = [
      "jobs:",
      "  core:",
      "    defaults:",
      "      run:",
      "        working-directory: packages/core",
      "  # fake:",
      "  #   defaults:",
      "  #     run:",
      "  #       working-directory: apps/web",
    ].join("\n");
    expect(
      findCiParityViolations(syntheticCi, [
        { dir: "packages/core" },
        { dir: "apps/web" },
      ]),
    ).toEqual([".github/workflows/ci.yml: missing CI job for workspace 'apps/web'"]);

    expect(
      findCiParityViolations(
        "jobs:\n  verify:\n    steps:\n      # - run: npm run verify\n",
        [{ dir: "packages/core" }],
      ),
    ).toEqual([".github/workflows/ci.yml: missing CI job for workspace 'packages/core'"]);
    expect(
      findCiParityViolations(
        "jobs:\n  verify:\n    steps:\n      - run: npm run verify\n",
        [{ dir: "packages/core" }, { dir: "apps/cli" }, { dir: "apps/web" }],
      ),
    ).toEqual([]);

    const ciYaml = readFileSync(resolve(REPO_ROOT, ".github/workflows/ci.yml"), "utf8");
    const workspaces = discoverWorkspaces(REPO_ROOT);
    const liveViolations = findCiParityViolations(ciYaml, workspaces);
    expect(liveViolations, liveViolations.join("\n")).toEqual([]);
    expect(hasRootVerifyCiStep(ciYaml)).toBe(true);
  });

  it("AC-4: extracts repo-relative doc paths, ignores placeholders, and validates live governance docs", () => {
    const sample = [
      "See `docs/AI_SDLC.md` and `specs/_templates/change.md#verification`.",
      "Placeholders like `specs/<NNN>-<slug>.md`, `specs/NNN-foo.md`, `apps/*`, `packages/core/src/...test.ts` are skipped.",
      "```bash",
      "cat `docs/FAKE_INSIDE_FENCE.md`",
      "```",
      "Broken link: `docs/DOES_NOT_EXIST.md`.",
    ].join("\n");

    expect(extractRepoRelativeDocPaths(sample)).toEqual([
      { line: 1, path: "docs/AI_SDLC.md" },
      { line: 1, path: "specs/_templates/change.md" },
      { line: 6, path: "docs/DOES_NOT_EXIST.md" },
    ]);

    const liveViolations = findBrokenDocPaths(REPO_ROOT, CANONICAL_GOVERNANCE_DOCS);
    expect(liveViolations, liveViolations.join("\n")).toEqual([]);
  });

  it("AC-8: exposes a single root `npm run verify` script covering build, lint, typecheck, test, and frontend syntax", () => {
    const rootPkg = JSON.parse(
      readFileSync(resolve(REPO_ROOT, "package.json"), "utf8"),
    ) as { scripts?: Record<string, string> };
    const verify = rootPkg.scripts?.verify ?? "";
    expect(verify).toContain("npm run build");
    expect(verify).toContain("npm run lint");
    expect(verify).toContain("npm run typecheck");
    expect(verify).toContain("npm test");
    expect(verify).toContain("node --check apps/web/public/app.js");
    for (const key of ["build", "lint", "typecheck", "test"] as const) {
      expect(rootPkg.scripts?.[key] ?? "", `root script '${key}' must target all workspaces`).toContain("--workspaces");
    }
  });

  it("AC-9: enforces anti-bot dependency bans, clean dist/ builds, and CI frontend syntax parity", () => {
    expect(
      findBannedAntiBotDependencies([
        { relPath: "packages/core/package.json", deps: ["@2captcha/captcha-solver"] },
      ]),
    ).toEqual([
      "packages/core/package.json: forbidden third-party CAPTCHA-solving dependency '@2captcha/captcha-solver'",
    ]);
    expect(hasCiFrontendSyntaxCheck("# run: node --check public/app.js\n")).toBe(false);
    expect(hasCiFrontendSyntaxCheck("      - run: node --check public/app.js\n")).toBe(true);

    const workspaces = discoverWorkspaces(REPO_ROOT);
    const rootPkgRaw = JSON.parse(
      readFileSync(resolve(REPO_ROOT, "package.json"), "utf8"),
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      optionalDependencies?: Record<string, string>;
    };
    const manifests = [
      {
        relPath: "package.json",
        deps: [
          ...Object.keys(rootPkgRaw.dependencies ?? {}),
          ...Object.keys(rootPkgRaw.devDependencies ?? {}),
          ...Object.keys(rootPkgRaw.optionalDependencies ?? {}),
        ],
      },
      ...workspaces.map((ws) => ({ relPath: `${ws.dir}/package.json`, deps: ws.deps })),
    ];
    expect(findBannedAntiBotDependencies(manifests)).toEqual([]);

    const distViolations = findDistPollutionViolations(REPO_ROOT, workspaces);
    expect(distViolations, distViolations.join("\n")).toEqual([]);

    const ciYaml = readFileSync(resolve(REPO_ROOT, ".github/workflows/ci.yml"), "utf8");
    expect(hasCiFrontendSyntaxCheck(ciYaml)).toBe(true);
  });

  it("AC-10: ships structured Stage-0 AI SDLC GitHub Issue intake templates with lane classification and PII warnings", () => {
    const configPath = resolve(REPO_ROOT, ".github/ISSUE_TEMPLATE/config.yml");
    const featurePath = resolve(REPO_ROOT, ".github/ISSUE_TEMPLATE/feature.yml");
    const bugPath = resolve(REPO_ROOT, ".github/ISSUE_TEMPLATE/bug.yml");

    expect(existsSync(configPath), "missing .github/ISSUE_TEMPLATE/config.yml").toBe(true);
    expect(existsSync(featurePath), "missing .github/ISSUE_TEMPLATE/feature.yml").toBe(true);
    expect(existsSync(bugPath), "missing .github/ISSUE_TEMPLATE/bug.yml").toBe(true);

    const configText = readFileSync(configPath, "utf8");
    expect(configText).toMatch(/blank_issues_enabled:\s*false/);

    for (const [label, p] of [
      ["feature.yml", featurePath],
      ["bug.yml", bugPath],
    ] as const) {
      const content = readFileSync(p, "utf8");
      expect(content, `${label} must classify Lane 1 / Lane 2`).toMatch(/Lane 1/);
      expect(content, `${label} must classify Lane 2`).toMatch(/Lane 2/);
      expect(content, `${label} must warn against pasting real PII`).toMatch(/PII/);
    }
  });
});
