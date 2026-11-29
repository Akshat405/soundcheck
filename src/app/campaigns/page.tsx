"use client";

import { Plus, Sparkles } from "lucide-react";
import { useState } from "react";
import { CampaignDrawer } from "@/components/campaigns/campaign-drawer";
import { LeakFunnel } from "@/components/campaigns/leaks";
import { NewCampaignModal } from "@/components/campaigns/new-campaign";
import { Scoreboard } from "@/components/campaigns/scoreboard";
import { useUrlState } from "@/components/pipeline/shared";
import { Button, Card, CardHead, Empty, ErrorNote, Loading, Page } from "@/components/ui";
import { useAnalyst, useApi } from "@/lib/client";
import type { Snapshot } from "@/lib/snapshot";

export default function Campaigns() {
  const { data: s, error } = useApi<Snapshot>("/api/snapshot", { asOf: true });
  const [openId, setOpenId] = useUrlState("campaign");
  const [creating, setCreating] = useState(false);
  const { ask } = useAnalyst();
  if (error) return <Page title="Campaigns"><ErrorNote error={error} /></Page>;
  if (!s) return <Page title="Campaigns"><Loading label="Reading the workbook" /></Page>;

  const campaigns = s.campaigns;
  const selected = campaigns.find((c) => c.sponsor_campaign_id === openId) ?? null;

  return (
    <Page
      title="Campaigns"
      actions={
        <Button variant="primary" onClick={() => setCreating(true)}>
          <Plus size={16} /> New campaign
        </Button>
      }
    >
      {campaigns.length === 0 ? (
        <Empty title="No campaign yet">Create the first one to start the scoreboard.</Empty>
      ) : (
        <div className="grid grid-cols-12 gap-6">
          <Scoreboard campaigns={campaigns} kpis={s.kpis} onOpen={setOpenId} />

          <Card className="col-span-12 p-7">
            <CardHead
              title="Where each campaign leaks"
              hint="Each funnel is scaled to its own brands touched. Red marks the step where the campaign falls furthest behind the best campaign. The first three steps count brands; proposals and signed count opportunities."
              right={
                <Button size="sm" variant="ghost" onClick={() => ask("Compare the campaigns as of the selected date. For each one, name the step where it loses the most brands against the best campaign, and say what the data suggests is behind it.")}>
                  <Sparkles size={14} /> Explain
                </Button>
              }
            />
            <div className="grid gap-x-12 gap-y-10 md:grid-cols-2 xl:grid-cols-3">
              {campaigns.map((c) => (
                <LeakFunnel key={c.sponsor_campaign_id} c={c} onOpen={setOpenId} />
              ))}
            </div>
          </Card>
        </div>
      )}

      <CampaignDrawer campaign={selected} clock={s.meta.clock} onClose={() => setOpenId(null)} />
      <NewCampaignModal open={creating} onClose={() => setCreating(false)} onCreated={setOpenId} />
    </Page>
  );
}
