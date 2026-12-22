import { describe, expect, it } from 'vitest'
import {
    RATE_LIMIT_MAX_ATTEMPTS,
    RATE_LIMIT_WINDOW_MS,
    clientIp,
    isRateLimited,
} from './rateLimit.server'

describe('isRateLimited', () => {
    it('allows the max attempts per window, then blocks until the window ends', () => {
        const key = `unit-${Math.random()}`
        const t0 = 1_000_000
        for (let i = 0; i < RATE_LIMIT_MAX_ATTEMPTS; i++) {
            expect(isRateLimited(key, t0 + i)).toBe(false)
        }
        expect(isRateLimited(key, t0 + 100)).toBe(true)
        expect(isRateLimited(`${key}-other`, t0 + 100)).toBe(false)
        expect(isRateLimited(key, t0 + RATE_LIMIT_WINDOW_MS)).toBe(false)
    })
})

describe('clientIp', () => {
    const req = (xff?: string) =>
        new Request('http://localhost/', {
            headers: xff ? { 'X-Forwarded-For': xff } : {},
        })

    it('takes the last X-Forwarded-For hop', () => {
        expect(clientIp(req('1.1.1.1, 2.2.2.2'))).toBe('2.2.2.2')
        expect(clientIp(req('3.3.3.3'))).toBe('3.3.3.3')
    })

    it('falls back to "unknown" without the header', () => {
        expect(clientIp(req())).toBe('unknown')
    })
})
