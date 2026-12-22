import { Queue } from 'node-resque'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { connectionDetails } from './main.server'
import { initWorker, shutdown } from './worker.server'

// Real node-resque against the Redis in REDIS_HOST/REDIS_PORT (a throwaway one: CI's service, or
// a local container). Locally, run it with a password and a non-default port to check the
// cleanup uses the same connection as node-resque.
vi.unmock('node-resque')
vi.hoisted(() => {
    process.env.REDIS_QUEUE = '3df-it-stale'
})
const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never)

const queueName = '3df-it-stale-team'
const live = 'it-live-host'
const dead = 'it-dead-host'
const queue = new Queue({ connection: { ...connectionDetails } })
const key = (...parts: [string, ...string[]]) => queue.connection.key(...parts)

// Registers a worker the way node-resque's Worker.init() does, as another process would.
async function register(name: string, startedAt: number, pingAt: number) {
    const { redis } = queue.connection
    await redis.sadd(key('workers'), `${name}:${queueName}`)
    await redis.set(key('worker', name, queueName, 'started'), startedAt)
    await redis.set(
        key('worker', 'ping', name),
        JSON.stringify({ time: pingAt, name, queues: queueName })
    )
    // A job in flight, so we can see it is kept (live) or moved to failed (dead).
    await redis.set(
        key('worker', `${name}:${queueName}`),
        JSON.stringify({
            run_at: new Date((startedAt + 10) * 1000).toString(),
            queue: queueName,
            worker: name,
            payload: { class: 'teamCheck', queue: queueName, args: [] },
        })
    )
}

afterAll(async () => {
    await shutdown()
    const { redis } = queue.connection
    for (const name of [live, dead]) {
        await redis.srem(key('workers'), `${name}:${queueName}`)
        await redis.del(
            key('worker', name, queueName, 'started'),
            key('worker', 'ping', name),
            key('worker', `${name}:${queueName}`)
        )
    }
    for (const entry of await redis.lrange(key('failed'), 0, -1)) {
        if (JSON.parse(entry).worker === dead) await redis.lrem(key('failed'), 0, entry)
    }
    await queue.end()
})

describe('initWorker stale-worker cleanup', () => {
    it('unregisters a worker whose ping is old and keeps a long-running live one', async () => {
        await queue.connect()
        const now = Math.round(Date.now() / 1000)
        // Live: started an hour ago, pinged just now (node-resque pings every 30 s).
        await register(live, now - 3600, now)
        // Dead: last ping an hour ago.
        await register(dead, now - 7200, now - 3600)

        const [worker] = await initWorker({ schedule: false, team: true })

        expect(worker).toBeDefined()
        const workers = await queue.workers()
        expect(workers[live]).toBe(queueName)
        expect(workers[dead]).toBeUndefined()
        expect(workers[worker.name]).toBe(queueName)
        const { redis } = queue.connection
        expect(await redis.get(key('worker', 'ping', live))).not.toBeNull()
        expect(await redis.get(key('worker', `${live}:${queueName}`))).not.toBeNull()
        expect(await redis.get(key('worker', 'ping', dead))).toBeNull()
        // The dead worker's job is not lost: node-resque moves it to the failed list.
        const failed = (await redis.lrange(key('failed'), 0, -1)).map((e) => JSON.parse(e))
        expect(failed.some((f) => f.worker === dead)).toBe(true)
        expect(exit).not.toHaveBeenCalled()
    }, 30_000)
})
