import { Queue } from 'node-resque'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { connectionDetails, resqueTask } from './main.server'

// Real node-resque against the Redis in REDIS_HOST/REDIS_PORT. Run it locally against a Redis
// that needs REDIS_PASSWORD, to check resqueTask's own connection options keep the auth.
vi.unmock('node-resque')
vi.hoisted(() => {
    process.env.REDIS_QUEUE = '3df-it-enqueue'
})

const queue = new Queue({ connection: { ...connectionDetails } })

afterAll(async () => {
    await queue.delQueue('3df-it-enqueue-team')
    await queue.end()
})

describe('resqueTask against a real Redis', () => {
    it('enqueues the job', async () => {
        await resqueTask({ job: 'teamCheck', teamCheckProps: { teamId: 1 } })

        await queue.connect()
        expect(await queue.length('3df-it-enqueue-team')).toBe(1)
    }, 30_000)
})
