import { actorFrom, body, handle } from "@/lib/http";
import { createExpense } from "@/lib/mutations";
import { listExpenses } from "@/lib/queries";

export const GET = handle(async () => listExpenses());
export const POST = handle(async (req) => createExpense(await body(req), actorFrom(req)));
