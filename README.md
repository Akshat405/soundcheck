# Soundcheck

**Sponsorship growth center for CampusFest. RISA Growth APM assignment, Challenge B (sponsorship cash collected before the festival). Akshat Karkar, IIT Bombay.**

| Deliverable | Where |
|---|---|
| Three-slide strategy (PDF) | [`deck/Akshat-Karkar-CampusFest-Sponsorship-Strategy.pdf`](deck/Akshat-Karkar-CampusFest-Sponsorship-Strategy.pdf) |
| Working product | **[soundcheck-rho.vercel.app](https://soundcheck-rho.vercel.app)** (also runs locally with one command, see [Setup](#setup)) |
| This README | research, assumptions, calculations, sources, framework, setup, tools, limits |

## The answer in one paragraph

Last edition signed ₹22.4L from 24 sponsors. Every one of those deals began with an introduction or an inbound request; 136 brands approached cold took 86% of the outreach attempts and signed nothing. The records hold signatures, not receipts, so nobody can say how much cash arrived before the festival, and 38% of the cash value was signed inside the last 30 days. The plan for the next edition, in Mumbai, keeps last edition's conversion rates and changes three things only: more warm accounts (renewals, introductions, inbound), a rate card, and payment terms that put cash first. That gives **₹40.9L collected before the festival in the base case, ₹66.5L in the stretch case and ₹28.2L if only the two safest bets work**, against ₹12.5L that last edition's deals could have delivered in time on net-30 terms.

## 1. How I read the data

The workbook is built with traps, and its own "Read me" sheet says how to avoid them. The product enforces each rule in one place (SQL views and as-of functions in [`src/lib/schema.ts`](src/lib/schema.ts)) so the dashboard and the AI analyst cannot disagree.

| Rule from the workbook | What the product does |
|---|---|
| A repeated stable ID is an import retry and counts once | Raw rows are kept as supplied (`*_raw` tables). Views deduplicate by ID. 6 retries exist: 3 interactions, 1 qualification version, 2 opportunity versions |
| History sheets hold full-state versions | State on a date = the latest version effective by the end of that day. History rows are never summed |
| No later outcome may leak into an earlier date | Every metric is a function of a date (`kpis_asof('2025-03-15')`). The whole app has a clock you can drag |
| Attempts, contacts, responding brands, qualified brands and signed partnerships are different populations | Each has its own definition and unit on screen; repeat outreach never adds a brand |
| A positive reply is not qualification; qualification is not an opportunity stage | Kept as separate records and separate funnel stages |
| Campaign association is observational; activations do not show uplift | Stated wherever those numbers appear, and in the analyst's rules |
| Confirmed value is a reported amount, not a bank receipt | "Cash collected" comes only from the app's invoice ledger, which starts empty |

**Verification.** [`tests/crosscheck_kpis.py`](tests/crosscheck_kpis.py) recomputes 92 headline and per-campaign figures with pandas straight from the workbook at ten dates and compares them with the app: **920 of 920 agree**.

## 2. What last edition's data says

All figures are measured from the provided workbook on its latest data (through 20 April 2025).

| Finding | Figure |
|---|---|
| Brands researched / contacts / outreach attempts | 180 / 270 / 370 |
| Brands that replied / had a meeting / are qualified | 109 / 60 / 60 (goal 55, met) |
| Opportunities / reached proposal / signed | 58 / 46 / 24 (goal 28, missed by 4) |
| Signed value | ₹22,40,000: ₹20,00,000 cash in 20 deals, ₹2,40,000 in-kind in 4 |
| Brands first touched warm (introduction or inbound) | 44 brands, 53 attempts, 36 meetings, **24 signed (55%)** |
| Brands first touched cold (email or LinkedIn) | 136 brands, 317 attempts, 24 meetings, **0 signed**, ₹14,40,000 still open on festival day |
| Cold campaigns' share of all attempts | 322 of 370 (87%) |
| Warm deals that also got a LinkedIn follow-up | 5 of 5 signed, average ₹1,38,000 vs ₹81,600 for single-channel warm deals (association, 5 brands) |
| Deals linked to an attendee campaign | 3, average ₹1,46,667 vs ₹85,714 for the other 21 (association, 3 deals) |
| Opportunity to signature | median 10 days; first touch to signature averages 15.8 days |
| Cash value signed 30+ days before the festival | ₹12,45,000 of ₹20,00,000 (62.25%) |
| Peak signing pace | 4 a week, by 3 people |
| Ownership | one person owns 126 of 180 brands |
| Cash received | not recorded anywhere |

Two things the numbers add up to. First, cold outreach did not fail at the top: it got replies from 65 brands and 24 meetings, which is better than public cold-email benchmarks. It failed at the close, where trust matters. Second, the 4-deal miss was a sourcing stop, not a closing problem: no warm opportunity was created after 21 March, three weeks before the festival, while a deal needs about 10 days.

## 3. The target model

One pure function, [`src/lib/plan-model.ts`](src/lib/plan-model.ts), produces every number on the slides, on the Plan page and in this section. The baseline is read live from the data; scenario inputs are assumptions that can be edited in the app.

**Status quo (measured):** run last edition again on net-30 terms. Only cash signed 30+ days out arrives in time: **₹12.45L**.

| Step (in rank order of the bets) | Base arithmetic | Base | Stretch |
|---|---|---|---|
| Status quo | ₹20.0L cash x 62.25% signed 30+ days out | ₹12.45L | ₹12.45L |
| Bet 2, cash-first terms | ₹22.4L x 89.3% cash x 85% in time = ₹17.0L, minus status quo | +₹4.55L | +₹7.13L |
| Bet 1, renew and refer | 24 partners x 60% = 14.4 deals x ₹93,333 x 1.10 = ₹14.78L signed x 75.9% | +₹11.22L | +₹16.89L |
| Bet 3, rate card | inbound 17 to 26 brands x 41.2% = +3.7 deals (₹3.46L) + 15% on 33.9 new-brand deals (₹4.74L) = ₹8.20L x 75.9% | +₹6.22L | +₹12.19L |
| Bet 4, intro engine | introductions 27 to 40 x 47.4% = +6.2 deals x ₹93,333 = ₹5.75L x 75.9% | +₹4.36L | +₹6.41L |
| Bet 5, sponsor a channel | 5 packages x ₹50,000 = ₹2.5L, cash only, x 85% | +₹2.13L | +₹11.40L |
| **Cash collected before the festival** | | **₹40.93L** | **₹66.46L** |
| Signed deals / signed value | | 48.3 / ₹53.63L | 55 / ₹75.0L |

75.9% = 89.3% cash share (measured) x 85% collected in time (assumed). **Floor** = status quo + bets 1 and 2 = ₹28.22L.

The same base plan as a funnel: 90 warm accounts (24 past partners, 40 introduced, 26 inbound) to 73 conversations to 50 proposals to 48 signed deals to ₹40.9L collected, using last edition's stage rates.

**What is conservative.** New introductions convert at the weaker of last edition's two introduction campaigns (47.4%, Creator Network Referrals), not the blended 63%. No conversion rate is assumed to improve. The ₹14.4L of stuck cold pipeline is counted as zero.

**Constraints.**
- Closing capacity: closers x 1.33 signatures a week each (last edition's peak, 4 a week across 3 people) x 10 signing weeks. Base: 4 closers = 53 deals, plan uses 48. Stretch: 6 closers = 80.
- Inventory: 55 sponsor slots (1 title, 6 category leaders, 12 associates, 24 stalls, 12 digital bundles). The stretch case hits this cap: new-brand deals are scaled to 59% of what the funnel would produce, so stretch growth comes from price, not count.
- Budget: ₹75,000 cash and 432 team hours (4 people x 9 hours x 12 weeks). The five bets commit ₹60,000 and 250 hours.
- Runway: 12 weeks; nothing signs in the first two.

## 4. Five bets and how they are ranked

**Framework: expected cash per team hour.** Score = base contribution to cash before the festival x confidence / team hours. Hours are the scarce resource for a student team, cash is the goal, and confidence reflects how much of the bet rests on measured data rather than assumption. Time-to-cash is a gate: a bet that cannot produce cash inside 12 weeks is not funded.

| # | Bet | Call | Base | Stretch | Confidence | Hours | Budget | Score |
|---|---|---|---|---|---|---|---|---|
| 1 | Renew and refer: first refusal for the 24 past partners at +10%, two introductions asked of each | Double down | +₹11.22L | +₹16.89L | 60% | 55 | ₹12k | ₹12.2k/h |
| 2 | Cash-first terms: 50% advance at signing, balance 14 days out, slot locked on receipt | Double down | +₹4.55L | +₹7.13L | 80% | 30 | ₹5k | ₹12.1k/h |
| 3 | Rate card with scarcity: four tiers, one sponsor per category, public board of open slots | Fund | +₹6.22L | +₹12.19L | 50% | 55 | ₹15k | ₹5.7k/h |
| 4 | Intro engine: a named connector for every brand; LinkedIn only as a second touch | Fund | +₹4.36L | +₹6.41L | 70% | 70 | ₹20k | ₹4.4k/h |
| 5 | Sponsor a channel: sell an attendee channel with a results report | Test small | +₹2.13L | +₹11.40L | 40% | 40 | ₹8k | ₹2.1k/h |

**Not funding.** Cold email at volume (268 emails across two campaigns, 0 deals; stopped by rule). In-kind deals beyond real costs. A title sponsor chased cold (stretch only, through introductions). A multi-festival bundle (coordination takes longer than the runway).

**Dependencies and overlap.** Bet 2 multiplies the others: without it every other contribution falls by 27% (62.25% instead of 85% in time). Bet 1's referrals are part of bet 4's supply. Bet 3's rate card sets the price for bets 1 and 5. Contributions are computed in sequence so nothing is counted twice.

Each bet's hypothesis, evidence, test, risk and actions are on the Playbook page and in [`src/lib/seed-app.ts`](src/lib/seed-app.ts).

## 5. How we know what is working

**Campaign rules** (editable on the Playbook page, applied to every campaign in this order):
1. WATCH until 8 brands touched and 14 days live.
2. SCALE if signed per brand touched is 25% or more, with at least 3 signed.
3. STOP if 0 signed after 30+ brands and 28+ days, with meetings per brand under 15%.
4. CHANGE if 5+ opportunities exist but fewer than 20% sign (pipeline that does not close).
5. Otherwise HOLD.

**Replayed on last edition, day by day, using only what was known each day:**

| Campaign | First decisive verdict | Date | At the time |
|---|---|---|---|
| Brand Discovery Email | STOP | 17 Feb | 81 emails, 41 brands, 0 signed. The team sent 143 more (64% of the campaign's total) |
| Past Conversation Revival | CHANGE | 11 Feb | pipeline but no close |
| Brand Leader LinkedIn | CHANGE | 23 Feb | pipeline but no close |
| Creator Network Referrals | SCALE | 23 Feb | 11 brands |
| Partner Interest Form | SCALE | 5 Mar | 11 brands |
| Warm Partner Introductions | SCALE | 12 Mar | 8 brands (the minimum sample) |

**Bet thresholds** (slide 3) are stored with each bet and read against live data: renewal rate (scale 60%, stop 40%), cash received over signed (70%, 40%), average signed deal (₹1.05L, ₹90k), signed per introduction (40%, 25%), premium of activation deals (30%, 0).

**Projection.** Signed by festival day = signed now + open deals x campaign win rate + expected new deals x win rate, where win rate uses only deals old enough to have closed and deals older than 1.5 sales cycles count at a fifth. Backtested weekly against the actual 24: mean absolute error is 8.1 deals over all eleven checkpoints and 4.1 from the fifth week on. It over-forecasts in March because it cannot know that warm sourcing was about to stop. It is labelled as a model everywhere.

## 6. The product

`Soundcheck` is the command center. Its top bar is a clock: every number on every page is "as of the end of this day", and dragging it (or pressing play) replays the campaign.

| Assignment requirement | Where it lives |
|---|---|
| 1. Measure: funnel, KPIs, targets vs actuals, conversions, budgets, projections | **Overview** (funnel, goals in force each day, projection and its backtest), **Campaigns** (scoreboard), **Collections** (budget and spend) |
| 2. Diagnose: what performs, what does not, bottlenecks, drivers | **Overview** diagnosis cards, **Campaigns** (where each campaign leaks, rule checks behind every verdict) |
| 3. Support decisions: prioritise, allocate, scale / change / stop | **Playbook** (ranked bets, thresholds, verdict replay, decision log), **Plan** (target model with editable assumptions and constraints) |
| 4. Manage execution: campaigns, tasks, owners, deadlines; edits update analytics | **Tasks**, **Pipeline** (move a deal, log an interaction, change a qualification), **Campaigns**, **Collections** (invoices and receipts), **Data** (import, reset, targets) |
| 5. Embedded AI analyst | the **Analyst** panel on every page |

**Edits are versioned, like the source.** Moving a deal or changing a qualification appends a dated version; nothing is overwritten, earlier dates still show what was true then, and every write is in the change log. Data persists in Postgres.

**Provenance is on screen.** Figures measured from the workbook are the default and carry no mark. Everything else is badged: Entered (typed in by the team), Estimate (computed from assumptions) or Demo (seeded budget, expense and task rows so the management views are not empty).

**One complete workflow.** Set the clock to 15 March. Ask the analyst "what are the three highest-impact things to do this week?". It reads the dashboard figures and the playbook, runs its own queries (stalled deals, qualified brands with no proposal), answers with the numbers, and drafts three tasks with owners and due dates. Edit one, press Create task, and it appears on the Tasks board, in the sidebar count and in the analyst's context for the follow-up question.

## 7. The analyst

- **Model and loop.** Claude (`claude-opus-5-5` by default, set by `ANTHROPIC_MODEL`) through the Anthropic TypeScript SDK, with a streaming tool loop hosted in the app ([`src/lib/analyst/`](src/lib/analyst)). The stable part of the prompt is cached.
- **Grounding.** It has no numbers in its prompt. It gets them from three read tools: `get_snapshot` (the dashboard's own figures for a date), `run_sql` (one read-only SELECT against the same database, inside a read-only transaction with a timeout) and `get_playbook` (bets, rules, target model). Every lookup is shown under "Evidence" with its SQL and rows.
- **Data rules.** The workbook's guidance is in the prompt as rules, including the list of things the data does not contain (cash receipts, the attendee dataset, loss reasons, contract terms, costs).
- **Actions need a person.** `propose_tasks` and `propose_changes` only draft cards. Nothing is saved until someone presses confirm, and the confirmed or dismissed outcome is fed back to the model on its next turn.
- **Evaluation.** A separate process derived 50 questions and answers from the raw workbook with pandas, without seeing the app ([`tests/analyst_eval/build_ground_truth.py`](tests/analyst_eval/build_ground_truth.py)). [`run_eval.mjs`](tests/analyst_eval/run_eval.mjs) asks the live app each one in a fresh conversation and a second model grades the answer. Result: **47 of 50 correct on the first run** (2 partial, 1 incorrect), including all 6 "the data cannot answer" questions and all 3 evidence-versus-assumption questions. The three misses were convention mismatches rather than wrong data: elapsed hours instead of calendar days, and 25 ever-signed deals instead of the 24 signed now. After writing those two conventions into the analyst's instructions, a full re-run scored **50 of 50**. Because the instructions were adjusted against this same set, 47 is the unbiased figure and 50 is the tuned one. Median answer time was about 11 seconds. First run: [`results.run1.json`](tests/analyst_eval/results.run1.json); final run: [`results.md`](tests/analyst_eval/results.md).
- **Changed data.** After moving a deal, back-dating a qualification change, adding a target version, logging a receipt and editing two rule thresholds, the analyst reported the new totals, listed each edit against the workbook's original figures, and noted that a recorded decision's reason had gone stale.

## 8. Facts and assumptions, kept apart

**Measured from the provided workbook:** everything in sections 1 and 2, and the baseline in section 3.

**Outside sources** (used for the city choice and to sanity-check assumptions; each was opened and read unless noted):

| Claim | Source |
|---|---|
| Greater Mumbai is one of eight "X" class cities for central-government HRA | Finance Ministry OM, 7 Jul 2017, reproduced at [staffnews.in](https://www.staffnews.in/2017/07/7th-cpc-house-rent-allowance-hra-finance-ministry-om.html) |
| Most traditional agencies are headquartered in Mumbai; HUL, Mondelez, Tata, P&G, J&J and Godrej have main offices there (2022) | [BestMediaInfo](https://bestmediainfo.com/2022/10/decentralisation-of-creative-prowess-how-mumbai-is-being-challenged-as-ad-capital) |
| Mood Indigo expected 1.5 lakh+ attendees (Dec 2023, organiser's figure) | [ThePrint / ANI](https://theprint.in/ani-press-releases/iit-bombays-mood-indigo-reveals-spectacular-line-up-for-the-biggest-event-of-the-year/1888872) |
| Umang (NM College) expected 80,000 people from 250+ colleges (2023) | [Free Press Journal](https://www.freepressjournal.in/education/mumbai-news-nm-college-back-with-umang-2023-as-250-city-colleges-participate) |
| Gen Z in India: $860 billion spending power, 43% of consumption (2024) | [Snap x BCG](https://newsroom.snap.com/how-gen-z-is-shaping-the-new-india) |
| Cold email: 4.1% average reply rate (2024 data); 344 emails per meeting booked (2025) | [Hunter](https://hunter.io/the-state-of-cold-email-2025), [Gong Labs](https://www.gong.io/resources/labs/does-cold-email-even-work-any-more-heres-what-the-data-says/) |
| Referral leads convert to deals at 3.6%, the highest of any channel (2014, dated) | [Salesforce / Implisit](https://www.salesforce.com/blog/b2b-sales-benchmark-research-finds-some-pipeline-surprises-infographic/) |
| Overdue invoices affect 63% of credit-based B2B sales in India (2025; three sectors surveyed) | [Atradius](https://group.atradius.com/knowledge-and-research/reports/b2b-payment-practices-trends-india-2025) |
| A college festival carried ₹5.06L "money pending" after the event on ₹47.7L of sponsorship (Antaragni 2011, dated) | [IIT Kanpur finance report](https://www.iitk.ac.in/gymkhana/Senate/9th%20Meeting/AntaragniFinanceReport-16.03.pdf) |
| Sponsorship terms that require full payment before the event exist in practice | [Tamil Nadu NRT / SICCI terms](https://nrtamils.tn.gov.in/nrtday/sponsorship_terms_and_conditions.docx) |
| Sponsorship services attract 18% GST; forward charge for body corporates from 16 Jan 2025 | [CBIC press release](https://cbic-gst.gov.in/pdf/Press-Release%20-55-GST-Council.pdf) |

All rupee figures here exclude GST. I could not find a credible published source for a sponsorship renewal-rate benchmark, a standard "50% advance" norm, or recent sponsorship totals for Mumbai festivals, so those stay as assumptions below rather than being dressed up as facts.

**Assumptions** (all editable in the app, each with the test that replaces it with data):

| Assumption | Base / stretch | Replaced by |
|---|---|---|
| Renewal rate of past partners | 60% / 75% | Bet 1 test, week 1 to 3 |
| Renewal price uplift | 10% / 15% | Same |
| Brands reached through introductions | 40 / 55 (27 last edition) | Bet 4, weekly count |
| Brands arriving inbound | 26 / 34 (17 last edition) | Bet 3, weekly count |
| Price lift from the rate card | 15% / 30% | Bet 3 split test on 12 proposals |
| Share of signed cash collected before the festival | 85% / 95% (62% status quo) | Collections ledger |
| Cash share of signed value | measured 89.3% / 92% | Ledger |
| Activation packages, premium, title sponsor | 5 x ₹50k / 8 x ₹50k + ₹8L | Bet 5 pilots |
| Closers | 4 / 6 | Staffing |
| Inventory | 55 slots | Venue plan |
| Status-quo payment terms | net 30, no advance | Not in the workbook |
| Minutes per email / LinkedIn message / introduction / meeting / proposal / negotiation | 6 / 10 / 25 / 75 / 120 / 90 | Time logs |
| Rule thresholds | section 5 | Review after each edition |
| Value and cash goals for last edition | count goal x ₹90,000; cash goal 80% of that | The workbook only has count goals |

**Why Mumbai.** Sponsorship closes through relationships, and last edition proved it: warm paths signed 55%, cold paths 0%. Mumbai is where the brand and agency teams that sign these deals work, so an introduction turns into an in-person meeting within the week, and a dense festival circuit (Mood Indigo, Umang, Malhar) shows that sponsors already buy this audience in this city.

## Setup

Requirements: Node 20.19+ (built on 23.10). No database to install.

```bash
npm install
cp .env.example .env.local   # add ANTHROPIC_API_KEY for the analyst
npm run dev                  # http://localhost:3000
```

With `DATABASE_URL` unset the app uses an embedded Postgres (PGlite) stored in `.data/`, creates the schema and loads the original workbook on first request. Set `DATABASE_URL` to any Postgres (Neon, Supabase) and the same code runs there; this is what the deployed version uses.

| Command | What it does |
|---|---|
| `npm run dev` | start the app |
| `npm run seed:build` | rebuild `src/data/seed.json` from `data/original/Sponsor Dataset.xlsx` |
| `npm run test:metrics` | pandas cross-check of the metric layer (app must be running) |
| `node tests/analyst_eval/run_eval.mjs` | run the analyst evaluation (app must be running; calls the model about 150 times) |
| `sh deck/build.sh` | render the slides to PDF |
| `npm run typecheck` | TypeScript |

In the app, **Data** has "Restore the original workbook" (keeps tasks and ledger), "Factory reset" and "Import a workbook" (an edited copy with the same sheets replaces the source tables through the same parser).

**Deploying.** The live version runs on Vercel with a Neon Postgres database. To reproduce it: import the repository into Vercel, attach a Postgres database (Neon from Vercel's Storage tab, or a Supabase connection string) and set `ANTHROPIC_API_KEY` and `DATABASE_URL`. The first request creates the schema and loads the workbook; no migration step is needed.

Environment variables: `ANTHROPIC_API_KEY` (required for the analyst), `ANTHROPIC_MODEL` (default `claude-opus-5-5`), `ANALYST_EFFORT` (default `medium`), `ANALYST_DAILY_LIMIT` (default 600 messages a day), `DATABASE_URL` (optional).

## Tools, and what was reused, modified and verified

| Tool | Use | Plan |
|---|---|---|
| Next.js 16, React 19, TypeScript, Tailwind 4 | the app | open source |
| Postgres: PGlite locally, hosted Postgres in production | storage and all metric logic | open source / free tier |
| Anthropic API, Claude Opus 5.5 (analyst), Claude Haiku 5.5 (eval judge) | the embedded analyst | paid API |
| Claude Code | used throughout: the data analysis, code, slides and this README were produced with it, then checked as described below | paid |
| ExcelJS, Zod, SWR, lucide-react, react-markdown | parsing, validation, data fetching, icons, rendering | open source |
| pandas | independent cross-checks and the eval ground truth | open source |
| Aleo typeface (SIL OFL) | slides and app | open source |
| Headless Chrome | renders the slides to PDF | free |

Nothing was started from a template beyond `create-next-app`. The slide and app styling follows an existing deck theme; that theme's commercial typeface was replaced with Aleo. **Verified:** the metric layer (920 of 920 against pandas, on the embedded database and again on a production build running against Postgres 14), the analyst (evaluation above, plus a changed-data run), every write path (edits take effect from their effective date and leave earlier dates untouched), workbook import and restore, the target model's arithmetic (the slides, this README and the Plan page read from one function), and every screen in a browser. Lint and type checks are clean.

## Known limitations

- **No receipts in the source.** Cash collected is whatever the team records in the ledger. The 85% and 95% collection rates are assumptions until that ledger has a season in it.
- **One season of synthetic data.** Rates such as 8 of 8 and 5 of 5 come from very small samples. The model uses the weaker rate where it has a choice, but the renewal rate has no history at all.
- **Attribution is the recorded source.** The warm versus cold split is an association. It is strong and consistent, but it is not an experiment; bet 4's split test is designed to be one.
- **The projection cannot see sourcing stop.** See section 5. It is a pacing aid, not a forecast to promise against.
- **The attendee dataset is not loaded.** The analyst says so when asked about attendance. Bet 5 would need it joined in.
- **Single workspace, no login.** Anyone with the link can edit; the "acting as" picker only labels the change log. A real deployment needs authentication and a season dimension so two editions do not share one pipeline.
- **The analyst can be wrong.** It shows its queries so a wrong answer can be caught, and it cannot change anything without confirmation. Its evaluation is 50 questions on one dataset, graded by a model.
- **Embedded database is local only.** PGlite does not persist on serverless hosts, so production needs `DATABASE_URL`.
