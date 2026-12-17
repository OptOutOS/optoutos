export const MAX_REPLY_CHARS = 32_768;

export const SHARED_MAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "zendesk.com",
  "freshdesk.com",
  "helpscout.net",
]);

export type ReplyCategory =
  | "done_claimed"
  | "no_record"
  | "click_link"
  | "wants_id"
  | "wants_details"
  | "use_form"
  | "refused"
  | "received"
  | "bounced"
  | "moved"
  | "unclear";

export type RecommendedFollowUpKind = "refuse_id" | "final_notice" | null;

export interface ClassifyReplyOptions {
  /** Broker's current compliance email, used to verify whether a redirect stays on its domain. */
  brokerComplianceEmail?: string;
  /** Prior refusal count for this request. */
  priorRefusalCount?: number;
}

export interface ReplyClassification {
  readonly category: ReplyCategory;
  readonly summary: string;
  readonly brokerTicketId?: string;
  readonly recommendedFollowUp: RecommendedFollowUpKind;
  readonly isRefusalOrPushback: boolean;
  readonly redirectEmail?: string;
  readonly redirectDomainTrusted?: boolean;
  readonly requiresManualDomainVerification?: boolean;
  readonly linkWarning?: string;
}

const DONE_SUMMARY =
  "Broker claims your record was removed — not yet independently verified. Re-run search to confirm.";
const LINK_WARNING =
  "Inspect the destination domain carefully before clicking; Abrogare never clicks email links automatically.";

/** Remove common quoted-message sections while preserving the newest reply. */
export function stripQuotedReply(raw: string): string {
  const truncated = raw.slice(0, MAX_REPLY_CHARS);
  const lines = truncated.split(/\r?\n/);
  let end = lines.length;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (/^On .+ wrote:\s*$/i.test(line) || /^-{2,}\s*Original Message\s*-{2,}/i.test(line)) {
      end = i;
      break;
    }
    if (/^From:\s+.+$/i.test(line)) {
      for (let j = i + 1; j < Math.min(lines.length, i + 5); j += 1) {
        if (/^(?:Sent|Date|Subject):\s*.+$/i.test(lines[j] ?? "")) {
          end = i;
          break;
        }
        if ((lines[j] ?? "").trim() !== "") break;
      }
      if (end !== lines.length) break;
    }
  }

  const stripped = lines.slice(0, end).filter((line) => !/^\s*>/.test(line)).join("\n").trim();
  return stripped.length > 0 ? stripped : truncated.trim();
}

function sentences(text: string): string[] {
  return text.split(/[.!?\n]+/).map((part) => part.trim()).filter(Boolean);
}

function anySentenceMatches(text: string, pattern: RegExp): boolean {
  return sentences(text).some((sentence) => pattern.test(sentence));
}

function hasNegation(sentence: string): boolean {
  return /\b(?:do\s+not|don['’]t|does\s+not|doesn['’]t|did\s+not|didn['’]t|not|no|never|without|need\s+not|isn['’]t|required\s+to\s+not)\b/i.test(sentence);
}

function registrableHost(host: string): string {
  const normalized = host.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  const labels = normalized.split(".").filter(Boolean);
  if (labels.length <= 2) return normalized;
  const twoLevelSuffixes = new Set(["co.uk", "org.uk", "ac.uk", "com.au", "net.au", "co.nz", "com.br", "co.jp"]);
  const suffix = labels.slice(-2).join(".");
  return labels.slice(twoLevelSuffixes.has(suffix) ? -3 : -2).join(".");
}

