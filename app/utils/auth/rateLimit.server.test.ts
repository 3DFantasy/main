import { describe, expect, it } from 'vitest'
import {
    RATE_LIMIT_MAX_KEYS,
    RATE_LIMIT_WINDOW_MS,
    clientIp,
    countAttempt,
} from './rateLimit.server'

describe('countAttempt', () => {
    it('counts attempts per key and starts again when the window ends', () => {
        const key = `unit-${Math.random()}`
        const t0 = 1_000_000
        expect(countAttempt(key, t0)).toBe(1)
        expect(countAttempt(key, t0 + 1)).toBe(2)
        expect(countAttempt(`${key}-other`, t0 + 1)).toBe(1)
        expect(countAttempt(key, t0 + RATE_LIMIT_WINDOW_MS)).toBe(1)
    })

    it('keeps at most RATE_LIMIT_MAX_KEYS keys, dropping the oldest', () => {
        // Far enough ahead that keys from the other test have expired.
        const now = 1e12
        for (let i = 0; i < RATE_LIMIT_MAX_KEYS; i++) countAttempt(`cap-${i}`, now)
        expect(countAttempt('cap-new', now)).toBe(1)
        // cap-0 was evicted to make room, so it starts a fresh count...
        expect(countAttempt('cap-0', now)).toBe(1)
        // ...while the newest keys were kept.
        expect(countAttempt(`cap-${RATE_LIMIT_MAX_KEYS - 1}`, now)).toBe(2)
        expect(countAttempt('cap-new', now)).toBe(2)
    })
})

describe('clientIp', () => {
    const req = (headers: Record<string, string> = {}) =>
        new Request('http://localhost/', { headers })

    it('prefers Fly-Client-IP over X-Forwarded-For', () => {
        expect(
            clientIp(req({ 'Fly-Client-IP': '9.9.9.9', 'X-Forwarded-For': '1.1.1.1' }))
        ).toBe('9.9.9.9')
    })

    it('otherwise takes the last X-Forwarded-For hop', () => {
        expect(clientIp(req({ 'X-Forwarded-For': '1.1.1.1, 2.2.2.2' }))).toBe('2.2.2.2')
        expect(clientIp(req({ 'X-Forwarded-For': '3.3.3.3' }))).toBe('3.3.3.3')
    })

    it('falls back to "unknown" and caps junk at 45 characters', () => {
        expect(clientIp(req())).toBe('unknown')
        expect(clientIp(req({ 'Fly-Client-IP': 'x'.repeat(1000) }))).toHaveLength(45)
    })
})
