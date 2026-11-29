/**
 * Target model for the next edition: sponsorship cash collected before the festival.
 *
 * One pure function. The 3-slide deck, the README and the Plan page all read
 * their numbers from here, so they cannot drift apart.
 *
 * Inputs are split on purpose:
 *  - Baseline: facts measured from the last edition's workbook (sourced).
 *  - Scenario: what we assume changes next edition (assumptions, editable).
 */

export interface Baseline {
  deals: number; // signed partnerships, last edition
  value: number; // signed value (cash + in-kind), INR
  cashValue: number; // signed value of cash-type deals, INR
  avgDeal: number; // value / deals
  cashShare: number; // cashValue / value
  earlyCashValue: number; // cash value signed at least `termsDays` before the festival
  earlyCashShare: number; // earlyCashValue / cashValue
  termsDays: number;
  partners: number; // brands with a signed partnership (renewal pool)
  introBrands: number; // brands reached through introductions
  introSigned: number;
  introMet: number;
  weakIntroRate: number; // signed per brand in the weaker introduction campaign
  weakIntroLabel: string;
  inboundBrands: number;
  inboundSigned: number;
  inboundMet: number;
  inboundRate: number;
  proposalToSigned: number; // warm + inbound opportunities: signed / reached proposal
  peakWeeklySignatures: number;
  closers: number; // owners who signed at least one deal
  perCloserWeek: number; // peakWeeklySignatures / closers
  touchToSignDays: number; // first touch -> signature, signed deals
  coldBrands: number;
  coldAttempts: number;
  totalAttempts: number;
  coldSigned: number;
  coldOpenValue: number;
}

export interface Scenario {
  key: "base" | "stretch";
  label: string;
  collect: number; // share of signed cash that lands before the festival under cash-first terms
  cashShare: number | null; // null = keep last edition's cash share
  renewRate: number;
  renewUplift: number;
  introBrands: number;
  inboundBrands: number;
  priceUplift: number;
  activations: number;
  activationPremium: number;
  titleValue: number;
  closers: number;
}

export interface PlanShared {
  inventorySlots: number;
  signingWeeks: number;
  renewMeetingRate: number;
}

export interface PlanStep {
  key: "status_quo" | "terms" | "renew" | "ratecard" | "intro" | "activation";
  betId: string | null;
  label: string;
  deals: number; // incremental signed deals
  signed: number; // incremental signed value, INR
  collected: number; // incremental cash collected before the festival, INR
  how: string; // the arithmetic, in words
}

export interface PlanResult {
  scenario: Scenario;
  steps: PlanStep[];
  deals: number;
  signed: number;
  cashSigned: number;
  collected: number;
  floor: number; // status quo + the two double-down bets only
  multiple: number; // collected / status quo
  capacityDeals: number;
  inventorySlots: number;
  cap: number;
  bound: "none" | "inventory" | "team capacity";
  scaledBy: number; // 1 = uncapped; < 1 = new-brand deals scaled down to fit the cap
  funnel: { stage: string; n: number; note: string }[];
}

const r0 = (n: number) => Math.round(n);

