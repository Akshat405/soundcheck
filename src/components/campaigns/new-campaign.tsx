"use client";

import { useState } from "react";
import { CHANNELS, channelLabel, isWarmChannel, rupees, useSubmit, useTeam } from "@/components/pipeline/shared";
import { Button, ErrorNote, Field, Input, Modal, Select, Textarea } from "@/components/ui";
import { api, useActor } from "@/lib/client";
import { inrFull } from "@/lib/format";

export function NewCampaignModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New campaign"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="new-campaign">
            Create campaign
          </Button>
        </>
      }
    >
      {open && <Form onClose={onClose} onCreated={onCreated} />}
    </Modal>
  );
}

function Form({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { data: team, error } = useTeam();
  const { actor } = useActor();
  const { busy, run } = useSubmit();
  const [name, setName] = useState("");
  const [channel, setChannel] = useState("introduction");
  const [owner, setOwner] = useState(actor.id);
  const [budget, setBudget] = useState("");
  const [hours, setHours] = useState("");
  const [objective, setObjective] = useState("");
  const [audience, setAudience] = useState("");
  const [notes, setNotes] = useState("");
  const [tried, setTried] = useState(false);

  const b = budget.trim() === "" ? 0 : rupees(budget);
  const h = hours.trim() === "" ? 0 : Number(hours);
  const hoursOk = Number.isFinite(h) && h >= 0 && h <= 200;
  const nameOk = name.trim().length >= 3;
  const valid = nameOk && !!owner && b != null && hoursOk;

  const submit = async () => {
    setTried(true);
    if (!valid || busy) return;
    let id = "";
    const ok = await run(async () => {
      const r = await api<{ sponsor_campaign_id: string }>("/api/campaigns", {
        body: { campaign_name: name.trim(), channel, owner_id: owner, status: "active", budget_inr: b, weekly_hours: h, objective: objective.trim() || null, audience: audience.trim() || null, notes: notes.trim() || null },
      });
      id = r.sponsor_campaign_id;
    }, "Campaign created.");
    if (ok) {
      onClose();
      if (id) onCreated(id);
    }
  };

  return (
    <form
      id="new-campaign"
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {error && <ErrorNote error={error} />}
      <Field label="Campaign name" hint={tried && !nameOk ? "Give the campaign a name of at least 3 characters." : undefined}>
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Alumni founder introductions" maxLength={120} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Channel" hint={isWarmChannel(channel) ? "Counted as warm." : "Counted as cold."}>
          <Select value={channel} onChange={(e) => setChannel(e.target.value)}>
            {CHANNELS.map((x) => (
              <option key={x} value={x}>
                {channelLabel(x)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Owner">
          <Select value={owner} onChange={(e) => setOwner(e.target.value)}>
            {(team?.team ?? [{ owner_id: actor.id, owner_name: actor.name }]).map((m) => (
              <option key={m.owner_id} value={m.owner_id}>
                {m.owner_name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Budget in rupees" hint={b == null ? "Enter a whole number of rupees." : b > 0 ? inrFull(b) : undefined}>
          <Input inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="10000" />
        </Field>
        <Field label="Hours a week" hint={hoursOk ? undefined : "Enter a number from 0 to 200."}>
          <Input inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="4" />
        </Field>
      </div>
      <Field label="Objective">
        <Input value={objective} onChange={(e) => setObjective(e.target.value)} placeholder="Reach brand leads through people who already know us" maxLength={300} />
      </Field>
      <Field label="Audience">
        <Input value={audience} onChange={(e) => setAudience(e.target.value)} placeholder="Consumer brands with an alumni founder or marketing lead" maxLength={300} />
      </Field>
      <Field label="Notes">
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
      </Field>
    </form>
  );
}
