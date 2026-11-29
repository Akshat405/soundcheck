"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { Board } from "@/components/pipeline/board";
import { BrandDrawer } from "@/components/pipeline/brand-drawer";
import { BrandsTable } from "@/components/pipeline/brands-table";
import { NewBrandModal, NewOpportunityModal } from "@/components/pipeline/modals";
import { OpportunityDrawer } from "@/components/pipeline/opportunity-drawer";
import { useStallDays, useUrlState, type BrandRow } from "@/components/pipeline/shared";
import { Button, ErrorNote, Loading, Page, Tabs } from "@/components/ui";
import { useApi } from "@/lib/client";
import type { Opportunity } from "@/lib/metrics";
import type { Snapshot } from "@/lib/snapshot";

type View = "board" | "brands";

export default function Pipeline() {
  const { data: snap, error: snapError } = useApi<Snapshot>("/api/snapshot", { asOf: true });
  const { data: opps, error: oppError } = useApi<Opportunity[]>("/api/opportunities", { asOf: true });
  const { data: brands, error: brandError } = useApi<BrandRow[]>("/api/brands", { asOf: true });
  const stallDays = useStallDays();

  const [viewParam, setView] = useUrlState("tab");
  const view: View = viewParam === "brands" ? "brands" : "board";
  const [oppId, setOppId] = useUrlState("opp");
  const [brandId, setBrandId] = useUrlState("brand");
  // The brand to return to if the new-opportunity dialog is closed without creating anything.
  const [newOpp, setNewOpp] = useState<{ brandId?: string; returnTo?: string } | null>(null);
  const [newBrand, setNewBrand] = useState(false);

  if (snapError) return <Page title="Pipeline"><ErrorNote error={snapError} /></Page>;
  if (!snap) return <Page title="Pipeline"><Loading label="Reading the workbook" /></Page>;
  const clock = snap.meta.clock;

  const openOpp = (id: string) => {
    setBrandId(null);
    setOppId(id);
  };
  const openBrand = (id: string) => {
    setOppId(null);
    setBrandId(id);
  };
  const createOppFor = (id: string) => {
    setBrandId(null);
    setNewOpp({ brandId: id, returnTo: id });
  };
  const closeNewOpp = () => {
    if (newOpp?.returnTo) setBrandId(newOpp.returnTo);
    setNewOpp(null);
  };

  return (
    <Page
      title="Pipeline"
      actions={
        <>
          <Button variant="ghost" onClick={() => setNewBrand(true)}>
            <Plus size={16} /> New brand
          </Button>
          <Button variant="primary" onClick={() => setNewOpp({})}>
            <Plus size={16} /> New opportunity
          </Button>
        </>
      }
    >
      <div className="mb-6">
        <Tabs<View>
          value={view}
          onChange={(v) => setView(v === "board" ? null : v)}
          options={[
            { value: "board", label: "Board", count: opps?.length },
            { value: "brands", label: "Brands", count: brands?.length },
          ]}
        />
      </div>

      {view === "board" &&
        (oppError ? <ErrorNote error={oppError} /> : !opps ? <Loading label="Loading opportunities" /> : <Board opps={opps} stallDays={stallDays} clock={clock} onOpen={openOpp} />)}
      {view === "brands" &&
        (brandError ? <ErrorNote error={brandError} /> : !brands ? <Loading label="Loading brands" /> : <BrandsTable brands={brands} clock={clock} onOpen={openBrand} />)}

      <OpportunityDrawer
        id={oppId}
        heading={opps?.find((o) => o.opportunity_id === oppId)?.brand_name ?? oppId ?? ""}
        clock={clock}
        stallDays={stallDays}
        onClose={() => setOppId(null)}
        onOpenBrand={openBrand}
      />
      <BrandDrawer
        id={brandId}
        heading={brands?.find((b) => b.brand_id === brandId)?.brand_name ?? brandId ?? ""}
        clock={clock}
        onClose={() => setBrandId(null)}
        onOpenOpp={openOpp}
        onCreateOpp={createOppFor}
      />
      <NewOpportunityModal
        open={!!newOpp}
        brands={brands ?? []}
        presetBrandId={newOpp?.brandId}
        onClose={closeNewOpp}
        onCreated={(id) => {
          setNewOpp(null);
          openOpp(id);
        }}
      />
      <NewBrandModal
        open={newBrand}
        brands={brands ?? []}
        onClose={() => setNewBrand(false)}
        onCreated={(id) => {
          setNewBrand(false);
          openBrand(id);
        }}
      />
    </Page>
  );
}
