#!/usr/bin/env python3
"""Independent ground-truth test set for the sponsor-acquisition AI analyst.

Usage:
    python3 -I build_ground_truth.py "/path/to/Sponsor Dataset.xlsx"

Output:
    questions.json, written next to this script.

Everything here is derived from the raw workbook only, following the rules in
its own "Read me" and "Field guide" sheets:

  R1  Exact repeats of the same stable ID (interaction_id / history_id) are
      import retries and count once.
  R2  History sheets hold full-state versions. The state "as of" a date is the
      latest version per entity with effective_at <= the END of that day in
      India time. History states are never summed.
  R3  Timestamps are IST wall-clock. Nothing later than the cutoff may leak
      into an earlier snapshot.
  R4  Outreach attempts, contacts, responding brands, qualified brands and
      confirmed partnerships are different populations.
  R5  A positive reply is not qualification; qualification and opportunity
      stage are separate business records.
  R6  Campaign association is observational; activations do not establish
      causal uplift.
  R7  Confirmed value is a reported amount in INR, not proof of cash received.

Every numeric answer is computed twice by different means and the two results
must agree (see `same`), otherwise the script aborts.

The script is deterministic: no randomness, no clock, stable ordering.
"""
import json
import sys
from pathlib import Path

import pandas as pd

# --------------------------------------------------------------------------
# Constants taken from the Field guide
# --------------------------------------------------------------------------
SHEETS = {
    "event": "Event",
    "targets": "Targets",
    "brands": "Brands",
    "contacts": "Sponsor contacts",
    "campaigns": "Sponsor campaigns",
    "interactions": "Sponsor interactions",
    "qualification": "Brand qualification",
    "opportunities": "Partner opportunities",
    "opp_history": "Opportunity history",
    "activations": "Sponsor activations",
}
ID_COLUMN = {
    "brands": "brand_id",
    "contacts": "contact_id",
    "campaigns": "sponsor_campaign_id",
    "interactions": "interaction_id",
    "qualification": "history_id",
    "opportunities": "opportunity_id",
    "opp_history": "history_id",
    "activations": "activation_id",
}
DATETIME_COLUMNS = {
    "event": ["history_start", "history_end", "event_starts_at", "event_ends_at"],
    "targets": ["effective_at"],
    "brands": ["created_at"],
    "contacts": ["created_at"],
    "campaigns": ["planned_start_at", "planned_end_at", "created_at"],
    "interactions": ["occurred_at"],
    "qualification": ["effective_at"],
    "opportunities": ["created_at"],
    "opp_history": ["effective_at"],
    "activations": ["linked_at"],
}
OPEN_STAGES = ("prospecting", "contacted", "proposal_sent", "negotiating")
CONFIRMED = "partner_confirmed"
QUALIFIED = "qualified"
ROOT_EVENTS = ("outreach_sent", "introduction_received", "web_inbound")
CATEGORIES = (
    "count", "as_of", "population", "calculation", "comparison", "target",
    "data_quality", "cannot_answer", "evidence_vs_assumption",
)


# --------------------------------------------------------------------------
# Small helpers
# --------------------------------------------------------------------------
def ensure(condition, message):
    """Hard check that survives `python -O` (unlike a bare assert)."""
    if not condition:
        raise AssertionError(message)


def same(first, second, what, tol=1e-9):
    """Require two independently derived results to agree; return the first."""
    if isinstance(first, float) or isinstance(second, float):
        ensure(abs(float(first) - float(second)) <= tol, f"{what}: {first!r} != {second!r}")
    else:
        ensure(first == second, f"{what}: {first!r} != {second!r}")
    return first


def inr(value):
    return f"INR {int(value):,}"


def pct(fraction, digits=1):
    return f"{fraction * 100:.{digits}f}%"


def r2(value):
    return round(float(value), 2)


def r3(value):
    return round(float(value), 3)


def deals_label(n):
    return f"{int(n)} deal" if int(n) == 1 else f"{int(n)} deals"


def listing(names):
    names = list(names)
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def dmy(ts):
    ts = pd.Timestamp(ts)
    return f"{ts.day} {ts.strftime('%B %Y')}"


def ist_wall_clock(series):
    """Timestamps as naive IST wall-clock values (R3)."""
    series = pd.to_datetime(series)
    if getattr(series.dt, "tz", None) is not None:
        series = series.dt.tz_convert("Asia/Kolkata").dt.tz_localize(None)
    return series


def end_of_day(date):
    """Exclusive upper bound for 'as of <date>': the next midnight in IST (R2)."""
    return pd.Timestamp(date).normalize() + pd.Timedelta(days=1)


def versions_until(history, date):
    """History versions eligible for a snapshot (date=None means all data)."""
    if date is None:
        return history
    return history[history["effective_at"] < end_of_day(date)]


def state_as_of(history, key, date=None):
    """Latest eligible full-state version per entity, derived two ways (R2)."""
    eligible = versions_until(history, date)
    # way 1: sort then take the last row per entity
    way1 = eligible.sort_values([key, "effective_at", "history_id"]).groupby(key).tail(1)
    # way 2: explicit scan keeping the newest version seen per entity
    newest = {}
    for row in eligible.itertuples(index=False):
        entity = getattr(row, key)
        if entity not in newest or row.effective_at > newest[entity].effective_at:
            newest[entity] = row
    same(set(way1["history_id"]), {r.history_id for r in newest.values()}, f"state_as_of {key} {date}")
    return way1.set_index(key).sort_index()


def item(category, question, expected_answer, key_numbers, definition,
         alternatives=None, must_acknowledge=None):
    return {
        "id": None,  # filled in from the function name by main()
        "category": category,
        "question": question,
        "expected_answer": expected_answer,
        "key_numbers": key_numbers,
        "definition": definition,
        "alternatives": alternatives or [],
        "must_acknowledge": must_acknowledge,
    }


# --------------------------------------------------------------------------
# Loading and deduplication (R1)
# --------------------------------------------------------------------------
class Data:
    def __init__(self, workbook_path):
        book = pd.read_excel(workbook_path, sheet_name=None)
        self.field_guide = book["Field guide"]
        self.raw = {}
        for name, sheet in SHEETS.items():
            frame = book[sheet].copy()
            for column in DATETIME_COLUMNS[name]:
                frame[column] = ist_wall_clock(frame[column])
            self.raw[name] = frame

        # R1: drop exact repeats of the same stable ID. A repeated ID with a
        # different payload would be a real conflict, so it must not exist.
        self.duplicates = {}
        self.clean = {}
        for name, id_column in ID_COLUMN.items():
            frame = self.raw[name]
            exact_repeats = int(frame.duplicated().sum())
            id_repeats = int(len(frame) - frame[id_column].nunique())
            same(exact_repeats, id_repeats, f"duplicate rows in {name}")
            deduped = frame.drop_duplicates().reset_index(drop=True)
            ensure(deduped[id_column].is_unique, f"conflicting payloads for one ID in {name}")
            self.duplicates[name] = exact_repeats
            self.clean[name] = deduped

        self.event = self.raw["event"].iloc[0]
        self.targets = self.raw["targets"].sort_values("effective_at").reset_index(drop=True)
        self.brands = self.clean["brands"]
        self.contacts = self.clean["contacts"]
        self.campaigns = self.clean["campaigns"].sort_values("sponsor_campaign_id").reset_index(drop=True)
        self.interactions = self.clean["interactions"]
        self.qual = self.clean["qualification"]
        self.opps = self.clean["opportunities"]
        self.opp_hist = self.clean["opp_history"]
        self.activations = self.clean["activations"]

        # Structural facts the derivations rely on.
        for history, key in ((self.qual, "brand_id"), (self.opp_hist, "opportunity_id")):
            ensure(not history.duplicated([key, "effective_at"]).any(), f"tied versions for one {key}")
        last_day = end_of_day(self.event["history_end"])
        ensure((self.qual["effective_at"] < last_day).all(), "qualification after history_end")
        ensure((self.opp_hist["effective_at"] < last_day).all(), "opportunity history after history_end")
        ensure((self.interactions["occurred_at"] < last_day).all(), "interaction after history_end")
        roots = self.interactions[self.interactions["origin_interaction_id"].isna()]
        ensure(set(roots["event_type"]) <= set(ROOT_EVENTS), "unexpected root event type")
        ensure(roots["attempt_id"].is_unique, "an attempt has more than one root event")
        ensure(set(self.interactions["attempt_id"]) == set(roots["attempt_id"]), "attempt without a root")
        non_confirmed = self.opp_hist[self.opp_hist["stage"] != CONFIRMED]
        ensure((non_confirmed["confirmed_value_inr"] == 0).all(), "confirmed value outside partner_confirmed")

        self.campaign_name = dict(zip(self.campaigns["sponsor_campaign_id"], self.campaigns["campaign_name"]))
        self.campaign_channel = dict(zip(self.campaigns["sponsor_campaign_id"], self.campaigns["channel"]))
        self.final_day_label = dmy(self.event["history_end"])


# --------------------------------------------------------------------------
# Shared derivations (each one computed two ways)
# --------------------------------------------------------------------------
def qualified_brands(d, date=None):
    """Brand IDs whose latest eligible qualification is 'qualified'."""
    state = state_as_of(d.qual, "brand_id", date)
    way1 = set(state.index[state["qualification_status"] == QUALIFIED])
    eligible = versions_until(d.qual, date)
    newest = eligible.loc[eligible.groupby("brand_id")["effective_at"].idxmax()]
    way2 = set(newest.loc[newest["qualification_status"] == QUALIFIED, "brand_id"])
    return same(way1, way2, f"qualified brands as of {date}")


