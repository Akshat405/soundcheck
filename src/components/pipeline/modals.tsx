"use client";

import { useMemo, useState } from "react";
import { Button, Chip, Field, Input, Modal, Note, QUAL_TONE, Select } from "@/components/ui";
import { api, useActor, useApi, useAsOf } from "@/lib/client";
import { inrFull, title } from "@/lib/format";
import { OPEN_STAGES, channelLabel, rupees, stageLabel, useSubmit, useTeam, type BrandDetail, type BrandRow, type TeamData } from "./shared";

const ownersOf = (team: TeamData | undefined, actor: { id: string; name: string }) => team?.team ?? [{ owner_id: actor.id, owner_name: actor.name }];
const campaignLabel = (c: TeamData["campaigns"][number]) => `${c.campaign_name}${c.status === "active" ? "" : ` (${c.status})`} · ${channelLabel(c.channel)}`;

// ---------- New opportunity ----------

export function NewOpportunityModal({ open, brands, presetBrandId, onClose, onCreated }: { open: boolean; brands: BrandRow[]; presetBrandId?: string; onClose: () => void; onCreated: (id: string) => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New opportunity"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="new-opportunity">
            Create opportunity
          </Button>
        </>
      }
    >
      {open && <OpportunityForm brands={brands} presetBrandId={presetBrandId} onCreated={onCreated} />}
    </Modal>
  );
}

