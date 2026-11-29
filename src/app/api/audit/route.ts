import { handle } from "@/lib/http";
import { listAudit } from "@/lib/queries";

export const GET = handle(async () => listAudit());
