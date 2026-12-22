import Redis from 'ioredis'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { initWorker } from './worker.server'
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
const before = process.listeners('SIGTERM')
afterAll(() => {
    process.off('unhandledRejection', unhandled)
})

describe('a stop while the first worker start is still connecting to a down Redis', () => {
    it('finds our SIGTERM handler already registered, exits 0, and leaves no client retrying', async () => {
        // Not awaited: with Redis down the first attempt takes ~10s to give up.
        void initWorker({ schedule: false, team: true })
        await vi.waitFor(() => expect(connects).toHaveBeenCalled())
        const added = process.listeners('SIGTERM').filter((l) => !before.includes(l))
        expect(added).toHaveLength(1)

        // What `docker stop` does in that window.
        await (added[0] as () => Promise<void>)()
        process.off('SIGTERM', added[0])
        expect(exit).toHaveBeenCalledWith(0)

        const attempts = connects.mock.calls.length
        await new Promise((r) => setTimeout(r, 2500))
        expect(connects.mock.calls.length).toBe(attempts)
        expect(errors.mock.calls.filter(([, m]) => /retrying in/.test(m))).toEqual([])
        expect(unhandled).not.toHaveBeenCalled()
    }, 30_000)
})
