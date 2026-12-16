import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

const VALID_STATUSES = new Set(["draft", "approved", "implemented", "superseded"]);
const REQUIRED_FRONTMATTER_KEYS = ["id", "title", "status", "lane", "created", "updated"];
const REQUIRED_HEADINGS = [
  "## Problem & Outcome",
  "## Non-Goals",
  "## Invariants Checked",
  "## Acceptance Criteria",
  "## Verification",
];
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidIsoDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  const day = Number.parseInt(match[3]!, 10);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() + 1 === month &&
    dt.getUTCDate() === day
  );
}

function toPosix(pathValue: string): string {
  return pathValue.replace(/\\/g, "/");
}

function stripHtmlComments(text: string): string {
  let result = "";
  let cursor = 0;
  while (cursor < text.length) {
    const start = text.indexOf("<!--", cursor);
    if (start === -1) {
      result += text.slice(cursor);
      break;
    }
    result += text.slice(cursor, start);
    const end = text.indexOf("-->", start + 4);
    if (end === -1) {
      break;
    }
    cursor = end + 3;
  }
  return result;
}

function stripMarkdownCode(text: string): string {
  return text.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]+`/g, "");
}

function parseFrontmatter(content: string): {
  fields: Record<string, string>;
  body: string;
  errors: string[];
} {
  const lines = content.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") {
    return { fields: {}, body: content, errors: ["missing YAML frontmatter opening '---'"] };
  }
  const endIdx = lines.slice(1).findIndex((line) => line.trim() === "---");
  if (endIdx < 0) {
    return { fields: {}, body: content, errors: ["missing YAML frontmatter closing '---'"] };
  }
  const fmLines = lines.slice(1, endIdx + 1);
  const fields: Record<string, string> = {};
  const errors: string[] = [];
  fmLines.forEach((raw, idx) => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) return;
    const match = /^([a-z][a-z0-9_-]*)\s*:(.*)$/i.exec(trimmed);
    if (!match) {
      errors.push(`malformed YAML frontmatter line ${idx + 2}: '${trimmed}'`);
      return;
    }
    const key = match[1]!.trim();
    let value = match[2]!.trim();
    if (
      (value.startsWith('"') && value.includes('"', 1)) ||
      (value.startsWith("'") && value.includes("'", 1))
    ) {
      const quote = value[0]!;
      const closing = value.indexOf(quote, 1);
      value = value.slice(1, closing);
    } else {
      const commentIdx = value.indexOf("#");
      if (commentIdx >= 0) {
        value = value.slice(0, commentIdx).trim();
      }
    }
    fields[key] = value;
  });
  return {
    fields,
    body: lines.slice(endIdx + 2).join("\n"),
    errors,
  };
}

function extractSection(body: string, heading: string): string | null {
  const lines = body.split(/\r?\n/);
  const startIdx = lines.findIndex((line) => line.trim() === heading);
  if (startIdx < 0) return null;
  let endIdx = lines.length;
  for (let i = startIdx + 1; i < lines.length; i += 1) {
    if (/^##\s+/.test(lines[i]!)) {
      endIdx = i;
      break;
    }
  }
  return lines.slice(startIdx + 1, endIdx).join("\n");
}

function parseAcceptanceCriteria(section: string): Array<{ id: string; num: number; text: string }> {
  const clean = stripHtmlComments(section);
  const lines = clean.split(/\r?\n/);
  const criteria: Array<{ id: string; num: number; text: string }> = [];
  let current: { id: string; num: number; text: string } | null = null;

  for (const line of lines) {
    const startMatch = /^\s*-\s+(?:\*\*)?(AC-(\d+))(?::\*\*|\*\*:|:)\s*(.*)$/.exec(line);
    if (startMatch) {
      if (current) criteria.push(current);
      current = {
        id: startMatch[1]!,
        num: Number.parseInt(startMatch[2]!, 10),
        text: startMatch[3]!.trim(),
      };
      continue;
    }
    if (current) {
      if (/^\s*-\s+/.test(line) || line.trim() === "") {
        criteria.push(current);
        current = null;
      } else {
        current.text = `${current.text} ${line.trim()}`.trim();
      }
    }
  }
  if (current) criteria.push(current);
  return criteria;
}

export function validateSpecDocument(
  relPath: string,
  content: string,
  repoRoot: string,
): string[] {
  const normPath = toPosix(relPath);
  const errors: string[] = [];

  const { fields, body, errors: fmErrors } = parseFrontmatter(content);
  if (fmErrors.length > 0) {
    for (const fmErr of fmErrors) {
      errors.push(`${normPath}: ${fmErr}`);
    }
    if (Object.keys(fields).length === 0) return errors;
  }

  for (const key of REQUIRED_FRONTMATTER_KEYS) {
    if (!fields[key]) {
      errors.push(`${normPath}: missing required frontmatter field '${key}'`);
    }
  }

  const status = fields.status ?? "";
  if (status && !VALID_STATUSES.has(status)) {
    errors.push(`${normPath}: invalid status '${status}'`);
  }
  if (fields.lane && fields.lane !== "full") {
    errors.push(`${normPath}: invalid lane '${fields.lane}' (expected 'full')`);
  }
  if (fields.created && !isValidIsoDate(fields.created)) {
    errors.push(`${normPath}: created date '${fields.created}' must be a valid YYYY-MM-DD date`);
  }
  if (fields.updated && !isValidIsoDate(fields.updated)) {
    errors.push(`${normPath}: updated date '${fields.updated}' must be a valid YYYY-MM-DD date`);
  }

  const isArchived = normPath.startsWith("specs/archive/");
  const isActive = normPath.startsWith("specs/") && !isArchived;
  if (isActive && (status === "implemented" || status === "superseded")) {
    errors.push(
      `${normPath}: active specs/ file has status '${status}' — archive it to specs/archive/ before merge`,
    );
  }
  if (isArchived && (status === "draft" || status === "approved")) {
    errors.push(
      `${normPath}: specs/archive/ file has active status '${status}' — active specs belong in specs/`,
    );
  }

  for (const heading of REQUIRED_HEADINGS) {
    if (extractSection(body, heading) === null) {
      errors.push(`${normPath}: missing required section '${heading}'`);
    }
  }

  const bodyProse = stripMarkdownCode(stripHtmlComments(body));
  if (
    (status === "approved" || status === "implemented") &&
    /\[(?:OPEN:|NEEDS CLARIFICATION)/i.test(bodyProse)
  ) {
    errors.push(
      `${normPath}: unresolved [OPEN: ...] or [NEEDS CLARIFICATION] marker in '${status}' spec`,
    );
  }

  const acSection = extractSection(body, "## Acceptance Criteria");
  const criteria = acSection ? parseAcceptanceCriteria(acSection) : [];
  if (criteria.length === 0) {
    errors.push(`${normPath}: must declare at least one numbered AC-N acceptance criterion`);
  } else {
    const seen = new Set<string>();
    criteria.forEach((ac, idx) => {
      if (seen.has(ac.id)) {
        errors.push(`${normPath}: duplicate criterion '${ac.id}'`);
      }
      seen.add(ac.id);
      if (ac.num !== idx + 1) {
        errors.push(`${normPath}: expected sequential 'AC-${idx + 1}' but found '${ac.id}'`);
      }
      if (!/\bSHALL(?:\s+NOT)?\b/.test(stripMarkdownCode(ac.text))) {
        errors.push(
          `${normPath}: '${ac.id}' must use prescriptive EARS wording containing 'SHALL' or 'SHALL NOT'`,
        );
      }
    });
  }

  if (status === "implemented") {
    const verifySection = extractSection(body, "## Verification") ?? "";
    const verifyLines = stripHtmlComments(verifySection).split(/\r?\n/);

    for (const ac of criteria) {
      const idPattern = new RegExp(`\\b${ac.id}\\b`);
      const matchingLines = verifyLines.filter((line) => idPattern.test(line));
      const testPaths = new Set<string>();
      for (const line of matchingLines) {
        for (const match of line.matchAll(/`([^`\s]+\.(?:test|spec)\.[tj]s)`/g)) {
          if (match[1]) testPaths.add(toPosix(match[1]));
        }
      }

      if (testPaths.size === 0) {
        errors.push(
          `${normPath}: implemented criterion '${ac.id}' has no mapped test file in ## Verification`,
        );
        continue;
      }

      for (const testRelPath of testPaths) {
        const testAbsPath = resolve(repoRoot, testRelPath);
        if (!existsSync(testAbsPath)) {
          errors.push(
            `${normPath}: '${ac.id}' references missing test file '${testRelPath}'`,
          );
          continue;
        }
        const testContent = readFileSync(testAbsPath, "utf8");
        if (!idPattern.test(testContent)) {
          errors.push(
            `${normPath}: test file '${testRelPath}' does not cite '${ac.id}'`,
          );
        }
      }
    }
  }

  return errors;
}

