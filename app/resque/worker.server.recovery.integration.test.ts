import net from 'node:net'
import { Queue } from 'node-resque'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { connectionDetails } from './main.server'
import { initWorker, shutdown } from './worker.server'
import { logger } from '~/utils/logger'

// Real node-resque. The worker talks to the Redis in REDIS_HOST/REDIS_PORT through a TCP proxy
// that is down at boot and comes up later, like Redis restarting after the app.
vi.unmock('node-resque')
vi.hoisted(() => {
    process.env.REDIS_QUEUE = '3df-it-recovery'
})
const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never)
const info = vi.spyOn(logger, 'info')

const redisHost = String(connectionDetails.host)
const target = {
    host: redisHost.includes('://') ? new URL(redisHost).hostname : redisHost,
    port: connectionDetails.port,
}
const proxy = net.createServer((client) => {
    const upstream = net.connect(target)
    client.pipe(upstream).pipe(client)
    client.on('error', () => upstream.destroy())
    upstream.on('error', () => client.destroy())
})
const queue = new Queue({ connection: { ...connectionDetails } })

afterAll(async () => {
    await shutdown()
    await queue.end()
    proxy.close()
})

describe('initWorker when Redis is down at boot', () => {
    it('starts the worker once Redis comes back', async () => {
        // A free port with nothing listening on it yet.
        const port = await new Promise<number>((resolve) => {
            const probe = net.createServer().listen(0, '127.0.0.1', () => {
                const { port } = probe.address() as net.AddressInfo
                probe.close(() => resolve(port))
            })
        })
        connectionDetails.port = port

        expect(await initWorker({ schedule: false, team: true })).toEqual([])

        // "Redis" comes back; the 1 s retry must start the worker.
        await new Promise<void>((resolve) => proxy.listen(port, '127.0.0.1', resolve))
        await vi.waitFor(
            () =>
                expect(info).toHaveBeenCalledWith(
                    'resque/worker.server.ts',
                    'Worker successfully initialized for 3df-it-recovery-team'
                ),
            { timeout: 15_000, interval: 200 }
        )

        await queue.connect()
        expect(Object.values(await queue.workers())).toContain('3df-it-recovery-team')
        expect(exit).not.toHaveBeenCalled()
    }, 45_000)
})