function extractTicketId(text: string): string | undefined {
  const pattern = /(?:ticket|case|request|reference)\s*(?:id|number|no\.?|#)?\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]{2,24})/i;
  for (const match of text.matchAll(new RegExp(pattern.source, "gi"))) {
    const candidate = match[1];
    if (!candidate || /^req-[0-9a-f]{8}$/i.test(candidate)) continue;
    return candidate;
  }
  return undefined;
}

function result(
  category: ReplyCategory,
  summary: string,
  extra: Partial<ReplyClassification> = {},
): ReplyClassification {
  return {
    category,
    summary,
    recommendedFollowUp: null,
    isRefusalOrPushback: category === "wants_id" || category === "wants_details" || category === "refused",
    ...extra,
  };
}

/** Classify a broker's email reply without making external calls or changing state. */
export function classifyBrokerReply(
  rawReply: string,
  options?: ClassifyReplyOptions,
): ReplyClassification {
  const text = stripQuotedReply(rawReply);
  const ticketId = extractTicketId(text);
  const ticketExtra = ticketId === undefined ? {} : { brokerTicketId: ticketId };

  if (/\b(?:mailer[- ]daemon|delivery status notification|undeliverable|delivery failed|550\s+5\.1\.1|user unknown|address not found|recipient address rejected)\b/i.test(text)) {
    return result("bounced", "The email could not be delivered to the broker.", ticketExtra);
  }

  const movedPattern = /\b(?:please\s+send\s+(?:your\s+)?request\s+to|send\s+(?:your\s+)?request\s+to|contact|new\s+privacy\s+email\s+is|privacy\s+email\s+is|moved\s+to)\s*[: ]*([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i;
  const movedMatch = movedPattern.exec(text);
  if (movedMatch?.[1]) {
    const redirectEmail = movedMatch[1];
    const currentEmail = options?.brokerComplianceEmail?.trim();
    if (redirectEmail.toLowerCase() !== currentEmail?.toLowerCase()) {
      const redirectDomain = redirectEmail.slice(redirectEmail.lastIndexOf("@") + 1).toLowerCase().replace(/^www\./, "");
      const currentDomain = currentEmail?.slice(currentEmail.lastIndexOf("@") + 1).toLowerCase().replace(/^www\./, "");
      const registered = registrableHost(redirectDomain);
      const shared = SHARED_MAIL_DOMAINS.has(redirectDomain) || SHARED_MAIL_DOMAINS.has(registered);
      const trusted = Boolean(currentDomain && registrableHost(currentDomain) === registered && !shared);
      return result("moved", "The broker directed the request to another email address; verify the destination domain.", {
        ...ticketExtra,
        redirectEmail,
        redirectDomainTrusted: trusted,
        requiresManualDomainVerification: !trusted,
      });
    }
  }

  const idPattern = /\b(?:government\s+id|driver['’]?s\s+licen[cs]e|passport|state\s+id|photo\s+id|notari[sz]ed\s+(?:affidavit|form)|identity\s+document)\b/i;
  if (anySentenceMatches(text, idPattern) && anySentenceMatches(text, /\b(?:provide|send|submit|attach|upload|require|need|must|return|supply)\b/i) &&
      sentences(text).some((sentence) => idPattern.test(sentence) && /\b(?:provide|send|submit|attach|upload|require|need|must|return|supply)\b/i.test(sentence) && !hasNegation(sentence))) {
    const followUp = (options?.priorRefusalCount ?? 0) >= 1 ? "final_notice" : "refuse_id";
    return result("wants_id", "The broker is requesting government-issued or notarized identification.", {
      ...ticketExtra, recommendedFollowUp: followUp,
    });
  }

  const detailPattern = /\b(?:date\s+of\s+birth|\bDOB\b|\bSSN\b|social\s+security(?:\s+number)?|full\s+(?:street\s+)?address|utility\s+bill|phone\s+number)\b/i;
  if (sentences(text).some((sentence) => detailPattern.test(sentence) && /\b(?:provide|send|submit|attach|upload|require|need|must|supply|verify|confirm)\b/i.test(sentence) && !hasNegation(sentence))) {
    const followUp = (options?.priorRefusalCount ?? 0) >= 1 ? "final_notice" : "refuse_id";
    return result("wants_details", "The broker is requesting additional personal information to verify identity.", {
      ...ticketExtra, recommendedFollowUp: followUp,
    });
  }

  if (/\b(?:click\s+(?:the|this|a)\s+(?:confirmation\s+|verification\s+)?(?:link|button)|verify\s+your\s+email\s+by\s+clicking|confirm\s+your\s+request\s+at\s+https?:\/\/)/i.test(text)) {
    return result("click_link", "The broker asks you to confirm by following an email link.", { ...ticketExtra, linkWarning: LINK_WARNING });
  }

  if (/\b(?:use\s+(?:our|the)\s+(?:opt[- ]?out\s+)?(?:web\s+)?form|submit\s+(?:your\s+)?request\s+through\s+(?:our\s+)?(?:online\s+)?portal|only\s+accept\s+requests?\s+(?:via|through)\s+(?:our\s+)?(?:web\s+)?form|privacy\s+portal)\b/i.test(text)) {
    return result("use_form", "The broker directs you to submit the request through its web form or privacy portal.", ticketExtra);
  }

  const refusalPattern = /\b(?:request\s+has\s+been\s+denied|deny|denied|decline|declined|reject|rejected|unable\s+to\s+fulfill|cannot\s+process|can['’]t\s+process|publicly\s+available\s+information\s+is\s+exempt|information\s+is\s+exempt)\b/i;
  if (sentences(text).some((sentence) => refusalPattern.test(sentence) && !hasNegation(sentence))) {
    return result("refused", "The broker declined or says it cannot fulfill the deletion request.", {
      ...ticketExtra, recommendedFollowUp: "final_notice",
    });
  }

  if (/\b(?:no\s+records?\s+(?:matching|about|for)|found\s+no\s+records?|no\s+matching\s+listing|do\s+not\s+hold\s+(?:any\s+)?personal\s+information|no\s+personal\s+information\s+(?:about|for))\b/i.test(text) &&
      !/\b(?:no\s+record\s+of\s+(?:your\s+)?request|cannot\s+locate\s+(?:your\s+)?request|request\s+(?:was\s+)?not\s+found\s+yet)\b/i.test(text)) {
    return result("no_record", "The broker says it found no matching personal information.", ticketExtra);
  }

  const donePattern = /\b(?:record|information|listing|opt[- ]?out\s+request)\b.{0,80}\b(?:deleted|removed|suppressed|complete|completed)\b|\b(?:deleted|removed|suppressed|complete|completed)\b.{0,80}\b(?:record|information|listing|opt[- ]?out\s+request)\b/i;
  const doneInvalid = /\b(?:once\s+(?:it\s+is\s+)?deleted|will\s+(?:notify|inform)\s+you\s+when\s+removed|have\s+not\s+deleted|has\s+not\s+been\s+deleted|not\s+yet\s+removed|cannot\s+be\s+deleted|can['’]t\s+be\s+deleted|will\s+be\s+deleted|will\s+remove)\b/i;
  if (donePattern.test(text) && !doneInvalid.test(text)) {
    return result("done_claimed", DONE_SUMMARY, ticketExtra);
  }

  if (/\b(?:we\s+have\s+received\s+(?:your\s+)?(?:privacy\s+)?request|thank\s+you\s+for\s+contacting\s+(?:our\s+)?(?:privacy|support)|ticket\s*(?:id|number|no\.?|#|:)|case\s*(?:id|number|no\.?|#|:)|currently\s+reviewing\s+(?:your\s+)?request|will\s+respond\s+within\s+\d+\s+days?)\b/i.test(text)) {
    return result("received", "The broker acknowledged the request or opened a ticket.", ticketExtra);
  }

  return result("unclear", "The broker's reply could not be confidently classified.", ticketExtra);
}
