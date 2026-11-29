import { actorFrom, body, handle } from "@/lib/http";
import { createTask } from "@/lib/mutations";
import { listTasks } from "@/lib/queries";

export const GET = handle(async () => listTasks());
export const POST = handle(async (req) => createTask(await body(req), actorFrom(req)));