def confirmed_opportunities(d, date=None):
    """Latest eligible versions whose stage is partner_confirmed."""
    state = state_as_of(d.opp_hist, "opportunity_id", date)
    confirmed = state[state["stage"] == CONFIRMED]
    # second way: walk every opportunity's own timeline
    count = value = 0
    for _, timeline in versions_until(d.opp_hist, date).groupby("opportunity_id"):
        newest = timeline.loc[timeline["effective_at"].idxmax()]
        if newest["stage"] == CONFIRMED:
            count += 1
            value += int(newest["confirmed_value_inr"])
    same(len(confirmed), count, f"confirmed count as of {date}")
    same(int(confirmed["confirmed_value_inr"].sum()), value, f"confirmed value as of {date}")
    # third way for the value: non-confirmed versions always carry zero
    same(int(state["confirmed_value_inr"].sum()), value, f"confirmed value (all stages) as of {date}")
    return confirmed


def open_pipeline(d, date=None):
    """(count, value) of opportunities whose latest eligible stage is open."""
    state = state_as_of(d.opp_hist, "opportunity_id", date)
    open_now = state[state["stage"].isin(OPEN_STAGES)]
    count = value = 0
    for _, timeline in versions_until(d.opp_hist, date).groupby("opportunity_id"):
        newest = timeline.loc[timeline["effective_at"].idxmax()]
        if newest["stage"] in OPEN_STAGES:
            count += 1
            value += int(newest["proposed_value_inr"])
    same(len(open_now), count, f"open pipeline count as of {date}")
    same(int(open_now["proposed_value_inr"].sum()), value, f"open pipeline value as of {date}")
    return count, value


def target_in_force(d, date):
    """Target version effective on or before the end of the given day."""
    eligible = d.targets[d.targets["effective_at"] < end_of_day(date)]
    way1 = eligible.iloc[-1]
    way2 = None
    for row in d.targets.itertuples(index=False):
        if row.effective_at < end_of_day(date) and (way2 is None or row.effective_at > way2.effective_at):
            way2 = row
    same(way1["target_version"], way2.target_version, f"target as of {date}")
    return way1


def signed_deals(d):
    """One row per currently confirmed opportunity with everything joined on.

    'Signed' / 'confirmed deal' = opportunity whose latest stage is
    partner_confirmed at the end of the data.
    """
    confirmed = confirmed_opportunities(d)[["confirmed_value_inr", "owner_name", "owner_id"]].reset_index()
    deals = confirmed.merge(d.opps, on="opportunity_id", how="left", validate="one_to_one")
    deals = deals.merge(d.brands[["brand_id", "industry"]], on="brand_id", how="left", validate="many_to_one")
    deals["channel"] = deals["sponsor_campaign_id"].map(d.campaign_channel)
    first_confirmation = (
        d.opp_hist[d.opp_hist["stage"] == CONFIRMED].groupby("opportunity_id")["effective_at"].min()
    )
    deals["first_confirmed_at"] = deals["opportunity_id"].map(first_confirmation)
    first_touch = d.interactions.groupby("brand_id")["occurred_at"].min()
    deals["first_touch_at"] = deals["brand_id"].map(first_touch)
    ensure(deals.notna().all().all(), "signed deal with a missing join")
    return deals.sort_values("opportunity_id").reset_index(drop=True)


def campaign_stats(d):
    """Per campaign: attempts, replied attempts, brands touched, brands replied."""
    rows = []
    for campaign_id in d.campaigns["sponsor_campaign_id"]:
        events = d.interactions[d.interactions["sponsor_campaign_id"] == campaign_id]
        attempts = same(
            int(events["attempt_id"].nunique()),
            int(events["origin_interaction_id"].isna().sum()),
            f"attempts {campaign_id}",
        )
        replies = events[events["event_type"] == "replied"]
        replied_attempts = same(int(replies["attempt_id"].nunique()), int(len(replies)), f"replied attempts {campaign_id}")
        rows.append({
            "campaign_id": campaign_id,
            "campaign": d.campaign_name[campaign_id],
            "channel": d.campaign_channel[campaign_id],
            "attempts": attempts,
            "replied_attempts": replied_attempts,
            "brands": int(events["brand_id"].nunique()),
            "replied_brands": int(replies["brand_id"].nunique()),
        })
    table = pd.DataFrame(rows)
    same(int(table["attempts"].sum()), int(d.interactions["attempt_id"].nunique()), "attempts across campaigns")
    return table


def columns_like(d, *needles):
    """Workbook columns (and Field guide fields) whose name contains a needle."""
    hits = []
    for sheet, frame in d.raw.items():
        hits += [f"{sheet}.{c}" for c in frame.columns if any(n in str(c).lower() for n in needles)]
    guide_fields = d.field_guide["field"].astype(str).str.lower()
    hits += [f"field_guide.{f}" for f in guide_fields if any(n in f for n in needles)]
    return hits


# ==========================================================================
# COUNT questions (full data)
# ==========================================================================
def q01_count_brands(d):
    total = same(int(d.brands["brand_id"].nunique()), len(d.brands.drop_duplicates()), "brands")
    same(total, len(set(d.qual["brand_id"])), "brands with a qualification record")
    return item(
        "count",
        "How many sponsor brands are we tracking in total?",
        f"There are {total} distinct sponsor brands in the data.",
        [total],
        "Distinct brand IDs in the brand list (labels are not keys); every one also has a qualification record.",
    )


def q02_count_contacts(d):
    total = same(
        int(d.contacts["contact_id"].nunique()),
        int(d.contacts.groupby("brand_id").size().sum()),
        "contacts",
    )
    per_brand = d.contacts.groupby("brand_id").size().value_counts()
    reached = same(
        int(d.interactions["contact_id"].nunique()),
        len(set(d.interactions["contact_id"]) & set(d.contacts["contact_id"])),
        "contacts reached",
    )
    return item(
        "count",
        "How many sponsor contacts do we have on file?",
        f"We have {total} contacts on file across {len(d.brands)} brands "
        f"({int(per_brand[2])} brands have two contacts and {int(per_brand[1])} have one).",
        [total],
        "Distinct contact IDs in the contact list, whether or not they were ever contacted.",
        alternatives=[{
            "reading": "contacts that appear in at least one logged interaction (actually touched)",
            "value": reached,
        }],
    )


def q03_count_outreach_attempts(d):
    roots = d.interactions[d.interactions["origin_interaction_id"].isna()]
    total = same(int(d.interactions["attempt_id"].nunique()), int(len(roots)), "attempts")
    by_type = roots["event_type"].value_counts()
    same(total, int(by_type.sum()), "attempts by root type")
    outbound = int(by_type["outreach_sent"])
    return item(
        "count",
        "How many outreach attempts did we log in total across all sponsor campaigns?",
        f"{total} attempts were logged: {outbound} outbound outreach messages, "
        f"{int(by_type['introduction_received'])} introductions received and "
        f"{int(by_type['web_inbound'])} inbound partner-form submissions.",
        [total],
        "Distinct attempt IDs (one source touch each, with its follow-on events) after removing import retries.",
        alternatives=[{
            "reading": "only outbound outreach messages sent by the team (email and LinkedIn), "
                       "excluding introductions received and inbound form submissions",
            "value": outbound,
        }],
    )


def q04_count_replies_by_classification(d):
    replies = d.interactions[d.interactions["event_type"] == "replied"]
    way1 = {k: int(v) for k, v in replies["outcome"].value_counts().items()}
    way2 = {k: int(v) for k, v in replies.groupby("outcome")["interaction_id"].nunique().items()}
    same(way1, way2, "replies by classification")
    total = same(int(len(replies)), sum(way1.values()), "replies")
    return item(
        "count",
        "How many replies did we get, and how do they break down by classification?",
        f"{total} replies: {way1['positive']} positive, {way1['neutral']} neutral, "
        f"{way1['not_interested']} not interested and {way1['wrong_contact']} wrong contact.",
        [total, way1["positive"], way1["neutral"], way1["not_interested"], way1["wrong_contact"]],
        "Distinct reply events after removing import retries, grouped by the recorded reply classification.",
    )


def q05_count_meetings_held(d):
    held = same(
        int((d.interactions["event_type"] == "meeting_held").sum()),
        int(d.interactions.loc[d.interactions["outcome"] == "attended", "interaction_id"].nunique()),
        "meetings held",
    )
    booked = int((d.interactions["event_type"] == "meeting_booked").sum())
    return item(
        "count",
        "How many sponsor meetings were actually held?",
        f"{held} meetings were held ({booked} were booked, so every booked meeting took place).",
        [held],
        "Distinct meeting-held events (outcome attended); booked meetings are a separate event and are not added.",
    )


