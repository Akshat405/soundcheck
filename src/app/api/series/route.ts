import { handle } from "@/lib/http";
import { getSeries } from "@/lib/metrics";

export const GET = handle(async () => getSeries());
