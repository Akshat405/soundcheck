"""
Independent cross-check of the SQL metric layer.

Recomputes the headline KPIs and the campaign scorecard straight from the
original workbook with pandas (no SQL, no app code) for a set of as-of dates,
then compares them with what the running app returns from kpis_asof() and
campaign_metrics_asof().

Usage: python3 tests/crosscheck_kpis.py [base_url]
"""
import json, sys, urllib.request
import pandas as pd

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3210"
WB = "data/original/Sponsor Dataset.xlsx"
DATES = ["2025-01-20", "2025-02-01", "2025-02-14", "2025-03-01", "2025-03-14", "2025-03-15", "2025-03-31", "2025-04-11", "2025-04-13", "2025-04-20"]
OPEN = ["prospecting", "contacted", "proposal_sent", "negotiating"]

S = {n: pd.read_excel(WB, sheet_name=n) for n in pd.ExcelFile(WB).sheet_names}
brands, contacts, camps = S["Brands"], S["Sponsor contacts"], S["Sponsor campaigns"]
inter = S["Sponsor interactions"].drop_duplicates("interaction_id")
qual = S["Brand qualification"].drop_duplicates("history_id")
opps = S["Partner opportunities"]
ohist = S["Opportunity history"].drop_duplicates("history_id")
targets = S["Targets"]


def sql(q):
    req = urllib.request.Request(BASE + "/api/query", data=json.dumps({"sql": q}).encode(), headers={"content-type": "application/json"})
    out = json.loads(urllib.request.urlopen(req).read())
    if "error" in out:
        raise RuntimeError(out["error"])
    return out["rows"]


def expected(day):
    cut = pd.Timestamp(day) + pd.Timedelta(days=1)
    b = brands[brands.created_at < cut]
    i = inter[inter.occurred_at < cut]
    roots = i[i.origin_interaction_id.isna()]
    rep = i[i.event_type == "replied"]
    q = qual[qual.effective_at < cut].sort_values(["effective_at", "history_id"]).groupby("brand_id").tail(1)
    o = opps[opps.created_at < cut]
    h = ohist[(ohist.effective_at < cut) & ohist.opportunity_id.isin(o.opportunity_id)]
    latest = h.sort_values(["effective_at", "history_id"]).groupby("opportunity_id").tail(1).merge(o[["opportunity_id", "support_type", "sponsor_campaign_id"]], on="opportunity_id")
    reached = h[h.stage.isin(["proposal_sent", "negotiating", "partner_confirmed"])].opportunity_id.nunique()
    conf = latest[latest.stage == "partner_confirmed"]
    t = targets[targets.effective_at < cut].sort_values("effective_at").tail(1)
    k = dict(
        brands_researched=len(b), contacts_known=int((contacts.created_at < cut).sum()),
        brands_touched=roots.brand_id.nunique(), contacts_touched=i.contact_id.nunique(),
        attempts=roots.attempt_id.nunique(), outbound_sent=int((roots.event_type == "outreach_sent").sum()),
        attempts_replied=rep.attempt_id.nunique(), positive_replies=rep[rep.outcome == "positive"].attempt_id.nunique(),
        brands_replied=rep.brand_id.nunique(), brands_positive=rep[rep.outcome == "positive"].brand_id.nunique(),
        brands_met=i[i.event_type == "meeting_held"].brand_id.nunique(), meetings_held=int((i.event_type == "meeting_held").sum()),
        opt_outs=int((i.event_type == "opt_out").sum()),
        brands_qualified=int((q.qualification_status == "qualified").sum()), brands_engaged=int((q.qualification_status == "engaged").sum()),
        brands_dormant=int((q.qualification_status == "dormant").sum()), brands_unqualified=int((q.qualification_status == "unqualified").sum()),
        brands_unreviewed=int((q.qualification_status == "unreviewed").sum()),
        opportunities=len(o), open_opportunities=int(latest.stage.isin(OPEN).sum()), proposals=reached,
        confirmed_partnerships=len(conf), ever_confirmed=h[h.stage == "partner_confirmed"].opportunity_id.nunique(),
        lost=int((latest.stage == "lost").sum()), withdrawn=int((latest.stage == "withdrawn").sum()),
        brands_confirmed=conf.brand_id.nunique(),
        open_pipeline_value_inr=int(latest[latest.stage.isin(OPEN)].proposed_value_inr.sum()),
        confirmed_value_inr=int(conf.confirmed_value_inr.sum()),
        confirmed_cash_value_inr=int(conf[conf.support_type == "cash"].confirmed_value_inr.sum()),
        confirmed_in_kind_value_inr=int(conf[conf.support_type != "cash"].confirmed_value_inr.sum()),
        qualified_brands_goal=None if t.empty else int(t.qualified_brands_goal.iloc[0]),
        confirmed_partnerships_goal=None if t.empty else int(t.confirmed_partnerships_goal.iloc[0]),
    )
    per = {}
    for cid in camps.sponsor_campaign_id:
        r = roots[roots.sponsor_campaign_id == cid]
        ic = i[i.sponsor_campaign_id == cid]
        rc = ic[ic.event_type == "replied"]
        lc = latest[latest.sponsor_campaign_id == cid]
        per[cid] = dict(
            brands_touched=r.brand_id.nunique(), attempts=len(r), attempts_replied=rc.attempt_id.nunique(),
            positive_replies=int((rc.outcome == "positive").sum()), brands_met=ic[ic.event_type == "meeting_held"].brand_id.nunique(),
            brands_qualified=int(((q.sponsor_campaign_id == cid) & (q.qualification_status == "qualified")).sum()),
            opportunities=len(lc), confirmed=int((lc.stage == "partner_confirmed").sum()),
            open_pipeline_value_inr=int(lc[lc.stage.isin(OPEN)].proposed_value_inr.sum()),
            confirmed_value_inr=int(lc[lc.stage == "partner_confirmed"].confirmed_value_inr.sum()),
        )
    return k, per


checks = fails = 0
for day in DATES:
    k, per = expected(day)
    got = sql(f"select * from kpis_asof('{day}')")[0]
    for key, want in k.items():
        checks += 1
        if got[key] != want:
            fails += 1
            print(f"MISMATCH {day} {key}: pandas={want} sql={got[key]}")
    rows = {r["sponsor_campaign_id"]: r for r in sql(f"select * from campaign_metrics_asof('{day}')")}
    for cid, vals in per.items():
        for key, want in vals.items():
            checks += 1
            if rows[cid][key] != want:
                fails += 1
                print(f"MISMATCH {day} {cid} {key}: pandas={want} sql={rows[cid][key]}")
    print(f"{day}: qualified={k['brands_qualified']}/{k['qualified_brands_goal']} signed={k['confirmed_partnerships']}/{k['confirmed_partnerships_goal']} value={k['confirmed_value_inr']} open={k['open_pipeline_value_inr']}")
print(f"\n{checks - fails}/{checks} checks agree between pandas and SQL")
sys.exit(1 if fails else 0)