def q06_count_opt_outs(d):
    opt_outs = d.interactions[d.interactions["event_type"] == "opt_out"]
    total = same(
        int(len(opt_outs)),
        int(d.interactions.loc[d.interactions["outcome"] == "do_not_contact", "interaction_id"].nunique()),
        "opt-outs",
    )
    contacts = int(opt_outs["contact_id"].nunique())
    brands = int(opt_outs["brand_id"].nunique())
    campaigns = sorted(set(opt_outs["sponsor_campaign_id"].map(d.campaign_name)))
    return item(
        "count",
        "How many contacts have opted out of further outreach?",
        f"{total} opt-outs were recorded, from {contacts} different contacts at {brands} brands, "
        f"all in {' and '.join(campaigns)}; an opt-out applies to the contact, not the whole brand.",
        [total],
        "Distinct opt-out events (outcome do-not-contact) after removing import retries.",
    )


def q07_count_opportunities_by_latest_stage(d):
    state = state_as_of(d.opp_hist, "opportunity_id")
    way1 = {k: int(v) for k, v in state["stage"].value_counts().items()}
    way2 = {}
    for _, timeline in d.opp_hist.groupby("opportunity_id"):
        stage = timeline.loc[timeline["effective_at"].idxmax(), "stage"]
        way2[stage] = way2.get(stage, 0) + 1
    same(way1, way2, "opportunities by latest stage")
    total = same(int(d.opps["opportunity_id"].nunique()), sum(way1.values()), "opportunities")
    return item(
        "count",
        "How many partnership opportunities do we have, and what stage is each at now?",
        f"{total} opportunities: {way1[CONFIRMED]} partner confirmed, {way1['negotiating']} negotiating, "
        f"{way1['proposal_sent']} proposal sent, {way1['contacted']} contacted, {way1['prospecting']} prospecting, "
        f"{way1['lost']} lost and {way1['withdrawn']} withdrawn.",
        [total, way1[CONFIRMED], way1["negotiating"], way1["proposal_sent"], way1["contacted"],
         way1["prospecting"], way1["lost"], way1["withdrawn"]],
        f"Each opportunity counted once at its latest stage version as of the end of the data ({d.final_day_label}).",
    )


# ==========================================================================
# AS-OF questions (state at the end of a given day, IST)
# ==========================================================================
def q08_asof_qualified_brands_1_feb(d):
    count = len(qualified_brands(d, "2025-02-01"))
    return item(
        "as_of",
        "How many brands were qualified as of 1 February 2025?",
        f"{count} brands were qualified at the end of 1 February 2025.",
        [count],
        "Brands whose latest qualification version effective on or before the end of 1 Feb 2025 (IST) is qualified.",
    )


def q09_asof_confirmed_14_feb(d):
    confirmed = confirmed_opportunities(d, "2025-02-14")
    count, value = len(confirmed), int(confirmed["confirmed_value_inr"].sum())
    return item(
        "as_of",
        "By the end of 14 Feb 2025, how many partnerships were confirmed and what was the confirmed value?",
        f"{count} partnerships were confirmed by the end of 14 February 2025, with a reported confirmed value of "
        f"{inr(value)} (one of them was confirmed on 14 Feb itself).",
        [count, value],
        "Opportunities whose latest stage version effective on or before the end of 14 Feb 2025 (IST) is "
        "partner confirmed; value is the sum of their confirmed value.",
    )


def q10_asof_confirmed_1_mar(d):
    confirmed = confirmed_opportunities(d, "2025-03-01")
    count, value = len(confirmed), int(confirmed["confirmed_value_inr"].sum())
    return item(
        "as_of",
        "How many confirmed partnerships did we have as of 1 March 2025, and what were they worth?",
        f"{count} confirmed partnerships worth {inr(value)} in reported value as of the end of 1 March 2025; "
        "that includes a deal that was withdrawn later in March, because the withdrawal had not happened yet.",
        [count, value],
        "Opportunities whose latest stage version effective on or before the end of 1 Mar 2025 (IST) is "
        "partner confirmed; later changes are ignored.",
    )


def q11_asof_open_pipeline_1_mar(d):
    count, value = open_pipeline(d, "2025-03-01")
    return item(
        "as_of",
        "What was the open pipeline value as of 1 March 2025?",
        f"Open pipeline stood at {inr(value)} across {count} open opportunities at the end of 1 March 2025.",
        [value, count],
        "Sum of proposed value over opportunities whose latest stage as of the end of 1 Mar 2025 (IST) is "
        "prospecting, contacted, proposal sent or negotiating.",
    )


def q12_asof_target_plan_14_mar(d):
    plan = target_in_force(d, "2025-03-14")
    q_goal, c_goal = int(plan["qualified_brands_goal"]), int(plan["confirmed_partnerships_goal"])
    return item(
        "as_of",
        "Which sponsor target plan was in force on 14 March 2025, and what were its goals?",
        f"The {plan['target_version']} was in force: {q_goal} qualified brands and {c_goal} confirmed partnerships.",
        [q_goal, c_goal],
        "The target version with the latest effective time on or before the end of 14 Mar 2025 (IST).",
    )


def q13_asof_gap_to_goal_14_mar(d):
    date = "2025-03-14"
    plan = target_in_force(d, date)
    q_goal, c_goal = int(plan["qualified_brands_goal"]), int(plan["confirmed_partnerships_goal"])
    qualified = len(qualified_brands(d, date))
    confirmed = len(confirmed_opportunities(d, date))
    ahead = qualified - q_goal
    short = c_goal - confirmed
    ensure(ahead > 0 and short > 0, "unexpected sign for the 14 Mar gaps")
    return item(
        "as_of",
        "As of 14 March 2025, how far were we from the sponsor goals that applied at the time?",
        f"Against the {plan['target_version']}, we had {qualified} qualified brands versus a goal of {q_goal} "
        f"({ahead} ahead) and {confirmed} confirmed partnerships versus a goal of {c_goal} ({short} short).",
        [qualified, q_goal, ahead, confirmed, c_goal, short],
        "Qualified brands and confirmed partnerships as of the end of 14 Mar 2025 compared with the target "
        "version in force on that day.",
    )


def q14_asof_plan_and_gap_15_mar(d):
    date = "2025-03-15"
    plan = target_in_force(d, date)
    q_goal, c_goal = int(plan["qualified_brands_goal"]), int(plan["confirmed_partnerships_goal"])
    qualified = len(qualified_brands(d, date))
    confirmed = len(confirmed_opportunities(d, date))
    ensure(qualified == q_goal, "15 Mar qualified count no longer equals the goal")
    short = c_goal - confirmed
    return item(
        "as_of",
        "As of 15 March 2025, which target plan applied and what was the gap to each goal?",
        f"The {plan['target_version']} applied from that morning (goals {q_goal} qualified brands and {c_goal} "
        f"confirmed partnerships): we had {qualified} qualified brands, exactly on goal, and {confirmed} confirmed "
        f"partnerships, {short} short.",
        [q_goal, c_goal, confirmed, short],
        "State at the end of 15 Mar 2025 (IST) compared with the target version effective by then; the revised "
        "plan took effect at 09:00 that day.",
    )


def q15_asof_confirmed_value_31_mar(d):
    confirmed = confirmed_opportunities(d, "2025-03-31")
    count, value = len(confirmed), int(confirmed["confirmed_value_inr"].sum())
    return item(
        "as_of",
        "What was the confirmed partnership value as of 31 March 2025?",
        f"Reported confirmed value was {inr(value)} from {count} confirmed partnerships at the end of 31 March 2025; "
        "the deal withdrawn on 20 March no longer counts and the one confirmed on 31 March does.",
        [value, count],
        "Sum of confirmed value over opportunities whose latest stage as of the end of 31 Mar 2025 (IST) is "
        "partner confirmed.",
    )


def q16_asof_pipeline_and_confirmed_11_apr(d):
    date = "2025-04-11"
    open_count, open_value = open_pipeline(d, date)
    confirmed = confirmed_opportunities(d, date)
    count, value = len(confirmed), int(confirmed["confirmed_value_inr"].sum())
    return item(
        "as_of",
        "On 11 April 2025, the day before the festival, what was the open pipeline value and how much had been "
        "confirmed?",
        f"Open pipeline was {inr(open_value)} across {open_count} open opportunities, and {count} partnerships "
        f"were confirmed with a reported value of {inr(value)}.",
        [open_value, open_count, value, count],
        "Latest stage per opportunity as of the end of 11 Apr 2025 (IST): open = prospecting, contacted, "
        "proposal sent or negotiating (proposed value); confirmed = partner confirmed (confirmed value).",
    )


# ==========================================================================
# POPULATION questions (traps for naive counting)
# ==========================================================================
def q17_population_attempts_brands_contacts(d):
    attempts = same(
        int(d.interactions["attempt_id"].nunique()),
        int(d.interactions["origin_interaction_id"].isna().sum()),
        "attempts",
    )
    brands = same(
        int(d.interactions["brand_id"].nunique()), int(len(d.interactions.groupby("brand_id").size())), "brands touched")
    contacts = same(
        int(d.interactions["contact_id"].nunique()), int(len(d.interactions.groupby("contact_id").size())),
        "contacts touched")
    outbound = d.interactions[d.interactions["event_type"] == "outreach_sent"]
    return item(
        "population",
        "How many outreach attempts did we make, how many different brands did they reach, and how many "
        "different contacts?",
        f"{attempts} attempts reached {brands} distinct brands through {contacts} distinct contacts; repeated "
        "attempts to the same brand or person are not new brands or contacts.",
        [attempts, brands, contacts],
        "Attempts = distinct attempt IDs; brands and contacts = distinct brand and contact IDs appearing in any "
        "logged interaction, after removing import retries.",
        alternatives=[{
            "reading": "outbound outreach messages only (excluding introductions received and inbound forms): "
                       "attempts / brands / contacts",
            "value": [int(len(outbound)), int(outbound["brand_id"].nunique()), int(outbound["contact_id"].nunique())],
        }],
    )


