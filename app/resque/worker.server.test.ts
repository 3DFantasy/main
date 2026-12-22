import { afterEach, describe, expect, it } from 'vitest'
import { initWorker } from './worker.server'

describe('initWorker graceful shutdown', () => {
    const otherHandler = () => {}

    afterEach(() => {
        for (const signal of ['SIGTERM', 'SIGINT'] as const) {
            process.removeListener(signal, otherHandler)
        }
    })

    it('registers its shutdown handler once, even when another handler exists', async () => {
        // react-router-serve registers its own handlers before initWorker finishes
        process.on('SIGTERM', otherHandler)
        process.on('SIGINT', otherHandler)
        const before = {
            SIGTERM: process.listenerCount('SIGTERM'),
            SIGINT: process.listenerCount('SIGINT'),
        }

        await initWorker({ schedule: false, team: true })
        await initWorker({ schedule: false, team: true })

        expect(process.listenerCount('SIGTERM')).toBe(before.SIGTERM + 1)
        expect(process.listenerCount('SIGINT')).toBe(before.SIGINT + 1)
    })
})
