import { actorFrom, body, handle } from "@/lib/http";
import { addTeamMember } from "@/lib/mutations";
import { listCampaignOptions, listTeam } from "@/lib/queries";

export const GET = handle(async () => ({ team: await listTeam(), campaigns: await listCampaignOptions() }));
export const POST = handle(async (req) => addTeamMember(await body(req), actorFrom(req)));