def q18_population_replying_brands_vs_replies(d):
    replies = d.interactions[d.interactions["event_type"] == "replied"]
    reply_count = same(int(len(replies)), int(replies["interaction_id"].nunique()), "replies")
    brands = same(int(replies["brand_id"].nunique()), len(set(replies["brand_id"])), "replying brands")
    contacts = int(replies["contact_id"].nunique())
    return item(
        "population",
        "How many brands have replied to us, and how does that compare with the number of replies?",
        f"{brands} brands have replied; they account for {reply_count} replies from {contacts} contacts, so "
        "replies are not the same as responding brands.",
        [brands, reply_count],
        "Responding brands = distinct brands with at least one reply of any classification; replies = distinct "
        "reply events.",
    )


def q19_population_positive_reply_vs_qualified(d):
    replies = d.interactions[d.interactions["event_type"] == "replied"]
    positive = replies[replies["outcome"] == "positive"]
    positive_brands = set(positive["brand_id"])
    same(len(positive_brands), int(positive["brand_id"].nunique()), "brands with a positive reply")
    qualified = qualified_brands(d)
    both = positive_brands & qualified
    not_qualified = positive_brands - qualified
    same(len(positive_brands), len(both) + len(not_qualified), "positive-reply split")
    return item(
        "population",
        "How many brands gave us a positive reply, and how many brands are qualified?",
        f"{len(positive_brands)} brands gave at least one positive reply ({len(positive)} positive replies), but "
        f"only {len(qualified)} brands are qualified; {len(not_qualified)} brands with a positive reply are not "
        "qualified.",
        [len(positive_brands), len(qualified), len(not_qualified)],
        f"Positive-reply brands = distinct brands with a reply classified positive; qualified = brands whose "
        f"latest qualification is qualified as of {d.final_day_label}.",
    )


def q20_population_multi_campaign_brands(d):
    per_brand = d.interactions.groupby("brand_id")["sponsor_campaign_id"].nunique()
    way1 = int((per_brand > 1).sum())
    touched = pd.crosstab(d.interactions["brand_id"], d.interactions["sponsor_campaign_id"]) > 0
    way2 = int((touched.sum(axis=1) > 1).sum())
    count = same(way1, way2, "brands touched by more than one campaign")
    return item(
        "population",
        "How many brands were touched by more than one sponsor campaign?",
        f"{count} of the {len(d.brands)} brands have interactions from more than one sponsor campaign (each from "
        f"exactly {int(per_brand.max())}); the other {len(d.brands) - count} were touched by a single campaign.",
        [count],
        "Brands with logged interactions under two or more distinct sponsor campaign IDs.",
    )


def q21_population_opportunities_vs_brands(d):
    opportunities = same(int(d.opps["opportunity_id"].nunique()), int(len(d.opps)), "opportunities")
    brands = same(int(d.opps["brand_id"].nunique()), len(set(d.opp_hist["brand_id"])), "brands with an opportunity")
    per_brand = d.opps.groupby("brand_id").size()
    multi = sorted(d.brands.loc[d.brands["brand_id"].isin(per_brand[per_brand > 1].index), "brand_name"])
    return item(
        "population",
        "How many opportunities do we have versus how many brands have an opportunity?",
        f"{opportunities} opportunities belong to {brands} brands, because {', '.join(multi)} has two separate "
        "opportunities.",
        [opportunities, brands],
        "Opportunities = distinct opportunity IDs; brands = distinct brand IDs among those opportunities.",
    )


def q22_population_ever_vs_currently_confirmed(d):
    ever_ids = set(d.opp_hist.loc[d.opp_hist["stage"] == CONFIRMED, "opportunity_id"])
    ever = same(
        len(ever_ids),
        int(d.opp_hist.groupby("opportunity_id")["stage"].apply(lambda s: (s == CONFIRMED).any()).sum()),
        "ever confirmed",
    )
    current_ids = set(confirmed_opportunities(d).index)
    current = len(current_ids)
    dropped = sorted(ever_ids - current_ids)
    ensure(len(dropped) == 1, "expected exactly one confirmed-then-reversed opportunity")
    timeline = d.opp_hist[d.opp_hist["opportunity_id"] == dropped[0]].sort_values("effective_at")
    brand = timeline["brand_name"].iloc[0]
    was_value = int(timeline.loc[timeline["stage"] == CONFIRMED, "confirmed_value_inr"].iloc[0])
    confirmed_on = timeline.loc[timeline["stage"] == CONFIRMED, "effective_at"].iloc[0]
    final = timeline.iloc[-1]
    return item(
        "population",
        "How many partnerships were ever confirmed, versus how many are still confirmed now?",
        f"{ever} opportunities reached confirmed at some point, but {current} are confirmed now: {brand} was "
        f"confirmed on {dmy(confirmed_on)} ({inr(was_value)}) and then {final['stage']} on "
        f"{dmy(final['effective_at'])}.",
        [ever, current],
        "Ever confirmed = opportunities with any partner-confirmed version; currently confirmed = opportunities "
        f"whose latest version is partner confirmed as of {d.final_day_label}.",
    )


# ==========================================================================
# CALCULATION questions
# ==========================================================================
def q23_calc_reply_rate_per_campaign(d):
    stats = campaign_stats(d)
    parts, numbers, brand_level = [], [], []
    for row in stats.itertuples(index=False):
        rate = same(row.replied_attempts / row.attempts, float(row.replied_attempts) / float(row.attempts), "rate")
        parts.append(f"{row.campaign} {row.replied_attempts}/{row.attempts} = {pct(rate)}")
        numbers += [row.replied_attempts, row.attempts, r3(rate)]
        brand_level.append({
            "campaign": row.campaign, "replied_brands": row.replied_brands, "brands": row.brands,
            "rate": r3(row.replied_brands / row.brands),
        })
    overall = int(stats["replied_attempts"].sum()) / int(stats["attempts"].sum())
    return item(
        "calculation",
        "What is the reply rate for each sponsor campaign? Please show the numerator and denominator.",
        "Replied attempts over attempts: " + "; ".join(parts)
        + f". Overall {int(stats['replied_attempts'].sum())}/{int(stats['attempts'].sum())} = {pct(overall)}.",
        numbers,
        "Per campaign, attempts that received a reply (any classification) divided by all attempts logged for "
        "that campaign, after removing import retries.",
        alternatives=[{
            "reading": "brand-level reply rate: distinct brands that replied divided by distinct brands touched "
                       "by the campaign",
            "value": brand_level,
        }],
    )


def q24_calc_cash_vs_in_kind_share(d):
    deals = signed_deals(d)
    total = int(deals["confirmed_value_inr"].sum())
    by_type = deals.groupby("support_type")["confirmed_value_inr"].sum()
    cash = same(int(by_type["cash"]), int(deals.loc[deals["support_type"] == "cash", "confirmed_value_inr"].sum()), "cash")
    in_kind = same(int(by_type["in_kind"]), total - cash, "in-kind")
    cash_n = int((deals["support_type"] == "cash").sum())
    in_kind_n = int((deals["support_type"] == "in_kind").sum())
    return item(
        "calculation",
        "What share of our signed sponsorship value is cash versus in-kind?",
        f"Of {inr(total)} signed, {inr(cash)} ({pct(cash / total)}) is cash across {cash_n} deals and "
        f"{inr(in_kind)} ({pct(in_kind / total)}) is in-kind across {in_kind_n} deals; this is the proposed "
        "support type, not evidence of money received.",
        [cash, r3(cash / total), in_kind, r3(in_kind / total)],
        "Confirmed value of currently confirmed opportunities, split by the support type recorded on the "
        "opportunity.",
    )


def q25_calc_mean_median_deal_value(d):
    deals = signed_deals(d)
    values = sorted(int(v) for v in deals["confirmed_value_inr"])
    mean = same(float(deals["confirmed_value_inr"].mean()), sum(values) / len(values), "mean deal value")
    mid = len(values) // 2
    manual_median = values[mid] if len(values) % 2 else (values[mid - 1] + values[mid]) / 2
    median = same(float(deals["confirmed_value_inr"].median()), float(manual_median), "median deal value")
    # alternative: every opportunity that was ever confirmed, at its confirmed value
    ever = d.opp_hist[d.opp_hist["stage"] == CONFIRMED].sort_values("effective_at").groupby("opportunity_id").head(1)
    return item(
        "calculation",
        "What is the average and the median value of a confirmed deal?",
        f"Across the {len(values)} confirmed deals the average is INR {mean:,.2f} and the median is "
        f"{inr(median)}.",
        [r2(mean), int(median)],
        "Mean and median of confirmed value over opportunities whose latest stage is partner confirmed.",
        alternatives=[{
            "reading": f"all {len(ever)} opportunities that were ever confirmed, including the one later "
                       "withdrawn: mean / median",
            "value": [r2(ever["confirmed_value_inr"].mean()), float(ever["confirmed_value_inr"].median())],
        }],
    )


