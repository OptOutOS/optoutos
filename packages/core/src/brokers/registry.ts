import type { BrokerAdapter } from "./types.js";
import { ThatsThemAdapter } from "./thatsthem.js";
import { AdvancedBackgroundChecksAdapter } from "./advancedbackgroundchecks.js";
import { BeenVerifiedAdapter } from "./beenverified.js";
import { CheckPeopleAdapter } from "./checkpeople.js";
import { ClustrMapsAdapter } from "./clustrmaps.js";
import { InfoTracerAdapter } from "./infotracer.js";
import { InstantCheckmateAdapter } from "./instantcheckmate.js";
import { InteliusAdapter } from "./intelius.js";
import { PeopleFindersAdapter } from "./peoplefinders.js";
import { PublicDataUsaAdapter } from "./publicdatausa.js";
import { RadarisAdapter } from "./radaris.js";
import { SearchPeopleFreeAdapter } from "./searchpeoplefree.js";
import { SpokeoAdapter } from "./spokeo.js";
import { TruthFinderAdapter } from "./truthfinder.js";
import { UsPhonebookAdapter } from "./usphonebook.js";
import { WhitepagesAdapter } from "./whitepages.js";
import { createDeclarativeBrokerAdapter } from "./declarative-adapter.js";
import { TIER_A_DECLARATIVE_SPECS } from "./declarative/tier-a-specs.js";

/**
 * Central registry mapping brokerId -> a fresh adapter instance.
 *
 * Moved from apps/cli/src/registry.ts into packages/core (2026-09-10) so
 * both the CLI and the web GUI (apps/web, broker-status dashboard, issue
 * #14) share one registry instead of duplicating the broker list — same
 * reasoning as person-commands.ts's move earlier in this session.
 *
 * ClustrMaps is registered as an explicit offline placeholder (like
 * PublicDataUSA): live 1.1.1.1 DoH verification on 2026-12-14 confirmed its
 * authoritative DNS (srv53.org) answers 127.0.0.1 globally.
 */
function buildRegistry(): Map<string, () => BrokerAdapter> {
  const registry = new Map<string, () => BrokerAdapter>();
  registry.set("thatsthem", () => new ThatsThemAdapter());
  registry.set("advancedbackgroundchecks", () => new AdvancedBackgroundChecksAdapter());
  registry.set("beenverified", () => new BeenVerifiedAdapter());
  registry.set("checkpeople", () => new CheckPeopleAdapter());
  registry.set("clustrmaps", () => new ClustrMapsAdapter());
  registry.set("infotracer", () => new InfoTracerAdapter());
  registry.set("instantcheckmate", () => new InstantCheckmateAdapter());
  registry.set("intelius", () => new InteliusAdapter());
  registry.set("peoplefinders", () => new PeopleFindersAdapter());
  registry.set("publicdatausa", () => new PublicDataUsaAdapter());
  registry.set("radaris", () => new RadarisAdapter());
  registry.set("searchpeoplefree", () => new SearchPeopleFreeAdapter());
  registry.set("spokeo", () => new SpokeoAdapter());
  registry.set("truthfinder", () => new TruthFinderAdapter());
  registry.set("usphonebook", () => new UsPhonebookAdapter());
  registry.set("whitepages", () => new WhitepagesAdapter());
  for (const spec of TIER_A_DECLARATIVE_SPECS) {
    if (registry.has(spec.brokerId)) {
      throw new Error(`Duplicate brokerId in registry: ${spec.brokerId}`);
    }
    registry.set(spec.brokerId, () => createDeclarativeBrokerAdapter(spec));
  }
  return registry;
}

const registry = buildRegistry();

export const LIVE_SEARCH_CAPABILITIES = new Set([
  "working",
  "requires_flaresolverr",
  "requires_turnstile_solver",
] as const);

export function listBrokerIds(): string[] {
  return Array.from(registry.keys()).sort();
}

export function getBrokerAdapter(brokerId: string): BrokerAdapter | undefined {
  return registry.get(brokerId)?.();
}

export function listBrokerAdapters(): BrokerAdapter[] {
  return listBrokerIds().map((id) => registry.get(id)!());
}

/**
 * Canonical list of all live-searchable Tier A broker IDs (`working`,
 * `requires_flaresolverr`, and `requires_turnstile_solver` — Issue #123).
 */
export function listLiveSearchableBrokerIds(): string[] {
  return listBrokerAdapters()
    .filter((a) => LIVE_SEARCH_CAPABILITIES.has(a.searchCapability as never))
    .map((a) => a.brokerId);
}