function OpportunityForm({ brands, presetBrandId, onCreated }: { brands: BrandRow[]; presetBrandId?: string; onCreated: (id: string) => void }) {
  const [asOf] = useAsOf();
  const { data: team } = useTeam();
  const { actor } = useActor();
  const { busy, run } = useSubmit();
  const preset = brands.find((b) => b.brand_id === presetBrandId) ?? null;
  const [brand, setBrand] = useState<BrandRow | null>(preset);
  const [query, setQuery] = useState("");
  const [campaignPick, setCampaign] = useState<string | null>(preset?.first_touch_campaign_id ?? null);
  const [support, setSupport] = useState("cash");
  const [value, setValue] = useState("");
  const [stage, setStage] = useState("prospecting");
  const [owner, setOwner] = useState(actor.id);
  const [contact, setContact] = useState("");
  const [tried, setTried] = useState(false);

  const { data: detail } = useApi<BrandDetail>(brand ? `/api/brands/${brand.brand_id}` : null, { asOf: true });
  const contacts = brand && detail?.brand.brand_id === brand.brand_id ? detail.contacts : [];
  const campaigns = team?.campaigns ?? [];
  const campaign = campaignPick ?? campaigns[0]?.sponsor_campaign_id ?? "";
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    return brands.filter((b) => b.brand_name.toLowerCase().includes(term)).slice(0, 6);
  }, [brands, query]);

  const amount = rupees(value);
  const valid = !!brand && !!campaign && amount != null && value.trim() !== "";

  const pick = (b: BrandRow) => {
    setBrand(b);
    setQuery("");
    setContact("");
    if (b.first_touch_campaign_id) setCampaign(b.first_touch_campaign_id);
  };

  const submit = async () => {
    setTried(true);
    if (!valid || !brand || busy) return;
    let id = "";
    const ok = await run(async () => {
      const r = await api<{ opportunity_id: string }>("/api/opportunities", {
        body: { brand_id: brand.brand_id, sponsor_campaign_id: campaign, support_type: support, proposed_value_inr: amount, stage, owner_id: owner || null, primary_contact_id: contact || null, as_of: asOf },
      });
      id = r.opportunity_id;
    }, `Opportunity created for ${brand.brand_name}.`);
    if (ok && id) onCreated(id);
  };

  return (
    <form
      id="new-opportunity"
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {brand ? (
        <div>
          <div className="mb-1 text-[12.5px] font-medium text-ink-soft">Brand</div>
          <div className="flex items-center justify-between gap-3 rounded-xl bg-wash px-3 py-2.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[14.5px] font-semibold leading-snug">
                {brand.brand_name}
                <Chip tone={QUAL_TONE[brand.qualification_status ?? ""] ?? "neutral"}>{brand.qualification_status ? title(brand.qualification_status) : "No record"}</Chip>
              </div>
              <div className="text-[12.5px] text-mute">
                {brand.industry ?? "No industry"} · {brand.opportunities === 0 ? "no opportunity yet" : `${brand.opportunities} ${brand.opportunities === 1 ? "opportunity" : "opportunities"} already`}
              </div>
            </div>
            <Button type="button" size="sm" variant="ghost" onClick={() => setBrand(null)}>
              Change
            </Button>
          </div>
          {brand.open_opportunities > 0 && <Note className="mt-1.5">This brand already has an open deal. Check that a second one is intended.</Note>}
        </div>
      ) : (
        <div>
          <Field label="Brand" hint={tried ? "Choose a brand from the list." : undefined}>
            <Input autoFocus type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Start typing a brand name" />
          </Field>
          {query.trim() !== "" && (
            <ul className="mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line">
              {matches.length === 0 && <li className="px-3 py-2.5 text-[13.5px] text-ink-soft">No brand matches. Add it first with New brand.</li>}
              {matches.map((b) => (
                <li key={b.brand_id}>
                  <button type="button" onClick={() => pick(b)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-wash">
                    <span className="min-w-0">
                      <span className="block text-[14px] font-medium leading-snug">{b.brand_name}</span>
                      <span className="block text-[12.5px] text-mute">{b.industry ?? "No industry"}</span>
                    </span>
                    <Chip tone={QUAL_TONE[b.qualification_status ?? ""] ?? "neutral"}>{b.qualification_status ? title(b.qualification_status) : "No record"}</Chip>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <Field label="Originating campaign">
        <Select value={campaign} onChange={(e) => setCampaign(e.target.value)}>
          {campaigns.length === 0 && <option value="">Loading campaigns</option>}
          {campaigns.map((c) => (
            <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>
              {campaignLabel(c)}
            </option>
          ))}
        </Select>
      </Field>

      <div className="grid grid-cols-2 gap-4">
        <Field label="Proposed value in rupees" hint={tried && (amount == null || value.trim() === "") ? "Enter a whole number of rupees." : amount ? inrFull(amount) : undefined}>
          <Input inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} placeholder="75000" />
        </Field>
        <Field label="Support type" hint={support === "in_kind" ? "Goods or services. It counts as signed value, not as cash." : undefined}>
          <Select value={support} onChange={(e) => setSupport(e.target.value)}>
            <option value="cash">Cash</option>
            <option value="in_kind">In-kind</option>
          </Select>
        </Field>
        <Field label="Starting stage" hint={stage === "partner_confirmed" ? "The confirmed value will equal the proposed value." : undefined}>
          <Select value={stage} onChange={(e) => setStage(e.target.value)}>
            {[...OPEN_STAGES, "partner_confirmed"].map((s) => (
              <option key={s} value={s}>
                {s === "partner_confirmed" ? "Signed (partner confirmed)" : stageLabel(s)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Owner">
          <Select value={owner} onChange={(e) => setOwner(e.target.value)}>
            {ownersOf(team, actor).map((m) => (
              <option key={m.owner_id} value={m.owner_id}>
                {m.owner_name}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Field label="Primary contact (optional)">
        <Select value={contact} onChange={(e) => setContact(e.target.value)} disabled={!brand || contacts.length === 0}>
          <option value="">{!brand ? "Choose a brand first" : contacts.length ? "None" : "No contact on file for this brand"}</option>
          {contacts.map((c) => (
            <option key={c.contact_id} value={c.contact_id}>
              {c.contact_name}
              {c.job_title ? `, ${c.job_title}` : ""}
            </option>
          ))}
        </Select>
      </Field>

    </form>
  );
}

// ---------- New brand ----------

export function NewBrandModal({ open, brands, onClose, onCreated }: { open: boolean; brands: BrandRow[]; onClose: () => void; onCreated: (id: string) => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New brand"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="new-brand">
            Add brand
          </Button>
        </>
      }
    >
      {open && <BrandForm brands={brands} onCreated={onCreated} />}
    </Modal>
  );
}

function BrandForm({ brands, onCreated }: { brands: BrandRow[]; onCreated: (id: string) => void }) {
  const [asOf] = useAsOf();
  const { data: team } = useTeam();
  const { actor } = useActor();
  const { busy, run } = useSubmit();
  const [name, setName] = useState("");
  const [industry, setIndustry] = useState("");
  const [owner, setOwner] = useState(actor.id);
  const [contactName, setContactName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [campaign, setCampaign] = useState("");
  const [tried, setTried] = useState(false);

  const industries = useMemo(() => [...new Set(brands.map((b) => b.industry).filter((x): x is string => !!x))].sort(), [brands]);
  const clash = useMemo(() => {
    const n = name.trim().toLowerCase();
    return n.length >= 2 ? (brands.find((b) => b.brand_name.toLowerCase() === n) ?? null) : null;
  }, [brands, name]);
  const nameOk = name.trim().length >= 2;
  const industryOk = industry.trim().length >= 2;
  const valid = nameOk && industryOk && !!owner;

  const submit = async () => {
    setTried(true);
    if (!valid || busy) return;
    let id = "";
    const ok = await run(async () => {
      const r = await api<{ brand_id: string }>("/api/brands", {
        body: { brand_name: name.trim(), industry: industry.trim(), owner_id: owner, contact_name: contactName.trim() || null, job_title: contactName.trim() ? jobTitle.trim() || null : null, sponsor_campaign_id: campaign || null, as_of: asOf },
      });
      id = r.brand_id;
    }, `${name.trim()} added to the brand list.`);
    if (ok && id) onCreated(id);
  };

  return (
    <form
      id="new-brand"
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Field label="Brand name" hint={clash ? `${clash.brand_name} is already on the list. Adding it again creates a second brand.` : tried && !nameOk ? "Enter the brand name." : undefined}>
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Northwind Snacks" maxLength={120} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Industry" hint={tried && !industryOk ? "Pick an industry or type a new one." : undefined}>
          <Input list="brand-industries" value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="Food and beverage" maxLength={60} />
          <datalist id="brand-industries">
            {industries.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
        </Field>
        <Field label="Owner">
          <Select value={owner} onChange={(e) => setOwner(e.target.value)}>
            {ownersOf(team, actor).map((m) => (
              <option key={m.owner_id} value={m.owner_id}>
                {m.owner_name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="First contact (optional)">
          <Input value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="Full name" maxLength={120} />
        </Field>
        <Field label="Job title (optional)">
          <Input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="Brand marketing lead" maxLength={120} disabled={!contactName.trim()} />
        </Field>
      </div>
      <Field label="Source campaign (optional)">
        <Select value={campaign} onChange={(e) => setCampaign(e.target.value)}>
          <option value="">None</option>
          {(team?.campaigns ?? []).map((c) => (
            <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>
              {campaignLabel(c)}
            </option>
          ))}
        </Select>
      </Field>
    </form>
  );
}