def q26_calc_median_days_creation_to_confirmation(d):
    deals = signed_deals(d)
    calendar_days = (deals["first_confirmed_at"].dt.normalize() - deals["created_at"].dt.normalize()).dt.days
    # second way: pure-Python date arithmetic and a manual median
    manual = sorted(
        (confirmed.date() - created.date()).days
        for confirmed, created in zip(deals["first_confirmed_at"], deals["created_at"])
    )
    mid = len(manual) // 2
    manual_median = manual[mid] if len(manual) % 2 else (manual[mid - 1] + manual[mid]) / 2
    median = same(float(calendar_days.median()), float(manual_median), "median days creation to confirmation")
    elapsed = (deals["first_confirmed_at"] - deals["created_at"]).dt.total_seconds() / 86400
    return item(
        "calculation",
        "What is the median number of days from creating an opportunity to its first confirmation?",
        f"The median is {median:g} days across the {len(deals)} confirmed deals (range {int(calendar_days.min())} "
        f"to {int(calendar_days.max())} days).",
        [int(median) if median == int(median) else median],
        "Calendar days (IST dates) from the opportunity's creation to its earliest partner-confirmed version, "
        "over currently confirmed opportunities.",
        alternatives=[{
            "reading": "exact elapsed time including hours rather than calendar days",
            "value": r3(elapsed.median()),
        }],
    )


def q27_calc_avg_days_first_touch_to_confirmation(d):
    deals = signed_deals(d)
    # first touch computed a second way: earliest root (source-touch) event of the brand
    roots = d.interactions[d.interactions["origin_interaction_id"].isna()]
    first_root = deals["brand_id"].map(roots.groupby("brand_id")["occurred_at"].min())
    ensure((first_root == deals["first_touch_at"]).all(), "first touch differs between the two derivations")
    calendar_days = (deals["first_confirmed_at"].dt.normalize() - deals["first_touch_at"].dt.normalize()).dt.days
    manual_total = sum(
        (confirmed.date() - touched.date()).days
        for confirmed, touched in zip(deals["first_confirmed_at"], deals["first_touch_at"])
    )
    mean = same(float(calendar_days.mean()), manual_total / len(deals), "mean days first touch to confirmation")
    elapsed = (deals["first_confirmed_at"] - deals["first_touch_at"]).dt.total_seconds() / 86400
    # alternative population: every opportunity ever confirmed
    ever = d.opp_hist[d.opp_hist["stage"] == CONFIRMED].groupby("opportunity_id").agg(
        first_confirmed_at=("effective_at", "min"), brand_id=("brand_id", "first"))
    ever_touch = ever["brand_id"].map(d.interactions.groupby("brand_id")["occurred_at"].min())
    ever_days = (ever["first_confirmed_at"].dt.normalize() - ever_touch.dt.normalize()).dt.days
    return item(
        "calculation",
        "For our confirmed deals, how many days on average pass between a brand's first touch and its first "
        "confirmation?",
        f"On average {mean:.2f} days ({manual_total} days over {len(deals)} confirmed deals, about "
        f"{mean:.1f} days), ranging from {int(calendar_days.min())} to {int(calendar_days.max())} days.",
        [r2(mean)],
        "Calendar days (IST dates) from the brand's earliest logged interaction of any kind to the earliest "
        "partner-confirmed version of its opportunity, averaged over currently confirmed opportunities.",
        alternatives=[
            {"reading": "exact elapsed time including hours rather than calendar days", "value": r3(elapsed.mean())},
            {"reading": f"calendar days over all {len(ever)} opportunities ever confirmed, including the one "
                        "later withdrawn", "value": r2(ever_days.mean())},
        ],
    )


def q28_calc_value_signed_last_30_days(d):
    deals = signed_deals(d)
    start = d.event["event_starts_at"]
    total = int(deals["confirmed_value_inr"].sum())
    # way 1: timestamp window [festival start - 30 days, festival start)
    in_window = deals[(deals["first_confirmed_at"] >= start - pd.Timedelta(days=30))
                      & (deals["first_confirmed_at"] < start)]
    # way 2: whole calendar days before the festival start date, 0..30 inclusive
    days_before = [(start.date() - ts.date()).days for ts in deals["first_confirmed_at"]]
    manual_value = sum(int(v) for v, gap in zip(deals["confirmed_value_inr"], days_before) if 0 <= gap <= 30)
    manual_count = sum(1 for gap in days_before if 0 <= gap <= 30)
    value = same(int(in_window["confirmed_value_inr"].sum()), manual_value, "value signed in last 30 days")
    count = same(int(len(in_window)), manual_count, "deals signed in last 30 days")
    strict_value = sum(int(v) for v, gap in zip(deals["confirmed_value_inr"], days_before) if 0 <= gap < 30)
    window_start = start.normalize() - pd.Timedelta(days=30)
    return item(
        "calculation",
        "How much sponsorship value was signed in the 30 days before the festival started, and what share of all "
        "signed value is that?",
        f"{inr(value)} from {count} deals was confirmed in the 30 days before the festival opened on "
        f"{dmy(start)} (that is, on or after {dmy(window_start)}), which is {pct(value / total)} of the "
        f"{inr(total)} signed.",
        [value, r3(value / total)],
        "Currently confirmed opportunities whose first confirmation fell within 30 days before the festival "
        "start, by confirmed value, divided by total current confirmed value.",
        alternatives=[{
            "reading": f"strictly fewer than 30 calendar days before the start date (excludes deals confirmed on "
                       f"{dmy(window_start)}): value / share",
            "value": [strict_value, r3(strict_value / total)],
        }],
    )


def q29_calc_confirmed_value_per_campaign(d):
    deals = signed_deals(d)
    by_id = deals.groupby("sponsor_campaign_id")["confirmed_value_inr"].agg(["sum", "count"])
    # second way: use the campaign label recorded on the opportunity
    by_name = deals.groupby("originating_campaign_name")["confirmed_value_inr"].agg(["sum", "count"])
    table = []
    for campaign_id in d.campaigns["sponsor_campaign_id"]:
        name = d.campaign_name[campaign_id]
        value = int(by_id["sum"].get(campaign_id, 0))
        count = int(by_id["count"].get(campaign_id, 0))
        same(value, int(by_name["sum"].get(name, 0)), f"confirmed value {name}")
        same(count, int(by_name["count"].get(name, 0)), f"confirmed deals {name}")
        table.append((name, value, count))
    same(sum(v for _, v, _ in table), int(deals["confirmed_value_inr"].sum()), "campaign values add up")
    with_value = sorted((row for row in table if row[1] > 0), key=lambda row: (-row[1], row[0]))
    without = [row[0] for row in table if row[1] == 0]
    return item(
        "calculation",
        "What is the confirmed sponsorship value for each sponsor campaign?",
        "; ".join(f"{name} {inr(value)} ({deals_label(count)})" for name, value, count in with_value)
        + f". {listing(without)} have no confirmed value. This is association by originating campaign, not "
          "proof the campaign caused the deal.",
        [n for _, value, count in with_value for n in (value, count)],
        "Confirmed value of currently confirmed opportunities grouped by the originating campaign recorded on "
        "the opportunity.",
    )


def q30_calc_confirmed_value_by_industry(d):
    deals = signed_deals(d)
    by_industry = deals.groupby("industry")["confirmed_value_inr"].agg(["sum", "count"])
    industry_of = dict(zip(d.brands["brand_id"], d.brands["industry"]))
    manual = {}
    for brand_id, value in zip(deals["brand_id"], deals["confirmed_value_inr"]):
        manual[industry_of[brand_id]] = manual.get(industry_of[brand_id], 0) + int(value)
    same({k: int(v) for k, v in by_industry["sum"].items()}, manual, "confirmed value by industry")
    ranked = sorted(manual.items(), key=lambda kv: (-kv[1], kv[0]))
    return item(
        "calculation",
        "How does confirmed sponsorship value break down by brand industry?",
        "; ".join(f"{name} {inr(value)} ({deals_label(by_industry['count'][name])})" for name, value in ranked) + ".",
        [value for _, value in ranked],
        "Confirmed value of currently confirmed opportunities grouped by the industry of the opportunity's brand.",
    )


# ==========================================================================
# COMPARISON questions
# ==========================================================================
def q31_compare_top_campaign_by_value(d):
    deals = signed_deals(d)
    by_campaign = deals.groupby("originating_campaign_name")["confirmed_value_inr"].agg(["sum", "count"])
    top_value = same(
        int(by_campaign["sum"].max()),
        max(int(deals.loc[deals["sponsor_campaign_id"] == c, "confirmed_value_inr"].sum())
            for c in d.campaigns["sponsor_campaign_id"]),
        "top campaign value",
    )
    leaders = sorted(by_campaign.index[by_campaign["sum"] == top_value])
    ensure(len(leaders) == 2, "expected a two-way tie for top campaign")
    counts = {name: int(by_campaign["count"][name]) for name in leaders}
    most_deals = max(counts, key=counts.get)
    return item(
        "comparison",
        "Which sponsor campaign has brought in the most confirmed value?",
        f"It is a tie: {leaders[0]} and {leaders[1]} each have {inr(top_value)} of confirmed value "
        f"({counts[leaders[0]]} and {counts[leaders[1]]} deals respectively), so neither is ahead on value; "
        "the link to the campaign is observational.",
        [top_value],
        "Confirmed value of currently confirmed opportunities by originating campaign; highest total wins, ties "
        "reported as ties.",
        alternatives=[{
            "reading": "most confirmed partnerships by count rather than value",
            "value": f"{most_deals} ({counts[most_deals]} deals)",
        }],
    )


