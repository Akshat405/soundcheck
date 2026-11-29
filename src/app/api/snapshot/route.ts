import { asOfFrom, handle } from "@/lib/http";
import { getSnapshot } from "@/lib/snapshot";

export const GET = handle(async (req) => getSnapshot(asOfFrom(req)));
