import { asOfFrom, handle } from "@/lib/http";
import { getBets } from "@/lib/snapshot";

export const GET = handle(async (req) => getBets(asOfFrom(req)));