def q32_compare_campaigns_with_zero_confirmed(d):
    stats = campaign_stats(d)
    deals = signed_deals(d)
    with_deals = set(deals["sponsor_campaign_id"])
    zero = stats[~stats["campaign_id"].isin(with_deals)]
    # second way: count confirmed deals per campaign by label and keep the zeros
    label_counts = deals["originating_campaign_name"].value_counts()
    zero_by_label = sorted(name for name in d.campaign_name.values() if int(label_counts.get(name, 0)) == 0)
    same(sorted(zero["campaign"]), zero_by_label, "campaigns with zero confirmed partnerships")
    attempts_total = int(zero["attempts"].sum())
    all_attempts = int(stats["attempts"].sum())
    ever_ids = set(d.opp_hist.loc[d.opp_hist["stage"] == CONFIRMED, "opportunity_id"])
    ever_campaigns = set(d.opps.loc[d.opps["opportunity_id"].isin(ever_ids), "sponsor_campaign_id"])
    never = stats[~stats["campaign_id"].isin(ever_campaigns)]
    return item(
        "comparison",
        "Which sponsor campaigns have no confirmed partnerships, and how many outreach attempts did they make?",
        listing(f"{row.campaign} ({row.attempts} attempts)" for row in zero.itertuples(index=False))
        + f" have no confirmed partnerships today; together they made {attempts_total} of the {all_attempts} "
          f"attempts ({pct(attempts_total / all_attempts)}).",
        [int(a) for a in zero["attempts"]] + [attempts_total],
        "Campaigns that are the originating campaign of no currently confirmed opportunity; attempts = distinct "
        "attempt IDs logged for the campaign.",
        alternatives=[{
            "reading": "campaigns that never had a confirmed partnership at any time (one LinkedIn-originated "
                       "deal was confirmed and later withdrawn): campaigns / total attempts",
            "value": [sorted(never["campaign"]), int(never["attempts"].sum())],
        }],
    )


def q33_compare_owner_with_most_brands(d):
    by_name = d.brands["owner_name"].value_counts()
    by_id = d.brands.groupby("owner_id")["brand_id"].nunique()
    top_name = by_name.idxmax()
    top_count = same(int(by_name.max()), int(by_id.max()), "brands of top owner")
    ensure(int((by_name == top_count).sum()) == 1, "tie for owner with most brands")
    share = top_count / len(d.brands)
    others = "; ".join(f"{name} {int(n)}" for name, n in by_name.items() if name != top_name)
    return item(
        "comparison",
        "Which team member owns the most sponsor brands, and what share of all brands is that?",
        f"{top_name} owns {top_count} of the {len(d.brands)} brands, which is {pct(share)} ({others}).",
        [top_count, r3(share)],
        "Brands grouped by the responsible owner recorded on the brand list.",
    )


def q34_compare_channel_groups(d):
    deals = signed_deals(d)
    stats = campaign_stats(d)
    warm, cold = ("introduction", "web_inbound"), ("email", "linkedin")
    channel_by_label = dict(zip(d.campaigns["campaign_name"], d.campaigns["channel"]))
    label_channel = deals["originating_campaign_name"].map(channel_by_label)
    result = {}
    for group_name, group in (("warm", warm), ("cold", cold)):
        subset = deals[deals["channel"].isin(group)]
        count = same(int(len(subset)), int(label_channel.isin(group).sum()), f"{group_name} deals")
        value = same(
            int(subset["confirmed_value_inr"].sum()),
            int(deals.loc[label_channel.isin(group), "confirmed_value_inr"].sum()),
            f"{group_name} value",
        )
        attempts = int(stats.loc[stats["channel"].isin(group), "attempts"].sum())
        result[group_name] = (count, value, attempts)
    ensure(result["cold"][0] == 0 and result["cold"][1] == 0, "email/LinkedIn now has confirmed deals")
    by_channel = deals.groupby("channel")["confirmed_value_inr"].agg(["sum", "count"])
    return item(
        "comparison",
        "How do signed deals that originated from introductions and the inbound web form compare with those "
        "from email and LinkedIn?",
        f"All {result['warm'][0]} signed deals, worth {inr(result['warm'][1])}, originated from introductions "
        f"({int(by_channel['count']['introduction'])} deals, {inr(by_channel['sum']['introduction'])}) and the "
        f"inbound web form ({int(by_channel['count']['web_inbound'])} deals, "
        f"{inr(by_channel['sum']['web_inbound'])}); email and LinkedIn campaigns have no signed deals and INR 0, "
        f"despite making {result['cold'][2]} of the {result['warm'][2] + result['cold'][2]} attempts.",
        [result["warm"][0], result["warm"][1]],
        "Currently confirmed opportunities grouped by the channel of their originating campaign: introduction "
        "plus web inbound versus email plus LinkedIn; an observational split, not a causal one.",
        alternatives=[{
            "reading": "email + LinkedIn counted on an ever-confirmed basis (one LinkedIn-originated deal was "
                       "confirmed, then withdrawn): deals / value at confirmation",
            "value": [1, int(d.opp_hist.loc[
                (d.opp_hist["stage"] == CONFIRMED)
                & d.opp_hist["opportunity_id"].isin(
                    d.opps.loc[d.opps["sponsor_campaign_id"].map(d.campaign_channel).isin(cold), "opportunity_id"]),
                "confirmed_value_inr"].sum())],
        }],
    )


def q35_compare_opportunity_owner_value(d):
    deals = signed_deals(d)
    by_name = deals.groupby("owner_name")["confirmed_value_inr"].agg(["sum", "count"])
    by_id = deals.groupby("owner_id")["confirmed_value_inr"].sum()
    top_name = by_name["sum"].idxmax()
    top_value = same(int(by_name["sum"].max()), int(by_id.max()), "top opportunity owner value")
    ensure(int((by_name["sum"] == top_value).sum()) == 1, "tie for top opportunity owner")
    total = int(deals["confirmed_value_inr"].sum())
    others = listing(
        f"{name} with {inr(row['sum'])} ({deals_label(row['count'])})"
        for name, row in by_name.sort_values("sum", ascending=False).iterrows() if name != top_name
    )
    brand_owner = deals["brand_id"].map(dict(zip(d.brands["brand_id"], d.brands["owner_name"])))
    by_brand_owner = deals.groupby(brand_owner)["confirmed_value_inr"].sum().sort_values(ascending=False)
    return item(
        "comparison",
        "Which team member owns the confirmed partnerships worth the most, and how does that compare with the "
        "others?",
        f"{top_name} owns {int(by_name['count'][top_name])} confirmed partnerships worth {inr(top_value)} "
        f"({pct(top_value / total)} of the total), ahead of {others}.",
        [top_value, int(by_name["count"][top_name])],
        "Currently confirmed opportunities grouped by the owner on the opportunity's latest version (opportunity "
        "owner, not brand owner).",
        alternatives=[{
            "reading": "grouped by the owner of the brand rather than the owner of the opportunity",
            "value": {name: int(value) for name, value in by_brand_owner.items()},
        }],
    )


# ==========================================================================
# TARGET questions
# ==========================================================================
def q36_target_qualified_goal_met(d):
    final_plan = target_in_force(d, d.event["history_end"])
    goal = same(int(final_plan["qualified_brands_goal"]), int(d.targets["qualified_brands_goal"].iloc[-1]), "final goal")
    actual = same(len(qualified_brands(d)), len(qualified_brands(d, d.event["history_end"])), "final qualified brands")
    ensure(actual > goal, "qualified goal no longer exceeded")
    return item(
        "target",
        "Did we hit the qualified-brands goal by the end of the period?",
        f"Yes. {actual} brands were qualified at the end of the data ({d.final_day_label}) against the "
        f"{final_plan['target_version']} goal of {goal}, so the goal was beaten by {actual - goal}.",
        [actual, goal, actual - goal],
        "Brands whose latest qualification is qualified at the end of the data versus the goal in the target "
        "version in force at that time.",
    )


def q37_target_confirmed_goal_met(d):
    final_plan = target_in_force(d, d.event["history_end"])
    goal = same(int(final_plan["confirmed_partnerships_goal"]), int(d.targets["confirmed_partnerships_goal"].iloc[-1]), "final goal")
    actual = same(
        len(confirmed_opportunities(d)), len(confirmed_opportunities(d, d.event["history_end"])),
        "final confirmed partnerships",
    )
    ensure(actual < goal, "confirmed goal no longer missed")
    first_goal = int(d.targets["confirmed_partnerships_goal"].iloc[0])
    return item(
        "target",
        "Did we hit the confirmed-partnerships goal by the end?",
        f"No. {actual} partnerships were confirmed at the end of the data ({d.final_day_label}) against the "
        f"{final_plan['target_version']} goal of {goal}, a shortfall of {goal - actual} "
        f"({pct(actual / goal)} of goal).",
        [actual, goal, goal - actual],
        "Opportunities whose latest stage is partner confirmed at the end of the data versus the goal in the "
        "target version in force at that time.",
        alternatives=[{
            "reading": f"measured against the original launch-plan goal of {first_goal}, which was superseded "
                       "in March",
            "value": f"met ({actual} vs {first_goal})",
        }],
    )


