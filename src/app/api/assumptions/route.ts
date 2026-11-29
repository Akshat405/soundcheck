import { actorFrom, body, handle } from "@/lib/http";
import { resetAssumptions, updateAssumptions } from "@/lib/mutations";
import { listAssumptions } from "@/lib/queries";

export const GET = handle(async () => listAssumptions());
export const PATCH = handle(async (req) => updateAssumptions(await body(req), actorFrom(req)));
/** Reset to defaults. Body: { group?: string } */
export const POST = handle(async (req) => resetAssumptions(((await body(req)).group as string) ?? null, actorFrom(req)));
