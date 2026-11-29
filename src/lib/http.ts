import { isDate } from "./time";

/** Wraps a route handler so every failure comes back as { error } JSON. */
export function handle<A extends unknown[]>(fn: (req: Request, ...rest: A) => Promise<unknown>) {
  return async (req: Request, ...rest: A) => {
    try {
      const out = await fn(req, ...rest);
      return out instanceof Response ? out : Response.json(out);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status });
    }
  };
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Reads ?asof=YYYY-MM-DD. Absent or "latest" means no cutoff. */
export function asOfFrom(req: Request): string | null {
  const v = new URL(req.url).searchParams.get("asof");
  return isDate(v) ? v : null;
}

export const bad = (message: string) => new HttpError(400, message);

/** Who is making the change. The UI sends the selected team member. */
export function actorFrom(req: Request): string {
  const v = req.headers.get("x-actor");
  try {
    return v ? decodeURIComponent(v).slice(0, 80) : "Team";
  } catch {
    return "Team";
  }
}

export async function body(req: Request): Promise<Record<string, unknown>> {
  try {
    const j = await req.json();
    return j && typeof j === "object" ? (j as Record<string, unknown>) : {};
  } catch {
    throw new HttpError(400, "Request body must be JSON.");
  }
}