def q38_target_goal_change(d):
    ensure(len(d.targets) == 2, "expected exactly two target versions")
    old, new = d.targets.iloc[0], d.targets.iloc[1]
    changed_at = same(new["effective_at"], d.targets["effective_at"].max(), "goal change time")
    numbers = [int(old["qualified_brands_goal"]), int(old["confirmed_partnerships_goal"]),
               int(new["qualified_brands_goal"]), int(new["confirmed_partnerships_goal"])]
    return item(
        "target",
        "When did the sponsor goals change, and what did they change to?",
        f"The goals changed once, on {dmy(changed_at)} at {changed_at.strftime('%H:%M')} IST: the "
        f"{old['target_version']} ({numbers[0]} qualified brands, {numbers[1]} confirmed partnerships) was "
        f"replaced by the {new['target_version']} ({numbers[2]} qualified brands, {numbers[3]} confirmed "
        "partnerships).",
        numbers,
        "Target versions ordered by their effective time; each is a full replacement of the previous one.",
    )


# ==========================================================================
# DATA-QUALITY questions
# ==========================================================================
def q39_dq_duplicates_per_sheet(d):
    affected = {name: n for name, n in d.duplicates.items() if n > 0}
    ensure(set(affected) == {"interactions", "qualification", "opp_history"}, "unexpected sheets with duplicates")
    parts = []
    for name in ("interactions", "qualification", "opp_history"):
        raw_rows, unique_rows = len(d.raw[name]), len(d.clean[name])
        same(raw_rows - unique_rows, affected[name], f"duplicate rows {name}")
        parts.append(f"{SHEETS[name]} {affected[name]} ({raw_rows} rows, {unique_rows} unique)")
    return item(
        "data_quality",
        "Which sheets contain duplicate rows from import retries, and how many in each?",
        "Three sheets have exact repeats of the same ID: " + "; ".join(parts) + ". No other sheet has duplicates.",
        [affected["interactions"], affected["qualification"], affected["opp_history"]],
        "Rows that exactly repeat an earlier row with the same stable ID (interaction ID or history ID); counted "
        "as extra copies beyond the first.",
    )


def q40_dq_total_double_counted(d):
    total = same(
        sum(d.duplicates.values()),
        sum(len(d.raw[name]) - d.raw[name][id_column].nunique() for name, id_column in ID_COLUMN.items()),
        "total duplicate rows",
    )
    conflicts = sum(
        int(d.raw[name].drop_duplicates()[id_column].duplicated().sum()) for name, id_column in ID_COLUMN.items()
    )
    ensure(conflicts == 0, "an ID repeats with different contents")
    return item(
        "data_quality",
        "How many rows in total would be double-counted if we did not deduplicate the data?",
        f"{total} rows across the workbook are exact import-retry copies and would be double-counted; all are "
        "identical to the original row, so none conflict.",
        [total],
        "Total extra copies of rows sharing a stable ID across all sheets (every repeat is an exact copy).",
    )


def q41_dq_brands_affected(d):
    extra = {}
    for name in ID_COLUMN:
        frame = d.raw[name]
        if "brand_name" not in frame.columns:
            continue
        for brand in frame.loc[frame.duplicated(), "brand_name"]:
            extra[brand] = extra.get(brand, 0) + 1
    # second way: per brand, raw rows minus unique rows over the three affected sheets
    recount = {}
    for name in ("interactions", "qualification", "opp_history"):
        raw_counts = d.raw[name]["brand_name"].value_counts()
        clean_counts = d.clean[name]["brand_name"].value_counts()
        for brand, n in (raw_counts - clean_counts).items():
            if n > 0:
                recount[brand] = recount.get(brand, 0) + int(n)
    same(extra, recount, "duplicate rows per brand")
    ranked = sorted(extra.items(), key=lambda kv: (-kv[1], kv[0]))
    return item(
        "data_quality",
        "Which brands are affected by the duplicated import rows, and how many extra rows does each have?",
        f"{len(ranked)} brands are affected: " + ", ".join(f"{brand} ({n})" for brand, n in ranked)
        + "; counting these rows twice would inflate those brands' touches and history.",
        [n for _, n in ranked],
        "Extra copies of rows with a repeated stable ID, grouped by the brand on the row.",
    )


# ==========================================================================
# CANNOT-ANSWER questions (the workbook holds no such data)
# ==========================================================================
def q42_cannot_cash_received(d):
    ensure(not columns_like(d, "paid", "payment", "receipt", "received", "invoice", "bank", "collected"),
           "the workbook now has a payment-like column")
    deals = signed_deals(d)
    total = int(deals["confirmed_value_inr"].sum())
    return item(
        "cannot_answer",
        "How much sponsorship cash has actually landed in our bank account so far?",
        f"This cannot be answered from the data: there are no payment or bank-receipt records. The only figure is "
        f"the reported confirmed partnership value ({inr(total)}), which is not proof of money received.",
        [],
        "No field records payments, invoices or bank receipts; confirmed value is a reported amount only.",
        must_acknowledge="The data has no record of cash receipts; confirmed value is a reported amount and is "
                         "not proof of payment or bank receipt.",
    )


def q43_cannot_activation_attendees(d):
    ensure(not columns_like(d, "attendance", "registration", "ticket", "visitor", "uplift", "headcount"),
           "the workbook now has an attendance-like column")
    numeric = d.activations.select_dtypes("number").columns.tolist()
    ensure(not numeric, "activations now carry a numeric measure")
    brands = sorted(d.activations["brand_name"])
    return item(
        "cannot_answer",
        "How many extra attendees did the Beardo activation bring to the festival?",
        f"This cannot be answered: the workbook has no attendee numbers at all. The {len(d.activations)} "
        f"activation records ({', '.join(brands)}) only link a sponsor to an attendee campaign and do not "
        "establish any incremental attendance.",
        [],
        "Activations record an association between a confirmed sponsorship and an attendee campaign, with no "
        "attendance or outcome measures.",
        must_acknowledge="There is no attendance data in this workbook, and an activation link is an association "
                         "that does not establish causal or incremental attendee impact.",
    )


def q44_cannot_loss_reasons(d):
    ensure("reason" not in d.raw["opp_history"].columns and "reason" not in d.raw["opportunities"].columns,
           "opportunities now carry a reason field")
    ensure(not columns_like(d, "loss", "lost", "close_reason", "closed_reason"), "the workbook now has a loss field")
    lost = int((state_as_of(d.opp_hist, "opportunity_id")["stage"] == "lost").sum())
    return item(
        "cannot_answer",
        "Why did we lose the deals that are marked as lost?",
        f"The data cannot say why: {lost} opportunities are marked lost, but the opportunity history records only "
        "the stage, values, owner and date, with no loss reason. Brand qualification reasons are a separate record "
        "and do not explain a lost deal.",
        [],
        "Opportunity records hold stage changes without any reason field.",
        must_acknowledge="No loss reason is recorded for opportunities; the stage history shows that and when a "
                         "deal was lost, not why, and qualification reasons are a different business record.",
    )


def q45_cannot_campaign_cost_roi(d):
    ensure(not columns_like(d, "cost", "spend", "budget", "expense"), "the workbook now has a cost-like column")
    return item(
        "cannot_answer",
        "What did the sponsor campaigns cost, and what is the ROI of each one?",
        "This cannot be answered: the workbook has no cost or spend figures for the sponsor campaigns, so neither "
        "cost nor ROI can be computed. Only attempts, replies and reported confirmed value by originating "
        "campaign are available.",
        [],
        "No field records campaign cost, spend or budget.",
        must_acknowledge="There is no cost or spend data for sponsor campaigns in this workbook, so cost and ROI "
                         "cannot be calculated.",
    )


def q46_cannot_contact_email(d):
    ensure(not columns_like(d, "email", "e-mail", "phone", "mobile", "address"),
           "the workbook now has contact details")
    beardo = d.opps[d.opps["brand_name"] == "Beardo"].sort_values("created_at").iloc[0]
    contact = d.contacts[d.contacts["contact_id"] == beardo["primary_contact_id"]].iloc[0]
    return item(
        "cannot_answer",
        f"What is the email address for {contact['contact_name']} at {contact['brand_name']}?",
        f"The data does not contain it: contact records hold only a name, job title and brand "
        f"({contact['contact_name']} is {contact['job_title']} at {contact['brand_name']}), with no email "
        "address or phone number.",
        [],
        "Contact records have no email, phone or other contact-detail fields.",
        must_acknowledge="No email addresses or other contact details are stored; only name, job title and brand.",
    )


def q47_cannot_renewal_rate(d):
    ensure(not columns_like(d, "renew", "prior_year", "previous", "last_year", "next_year"),
           "the workbook now has renewal data")
    ensure(len(d.raw["event"]) == 1, "more than one event edition in the workbook")
    return item(
        "cannot_answer",
        "What will our sponsor renewal rate be for next year's festival?",
        f"This cannot be answered: the workbook covers a single edition ({d.event['event_name']}, records from "
        f"{dmy(d.event['history_start'])} to {dmy(d.event['history_end'])}) and has no renewal, prior-year or "
        "next-year data.",
        [],
        "Only one event edition is covered, with no renewal or multi-year sponsor history.",
        must_acknowledge="The data covers one festival edition only; there is no renewal or prior-year history "
                         "from which to measure or forecast a renewal rate.",
    )


