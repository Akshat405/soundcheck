import { handle } from "@/lib/http";
import { getBacktest } from "@/lib/snapshot";

export const maxDuration = 60;
export const GET = handle(async () => getBacktest());
