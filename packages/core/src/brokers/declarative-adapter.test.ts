import { describe, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import {
  DeclarativeBrokerSpecSchema,
  buildDeclarativeSearchUrl,
  createDeclarativeBrokerAdapter,
  parseDeclarativeSearchHtml,
} from "./declarative-adapter.js";
import { TIER_A_DECLARATIVE_SPECS } from "./declarative/tier-a-specs.js";
import {
  getBrokerAdapter,
  listBrokerAdapters,
  listBrokerIds,
  listLiveSearchableBrokerIds,
} from "./registry.js";
import { SearchBlockedError } from "./types.js";

function findSpec(id: string) {
  const spec = TIER_A_DECLARATIVE_SPECS.find((s) => s.brokerId === id);
  if (!spec) throw new Error(`Missing declarative spec: ${id}`);
  return spec;
}

describe("Declarative Tier A Adapter Engine (Spec 014)", () => {
  it("AC-1 & AC-2: validates all 31 declarative specs and exposes 47 unique Tier A adapters (21 live-searchable, 41 compliance emails)", () => {
    expect(TIER_A_DECLARATIVE_SPECS).toHaveLength(31);

    const ids = listBrokerIds();
    expect(ids).toHaveLength(47);
    expect(new Set(ids).size).toBe(47);

    const adapters = listBrokerAdapters();
    const liveSearchable = adapters.filter(
      (a) => a.searchCapability === "working" || a.searchCapability === "requires_flaresolverr",
    );
    expect(liveSearchable).toHaveLength(21);

    // Issue #123: Canonical live-searchable broker list includes requires_turnstile_solver (infotracer) -> 22 brokers
    const allLiveSearchableIds = listLiveSearchableBrokerIds();
    expect(allLiveSearchableIds).toHaveLength(22);
    expect(allLiveSearchableIds).toContain("infotracer");

    // Issue #112: Known-slow Turnstile brokers configure an explicit 150s per-broker solver timeout
    expect(findSpec("mylife").solverTimeoutMs).toBe(150_000);
    expect(findSpec("smartbackgroundchecks").solverTimeoutMs).toBe(150_000);
    expect(findSpec("usapeoplesearch").solverTimeoutMs).toBe(150_000);

    const withComplianceEmail = adapters.filter((a) => Boolean(a.complianceEmail));
    expect(withComplianceEmail).toHaveLength(41);

    // Every declarative spec uses HTTPS and passes strict Zod schema validation
    for (const spec of TIER_A_DECLARATIVE_SPECS) {
      expect(() => DeclarativeBrokerSpecSchema.parse(spec)).not.toThrow();
      expect(spec.origin.startsWith("https://")).toBe(true);
      expect(spec.searchUrl.startsWith("https://")).toBe(true);
      expect(spec.optOutUrl.startsWith("https://")).toBe(true);
      expect(getBrokerAdapter(spec.brokerId)?.brokerName).toBe(spec.brokerName);
    }

    // Invalid specs are rejected by Zod
    expect(() =>
      DeclarativeBrokerSpecSchema.parse({
        ...findSpec("freepeopledirectory"),
        origin: "http://insecure.example.com",
      }),
    ).toThrow();
    expect(() =>
      DeclarativeBrokerSpecSchema.parse({
        ...findSpec("freepeopledirectory"),
        brokerId: "Bad_Slug!",
      }),
    ).toThrow();
    expect(() =>
      DeclarativeBrokerSpecSchema.parse({
        ...findSpec("freepeopledirectory"),
        parser: undefined,
      }),
    ).toThrow();
  });

  it("AC-5: buildDeclarativeSearchUrl and describeSearchRequest send only minimal name + state/city (never street, ZIP, DOB, email, or phone)", () => {
    const profile = {
      firstName: "Jane",
      lastName: "Doe",
      dateOfBirth: "1985-04-12",
      emails: ["jane.doe@example.com"],
      phones: ["555-0199"],
      addresses: [
        {
          street: "100 Main St",
          city: "Springfield",
          state: "Illinois",
          zip: "62701",
          country: "US",
        },
      ],
    };

    for (const spec of TIER_A_DECLARATIVE_SPECS) {
      const adapter = createDeclarativeBrokerAdapter(spec);
      const desc = adapter.describeSearchRequest(profile);
      expect(desc.targetUrl.startsWith("https://")).toBe(true);
      expect(desc.targetUrl).not.toContain("100");
      expect(desc.targetUrl).not.toContain("Main");
      expect(desc.targetUrl).not.toContain("62701");
      expect(desc.targetUrl).not.toContain("1985");
      expect(desc.targetUrl).not.toContain("jane.doe@example.com");
      expect(desc.targetUrl).not.toContain("555-0199");
      expect(desc.valuesSent?.firstName).toBe("Jane");
      expect(desc.valuesSent?.lastName).toBe("Doe");
      expect(desc.valuesSent?.state).toBe("IL");
    }

    expect(buildDeclarativeSearchUrl(profile, findSpec("freepeopledirectory"))).toBe(
      "https://www.freepeopledirectory.com/name/jane-doe/il",
    );
    expect(buildDeclarativeSearchUrl(profile, findSpec("zabasearch"))).toBe(
      "https://www.zabasearch.com/people/jane+doe/illinois/",
    );
    expect(buildDeclarativeSearchUrl(profile, findSpec("veripages"))).toBe(
      "https://veripages.com/name/Jane/Doe/IL",
    );
    expect(
      buildDeclarativeSearchUrl({ firstName: "---", lastName: "Doe" }, findSpec("freepeopledirectory")),
    ).toBe("https://www.freepeopledirectory.com/");
  });

  it("AC-3: parses all 11 live-verified declarative people-search DOM structures from synthetic fixtures", () => {
    // 1. FreePeopleDirectory
    const fpd = parseDeclarativeSearchHtml(
      `<a class="card" href="/person/Jane-Doe/Springfield-IL/p12345">
        <h2 class="card-title">Jane Doe</h2>
        <h3 class="city">Springfield, IL</h3>
        <h3><span class="copy-3-bold">Lived In: </span><span>Chicago, IL</span></h3>
        <h3><span class="copy-3-bold">AKA: </span><span>Jane A Doe</span></h3>
        <h3><span class="copy-3-bold">May Know: </span><span>Alex Doe, Pat Doe</span></h3>
      </a>`,
      findSpec("freepeopledirectory"),
    );
    expect(fpd).toHaveLength(1);
    expect(fpd[0]?.observedName).toBe("Jane Doe");
    expect(fpd[0]?.observedCity).toBe("Springfield");
    expect(fpd[0]?.observedState).toBe("IL");
    expect(fpd[0]?.profileUrl).toBe(
      "https://www.freepeopledirectory.com/person/Jane-Doe/Springfield-IL/p12345",
    );
    expect(fpd[0]?.observedRelatives).toEqual(["Alex Doe", "Pat Doe"]);
    expect(fpd[0]?.extra?.priorAddresses).toContain("Chicago");

    // 2. AnyWho
    const anywho = parseDeclarativeSearchHtml(
      `<div class="bg-white p-6x shadow-md">
        <h2><a href="/people/jane+doe/illinois/springfield/a123">Jane M Doe</a></h2>
        <span>Age 44</span>
        <div>Lives in: Oak St, Springfield, IL Used to live in: Peoria, IL</div>
      </div>`,
      findSpec("anywho"),
    );
    expect(anywho).toHaveLength(1);
    expect(anywho[0]?.observedName).toBe("Jane M Doe");
    expect(anywho[0]?.observedAgeRange).toBe("44");
    expect(anywho[0]?.observedCity).toBe("Springfield");
    expect(anywho[0]?.observedState).toBe("IL");
    expect(anywho[0]?.profileUrl).toBe(
      "https://www.anywho.com/people/jane+doe/illinois/springfield/a123",
    );

    // 3. US Search (narrative mode)
    const ussearch = parseDeclarativeSearchHtml(
      `<ul><li class="topresult">
        <p class="topresult__text">
          <a href="/people-search/jane-doe/springfield-il/abc123/">Jane M Doe</a> lives in Springfield, IL.
          Jane has also lived in Peoria, IL · Bloomington, IL.
          Jane is related to <a href="/people-search/alex-doe/">Alex Doe</a> · <a href="/people-search/pat-doe/">Pat Doe</a>.
        </p>
      </li></ul>`,
      findSpec("ussearch"),
    );
    expect(ussearch).toHaveLength(1);
    expect(ussearch[0]?.observedName).toBe("Jane M Doe");
    expect(ussearch[0]?.observedCity).toBe("Springfield");
    expect(ussearch[0]?.observedState).toBe("IL");
    expect(ussearch[0]?.observedRelatives).toEqual(["Alex Doe", "Pat Doe"]);
    expect(ussearch[0]?.extra?.priorAddresses).toBe("Peoria, IL; Bloomington, IL");

    // 4. ZabaSearch
    const zaba = parseDeclarativeSearchHtml(
      `<div class="person" data-age="52" data-location="IL62701">
        <div id="container-name"><h2><a href="https://tracking.intelius.com/?pid=abc">Jane Doe</a></h2></div>
        <div class="container-age"><h3>52</h3></div>
        <div id="container-alt-names"><ul><li>Jane A Doe</li></ul></div>
        <div class="section-box"><h3>Possible Relatives</h3><ul><li>Sam Doe</li></ul></div>
      </div>`,
      findSpec("zabasearch"),
    );
    expect(zaba).toHaveLength(1);
    expect(zaba[0]?.observedName).toBe("Jane Doe");
    expect(zaba[0]?.observedAgeRange).toBe("52");
    expect(zaba[0]?.observedState).toBe("IL");
    expect(zaba[0]?.observedZip).toBe("62701");
    expect(zaba[0]?.profileUrl).toBe("https://tracking.intelius.com/?pid=abc");

    // 5. Addresses.com (JSON-LD Person mode)
    const addresses = parseDeclarativeSearchHtml(
      `<div class="person-info">
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"Person","name":"Jane Doe","address":{"@type":"PostalAddress","addressLocality":"Springfield","addressRegion":"Illinois","postalCode":"62701"},"description":"Jane Doe is in their 40s."}
        </script>
        <a class="person-name" href="/4:opaque-token/">Jane M Doe</a>
      </div>`,
      findSpec("addresses"),
    );
    expect(addresses).toHaveLength(1);
    expect(addresses[0]?.observedName).toBe("Jane M Doe");
    expect(addresses[0]?.observedCity).toBe("Springfield");
    expect(addresses[0]?.observedState).toBe("IL");
    expect(addresses[0]?.observedZip).toBe("62701");
    expect(addresses[0]?.observedAgeRange).toBe("40s");
    expect(addresses[0]?.profileUrl).toBe("https://www.addresses.com/4:opaque-token/");

    // 6. SmartBackgroundChecks
    const sbc = parseDeclarativeSearchHtml(
      `<div class="card-block card-normal">
        <h2>
          <a href="https://www.smartbackgroundchecks.com/people/jane-doe/id999" class="name-list-title">Jane Doe</a>
          <span class="h2SubTitle">Age 39 - Springfield, IL</span>
        </h2>
        <div class="h2SubTitle">Also known as Jane A Doe</div>
        <div class="h2SubTitle">Used to live in Peoria IL, Decatur IL</div>
      </div>`,
      findSpec("smartbackgroundchecks"),
    );
    expect(sbc).toHaveLength(1);
    expect(sbc[0]?.observedName).toBe("Jane Doe");
    expect(sbc[0]?.observedAgeRange).toBe("39");
    expect(sbc[0]?.observedCity).toBe("Springfield");
    expect(sbc[0]?.observedState).toBe("IL");
    expect(sbc[0]?.extra?.aliases).toBe("Jane A Doe");

    // 7. CyberBackgroundChecks
    const cbc = parseDeclarativeSearchHtml(
      `<div class="card card-hover">
        <a class="name-link" href="/detail/jane-doe/pid123"><span class="name-searched-on">Jane Doe</span></a>
        <span class="age">41</span>
        <span class="name-given">Jane Marie Doe</span>
        <p class="address-current"><a class="address">100 Main St, Springfield, IL 62701</a></p>
        <p class="address-previous"><a class="address">200 Oak Ave, Peoria, IL 61602</a></p>
      </div>`,
      findSpec("cyberbackgroundchecks"),
    );
    expect(cbc).toHaveLength(1);
    expect(cbc[0]?.observedName).toBe("Jane Marie Doe");
    expect(cbc[0]?.observedAgeRange).toBe("41");
    expect(cbc[0]?.observedCity).toBe("Springfield");
    expect(cbc[0]?.observedState).toBe("IL");
    expect(cbc[0]?.profileUrl).toBe("https://www.cyberbackgroundchecks.com/detail/jane-doe/pid123");

    // 8. USA People Search
    const ups = parseDeclarativeSearchHtml(
      `<div class="card-block">
        <h3 class="card-title">Jane Marie Doe <span class="person-age">Age 47</span></h3>
        <p class="card-text"><strong>Lives in:</strong> Springfield IL</p>
        <p class="card-text"><strong>Used to live:</strong> Peoria IL, Chicago IL</p>
        <p class="card-text"><strong>AKA:</strong> Jane M Doe</p>
        <p class="card-text"><strong>Related to:</strong> <a>Alex Doe</a>, <a>Sam Doe</a></p>
        <a class="btn link-to-details" href="/jane-marie-doe/abc123">View Details</a>
      </div>`,
      findSpec("usapeoplesearch"),
    );
    expect(ups).toHaveLength(1);
    expect(ups[0]?.observedName).toBe("Jane Marie Doe");
    expect(ups[0]?.observedAgeRange).toBe("47");
    expect(ups[0]?.observedCity).toBe("Springfield");
    expect(ups[0]?.observedState).toBe("IL");
    expect(ups[0]?.observedRelatives).toEqual(["Alex Doe", "Sam Doe"]);
    expect(ups[0]?.profileUrl).toBe("https://www.usa-people-search.com/jane-marie-doe/abc123");

    // 9. MyLife
    const mylife = parseDeclarativeSearchHtml(
      `<div class="hit-container-left">
        <a href="/jane-doe/e998877" class="hit-name">jane marie doe, 58</a>
        <p class="hit-location">springfield, IL, 62701-1234</p>
        <div class="hit-akas"><span class="hit-values">Jane M Doe</span></div>
        <div class="hit-pastAddresses"><span class="hit-values">peoria, IL</span></div>
      </div>`,
      findSpec("mylife"),
    );
    expect(mylife).toHaveLength(1);
    expect(mylife[0]?.observedName).toBe("jane marie doe");
    expect(mylife[0]?.observedAgeRange).toBe("58");
    expect(mylife[0]?.observedCity).toBe("springfield");
    expect(mylife[0]?.observedState).toBe("IL");
    expect(mylife[0]?.observedZip).toBe("62701");
    expect(mylife[0]?.profileUrl).toBe("https://www.mylife.com/jane-doe/e998877");

    // 10. Veripages (JSON-LD Person mode, across all 50 US state + DC map subdomains)
    const veripages = parseDeclarativeSearchHtml(
      `<div class="search-item">
        <script type="application/ld+json">
          {"@context":"https://www.schema.org","@type":"Person","name":"Jane Marie Doe","url":"https://ilmaps.veripages.com/profile/Jane-Doe/AbCdEf","homeLocation":{"@type":"Place","address":{"@type":"PostalAddress","addressLocality":"Springfield","addressRegion":"Illinois","postalCode":"62701"}},"relatedTo":[{"@type":"Person","name":"Alex Doe"}]}
        </script>
      </div>`,
      findSpec("veripages"),
    );
    expect(veripages).toHaveLength(1);
    expect(veripages[0]?.observedName).toBe("Jane Marie Doe");
    expect(veripages[0]?.observedCity).toBe("Springfield");
    expect(veripages[0]?.observedState).toBe("IL");
    expect(veripages[0]?.observedZip).toBe("62701");
    expect(veripages[0]?.observedRelatives).toEqual(["Alex Doe"]);
    expect(veripages[0]?.profileUrl).toBe("https://ilmaps.veripages.com/profile/Jane-Doe/AbCdEf");

    // 11. AllPeople
    const allpeople = parseDeclarativeSearchHtml(
      `<div class="search-module__abc__rev">
        <div class="search-module__abc__name"><a href="/jane+doe_springfield_1k-us">Jane Doe</a></div>
      </div>`,
      findSpec("allpeople"),
    );
    expect(allpeople).toHaveLength(1);
    expect(allpeople[0]?.observedName).toBe("Jane Doe");
    expect(allpeople[0]?.profileUrl).toBe("https://allpeople.com/jane+doe_springfield_1k-us");
  });

  it("AC-4: discards untrusted cross-origin or javascript listing URLs and fails closed on blocked adapters, rate limits, interstitials, and optOut()", async () => {
    // Cross-origin & javascript: hrefs that match the card selector are stripped cleanly
    const unsafe = parseDeclarativeSearchHtml(
      `<a class="card" href="https://evil.example.com/person/phish">
        <h2 class="card-title">Jane Doe</h2>
        <h3 class="city">Springfield, IL</h3>
      </a>
      <a class="card" href="javascript:alert('/person/1')">
        <h2 class="card-title">Jane B Doe</h2>
        <h3 class="city">Peoria, IL</h3>
      </a>`,
      findSpec("freepeopledirectory"),
    );
    expect(unsafe).toHaveLength(2);
    expect(unsafe[0]?.profileUrl).toBeUndefined();
    expect(unsafe[1]?.profileUrl).toBeUndefined();

    // Blocked declarative adapter throws SearchBlockedError without network I/O
    const blockedAdapter = createDeclarativeBrokerAdapter(findSpec("fastpeoplesearch"));
    const dummyPage = {} as Page;
    await expect(
      blockedAdapter.search(dummyPage, { firstName: "Jane", lastName: "Doe" }),
    ).rejects.toBeInstanceOf(SearchBlockedError);

    // Playwright search adapter fails closed on HTTP 429 and Cloudflare interstitial
    const fpdAdapter = createDeclarativeBrokerAdapter(findSpec("freepeopledirectory"));
    const rateLimitedPage = {
      goto: vi.fn().mockResolvedValue({ status: () => 429 }),
      content: vi.fn().mockResolvedValue("Too Many Requests"),
      locator: vi.fn().mockReturnValue({ count: vi.fn().mockResolvedValue(0) }),
    } as unknown as Page;
    await expect(
      fpdAdapter.search(rateLimitedPage, { firstName: "Jane", lastName: "Doe" }),
    ).rejects.toMatchObject({ code: "WAF_RATE_LIMITED" });

    const blockedPage = {
      goto: vi.fn().mockResolvedValue({ status: () => 403 }),
      content: vi.fn().mockResolvedValue("<title>Just a moment...</title>Checking your browser"),
      locator: vi.fn().mockReturnValue({ count: vi.fn().mockResolvedValue(0) }),
    } as unknown as Page;
    await expect(
      fpdAdapter.search(blockedPage, { firstName: "Jane", lastName: "Doe" }),
    ).rejects.toMatchObject({ code: "ANTIBOT_BLOCKED" });

    // optOut() NEVER falsely returns "submitted" on declarative adapters
    const emailAdapter = createDeclarativeBrokerAdapter(findSpec("peoplelooker"));
    const res = await emailAdapter.optOut(dummyPage, { firstName: "Jane", lastName: "Doe" });
    expect(res.status).toBe("requires_manual_verification");
    expect(String(res.evidence.reason)).toContain("privacy@beenverified.com");
  });

  it("AC-6 & AC-7: exposes 47 Tier A entries in merged broker directory and passes anti-enrichment search-field invariants", async () => {
    const { queryBrokerCatalog } = await import("./catalog.js");
    const directory = queryBrokerCatalog(null, { tier: "tier_a", limit: 100 });
    expect(directory.facets.tierA).toBe(47);
    expect(directory.items).toHaveLength(47);
    const tierAIds = new Set(directory.items.map((item) => item.brokerId));
    expect(tierAIds.has("freepeopledirectory")).toBe(true);
    expect(tierAIds.has("smartbackgroundchecks")).toBe(true);
    expect(tierAIds.has("mylife")).toBe(true);
    expect(tierAIds.has("fastpeoplesearch")).toBe(true);

    // Every declarative adapter restricts searchFields strictly to minimal fields
    for (const adapter of listBrokerAdapters()) {
      const fields = adapter.searchFields ?? [];
      expect(
        fields.every(
          (f) =>
            f === "firstName" ||
            f === "lastName" ||
            f === "addresses" ||
            f === "phones" ||
            f === "emails",
        ),
      ).toBe(true);
    }
  });

  it("Issue #112: forwards per-broker solverTimeoutMs (150_000 ms) from DeclarativeBrokerAdapter to FlareSolverrClient", async () => {
    const { setRuntimeFlareSolverrConfig } = await import("../flaresolverr.js");
    const { setRuntimeBuiltinSolverConfig } = await import("../builtin-solver.js");
    setRuntimeBuiltinSolverConfig({ enabled: false });
    setRuntimeFlareSolverrConfig({ url: "http://127.0.0.1:8191", timeoutMs: 90_000 });
    const capturedBodies: Array<{ maxTimeout?: number }> = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      capturedBodies.push(JSON.parse(String(init?.body ?? "{}")) as { maxTimeout?: number });
      return new Response(
        JSON.stringify({
          status: "ok",
          solution: {
            url: "https://www.mylife.com/pub-multisearch.pubview",
            status: 200,
            headers: {},
            response: "<html><body>No results found</body></html>",
            cookies: [],
            userAgent: "Mozilla/5.0",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    try {
      const mylifeAdapter = createDeclarativeBrokerAdapter(findSpec("mylife"));
      const dummyPage = {} as unknown as Page;
      await mylifeAdapter.search(dummyPage, { firstName: "Jane", lastName: "Example" });
      expect(capturedBodies).toHaveLength(1);
      expect(capturedBodies[0]?.maxTimeout).toBe(150_000);
    } finally {
      fetchSpy.mockRestore();
      setRuntimeFlareSolverrConfig(null);
      setRuntimeBuiltinSolverConfig(null);
    }
  });
});
