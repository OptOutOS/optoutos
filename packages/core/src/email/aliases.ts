export type MailProviderPresetId = "purelymail" | "migadu" | "fastmail" | "custom";

export type SmtpSecurityMode = "tls" | "starttls";

export type EmailAliasStrategy =
  | "none"
  | "plus_subaddress"
  | "symbolic_subaddress"
  | "domain_prefix";

export interface MailProviderPreset {
  readonly id: MailProviderPresetId;
  readonly label: string;
  readonly smtpHost: string;
  readonly smtpPort: number;
  readonly smtpSecurity: SmtpSecurityMode;
  readonly imapHost: string;
  readonly imapPort: number;
  readonly defaultAliasStrategy: EmailAliasStrategy;
  readonly recommendedMaxEmailsPerDay: number;
  readonly note: string;
}

export const MAIL_PROVIDER_PRESETS: Readonly<Record<MailProviderPresetId, MailProviderPreset>> = {
  purelymail: {
    id: "purelymail",
    label: "Purelymail",
    smtpHost: "smtp.purelymail.com",
    smtpPort: 465,
    smtpSecurity: "tls",
    imapHost: "imap.purelymail.com",
    imapPort: 993,
    defaultAliasStrategy: "symbolic_subaddress",
    recommendedMaxEmailsPerDay: 25,
    note: "Supports scoped IMAP/SMTP App Passwords, symbolic subaddressing (user_broker@domain), and catch-all routing rules.",
  },
  migadu: {
    id: "migadu",
    label: "Migadu",
    smtpHost: "smtp.migadu.com",
    smtpPort: 465,
    smtpSecurity: "tls",
    imapHost: "imap.migadu.com",
    imapPort: 993,
    defaultAliasStrategy: "plus_subaddress",
    recommendedMaxEmailsPerDay: 15,
    note: "Use an isolated identity password and keep daily volume under 15/day to stay well inside Migadu Micro limits.",
  },
  fastmail: {
    id: "fastmail",
    label: "Fastmail",
    smtpHost: "smtp.fastmail.com",
    smtpPort: 465,
    smtpSecurity: "tls",
    imapHost: "imap.fastmail.com",
    imapPort: 993,
    defaultAliasStrategy: "plus_subaddress",
    recommendedMaxEmailsPerDay: 25,
    note: "Use a scoped IMAP/SMTP App Password from Fastmail Settings -> Privacy & Security.",
  },
  custom: {
    id: "custom",
    label: "Custom SMTP / IMAP",
    smtpHost: "",
    smtpPort: 465,
    smtpSecurity: "tls",
    imapHost: "",
    imapPort: 993,
    defaultAliasStrategy: "none",
    recommendedMaxEmailsPerDay: 15,
    note: "Any TLS-enabled SMTP (465 implicit TLS or 587 STARTTLS) and IMAPS (993) server.",
  },
};

export const DEFAULT_MAX_EMAILS_PER_DAY = 15;

const SIMPLE_EMAIL_RE =
  /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i;
const HOSTNAME_RE =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/i;
const SAFE_PREFIX_RE = /^[a-z0-9][a-z0-9._-]{0,31}$/i;

export function hasControlCharacters(value: string): boolean {
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function isValidEmailAddress(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 254 || hasControlCharacters(trimmed)) return false;
  return SIMPLE_EMAIL_RE.test(trimmed);
}

/**
 * Validates an SMTP/IMAP server hostname. Blocks cloud metadata / link-local
 * addresses (169.254.0.0/16, fe80::/10), whitespace, embedded credentials, and
 * malformed hostnames while allowing public FQDNs, localhost, and private LAN
 * self-hosted mail servers.
 */
