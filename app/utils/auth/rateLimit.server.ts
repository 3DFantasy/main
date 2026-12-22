export const RATE_LIMIT_MAX_ATTEMPTS = 10
export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000
const MAX_KEYS = 10_000

const attempts = new Map<string, { count: number; resetAt: number }>()

// Counts an attempt for `key` and says whether it is over the limit.
// shortcut: per-process memory, so counts reset on restart and are not shared
// between processes; 3DF runs as one container. Move to Redis (INCR + PEXPIRE)
// if it ever runs more than one instance.
export function isRateLimited(key: string, now = Date.now()): boolean {
    const entry = attempts.get(key)
    if (entry && entry.resetAt > now) {
        entry.count++
        return entry.count > RATE_LIMIT_MAX_ATTEMPTS
    }
    if (attempts.size >= MAX_KEYS) {
        for (const [k, e] of attempts) if (e.resetAt <= now) attempts.delete(k)
        // Still full (a spray of distinct keys): drop the oldest so memory stays bounded.
        for (const k of attempts.keys()) {
            if (attempts.size < MAX_KEYS) break
            attempts.delete(k)
        }
    }
    attempts.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS })
    return false
}

export function clearRateLimit(key: string) {
    attempts.delete(key)
}

// The client IP is not on the Fetch Request under react-router-serve, so read the
// last X-Forwarded-For hop: the one the reverse proxy in front of the app appended.
export function clientIp(request: Request): string {
    return (
        request.headers.get('x-forwarded-for')?.split(',').pop()?.trim() ||
        'unknown'
    )
}