export function computePlan(b: Baseline, s: Scenario, shared: PlanShared): PlanResult {
  const cashShare = s.cashShare ?? b.cashShare;
  const yieldPerRupee = cashShare * s.collect; // signed rupee -> rupee collected before the festival

  // Step 0: run last edition again on last edition's terms.
  const statusQuo = b.earlyCashValue;

  // Bet "terms": the same signed value, collected under cash-first terms.
  const termsCollected = b.value * yieldPerRupee - statusQuo;

  // Bet "renew": last edition's partners, at an uplift.
  const renewDeals = b.partners * s.renewRate;
  const renewSigned = renewDeals * b.avgDeal * (1 + s.renewUplift);

  // New-brand growth (introductions + inbound), before capacity limits.
  let introPlus = Math.max(0, s.introBrands - b.introBrands) * b.weakIntroRate;
  let inboundPlus = Math.max(0, s.inboundBrands - b.inboundBrands) * b.inboundRate;
  const titleDeals = s.titleValue > 0 ? 1 : 0;

  const capacityDeals = s.closers * b.perCloserWeek * shared.signingWeeks;
  const cap = Math.min(capacityDeals, shared.inventorySlots);
  const fixed = b.deals + renewDeals + titleDeals;
  const uncapped = fixed + introPlus + inboundPlus;
  let scaledBy = 1;
  let bound: PlanResult["bound"] = "none";
  if (uncapped > cap && introPlus + inboundPlus > 0) {
    scaledBy = Math.max(0, (cap - fixed) / (introPlus + inboundPlus));
    introPlus *= scaledBy;
    inboundPlus *= scaledBy;
    bound = shared.inventorySlots <= capacityDeals ? "inventory" : "team capacity";
  }

  const newDeals = b.deals + introPlus + inboundPlus;
  const upliftSigned = newDeals * b.avgDeal * s.priceUplift;
  const inboundSigned = inboundPlus * b.avgDeal;
  const ratecardSigned = upliftSigned + inboundSigned;
  const introSigned = introPlus * b.avgDeal;
  const activationSigned = s.activations * s.activationPremium + s.titleValue; // sold as cash only
  const activationCollected = activationSigned * s.collect;

  const L = (n: number) => `₹${(n / 100000).toFixed(2)}L`;
  const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;

  const steps: PlanStep[] = [
    {
      key: "status_quo",
      betId: null,
      label: "Run last edition again, same terms",
      deals: b.deals,
      signed: b.value,
      collected: statusQuo,
      how: `${b.deals} deals, ${L(b.value)} signed, ${L(b.cashValue)} of it cash. Only ${L(b.earlyCashValue)} (${pct(b.earlyCashShare)}) was signed ${b.termsDays}+ days before the festival, which is all that net-${b.termsDays} terms can deliver in time.`,
    },
    {
      key: "terms",
      betId: "B2",
      label: "Cash-first terms",
      deals: 0,
      signed: 0,
      collected: termsCollected,
      how: `${L(b.value)} signed x ${pct(cashShare)} cash x ${pct(s.collect)} collected before the festival = ${L(b.value * yieldPerRupee)}, minus the ${L(statusQuo)} status quo.`,
    },
    {
      key: "renew",
      betId: "B1",
      label: "Renew and refer",
      deals: renewDeals,
      signed: renewSigned,
      collected: renewSigned * yieldPerRupee,
      how: `${b.partners} past partners x ${pct(s.renewRate)} renew = ${renewDeals.toFixed(1)} deals x ${L(b.avgDeal)} x ${(1 + s.renewUplift).toFixed(2)} = ${L(renewSigned)} signed x ${pct(yieldPerRupee)} = ${L(renewSigned * yieldPerRupee)}.`,
    },
    {
      key: "ratecard",
      betId: "B3",
      label: "Rate card with scarcity",
      deals: inboundPlus,
      signed: ratecardSigned,
      collected: ratecardSigned * yieldPerRupee,
      how: `Inbound brands ${b.inboundBrands} to ${s.inboundBrands} at ${pct(b.inboundRate)} = +${inboundPlus.toFixed(1)} deals (${L(inboundSigned)}), plus a ${pct(s.priceUplift)} price lift on ${newDeals.toFixed(1)} new-brand deals (${L(upliftSigned)}) = ${L(ratecardSigned)} signed x ${pct(yieldPerRupee)}.`,
    },
    {
      key: "intro",
      betId: "B4",
      label: "Intro engine",
      deals: introPlus,
      signed: introSigned,
      collected: introSigned * yieldPerRupee,
      how: `Introduced brands ${b.introBrands} to ${s.introBrands} at ${pct(b.weakIntroRate)} (the weaker intro campaign, ${b.weakIntroLabel}) = +${introPlus.toFixed(1)} deals x ${L(b.avgDeal)} = ${L(introSigned)} signed x ${pct(yieldPerRupee)}.`,
    },
    {
      key: "activation",
      betId: "B5",
      label: "Sponsor a channel",
      deals: titleDeals,
      signed: activationSigned,
      collected: activationCollected,
      how: `${s.activations} activation packages x ${L(s.activationPremium)} premium${s.titleValue ? ` + one title sponsor at ${L(s.titleValue)}` : ""} = ${L(activationSigned)}, sold cash-only, x ${pct(s.collect)} collected.`,
    },
  ];

  const deals = steps.reduce((a, x) => a + x.deals, 0);
  const signed = steps.reduce((a, x) => a + x.signed, 0);
  const collected = steps.reduce((a, x) => a + x.collected, 0);
  const cashSigned = (signed - activationSigned) * cashShare + activationSigned;
  const floor = statusQuo + termsCollected + renewSigned * yieldPerRupee;

  // The same plan as a funnel, using last edition's stage rates.
  const newBrands = s.introBrands + s.inboundBrands;
  const conversations =
    s.introBrands * (b.introMet / b.introBrands) + s.inboundBrands * (b.inboundMet / b.inboundBrands) + b.partners * shared.renewMeetingRate;
  const proposals = (deals - titleDeals) / b.proposalToSigned + titleDeals;
  const funnel = [
    { stage: "Prospects", n: newBrands + b.partners, note: `${s.introBrands} introduced + ${s.inboundBrands} inbound + ${b.partners} past partners` },
    { stage: "Conversations", n: conversations, note: `last edition's meeting rates; ${pct(shared.renewMeetingRate)} of past partners assumed` },
    { stage: "Proposals", n: proposals, note: `signed / ${pct(b.proposalToSigned)} (last edition's warm proposal-to-signed rate)` },
    { stage: "Signed deals", n: deals, note: `${L(signed)} signed` },
    { stage: "Cash collected", n: collected, note: `${L(cashSigned)} cash-type x ${pct(s.collect)}` },
  ];

  return {
    scenario: s,
    steps: steps.map((x) => ({ ...x, signed: r0(x.signed), collected: r0(x.collected) })),
    deals,
    signed: r0(signed),
    cashSigned: r0(cashSigned),
    collected: r0(collected),
    floor: r0(floor),
    multiple: collected / statusQuo,
    capacityDeals,
    inventorySlots: shared.inventorySlots,
    cap,
    bound,
    scaledBy,
    funnel,
  };
}

/** Default scenario inputs. Every one of these is an assumption and is editable in the app. */
export const DEFAULT_SCENARIOS: Record<"base" | "stretch", Scenario> = {
  base: {
    key: "base",
    label: "Base",
    collect: 0.85,
    cashShare: null,
    renewRate: 0.6,
    renewUplift: 0.1,
    introBrands: 40,
    inboundBrands: 26,
    priceUplift: 0.15,
    activations: 5,
    activationPremium: 50000,
    titleValue: 0,
    closers: 4,
  },
  stretch: {
    key: "stretch",
    label: "Stretch",
    collect: 0.95,
    cashShare: 0.92,
    renewRate: 0.75,
    renewUplift: 0.15,
    introBrands: 55,
    inboundBrands: 34,
    priceUplift: 0.3,
    activations: 8,
    activationPremium: 50000,
    titleValue: 800000,
    closers: 6,
  },
};

export const DEFAULT_SHARED: PlanShared = { inventorySlots: 55, signingWeeks: 10, renewMeetingRate: 0.8 };
