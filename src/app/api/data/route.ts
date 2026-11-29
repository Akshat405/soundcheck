import { handle } from "@/lib/http";
import { dataOverview } from "@/lib/queries";

export const GET = handle(async () => dataOverview());
