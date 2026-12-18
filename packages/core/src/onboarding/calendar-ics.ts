import { assertNoPiiInMcpOutput } from "../mcp/pii-boundary.js";
import type { Household } from "../people/types.js";

export interface GenerateCheckInCalendarOptions {
  /** Repeating check-in cadence in days (default: 90). */
  intervalDays?: number;
  /** Number of repeating check-in occurrences (default: 8 = ~2 years). */
  occurrenceCount?: number;
  /** Include upcoming open statutory email deadline reminders (zero-PII refs only; default: true). */
  includeStatutoryDeadlines?: boolean;
  now?: Date;
}

function formatIcsUtcTimestamp(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}T` +
    `${pad(date.getUTCHours())}` +
    `${pad(date.getUTCMinutes())}` +
    `${pad(date.getUTCSeconds())}Z`
  );
}

function formatIcsDateOnly(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
}

/**
 * Escapes RFC 5545 TEXT values and strips raw CR/LF to eliminate CRLF
 * injection in calendar properties.
 */
function escapeIcsText(raw: string): string {
  return raw
    .replaceAll("\\", "\\\\")
    .replaceAll("\r\n", "\\n")
    .replaceAll("\r", "\\n")
    .replaceAll("\n", "\\n")
    .replaceAll(";", "\\;")
    .replaceAll(",", "\\,");
}

function sanitizeUidToken(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 64);
}

const OPEN_EMAIL_STATES: ReadonlySet<string> = new Set([
  "sent",
  "received",
  "needs_confirmation",
  "needs_id",
  "refused",
  "final_notice_sent",
  "escalated",
]);

/**
 * Generates a strictly zero-PII RFC 5545 `.ics` calendar file containing:
 * 1. A repeating household privacy check-in event (`RRULE:FREQ=DAILY;INTERVAL=...`)
 * 2. Optional upcoming statutory email deadline reminders (containing ONLY
 *    non-PII `brokerId` and `requestRef` — never names, emails, or addresses).
 *
 * Explicitly checked against `assertNoPiiInMcpOutput()` before returning.
 */
export function generateCheckInCalendarIcs(
  household: Household,
  options: GenerateCheckInCalendarOptions = {},
): string {
  const now = options.now ?? new Date();
  const intervalDays = Math.min(365, Math.max(7, Math.trunc(options.intervalDays ?? 90)));
  const occurrenceCount = Math.min(24, Math.max(1, Math.trunc(options.occurrenceCount ?? 8)));
  const includeStatutoryDeadlines = options.includeStatutoryDeadlines ?? true;

  const dtStamp = formatIcsUtcTimestamp(now);
  const firstCheckDate = new Date(now.getTime() + intervalDays * 86_400_000);
  const firstCheckEnd = new Date(firstCheckDate.getTime() + 86_400_000);

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Abrogare//Zero-PII Privacy Check-In Schedule//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Abrogare Privacy Check-Ins",
    "BEGIN:VEVENT",
    `UID:abrogare-recurring-checkin-${formatIcsDateOnly(firstCheckDate)}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART;VALUE=DATE:${formatIcsDateOnly(firstCheckDate)}`,
    `DTEND;VALUE=DATE:${formatIcsDateOnly(firstCheckEnd)}`,
    `RRULE:FREQ=DAILY;INTERVAL=${intervalDays};COUNT=${occurrenceCount}`,
    `SUMMARY:${escapeIcsText("Abrogare: Household Data-Broker Re-Scan Check-In")}`,
    `DESCRIPTION:${escapeIcsText(
      `Open your local Abrogare dashboard to run due broker re-scans, verify removals, check for reappearances, and export a fresh encrypted backup. Tracked profiles: ${household.people.length}.`,
    )}`,
    "END:VEVENT",
  ];

  if (includeStatutoryDeadlines) {
    const seenRefs = new Set<string>();
    const reminders: Array<{ ref: string; brokerId: string; dueDate: Date }> = [];

    for (const person of household.people) {
      for (const [brokerId, entry] of Object.entries(person.brokerRunHistory)) {
        const req = entry.emailRequest;
        if (!req || !OPEN_EMAIL_STATES.has(req.state)) continue;
        if (seenRefs.has(req.ref)) continue;
        const dueMs = Date.parse(req.dueAt);
        if (Number.isNaN(dueMs)) continue;
        seenRefs.add(req.ref);
        reminders.push({
          ref: req.ref,
          brokerId,
          dueDate: new Date(dueMs),
        });
      }
    }

    reminders.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());

    for (const item of reminders) {
      const nextDay = new Date(item.dueDate.getTime() + 86_400_000);
      const safeRef = sanitizeUidToken(item.ref);
      const safeBroker = sanitizeUidToken(item.brokerId);
      lines.push(
        "BEGIN:VEVENT",
        `UID:abrogare-deadline-${safeRef}-${safeBroker}`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART;VALUE=DATE:${formatIcsDateOnly(item.dueDate)}`,
        `DTEND;VALUE=DATE:${formatIcsDateOnly(nextDay)}`,
        `SUMMARY:${escapeIcsText(`Abrogare Statutory Deadline: ${safeBroker} (${safeRef})`)}`,
        `DESCRIPTION:${escapeIcsText(
          `Statutory deletion/opt-out deadline reached for broker "${safeBroker}" (request ref ${safeRef}). Open Abrogare to verify compliance or export a regulator complaint packet.`,
        )}`,
        "END:VEVENT",
      );
    }
  }

  lines.push("END:VCALENDAR", "");
  const ics = lines.join("\r\n");

  assertNoPiiInMcpOutput({ ics }, household);
  return ics;
}
