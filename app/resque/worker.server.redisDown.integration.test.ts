import Redis from 'ioredis'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { initWorker, shutdown } from './worker.server'
import { logger } from '~/utils/logger'

// Real node-resque and ioredis (vitest.setup.ts fakes node-resque) against a port nothing listens on.
vi.unmock('node-resque')
vi.unmock('ioredis')
vi.hoisted(() => {
    process.env.REDIS_HOST = '127.0.0.1'
    process.env.REDIS_PORT = '1'
})

// connect() runs on the first connect and on every reconnect attempt.
const connects = vi.spyOn(Redis.prototype, 'connect')
const errors = vi.spyOn(logger, 'error')
const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never)

const unhandled = vi.fn()
process.on('unhandledRejection', unhandled)
afterAll(() => {
    process.off('unhandledRejection', unhandled)
})

describe('initWorker with Redis unreachable at boot', () => {
    it('schedules a retry, leaves no Redis client behind, and shuts down cleanly while the retry is pending', async () => {
        const workers = await initWorker({ schedule: false, team: true })

        expect(workers).toEqual([])
        expect(
            errors.mock.calls.filter(([, m]) =>
                /Failed to start worker .* retrying in 1s/.test(m)
            )
        ).toHaveLength(1)

        // SIGTERM before the 1s retry fires: the retry must not run.
        await shutdown()
        expect(exit).toHaveBeenCalledWith(0)

        // No client may keep retrying (ioredis retries every <=2s); the retry would have fired at 1s.
        const attempts = connects.mock.calls.length
        await new Promise((r) => setTimeout(r, 2500))
        expect(connects.mock.calls.length).toBe(attempts)
        expect(unhandled).not.toHaveBeenCalled()
    }, 30_000)
})