function listLiveSpecFiles(repoRoot: string): string[] {
  const results: string[] = [];
  const specsDir = resolve(repoRoot, "specs");
  if (existsSync(specsDir)) {
    for (const entry of readdirSync(specsDir).sort()) {
      if (!entry.endsWith(".md") || entry === "README.md") continue;
      results.push(`specs/${entry}`);
    }
  }
  const archiveDir = resolve(repoRoot, "specs/archive");
  if (existsSync(archiveDir)) {
    for (const entry of readdirSync(archiveDir).sort()) {
      if (!entry.endsWith(".md")) continue;
      results.push(`specs/archive/${entry}`);
    }
  }
  return results;
}

function makeSampleSpec(overrides: Partial<Record<string, string>> = {}): string {
  const status = overrides.status ?? "approved";
  const acBody =
    overrides.acBody ??
    "- **AC-1:** WHEN a valid request runs, THE SYSTEM SHALL return status ok.";
  const openQuestions = overrides.openQuestions ?? "- None.";
  const verification =
    overrides.verification ??
    "| AC-1 | `packages/core/src/spec-harness.test.ts` | unit + live check |";

  return [
    "---",
    'id: "099"',
    'title: "Sample spec"',
    `status: ${status}`,
    "lane: full",
    'created: "2026-12-15"',
    'updated: "2026-12-15"',
    "---",
    "",
    "## Problem & Outcome",
    "- Problem and outcome.",
    "",
    "## Non-Goals",
    "- Out of scope.",
    "",
    "## Invariants Checked",
    "- [x] All checked.",
    "",
    "## Acceptance Criteria",
    acBody,
    "",
    "## Open Questions",
    openQuestions,
    "",
    "## Verification",
    "| Criterion | Test File | Independent / Live Oracle |",
    "| --- | --- | --- |",
    verification,
  ].join("\n");
}

