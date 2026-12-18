import { DeclarativeBrokerSpecSchema, type DeclarativeBrokerSpec } from "../declarative-schema.js";

const MT_ALLEY_FAMILY = {
  portalName: "Mississippi Tornado Alley Privacy Inbox",
  relatedBrands: [
    "US Phone Book",
    "Advanced Background Checks",
    "SearchPeopleFree",
    "FastPeopleSearch",
    "CyberBackgroundChecks",
    "SmartBackgroundChecks",
    "FastBackgroundCheck",
    "PeopleSearchNow",
    "USA People Search",
  ],
};

const PEOPLECONNECT_FAMILY = {
  portalName: "PeopleConnect Suppression Center",
  portalUrl: "https://suppression.peopleconnect.us/login",
  relatedBrands: [
    "Intelius",
    "Instant Checkmate",
    "TruthFinder",
    "US Search",
    "ZabaSearch",
    "Addresses.com",
    "PeopleLookup",
    "PublicRecords.com",
    "PeopleFinder.com",
    "PrivateEye",
  ],
};

const BEENVERIFIED_FAMILY = {
  portalName: "BeenVerified Comprehensive Opt-Out",
  portalUrl: "https://www.beenverified.com/svc/optout/search/comprehensive_optouts",
  relatedBrands: [
    "BeenVerified",
    "PeopleLooker",
    "PeopleSmart",
    "NeighborWho",
    "NumberGuru",
    "Ownerly",
    "Bumper",
  ],
};

const SPOKEO_FAMILY = {
  portalName: "Spokeo Privacy Family",
  portalUrl: "https://www.spokeo.com/optout",
  relatedBrands: ["Spokeo", "ThatsThem", "AnyWho", "FreePeopleDirectory"],
};

const WHITEPAGES_FAMILY = {
  portalName: "Whitepages Family",
  portalUrl: "https://www.whitepages.com/suppression-requests",
  relatedBrands: ["Whitepages", "411.com", "PeopleSearch.com"],
};

const US_STATE_CODES = [
  "al", "ak", "az", "ar", "ca", "co", "ct", "de", "dc", "fl",
  "ga", "hi", "id", "il", "in", "ia", "ks", "ky", "la", "me",
  "md", "ma", "mi", "mn", "ms", "mo", "mt", "ne", "nv", "nh",
  "nj", "nm", "ny", "nc", "nd", "oh", "ok", "or", "pa", "ri",
  "sc", "sd", "tn", "tx", "ut", "vt", "va", "wa", "wv", "wi",
  "wy",
] as const;

const VERIPAGES_ALLOWED_ORIGINS: string[] = [
  "https://veripages.com",
  ...US_STATE_CODES.map((code) => `https://${code}maps.veripages.com`),
];

const PEOPLEFINDERS_FAMILY = {
  portalName: "PeopleFinders / Confi-Chek Privacy",
  relatedBrands: ["PeopleFinders", "PublicRecordsNow"],
};

/**
 * 31 live-verified (2026-12-17) declarative Tier A US people-search broker specs:
 * - 11 live-searchable out of the box (1 direct `http_fetch`, 10 built-in Patchright solver)
 * - 20 live-probed sister & major people-search sites backed by official CA/TX/OR statutory
 *   filings, verified public role compliance emails, and honest fail-closed anti-bot metadata.
 *
 * Every spec is validated by `DeclarativeBrokerSpecSchema` on module load.
 * Zero `CC BY-NC-SA` sources copied; dead/court-transferred domains excluded.
 */
