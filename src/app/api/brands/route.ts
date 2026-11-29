import { actorFrom, asOfFrom, body, handle } from "@/lib/http";
import { createBrand } from "@/lib/mutations";
import { listBrands } from "@/lib/queries";

export const GET = handle(async (req) => listBrands(asOfFrom(req)));
export const POST = handle(async (req) => createBrand(await body(req), actorFrom(req)));
