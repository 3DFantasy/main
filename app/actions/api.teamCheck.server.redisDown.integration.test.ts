import '../../tests/helpers/integrationSetup'
import Redis from 'ioredis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiTeamCheckAction } from './api.teamCheck.server'
import { createTestAccount } from '../../tests/helpers/factories'
import { authCookieFor } from '../../tests/helpers/session'

// Real node-resque and ioredis (vitest.setup.ts fakes them) against a port nothing listens on.
vi.unmock('node-resque')
vi.unmock('ioredis')
vi.hoisted(() => {
    process.env.REDIS_HOST = '127.0.0.1'
    process.env.REDIS_PORT = '1'
})

// connect() runs on the first connect and on every reconnect attempt.
const connects = vi.spyOn(Redis.prototype, 'connect')

const unhandled = vi.fn()
process.on('unhandledRejection', unhandled)
afterEach(() => {
    process.off('unhandledRejection', unhandled)
})

describe('apiTeamCheckAction with Redis unreachable', () => {
    it('returns a 503 to the admin and leaves no rejection or Redis client behind', async () => {
        const { account } = await createTestAccount({ role: 'ADMIN' })
        const fd = new FormData()
        fd.set('team1', 'true')
        fd.set('team3', 'true')
        const request = new Request('http://localhost/api/teamCheck', {
            method: 'POST',
            body: fd,
            headers: { Cookie: await authCookieFor(account) },
        })

        const result = await apiTeamCheckAction(request)

        expect(result).toMatchObject({ code: 503, count: 0, api: 'teamCheck' })
        expect((result as { message: string }).message).toMatch(/queue/i)
        // No client may keep retrying (retry delays here are well under 1.5s).
        const attempts = connects.mock.calls.length
        await new Promise((r) => setTimeout(r, 1500))
        expect(connects.mock.calls.length).toBe(attempts)
        expect(unhandled).not.toHaveBeenCalled()
    }, 30_000)
})