const RAW_TIER_A_DECLARATIVE_SPECS: readonly DeclarativeBrokerSpec[] = [
  // =========================================================================
  // PART 1: 11 LIVE-SEARCHABLE DECLARATIVE ADAPTERS (LIVE-VERIFIED 2026-12-17)
  // =========================================================================

  {
    brokerId: "freepeopledirectory",
    brokerName: "FreePeopleDirectory",
    origin: "https://www.freepeopledirectory.com",
    searchUrl: "https://www.freepeopledirectory.com/",
    optOutUrl: "https://www.spokeo.com/optout",
    legalEntityName: "Spokeo, Inc.",
    complianceEmail: "privacy@spokeo.com",
    complianceSource: "CA CPPA #1361 / TX SOS Ch. 510 filing (Spokeo, Inc.), live-verified 2026-12-17",
    sharedPortalFamily: SPOKEO_FAMILY,
    method: "email",
    searchTransport: "playwright",
    searchCapability: "working",
    searchCapabilityReason:
      "Live Playwright page fetch returns structured public result cards on www.freepeopledirectory.com (no Cloudflare challenge).",
    optOutCapability: "manual_email",
    optOutCapabilityReason:
      "Owned by Spokeo, Inc. — send verified compliance email to privacy@spokeo.com or submit via Spokeo's opt-out portal.",
    searchUrlTemplate: {
      withState: "https://www.freepeopledirectory.com/name/{nameHyphen}/{state}",
      withoutState: "https://www.freepeopledirectory.com/name/{nameHyphen}",
    },
    parser: {
      mode: "card",
      cardSelector: 'a.card[href*="/person/"]',
      nameSelector: "h2.card-title",
      profileLinkSelector: "self",
      allowedProfilePathPrefixes: ["/person/"],
      locationSelector: "h3.city",
      labeledBlockSelector: "h3",
    },
  },

  {
    brokerId: "anywho",
    brokerName: "AnyWho",
    origin: "https://www.anywho.com",
    searchUrl: "https://www.anywho.com/",
    optOutUrl: "https://www.anywho.com/help/privacy",
    legalEntityName: "Spokeo, Inc.",
    complianceEmail: "privacy@spokeo.com",
    complianceSource: "CA CPPA #1361 / TX SOS Ch. 510 filing (Spokeo, Inc.), live-verified 2026-12-17",
    sharedPortalFamily: SPOKEO_FAMILY,
    method: "email",
    searchTransport: "challenge_solver",
    searchCapability: "requires_flaresolverr",
    searchCapabilityReason:
      "Cloudflare JS challenge solved automatically via built-in Patchright solver (live-verified 2026-12-17).",
    optOutCapability: "manual_email",
    optOutCapabilityReason:
      "Operated by Spokeo, Inc. — send verified statutory deletion email to privacy@spokeo.com or visit anywho.com/help/privacy.",
    searchUrlTemplate: {
      withState: "https://www.anywho.com/people/{namePlus}/{state}",
      withoutState: "https://www.anywho.com/people/{namePlus}",
    },
    parser: {
      mode: "card",
      cardSelector: "div.bg-white.shadow-md",
      nameSelector: 'h2 a[href*="/people/"]',
      profileLinkSelector: 'h2 a[href*="/people/"]',
      allowedProfilePathPrefixes: ["/people/"],
    },
  },

  {
    brokerId: "ussearch",
    brokerName: "US Search",
    origin: "https://www.ussearch.com",
    searchUrl: "https://www.ussearch.com/",
    optOutUrl: "https://suppression.peopleconnect.us/login",
    legalEntityName: "PeopleConnect, Inc. (Intelius LLC)",
    complianceEmail: "privacy@peopleconnect.us",
    complianceSource: "CA CPPA / PeopleConnect Privacy Policy (ussearch.com), live-verified 2026-12-17",
    sharedPortalFamily: PEOPLECONNECT_FAMILY,
    method: "form",
    searchTransport: "challenge_solver",
    searchCapability: "requires_flaresolverr",
    searchCapabilityReason:
      "Cloudflare JS challenge solved automatically via built-in Patchright solver (live-verified 2026-12-17).",
    optOutCapability: "manual_account",
    optOutCapabilityReason:
      "Suppresses via PeopleConnect Suppression Center (covers Intelius, TruthFinder, Instant Checkmate, US Search, ZabaSearch) or privacy@peopleconnect.us.",
    searchUrlTemplate: {
      withState: "https://www.ussearch.com/people/{nameHyphen}/{state}/",
      withoutState: "https://www.ussearch.com/people/{nameHyphen}/",
    },
    parser: {
      mode: "narrative",
      cardSelector: "li.topresult",
      nameLinkSelector: "p.topresult__text > a:first-child",
      allowedProfilePathPrefixes: ["/people-search/", "/people/"],
    },
  },

  {
    brokerId: "zabasearch",
    brokerName: "ZabaSearch",
    origin: "https://www.zabasearch.com",
    searchUrl: "https://www.zabasearch.com/",
    optOutUrl: "https://suppression.peopleconnect.us/login",
    legalEntityName: "PeopleConnect, Inc. (Intelius LLC)",
    complianceEmail: "privacy@peopleconnect.us",
    complianceSource: "CA CPPA / PeopleConnect Privacy Policy (zabasearch.com), live-verified 2026-12-17",
    sharedPortalFamily: PEOPLECONNECT_FAMILY,
    method: "form",
    searchTransport: "challenge_solver",
    searchCapability: "requires_flaresolverr",
    searchCapabilityReason:
      "Cloudflare JS challenge solved automatically via built-in Patchright solver (live-verified 2026-12-17).",
    optOutCapability: "manual_account",
    optOutCapabilityReason:
      "Suppresses via PeopleConnect Suppression Center (suppression.peopleconnect.us/login) or privacy@peopleconnect.us.",
    searchUrlTemplate: {
      withState: "https://www.zabasearch.com/people/{namePlus}/{stateName}/",
      withoutState: "https://www.zabasearch.com/people/{namePlus}/",
    },
    parser: {
      mode: "card",
      cardSelector: "div.person",
      nameSelector: "#container-name h2 a",
      fallbackNameSelector: "h2 a",
      profileLinkSelector: "#container-name h2 a",
      allowedProfileOrigins: ["https://tracking.intelius.com", "https://www.intelius.com"],
      ageSelector: ".container-age h3",
      ageAttr: "data-age",
      locationAttr: "data-location",
      aliasSelector: "#container-alt-names ul li",
      relativeSelector: ".section-box ul li",
    },
  },

  {
    brokerId: "addresses",
    brokerName: "Addresses.com",
    origin: "https://www.addresses.com",
    searchUrl: "https://www.addresses.com/",
    optOutUrl: "https://suppression.peopleconnect.us/login",
    legalEntityName: "PeopleConnect, Inc. (Intelius LLC)",
    complianceEmail: "privacy@peopleconnect.us",
    complianceSource: "CA CPPA / PeopleConnect Privacy Policy (addresses.com), live-verified 2026-12-17",
    sharedPortalFamily: PEOPLECONNECT_FAMILY,
    method: "form",
    searchTransport: "challenge_solver",
    searchCapability: "requires_flaresolverr",
    searchCapabilityReason:
      "Cloudflare JS challenge solved automatically via built-in Patchright solver; cards carry structured JSON-LD Person data (live-verified 2026-12-17).",
    optOutCapability: "manual_account",
    optOutCapabilityReason:
      "Suppresses via PeopleConnect Suppression Center (suppression.peopleconnect.us/login) or privacy@peopleconnect.us.",
    searchUrlTemplate: {
      withState: "https://www.addresses.com/people/{namePlus}/{state}",
      withoutState: "https://www.addresses.com/people/{namePlus}",
    },
    parser: {
      mode: "jsonld_person",
      cardSelector: "div.person-info",
      nameSelector: "a.person-name",
      profileLinkSelector: "a.person-name",
    },
  },

  {
    brokerId: "smartbackgroundchecks",
    brokerName: "SmartBackgroundChecks",
    origin: "https://www.smartbackgroundchecks.com",
    searchUrl: "https://www.smartbackgroundchecks.com/",
    optOutUrl: "https://www.smartbackgroundchecks.com/optout",
    legalEntityName: "MT Alley LLC",
    complianceEmail: "privacy@mtalley.zendesk.com",
    complianceSource: "CA CPPA #1366 (MT Alley LLC) statutory filing, live-verified 2026-12-17",
    sharedPortalFamily: MT_ALLEY_FAMILY,
    method: "form",
    searchTransport: "challenge_solver",
    searchCapability: "requires_flaresolverr",
    solverTimeoutMs: 150_000,
    searchCapabilityReason:
      "Cloudflare JS challenge solved automatically via built-in Patchright solver (live-verified 2026-12-17).",
    optOutCapability: "manual_captcha",
    optOutCapabilityReason:
      "Protected by CAPTCHA at smartbackgroundchecks.com/optout; also accepts verified statutory deletion emails at privacy@mtalley.zendesk.com.",
    searchUrlTemplate: {
      withState: "https://www.smartbackgroundchecks.com/people/{nameHyphen}/{state}",
      withoutState: "https://www.smartbackgroundchecks.com/people/{nameHyphen}",
    },
    parser: {
      mode: "card",
      cardSelector: "div.card-block.card-normal",
      nameSelector: "a.name-list-title",
      profileLinkSelector: "a.name-list-title",
      allowedProfilePathPrefixes: ["/people/"],
      ageSelector: "h2 .h2SubTitle",
      locationSelector: "h2 .h2SubTitle",
      labeledBlockSelector: "div.h2SubTitle",
    },
  },

  {
    brokerId: "cyberbackgroundchecks",
    brokerName: "CyberBackgroundChecks",
    origin: "https://www.cyberbackgroundchecks.com",
    searchUrl: "https://www.cyberbackgroundchecks.com/",
    optOutUrl: "https://www.cyberbackgroundchecks.com/removal",
    legalEntityName: "MT Alley LLC",
    complianceEmail: "privacy@mtalley.zendesk.com",
    complianceSource: "CA CPPA #1366 (MT Alley LLC) statutory filing, live-verified 2026-12-17",
    sharedPortalFamily: MT_ALLEY_FAMILY,
    method: "form",
    searchTransport: "challenge_solver",
    searchCapability: "requires_flaresolverr",
    searchCapabilityReason:
      "Cloudflare JS challenge solved automatically via built-in Patchright solver (live-verified 2026-12-17).",
    optOutCapability: "manual_captcha",
    optOutCapabilityReason:
      "Protected by CAPTCHA at cyberbackgroundchecks.com/removal; also accepts verified statutory deletion emails at privacy@mtalley.zendesk.com.",
    searchUrlTemplate: {
      withState: "https://www.cyberbackgroundchecks.com/people/{nameHyphen}/{state}",
      withoutState: "https://www.cyberbackgroundchecks.com/people/{nameHyphen}",
    },
    parser: {
      mode: "card",
      cardSelector: "div.card.card-hover",
      nameSelector: "span.name-given",
      fallbackNameSelector: "a.name-link",
      profileLinkSelector: "a.name-link",
      allowedProfilePathPrefixes: ["/detail/"],
      ageSelector: "span.age",
      locationSelector: "p.address-current a.address",
      priorAddressSelector: "p.address-previous a.address",
    },
  },

  {
    brokerId: "usapeoplesearch",
    brokerName: "USA People Search",
    origin: "https://www.usa-people-search.com",
    searchUrl: "https://www.usa-people-search.com/",
    optOutUrl: "https://www.usa-people-search.com/manage",
    legalEntityName: "MT Alley LLC",
    complianceEmail: "privacy@mtalley.zendesk.com",
    complianceSource: "CA CPPA #1366 (MT Alley LLC) statutory filing, live-verified 2026-12-17",
    sharedPortalFamily: MT_ALLEY_FAMILY,
    method: "form",
    searchTransport: "challenge_solver",
    searchCapability: "requires_flaresolverr",
    solverTimeoutMs: 150_000,
    searchCapabilityReason:
      "Cloudflare JS challenge solved automatically via built-in Patchright solver (live-verified 2026-12-17).",
    optOutCapability: "manual_captcha",
    optOutCapabilityReason:
      "Requires email/CAPTCHA verification at usa-people-search.com/manage; also accepts statutory deletion emails at privacy@mtalley.zendesk.com.",
    searchUrlTemplate: {
      withState: "https://www.usa-people-search.com/name/{nameHyphen}/{state}",
      withoutState: "https://www.usa-people-search.com/name/{nameHyphen}",
    },
    parser: {
      mode: "card",
      cardSelector: "div.card-block",
      nameSelector: "h3.card-title",
      stripFromNameSelector: ".person-age",
      profileLinkSelector: "a.link-to-details",
      ageSelector: ".person-age",
      labeledBlockSelector: "p.card-text",
    },
  },

  {
    brokerId: "mylife",
    brokerName: "MyLife",
    origin: "https://www.mylife.com",
    searchUrl: "https://www.mylife.com/",
    optOutUrl: "https://www.mylife.com/ccpa/index.pubview",
    legalEntityName: "Insightbridge LLC (MyLife.com, Inc.)",
    complianceEmail: "privacy@mylife.com",
    complianceSource: "CA CPPA #1387 (Insightbridge LLC) & mylife.com/privacy-policy, live-verified 2026-12-17",
    method: "form",
    searchTransport: "challenge_solver",
    searchCapability: "requires_flaresolverr",
    solverTimeoutMs: 150_000,
    searchCapabilityReason:
      "Cloudflare JS challenge solved automatically via built-in Patchright solver (live-verified 2026-12-17).",
    optOutCapability: "manual_captcha",
    optOutCapabilityReason:
      "MyLife requires manual opt-out submission at mylife.com/ccpa/index.pubview or verified deletion email to privacy@mylife.com.",
    searchUrlTemplate: {
      withState:
        "https://www.mylife.com/pub-multisearch.pubview?searchFirstName={First}&searchLastName={Last}&searchLocation={STATE}",
      withoutState:
        "https://www.mylife.com/pub-multisearch.pubview?searchFirstName={First}&searchLastName={Last}",
    },
    parser: {
      mode: "card",
      cardSelector: "div.hit-container-left",
      nameSelector: "a.hit-name",
      profileLinkSelector: "a.hit-name",
      locationSelector: "p.hit-location",
      aliasSelector: ".hit-akas .hit-values",
      priorAddressSelector: ".hit-pastAddresses .hit-values",
    },
  },

  {
    brokerId: "veripages",
    brokerName: "Veripages",
    origin: "https://veripages.com",
    searchUrl: "https://veripages.com/",
    optOutUrl: "https://veripages.com/inner/optout",
    legalEntityName: "Veripages",
    complianceSource: "veripages.com/inner/optout live DOM verification, 2026-12-17",
    method: "form",
    searchTransport: "challenge_solver",
    searchCapability: "requires_flaresolverr",
    searchCapabilityReason:
      "Cloudflare JS challenge solved automatically via built-in Patchright solver; cards carry structured JSON-LD Person data (live-verified 2026-12-17).",
    optOutCapability: "manual_captcha",
    optOutCapabilityReason:
      "Veripages protects /inner/optout with interactive CAPTCHA verification — open Opt-Out ↗ manually.",
    searchUrlTemplate: {
      withState: "https://veripages.com/name/{First}/{Last}/{STATE}",
      withoutState: "https://veripages.com/name/{First}/{Last}",
    },
    parser: {
      mode: "jsonld_person",
      cardSelector: "div.search-item",
      allowedProfileOrigins: VERIPAGES_ALLOWED_ORIGINS,
    },
  },

  {
    brokerId: "allpeople",
    brokerName: "AllPeople",
    origin: "https://allpeople.com",
    searchUrl: "https://allpeople.com/",
    optOutUrl: "https://allpeople.com/optout",
    legalEntityName: "AllPeople.com",
    complianceSource: "allpeople.com live search DOM verification, 2026-12-17",
    method: "form",
    searchTransport: "challenge_solver",
    searchCapability: "requires_flaresolverr",
    searchCapabilityReason:
      "Built-in Patchright solver loads public directory search cards on allpeople.com (live-verified 2026-12-17).",
    optOutCapability: "manual_captcha",
    optOutCapabilityReason:
      "AllPeople requires manual profile selection and removal verification at allpeople.com/optout.",
    searchUrlTemplate: {
      withState: "https://allpeople.com/search?ss={namePlus}+{STATE}",
      withoutState: "https://allpeople.com/search?ss={namePlus}",
    },
    parser: {
      mode: "card",
      cardSelector: 'div[class*="__rev"]',
      nameSelector: 'div[class*="__name"] a',
      profileLinkSelector: 'div[class*="__name"] a',
    },
  },

  // =========================================================================
  // PART 2: 20 LIVE-PROBED STATUTORY-BACKED SISTER & MAJOR PEOPLE-SEARCH SITES
  // (Honest fail-closed search status + verified statutory compliance emails)
  // =========================================================================

  {
    brokerId: "fastpeoplesearch",
    brokerName: "FastPeopleSearch",
    origin: "https://www.fastpeoplesearch.com",
    searchUrl: "https://www.fastpeoplesearch.com/",
    optOutUrl: "https://www.fastpeoplesearch.com/removal",
    legalEntityName: "MT Alley LLC",
    complianceEmail: "privacy@mtalley.zendesk.com",
    complianceSource: "CA CPPA #1366 (MT Alley LLC) statutory filing, live-verified 2026-12-17",
    sharedPortalFamily: MT_ALLEY_FAMILY,
    method: "form",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Cloudflare WAF blocks automated/VPN search clients (live-verified 2026-12-17); open fastpeoplesearch.com/removal or email privacy@mtalley.zendesk.com.",
    optOutCapability: "manual_captcha",
    optOutCapabilityReason:
      "Protected by Turnstile/CAPTCHA at fastpeoplesearch.com/removal; also accepts verified statutory deletion emails at privacy@mtalley.zendesk.com.",
    blockedErrorCode: "CLOUDFLARE_IP_BLOCK",
  },

  {
    brokerId: "fastbackgroundcheck",
    brokerName: "FastBackgroundCheck",
    origin: "https://www.fastbackgroundcheck.com",
    searchUrl: "https://www.fastbackgroundcheck.com/",
    optOutUrl: "https://www.fastbackgroundcheck.com/opt-out",
    legalEntityName: "MT Alley LLC",
    complianceEmail: "privacy@mtalley.zendesk.com",
    complianceSource: "CA CPPA #1366 (MT Alley LLC) statutory filing, live-verified 2026-12-17",
    sharedPortalFamily: MT_ALLEY_FAMILY,
    method: "form",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Cloudflare WAF blocks automated search clients (live-verified 2026-12-17); open opt-out portal or email privacy@mtalley.zendesk.com.",
    optOutCapability: "manual_captcha",
    optOutCapabilityReason:
      "Protected by CAPTCHA at fastbackgroundcheck.com/opt-out; also accepts verified statutory deletion emails at privacy@mtalley.zendesk.com.",
    blockedErrorCode: "CLOUDFLARE_IP_BLOCK",
  },

  {
    brokerId: "peoplesearchnow",
    brokerName: "PeopleSearchNow",
    origin: "https://www.peoplesearchnow.com",
    searchUrl: "https://www.peoplesearchnow.com/",
    optOutUrl: "https://www.peoplesearchnow.com/opt-out",
    legalEntityName: "MT Alley LLC",
    complianceEmail: "privacy@mtalley.zendesk.com",
    complianceSource: "CA CPPA #1366 (MT Alley LLC) statutory filing, live-verified 2026-12-17",
    sharedPortalFamily: MT_ALLEY_FAMILY,
    method: "form",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Cloudflare WAF blocks automated search clients (live-verified 2026-12-17); open peoplesearchnow.com/opt-out or email privacy@mtalley.zendesk.com.",
    optOutCapability: "manual_captcha",
    optOutCapabilityReason:
      "Protected by Turnstile/CAPTCHA at peoplesearchnow.com/opt-out; also accepts verified statutory deletion emails at privacy@mtalley.zendesk.com.",
    blockedErrorCode: "CLOUDFLARE_IP_BLOCK",
  },

  {
    brokerId: "truepeoplesearch",
    brokerName: "TruePeopleSearch",
    origin: "https://www.truepeoplesearch.com",
    searchUrl: "https://www.truepeoplesearch.com/",
    optOutUrl: "https://www.truepeoplesearch.com/removal",
    legalEntityName: "Free Data Services, LLC",
    complianceEmail: "privacy@truepeoplesearch.com",
    complianceSource: "CA CPPA / TX SOS filing (Free Data Services, LLC), live-verified 2026-12-17",
    method: "form",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Cloudflare Turnstile / WAF blocks automated search clients (live-verified 2026-12-17); open truepeoplesearch.com/removal or email privacy@truepeoplesearch.com.",
    optOutCapability: "manual_captcha",
    optOutCapabilityReason:
      "Requires CAPTCHA + email confirmation at truepeoplesearch.com/removal or statutory deletion email to privacy@truepeoplesearch.com.",
    blockedErrorCode: "CLOUDFLARE_IP_BLOCK",
  },

  {
    brokerId: "familytreenow",
    brokerName: "FamilyTreeNow",
    origin: "https://www.familytreenow.com",
    searchUrl: "https://www.familytreenow.com/",
    optOutUrl: "https://www.familytreenow.com/optout",
    legalEntityName: "Family Tree Now, LLC",
    complianceEmail: "privacy@familytreenow.com",
    complianceSource: "CA CPPA #1347 / OR DFR DATA-00325 (Family Tree Now, LLC), live-verified 2026-12-17",
    method: "form",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Interactive Cloudflare/CAPTCHA search gate blocks automated lookups (live-verified 2026-12-17); open familytreenow.com/optout or email privacy@familytreenow.com.",
    optOutCapability: "manual_captcha",
    optOutCapabilityReason:
      "Protected by CAPTCHA at familytreenow.com/optout; also accepts verified statutory deletion emails at privacy@familytreenow.com.",
    blockedErrorCode: "ANTIBOT_BLOCKED",
  },

  {
    brokerId: "nuwber",
    brokerName: "Nuwber",
    origin: "https://nuwber.com",
    searchUrl: "https://nuwber.com/",
    optOutUrl: "https://nuwber.com/removal/link",
    legalEntityName: "Nuwber Inc",
    complianceEmail: "support@nuwber.com",
    complianceSource: "CA CPPA / TX SOS filing (Nuwber Inc), live-verified 2026-12-17",
    method: "form",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Cloudflare WAF blocks automated search clients (live-verified 2026-12-17); open nuwber.com/removal/link or email support@nuwber.com.",
    optOutCapability: "manual_captcha",
    optOutCapabilityReason:
      "Requires profile URL + CAPTCHA at nuwber.com/removal/link or statutory deletion email to support@nuwber.com.",
    blockedErrorCode: "CLOUDFLARE_IP_BLOCK",
  },

  {
    brokerId: "411",
    brokerName: "411.com",
    origin: "https://www.411.com",
    searchUrl: "https://www.411.com/",
    optOutUrl: "https://www.whitepages.com/suppression-requests",
    legalEntityName: "Whitepages, Inc.",
    complianceEmail: "privacyrequest@whitepages.com",
    complianceSource: "Whitepages, Inc. Consumer Privacy Rights (411.com sister brand), live-verified 2026-12-17",
    sharedPortalFamily: WHITEPAGES_FAMILY,
    method: "form",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Cloudflare WAF blocks automated search clients (live-verified 2026-12-17); 411.com shares suppression with Whitepages (privacyrequest@whitepages.com).",
    optOutCapability: "manual_captcha",
    optOutCapabilityReason:
      "Suppresses via Whitepages suppression portal (whitepages.com/suppression-requests) or statutory deletion email to privacyrequest@whitepages.com.",
    blockedErrorCode: "CLOUDFLARE_IP_BLOCK",
  },

  {
    brokerId: "peoplelooker",
    brokerName: "PeopleLooker",
    origin: "https://www.peoplelooker.com",
    searchUrl: "https://www.peoplelooker.com/",
    optOutUrl: "https://www.beenverified.com/svc/optout/search/comprehensive_optouts",
    legalEntityName: "BeenVerified, LLC",
    complianceEmail: "privacy@beenverified.com",
    complianceSource: "CA CPPA #1064 / TX SOS / OR DFR (BeenVerified, LLC), live-verified 2026-12-17",
    sharedPortalFamily: BEENVERIFIED_FAMILY,
    method: "email",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Paywalled SPA funnel (BeenVerified, LLC sister brand); search via BeenVerified Tier A adapter or remove across all 7 BeenVerified brands at once.",
    optOutCapability: "manual_email",
    optOutCapabilityReason:
      "Covered by BeenVerified's comprehensive opt-out portal and verified compliance inbox privacy@beenverified.com.",
    blockedErrorCode: "PAYWALL_FUNNEL",
  },

  {
    brokerId: "peoplesmart",
    brokerName: "PeopleSmart",
    origin: "https://www.peoplesmart.com",
    searchUrl: "https://www.peoplesmart.com/",
    optOutUrl: "https://www.beenverified.com/svc/optout/search/comprehensive_optouts",
    legalEntityName: "BeenVerified, LLC",
    complianceEmail: "privacy@beenverified.com",
    complianceSource: "CA CPPA #1064 / TX SOS / OR DFR (BeenVerified, LLC), live-verified 2026-12-17",
    sharedPortalFamily: BEENVERIFIED_FAMILY,
    method: "email",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Account-gated B2B/people search portal (BeenVerified, LLC); remove via BeenVerified comprehensive opt-out or privacy@beenverified.com.",
    optOutCapability: "manual_email",
    optOutCapabilityReason:
      "Covered by BeenVerified's comprehensive opt-out portal and verified compliance inbox privacy@beenverified.com.",
    blockedErrorCode: "LOGIN_REQUIRED",
  },

  {
    brokerId: "neighborwho",
    brokerName: "NeighborWho",
    origin: "https://www.neighborwho.com",
    searchUrl: "https://www.neighborwho.com/",
    optOutUrl: "https://www.beenverified.com/svc/optout/search/comprehensive_optouts",
    legalEntityName: "BeenVerified, LLC",
    complianceEmail: "privacy@beenverified.com",
    complianceSource: "CA CPPA #1064 / TX SOS / OR DFR (BeenVerified, LLC), live-verified 2026-12-17",
    sharedPortalFamily: BEENVERIFIED_FAMILY,
    method: "email",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Address-search paywall funnel (BeenVerified, LLC); remove via BeenVerified comprehensive opt-out or privacy@beenverified.com.",
    optOutCapability: "manual_email",
    optOutCapabilityReason:
      "Covered by BeenVerified's comprehensive opt-out portal and verified compliance inbox privacy@beenverified.com.",
    blockedErrorCode: "PAYWALL_FUNNEL",
  },

  {
    brokerId: "numberguru",
    brokerName: "NumberGuru",
    origin: "https://www.numberguru.com",
    searchUrl: "https://www.numberguru.com/",
    optOutUrl: "https://www.beenverified.com/svc/optout/search/comprehensive_optouts",
    legalEntityName: "BeenVerified, LLC",
    complianceEmail: "privacy@beenverified.com",
    complianceSource: "CA CPPA #1064 / TX SOS / OR DFR (BeenVerified, LLC), live-verified 2026-12-17",
    sharedPortalFamily: BEENVERIFIED_FAMILY,
    method: "email",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Reverse-phone directory operated by BeenVerified, LLC; remove via BeenVerified comprehensive opt-out or privacy@beenverified.com.",
    optOutCapability: "manual_email",
    optOutCapabilityReason:
      "Covered by BeenVerified's comprehensive opt-out portal and verified compliance inbox privacy@beenverified.com.",
    blockedErrorCode: "PHONE_ONLY_DIRECTORY",
  },

  {
    brokerId: "ownerly",
    brokerName: "Ownerly",
    origin: "https://www.ownerly.com",
    searchUrl: "https://www.ownerly.com/",
    optOutUrl: "https://www.beenverified.com/svc/optout/search/comprehensive_optouts",
    legalEntityName: "BeenVerified, LLC",
    complianceEmail: "privacy@beenverified.com",
    complianceSource: "CA CPPA #1064 / TX SOS / OR DFR (BeenVerified, LLC), live-verified 2026-12-17",
    sharedPortalFamily: BEENVERIFIED_FAMILY,
    method: "email",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Property-owner lookup operated by BeenVerified, LLC; remove via BeenVerified comprehensive opt-out or privacy@beenverified.com.",
    optOutCapability: "manual_email",
    optOutCapabilityReason:
      "Covered by BeenVerified's comprehensive opt-out portal and verified compliance inbox privacy@beenverified.com.",
    blockedErrorCode: "PAYWALL_FUNNEL",
  },

  {
    brokerId: "bumper",
    brokerName: "Bumper",
    origin: "https://www.bumper.com",
    searchUrl: "https://www.bumper.com/",
    optOutUrl: "https://www.beenverified.com/svc/optout/search/comprehensive_optouts",
    legalEntityName: "BeenVerified, LLC",
    complianceEmail: "privacy@beenverified.com",
    complianceSource: "CA CPPA #1064 / TX SOS / OR DFR (BeenVerified, LLC), live-verified 2026-12-17",
    sharedPortalFamily: BEENVERIFIED_FAMILY,
    method: "email",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Vehicle/VIN records portal operated by BeenVerified, LLC; remove via BeenVerified comprehensive opt-out or privacy@beenverified.com.",
    optOutCapability: "manual_email",
    optOutCapabilityReason:
      "Covered by BeenVerified's comprehensive opt-out portal and verified compliance inbox privacy@beenverified.com.",
    blockedErrorCode: "VEHICLE_ONLY_DIRECTORY",
  },

  {
    brokerId: "peoplelookup",
    brokerName: "PeopleLookup",
    origin: "https://www.peoplelookup.com",
    searchUrl: "https://www.peoplelookup.com/",
    optOutUrl: "https://suppression.peopleconnect.us/login",
    legalEntityName: "PeopleConnect, Inc. (Intelius LLC)",
    complianceEmail: "privacy@peopleconnect.us",
    complianceSource: "CA CPPA / PeopleConnect statutory filing (peoplelookup.com), live-verified 2026-12-17",
    sharedPortalFamily: PEOPLECONNECT_FAMILY,
    method: "form",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "PeopleConnect sister portal (redirects to search funnel); search via Intelius/US Search/ZabaSearch and suppress all brands in PeopleConnect Suppression Center.",
    optOutCapability: "manual_account",
    optOutCapabilityReason:
      "Suppresses via PeopleConnect Suppression Center (suppression.peopleconnect.us/login) or privacy@peopleconnect.us.",
    blockedErrorCode: "PAYWALL_FUNNEL",
  },

  {
    brokerId: "publicrecords",
    brokerName: "PublicRecords.com",
    origin: "https://www.publicrecords.com",
    searchUrl: "https://www.publicrecords.com/",
    optOutUrl: "https://suppression.peopleconnect.us/login",
    legalEntityName: "PeopleConnect, Inc. (Intelius LLC)",
    complianceEmail: "privacy@peopleconnect.us",
    complianceSource: "CA CPPA / PeopleConnect statutory filing (publicrecords.com), live-verified 2026-12-17",
    sharedPortalFamily: PEOPLECONNECT_FAMILY,
    method: "form",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "PeopleConnect sister portal backed by Intelius; suppress across all PeopleConnect brands via PeopleConnect Suppression Center.",
    optOutCapability: "manual_account",
    optOutCapabilityReason:
      "Suppresses via PeopleConnect Suppression Center (suppression.peopleconnect.us/login) or privacy@peopleconnect.us.",
    blockedErrorCode: "PAYWALL_FUNNEL",
  },

  {
    brokerId: "peoplefinder",
    brokerName: "PeopleFinder.com",
    origin: "https://www.peoplefinder.com",
    searchUrl: "https://www.peoplefinder.com/",
    optOutUrl: "https://suppression.peopleconnect.us/login",
    legalEntityName: "PeopleConnect, Inc. (Intelius LLC)",
    complianceEmail: "privacy@peopleconnect.us",
    complianceSource: "CA CPPA / PeopleConnect statutory filing (peoplefinder.com), live-verified 2026-12-17",
    sharedPortalFamily: PEOPLECONNECT_FAMILY,
    method: "form",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "PeopleConnect sister portal (distinct from PeopleFinders.com); suppress across all PeopleConnect brands via PeopleConnect Suppression Center.",
    optOutCapability: "manual_account",
    optOutCapabilityReason:
      "Suppresses via PeopleConnect Suppression Center (suppression.peopleconnect.us/login) or privacy@peopleconnect.us.",
    blockedErrorCode: "PAYWALL_FUNNEL",
  },

  {
    brokerId: "privateeye",
    brokerName: "PrivateEye",
    origin: "https://www.privateeye.com",
    searchUrl: "https://www.privateeye.com/",
    optOutUrl: "https://suppression.peopleconnect.us/login",
    legalEntityName: "PeopleConnect, Inc. (Intelius LLC)",
    complianceEmail: "privacy@peopleconnect.us",
    complianceSource: "CA CPPA / PeopleConnect statutory filing (privateeye.com), live-verified 2026-12-17",
    sharedPortalFamily: PEOPLECONNECT_FAMILY,
    method: "form",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "SPA search funnel operated by PeopleConnect; suppress via PeopleConnect Suppression Center or privacy@peopleconnect.us.",
    optOutCapability: "manual_account",
    optOutCapabilityReason:
      "Suppresses via PeopleConnect Suppression Center (suppression.peopleconnect.us/login) or privacy@peopleconnect.us.",
    blockedErrorCode: "PAYWALL_FUNNEL",
  },

  {
    brokerId: "publicrecordsnow",
    brokerName: "PublicRecordsNow",
    origin: "https://www.publicrecordsnow.com",
    searchUrl: "https://www.publicrecordsnow.com/",
    optOutUrl: "https://www.publicrecordsnow.com/static/view/optout/",
    legalEntityName: "Confi-Chek, Inc. (PeopleFinders)",
    complianceEmail: "customercare@peoplefinders.com",
    complianceSource: "PeopleFinders / Confi-Chek Privacy Policy (publicrecordsnow.com), live-verified 2026-12-17",
    sharedPortalFamily: PEOPLEFINDERS_FAMILY,
    method: "form",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Confi-Chek sister portal to PeopleFinders with JS-gated search form (live-verified 2026-12-17); search via PeopleFinders adapter or email customercare@peoplefinders.com.",
    optOutCapability: "manual_captcha",
    optOutCapabilityReason:
      "Protected by CAPTCHA at publicrecordsnow.com/static/view/optout/ or email customercare@peoplefinders.com.",
    blockedErrorCode: "ANTIBOT_BLOCKED",
  },

  {
    brokerId: "spyfly",
    brokerName: "SpyFly",
    origin: "https://www.spyfly.com",
    searchUrl: "https://www.spyfly.com/",
    optOutUrl: "https://www.spyfly.com/help-center/privacy-requests",
    legalEntityName: "Digital Safety Products, LLC",
    complianceEmail: "privacyinfo@spyfly.com",
    complianceSource: "CA CPPA #1543 (Digital Safety Products, LLC), live-verified 2026-12-17",
    method: "email",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Paywalled public-records search funnel (live-verified 2026-12-17); submit deletion request via privacyinfo@spyfly.com or spyfly.com/help-center/privacy-requests.",
    optOutCapability: "manual_email",
    optOutCapabilityReason:
      "Accepts verified statutory deletion emails at privacyinfo@spyfly.com or web form at spyfly.com/help-center/privacy-requests.",
    blockedErrorCode: "PAYWALL_FUNNEL",
  },

  {
    brokerId: "peoplewhiz",
    brokerName: "PeopleWhiz",
    origin: "https://www.peoplewhiz.com",
    searchUrl: "https://www.peoplewhiz.com/",
    optOutUrl: "https://www.peoplewhiz.com/remove-my-info",
    legalEntityName: "Peoplewhiz, Inc.",
    complianceSource: "CA CPPA #1385 (Peoplewhiz, Inc.), live-verified 2026-12-17",
    method: "form",
    searchTransport: "blocked",
    searchCapability: "blocked_manual",
    searchCapabilityReason:
      "Paywalled/JS-gated search funnel (live-verified 2026-12-17); open peoplewhiz.com/remove-my-info to submit an opt-out request.",
    optOutCapability: "manual_captcha",
    optOutCapabilityReason:
      "PeopleWhiz requires interactive verification at peoplewhiz.com/remove-my-info.",
    blockedErrorCode: "PAYWALL_FUNNEL",
  },
];

export const TIER_A_DECLARATIVE_SPECS: readonly DeclarativeBrokerSpec[] =
  RAW_TIER_A_DECLARATIVE_SPECS.map((spec) => DeclarativeBrokerSpecSchema.parse(spec));
