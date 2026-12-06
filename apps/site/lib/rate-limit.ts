/**
 * Rate limiting for the public trial endpoint.
 *
 * Two tiers, chosen at call time:
 *
 *  1. **Upstash Redis** (shared, correct) when UPSTASH_REDIS_REST_URL and
 *     UPSTASH_REDIS_REST_TOKEN are set. This is the per-IP limiter the
 *     security plan calls for (docs/07-security-plan.md §7.6) — one
 *     counter every serverless instance shares, so the cap is a real cap
 *     rather than "5 per lambda per minute".
 *
 *  2. **In-memory** otherwise, and whenever Redis is unreachable. Local
 *     dev and preview deploys work with no secrets, and a Redis outage
 *     degrades protection instead of rejecting real leads.
 *
 * Deliberately dependency-free: Upstash exposes a plain HTTP REST API, so
 * `fetch` is enough. `@upstash/redis` and `@upstash/ratelimit` would add
 * install weight and two versions to maintain for one counter.
 */

export interface RateLimitResult {
  ok: boolean;
  /** Seconds until the window resets. 0 when the request was allowed. */
  retryAfter: number;
}

const WINDOW_SECONDS = 60;
const MAX_PER_WINDOW = 5;
const REDIS_TIMEOUT_MS = 1500;

// ---------------------------------------------------------------------------
// Tier 2 — in-memory fallback (per instance)
// ---------------------------------------------------------------------------

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

function memoryLimit(key: string): RateLimitResult {
  const now = Date.now();
  const existing = buckets.get(key);

  if (!existing || existing.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_SECONDS * 1000 });
    return { ok: true, retryAfter: 0 };
  }

  if (existing.count >= MAX_PER_WINDOW) {
    return { ok: false, retryAfter: Math.ceil((existing.resetAt - now) / 1000) };
  }

  existing.count += 1;
  return { ok: true, retryAfter: 0 };
}

/** Opportunistic cleanup so the fallback map can't grow unbounded. */
export function sweep(): void {
  const now = Date.now();
  for (const [k, v] of buckets) {
    if (v.resetAt < now) buckets.delete(k);
  }
}

// ---------------------------------------------------------------------------
// Tier 1 — Upstash Redis, atomic fixed window
// ---------------------------------------------------------------------------

/**
 * The whole limiter as one Lua script.
 *
 * Why a script and not a pipeline: Upstash's `/pipeline` endpoint is a
 * batch, NOT a transaction (its atomic endpoint is `/multi-exec`). An
 * `INCR` + `EXPIRE NX` + `TTL` pipeline counts correctly under
 * concurrency — INCR is atomic, so N racing requests get N distinct
 * values — but it leaves a gap in which the key exists with no expiry. If
 * the connection or the Upstash proxy dies in that gap, the key is
 * persistent: the counter keeps climbing, never resets, and that IP is
 * 429'd forever. A script executes as a single unit, so the gap cannot
 * exist.
 *
 * It also self-heals: if a key is ever found without a TTL (left behind
 * by an older build, a manual SET, or a partial write), the script
 * reattaches one instead of letting it block the IP permanently.
 *
 * Returns {count, ttl}. One command per request instead of three.
 */
const LIMIT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
local ttl = redis.call('TTL', KEYS[1])
if ttl < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {count, ttl}
`;

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Runs the script. Returns null on ANY failure — bad status, Upstash
 * error payload, timeout, malformed body — which makes the caller fall
 * back to the in-memory tier rather than failing the request.
 */
async function redisLimit(key: string, url: string, token: string): Promise<RateLimitResult | null> {
  try {
    const response = await fetch(url.replace(/\/+$/, ""), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      // Upstash's single-command REST form: the command as a JSON array.
      body: JSON.stringify(["EVAL", LIMIT_SCRIPT, "1", key, String(WINDOW_SECONDS)]),
      cache: "no-store",
      signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
    });

    if (!response.ok) return null;

    const body = (await response.json()) as { result?: unknown; error?: string };
    if (body.error || !Array.isArray(body.result)) return null;

    const count = asNumber(body.result[0]);
    if (count === null) return null;

    // The script guarantees a non-negative ttl, but never trust a remote
    // value: a nonsensical one must not become the Retry-After header.
    let ttl = asNumber(body.result[1]) ?? WINDOW_SECONDS;
    if (ttl <= 0 || ttl > WINDOW_SECONDS) ttl = WINDOW_SECONDS;

    if (count > MAX_PER_WINDOW) return { ok: false, retryAfter: ttl };
    return { ok: true, retryAfter: 0 };
  } catch {
    // Network error, timeout, or malformed JSON — degrade, never block.
    return null;
  }
}

// ---------------------------------------------------------------------------

/**
 * Checks and consumes one unit of the caller's quota.
 *
 * Always resolves — a limiter that throws would take the endpoint down
 * with it, so every failure path degrades to the in-memory tier instead.
 */
export async function rateLimit(key: string): Promise<RateLimitResult> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (url && token) {
    const shared = await redisLimit(key, url, token);
    if (shared) return shared;
    console.warn("[site] rate limit: Upstash unreachable, using in-memory fallback");
  }

  return memoryLimit(key);
}