describe("spec-first SDD contract harness", () => {
  it("AC-5: validates frontmatter fields and enforces active specs/ vs specs/archive/ lifecycle", () => {
    expect(
      validateSpecDocument("specs/099-sample.md", makeSampleSpec({ status: "draft" }), REPO_ROOT),
    ).toEqual([]);

    const misfiledImplemented = validateSpecDocument(
      "specs/099-sample.md",
      makeSampleSpec({ status: "implemented" }),
      REPO_ROOT,
    );
    expect(misfiledImplemented).toContain(
      "specs/099-sample.md: active specs/ file has status 'implemented' — archive it to specs/archive/ before merge",
    );

    const misfiledDraft = validateSpecDocument(
      "specs/archive/099-sample.md",
      makeSampleSpec({ status: "draft" }),
      REPO_ROOT,
    );
    expect(misfiledDraft).toContain(
      "specs/archive/099-sample.md: specs/archive/ file has active status 'draft' — active specs belong in specs/",
    );

    const missingFrontmatter = validateSpecDocument("specs/099-bad.md", "# No frontmatter", REPO_ROOT);
    expect(missingFrontmatter).toEqual([
      "specs/099-bad.md: missing YAML frontmatter opening '---'",
    ]);

    const badDateAndLine = validateSpecDocument(
      "specs/099-bad-fm.md",
      makeSampleSpec({ status: "draft" })
        .replace('created: "2026-12-15"', 'created: "2026-02-30"\nnot a yaml pair'),
      REPO_ROOT,
    );
    expect(badDateAndLine).toContain(
      "specs/099-bad-fm.md: malformed YAML frontmatter line 7: 'not a yaml pair'",
    );
    expect(badDateAndLine).toContain(
      "specs/099-bad-fm.md: created date '2026-02-30' must be a valid YYYY-MM-DD date",
    );
  });

  it("AC-6: enforces EARS SHALL/SHALL NOT wording and blocks unresolved [OPEN:] markers on approved/implemented specs", () => {
    const weakCriteria = validateSpecDocument(
      "specs/099-weak.md",
      makeSampleSpec({
        status: "draft",
        acBody: "- **AC-1:** Maybe the UI could show a tooltip mentioning `SHALL` in backticks.",
      }),
      REPO_ROOT,
    );
    expect(weakCriteria).toContain(
      "specs/099-weak.md: 'AC-1' must use prescriptive EARS wording containing 'SHALL' or 'SHALL NOT'",
    );

    const openAllowedInDraft = validateSpecDocument(
      "specs/099-open.md",
      makeSampleSpec({
        status: "draft",
        openQuestions: "- [OPEN: Confirm timeout budget with maintainer]",
      }),
      REPO_ROOT,
    );
    expect(openAllowedInDraft).toEqual([]);

    const openBlockedInApproved = validateSpecDocument(
      "specs/099-open.md",
      makeSampleSpec({
        status: "approved",
        openQuestions: "- [OPEN: Confirm timeout budget with maintainer]",
      }),
      REPO_ROOT,
    );
    expect(openBlockedInApproved).toContain(
      "specs/099-open.md: unresolved [OPEN: ...] or [NEEDS CLARIFICATION] marker in 'approved' spec",
    );

    const quotedMentionAllowed = validateSpecDocument(
      "specs/099-quoted.md",
      makeSampleSpec({
        status: "approved",
        acBody:
          "- **AC-1:** WHEN validated, THE SYSTEM SHALL reject unquoted `[OPEN:` markers in prose.",
      }),
      REPO_ROOT,
    );
    expect(quotedMentionAllowed).toEqual([]);
  });

  it("AC-7: enforces deterministic AC-N to existing test-file traceability for implemented specs", () => {
    const missingMap = validateSpecDocument(
      "specs/archive/099-unmapped.md",
      makeSampleSpec({
        status: "implemented",
        verification: "| AC-9 | `packages/core/src/spec-harness.test.ts` | wrong id |",
      }),
      REPO_ROOT,
    );
    expect(missingMap).toContain(
      "specs/archive/099-unmapped.md: implemented criterion 'AC-1' has no mapped test file in ## Verification",
    );

    const ghostFile = validateSpecDocument(
      "specs/archive/099-ghost.md",
      makeSampleSpec({
        status: "implemented",
        verification: "| AC-1 | `packages/core/src/does-not-exist.test.ts` | ghost |",
      }),
      REPO_ROOT,
    );
    expect(ghostFile).toContain(
      "specs/archive/099-ghost.md: 'AC-1' references missing test file 'packages/core/src/does-not-exist.test.ts'",
    );

    const uncitedTest = validateSpecDocument(
      "specs/archive/099-uncited.md",
      makeSampleSpec({
        status: "implemented",
        acBody: [
          "- **AC-1:** WHEN checked, THE SYSTEM SHALL verify citation.",
          "- **AC-2:** WHEN unchecked, THE SYSTEM SHALL catch missing citation.",
        ].join("\n"),
        verification: [
          "| AC-1 | `packages/core/src/repo-hygiene.test.ts` | missing AC-1 in file |",
          "| AC-2 | `packages/core/src/repo-hygiene.test.ts` | missing AC-2 in file |",
        ].join("\n"),
      }),
      REPO_ROOT,
    );
    expect(uncitedTest).toContain(
      "specs/archive/099-uncited.md: test file 'packages/core/src/repo-hygiene.test.ts' does not cite 'AC-1'",
    );
  });

  it("AC-5, AC-6, AC-7: ships required templates and validates every live and archived spec in the repository", () => {
    expect(existsSync(resolve(REPO_ROOT, "specs/README.md"))).toBe(true);
    expect(existsSync(resolve(REPO_ROOT, "specs/_templates/change.md"))).toBe(true);
    expect(existsSync(resolve(REPO_ROOT, "specs/_templates/bug.md"))).toBe(true);

    const specFiles = listLiveSpecFiles(REPO_ROOT);
    expect(specFiles.length).toBeGreaterThanOrEqual(1);
    const allErrors: string[] = [];
    for (const relPath of specFiles) {
      const content = readFileSync(resolve(REPO_ROOT, relPath), "utf8");
      allErrors.push(...validateSpecDocument(relPath, content, REPO_ROOT));
    }
    expect(allErrors, allErrors.join("\n")).toEqual([]);
  });
});
