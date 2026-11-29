import { handle } from "@/lib/http";
import { getPlan } from "@/lib/snapshot";

export const GET = handle(async () => getPlan());
