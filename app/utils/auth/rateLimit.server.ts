export const RATE_LIMIT_MAX_ATTEMPTS = 10
export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000
export const RATE_LIMIT_MAX_KEYS = 10_000

const attempts = new Map<string, { count: number; resetAt: number }>()

// Counts an attempt for `key` and returns how many it has made in the current
// window; the caller blocks it past RATE_LIMIT_MAX_ATTEMPTS.
// shortcut: per-process memory, so counts reset on restart and are not shared
// between processes; 3DF runs as one container. Move to Redis (INCR + PEXPIRE)
// if it ever runs more than one instance.
export function countAttempt(key: string, now = Date.now()): number {
    const entry = attempts.get(key)
    if (entry && entry.resetAt > now) return ++entry.count
    // A fresh window goes to the end of the Map, so eviction below drops the oldest.
    attempts.delete(key)
    if (attempts.size >= RATE_LIMIT_MAX_KEYS) {
        for (const [k, e] of attempts) if (e.resetAt <= now) attempts.delete(k)
        // Still full (a spray of distinct keys): drop the oldest so memory stays bounded.
        for (const k of attempts.keys()) {
            if (attempts.size < RATE_LIMIT_MAX_KEYS) break
            attempts.delete(k)
        }
    }
    attempts.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS })
    return 1
}

export function clearRateLimit(key: string) {
    attempts.delete(key)
}

// The client IP is not on the Fetch Request under react-router-serve, so it comes
// from headers. This assumes the Fly edge is in front and port 3000 is reachable
// only from the proxy; reached directly, a client can send any value here.
// The edge sets Fly-Client-IP and is assumed to overwrite a client-sent one (not
// documented by Fly). In case it appends instead, take the last comma-separated
// value, as for X-Forwarded-For (used when Fly-Client-IP is absent).
// shortcut: an IPv6 key is the full address, so a client with a /64 can rotate
// addresses; key IPv6 on its /64, or add a higher per-email cap, if that is abused.
export function clientIp(request: Request): string {
    const last = (name: string) =>
        request.headers.get(name)?.split(',').pop()?.trim()
    const ip = last('fly-client-ip') || last('x-forwarded-for') || 'unknown'
    // An IPv6 address is at most 45 characters; cap junk so keys stay small.
    return ip.slice(0, 45)
}