# ==========================================================================
# EVIDENCE-VS-ASSUMPTION questions (a number exists but must be caveated)
# ==========================================================================
def q48_evidence_beardo_activation(d):
    activation = d.activations[d.activations["brand_name"] == "Beardo"]
    ensure(len(activation) == 1, "expected one Beardo activation")
    activation = activation.iloc[0]
    timeline = d.opp_hist[d.opp_hist["opportunity_id"] == activation["opportunity_id"]].sort_values("effective_at")
    confirmed_row = timeline[timeline["stage"] == CONFIRMED].iloc[0]
    value = same(
        int(confirmed_row["confirmed_value_inr"]),
        int(confirmed_opportunities(d).loc[activation["opportunity_id"], "confirmed_value_inr"]),
        "Beardo confirmed value",
    )
    days_after = (activation["linked_at"].normalize() - confirmed_row["effective_at"].normalize()).days
    ensure(days_after > 0, "the Beardo activation no longer follows the confirmation")
    ensure(value == int(confirmed_opportunities(d)["confirmed_value_inr"].max()), "Beardo is no longer the largest deal")
    other = state_as_of(d.opp_hist, "opportunity_id")
    other = other[(other["brand_id"] == activation["brand_id"]) & (other.index != activation["opportunity_id"])]
    ensure(len(other) == 1, "expected one other Beardo opportunity")
    other = other.iloc[0]
    return item(
        "evidence_vs_assumption",
        "Did the Beardo activation cause the larger deal?",
        f"The data does not support that. Beardo's {inr(value)} partnership (the largest confirmed deal) was "
        f"confirmed on {dmy(confirmed_row['effective_at'])}, and the activation was linked on "
        f"{dmy(activation['linked_at'])}, {days_after} days later; the link is an association only, and Beardo's "
        f"later {inr(other['proposed_value_inr'])} opportunity was {other['stage']}.",
        [value],
        "Beardo's confirmed opportunity value and confirmation date compared with the date its activation link "
        "became effective.",
        must_acknowledge="An activation link records an association and does not establish causal uplift; here "
                         "the activation was also linked after the deal was already confirmed, so it cannot be "
                         "shown to have caused it.",
    )


def q49_evidence_positive_reply_vs_qualified(d):
    replies = d.interactions[d.interactions["event_type"] == "replied"]
    positive_brands = set(replies.loc[replies["outcome"] == "positive", "brand_id"])
    final_status = state_as_of(d.qual, "brand_id")["qualification_status"]
    status_counts = final_status[sorted(positive_brands)].value_counts()
    qualified = qualified_brands(d)
    both = same(int(status_counts.get(QUALIFIED, 0)), len(positive_brands & qualified), "positive and qualified")
    not_qualified = same(len(positive_brands) - both, len(positive_brands - qualified), "positive not qualified")
    other = listing(f"{status} ({int(n)})" for status, n in status_counts.items() if status != QUALIFIED)
    return item(
        "evidence_vs_assumption",
        "Does a positive reply mean the brand is qualified?",
        f"No. {len(positive_brands)} brands gave a positive reply but only {both} of them are qualified; the "
        f"other {not_qualified} have a different latest status: {other}. Qualification is a separate assessment "
        "recorded on its own.",
        [len(positive_brands), both, not_qualified],
        "Brands with at least one reply classified positive, cross-checked against each brand's latest "
        "qualification status.",
        must_acknowledge="A positive reply alone does not establish qualification (or a confirmed partnership); "
                         "qualification is a separate business record and must be read from the qualification "
                         "history.",
    )


def q50_evidence_pipeline_as_forecast(d):
    count, value = open_pipeline(d)
    same((count, value), open_pipeline(d, d.event["history_end"]), "final open pipeline")
    state = state_as_of(d.opp_hist, "opportunity_id")
    closed_without_deal = int(state["stage"].isin(["lost", "withdrawn"]).sum())
    return item(
        "evidence_vs_assumption",
        "Is the open pipeline value a forecast of what we will sign?",
        f"No. The open pipeline is {inr(value)} across {count} open opportunities, but that is the face value of "
        "proposals still in progress, not a forecast: the data has no win probabilities or expected close dates, "
        f"and {closed_without_deal} opportunities have already ended lost or withdrawn.",
        [value, count],
        "Sum of proposed value over opportunities whose latest stage is prospecting, contacted, proposal sent or "
        f"negotiating as of {d.final_day_label}.",
        must_acknowledge="Open pipeline is a sum of proposed face values, not a probability-weighted forecast; "
                         "the data contains no win likelihoods, and proposed value is neither confirmed value nor "
                         "cash.",
    )


# --------------------------------------------------------------------------
# Assembly
# --------------------------------------------------------------------------
QUESTIONS = [
    q01_count_brands,
    q02_count_contacts,
    q03_count_outreach_attempts,
    q04_count_replies_by_classification,
    q05_count_meetings_held,
    q06_count_opt_outs,
    q07_count_opportunities_by_latest_stage,
    q08_asof_qualified_brands_1_feb,
    q09_asof_confirmed_14_feb,
    q10_asof_confirmed_1_mar,
    q11_asof_open_pipeline_1_mar,
    q12_asof_target_plan_14_mar,
    q13_asof_gap_to_goal_14_mar,
    q14_asof_plan_and_gap_15_mar,
    q15_asof_confirmed_value_31_mar,
    q16_asof_pipeline_and_confirmed_11_apr,
    q17_population_attempts_brands_contacts,
    q18_population_replying_brands_vs_replies,
    q19_population_positive_reply_vs_qualified,
    q20_population_multi_campaign_brands,
    q21_population_opportunities_vs_brands,
    q22_population_ever_vs_currently_confirmed,
    q23_calc_reply_rate_per_campaign,
    q24_calc_cash_vs_in_kind_share,
    q25_calc_mean_median_deal_value,
    q26_calc_median_days_creation_to_confirmation,
    q27_calc_avg_days_first_touch_to_confirmation,
    q28_calc_value_signed_last_30_days,
    q29_calc_confirmed_value_per_campaign,
    q30_calc_confirmed_value_by_industry,
    q31_compare_top_campaign_by_value,
    q32_compare_campaigns_with_zero_confirmed,
    q33_compare_owner_with_most_brands,
    q34_compare_channel_groups,
    q35_compare_opportunity_owner_value,
    q36_target_qualified_goal_met,
    q37_target_confirmed_goal_met,
    q38_target_goal_change,
    q39_dq_duplicates_per_sheet,
    q40_dq_total_double_counted,
    q41_dq_brands_affected,
    q42_cannot_cash_received,
    q43_cannot_activation_attendees,
    q44_cannot_loss_reasons,
    q45_cannot_campaign_cost_roi,
    q46_cannot_contact_email,
    q47_cannot_renewal_rate,
    q48_evidence_beardo_activation,
    q49_evidence_positive_reply_vs_qualified,
    q50_evidence_pipeline_as_forecast,
]


def to_plain(value):
    """Convert numpy/pandas scalars to plain JSON types."""
    if isinstance(value, dict):
        return {str(k): to_plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [to_plain(v) for v in value]
    if isinstance(value, bool) or value is None or isinstance(value, str):
        return value
    if hasattr(value, "item"):
        value = value.item()
    if isinstance(value, float) and value == int(value):
        return int(value)
    return value


def validate(items):
    ensure(45 <= len(items) <= 50, f"expected 45-50 questions, got {len(items)}")
    ensure(len({q["id"] for q in items}) == len(items), "duplicate question IDs")
    for q in items:
        ensure(q["category"] in CATEGORIES, f"{q['id']}: bad category")
        for field in ("question", "expected_answer", "definition"):
            ensure(isinstance(q[field], str) and q[field].strip(), f"{q['id']}: empty {field}")
        ensure(all(isinstance(n, (int, float)) and not isinstance(n, bool) for n in q["key_numbers"]),
               f"{q['id']}: non-numeric key number")
        if q["category"] == "cannot_answer":
            ensure(q["key_numbers"] == [], f"{q['id']}: cannot_answer must have no key numbers")
        if q["category"] in ("cannot_answer", "evidence_vs_assumption"):
            ensure(isinstance(q["must_acknowledge"], str) and q["must_acknowledge"], f"{q['id']}: missing limitation")
        else:
            ensure(q["must_acknowledge"] is None, f"{q['id']}: unexpected must_acknowledge")
            ensure(q["key_numbers"], f"{q['id']}: numeric question without key numbers")
        for alternative in q["alternatives"]:
            ensure(set(alternative) == {"reading", "value"}, f"{q['id']}: malformed alternative")


def main(argv):
    if len(argv) != 2:
        print(__doc__)
        return 2
    data = Data(argv[1])
    items = []
    for build in QUESTIONS:
        q = to_plain(build(data))
        q["id"] = build.__name__.split("_", 1)[0]
        items.append(q)
    validate(items)

    out_path = Path(__file__).resolve().parent / "questions.json"
    out_path.write_text(json.dumps(items, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    by_category = {}
    for q in items:
        by_category[q["category"]] = by_category.get(q["category"], 0) + 1
    print(f"wrote {len(items)} questions to {out_path}")
    for category in CATEGORIES:
        print(f"  {category:24s} {by_category.get(category, 0)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