export function validateMailHost(
  rawHost: string,
): { ok: true; host: string } | { ok: false; error: string } {
  if (hasControlCharacters(rawHost)) {
    return { ok: false, error: "Mail server host contains invalid characters." };
  }
  const host = rawHost.trim().toLowerCase();
  if (!host) return { ok: false, error: "Mail server host cannot be empty." };
  if (host.length > 253) {
    return { ok: false, error: "Mail server host is too long." };
  }
  if (/[\s/@:?#\\]/.test(host)) {
    return { ok: false, error: "Enter a hostname only (no protocol, port, path, or credentials)." };
  }
  if (host.startsWith("169.254.") || host.startsWith("fe80:") || host === "metadata.google.internal") {
    return { ok: false, error: "Link-local and cloud metadata hosts are blocked." };
  }

  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const octets = ipv4.slice(1).map(Number);
    if (octets.some((n) => n > 255)) {
      return { ok: false, error: "Invalid IPv4 address for mail server host." };
    }
    if (octets[0] === 0) {
      return { ok: false, error: "Unspecified 0.0.0.0 address is not allowed." };
    }
    return { ok: true, host };
  }

  if (!HOSTNAME_RE.test(host)) {
    return { ok: false, error: "Invalid mail server hostname." };
  }
  return { ok: true, host };
}

export function normalizeBrokerAliasTag(brokerId: string): string {
  const slug = brokerId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 24);
  if (!slug) {
    throw new Error("Invalid brokerId for email alias generation.");
  }
  return slug;
}

export interface AliasRoutingOptions {
  fromAddress: string;
  aliasStrategy?: EmailAliasStrategy;
  aliasDomain?: string;
  aliasPrefix?: string;
}

/**
 * Computes the deterministic per-broker sender/reply-to email address.
 *
 * - "none": returns `fromAddress` unchanged
 * - "plus_subaddress": `<baseLocal>+<brokerTag>@<domain>` (RFC standard; Migadu, Fastmail, Purelymail)
 * - "symbolic_subaddress": `<baseLocal>_<brokerTag>@<domain>` (Purelymail symbolic subaddressing — avoids broker forms that reject `+`)
 * - "domain_prefix": `<prefix>-<brokerTag>@<aliasDomain || domain>` (catch-all / prefix routing rules)
 */
export function buildBrokerAliasAddress(
  options: AliasRoutingOptions,
  brokerId: string,
): string {
  const base = options.fromAddress.trim();
  if (!isValidEmailAddress(base)) {
    throw new Error("A valid fromAddress is required to build a broker email alias.");
  }

  const strategy = options.aliasStrategy ?? "none";
  if (strategy === "none") {
    return base;
  }

  const atIndex = base.lastIndexOf("@");
  const rawLocal = base.slice(0, atIndex);
  const baseDomain = base.slice(atIndex + 1).toLowerCase();
  const brokerTag = normalizeBrokerAliasTag(brokerId);

  let targetDomain = baseDomain;
  if (options.aliasDomain && options.aliasDomain.trim().length > 0) {
    const checked = validateMailHost(options.aliasDomain);
    if (!checked.ok || !checked.host.includes(".")) {
      throw new Error("aliasDomain must be a valid fully-qualified domain name.");
    }
    targetDomain = checked.host;
  }

  let candidate: string;
  if (strategy === "plus_subaddress") {
    const cleanLocal = rawLocal.split("+")[0] || rawLocal;
    candidate = `${cleanLocal}+${brokerTag}@${targetDomain}`;
  } else if (strategy === "symbolic_subaddress") {
    const cleanLocal = rawLocal.split(/[+_]/)[0] || rawLocal;
    candidate = `${cleanLocal}_${brokerTag}@${targetDomain}`;
  } else {
    const prefix = (options.aliasPrefix?.trim() || "optout").toLowerCase();
    if (!SAFE_PREFIX_RE.test(prefix)) {
      throw new Error("aliasPrefix must start with a letter/digit and use only letters, digits, '.', '_', or '-'.");
    }
    candidate = `${prefix}-${brokerTag}@${targetDomain}`;
  }

  if (!isValidEmailAddress(candidate)) {
    throw new Error("Generated broker alias is not a valid email address.");
  }
  return candidate;
}

export function extractEmailDomain(address: string): string | undefined {
  if (!isValidEmailAddress(address)) return undefined;
  const atIndex = address.lastIndexOf("@");
  return atIndex > 0 ? address.slice(atIndex + 1).trim().toLowerCase() : undefined;
}
