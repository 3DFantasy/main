import { type Queue, Worker } from 'node-resque'
import { jobs } from '~/resque/jobs.server'
import { connectionDetails } from '~/resque/main.server'
import { logger } from '~/utils/logger'

export type InitWorkerProps = {
    schedule: boolean
    team: boolean
}

export const queueTitles = {
    schedule: {
        queue: `${process.env.REDIS_QUEUE}-schedule`,
    },
    team: {
        queue: `${process.env.REDIS_QUEUE}-team`,
    },
}

const globalWorkerRegistry: Record<string, Worker> = {}
const WORKER_TIMEOUT = 30000 // 30 seconds
// node-resque refreshes each worker's ping key every WORKER_TIMEOUT; ten missed pings means it is dead.
const STALE_WORKER_SECONDS = (10 * WORKER_TIMEOUT) / 1000
const MAX_RETRY_DELAY = 60000
const fileName = 'resque/worker.server.ts'
let stopping = false
// Per queue: a start attempt in flight, or a retry waiting. Guards against duplicate
// workers, and lets shutdown stop them.
const connectingWorkers: Record<string, Worker> = {}
const retryTimers: Record<string, NodeJS.Timeout> = {}

// Removes registrations of workers on this queue (e.g. from crashed containers)
// whose last ping is older than STALE_WORKER_SECONDS. Uses the worker's own connection.
async function cleanupStaleWorkers(queue: Queue, queueName: string) {
    try {
        const nowSeconds = Math.round(Date.now() / 1000)
        const workers = await queue.workers()
        const staleWorkers = []

        for (const [workerName, queues] of Object.entries(workers)) {
            if (queues !== queueName) continue
            const ping = await queue.connection.redis.get(
                queue.connection.key('worker', 'ping', workerName)
            )
            // No ping yet: the worker is registering right now. Ping time is in seconds.
            if (!ping) continue
            if (nowSeconds - JSON.parse(ping).time > STALE_WORKER_SECONDS) {
                staleWorkers.push(workerName)
                await queue.forceCleanWorker(workerName)
            }
        }

        if (staleWorkers.length > 0) {
            logger.info(
                fileName,
                `Cleaned up ${staleWorkers.length} stale workers for ${queueName}`
            )
        }
    } catch (error) {
        logger.error(
            fileName,
            `Error cleaning up stale workers for ${queueName}: ${error}`
        )
    }
}

// Never rejects: on failure it closes the worker's Redis client and retries with backoff.
async function startWorker(
    jobType: string,
    queueTitle: string,
    attempt = 0
): Promise<Worker | undefined> {
    const worker = new Worker(
        {
            // A copy: node-resque writes its defaults into the objects it is given.
            connection: {
                ...connectionDetails,
                options: { ...connectionDetails.options },
            },
            queues: [queueTitle],
            timeout: WORKER_TIMEOUT,
            looping: true,
            name: `${process.env.NODE_ENV}-${jobType}-${
                process.pid
            }-${Date.now()}`,
        },
        jobs
    )

    // Enhanced error handling
    worker.on('start', () => {
        logger.info(fileName, `Worker started for ${queueTitle}`)
    })

    worker.on('end', async () => {
        logger.info(fileName, `Worker ended for ${queueTitle}`)

        // Clean up registry
        if (globalWorkerRegistry[queueTitle] === worker) {
            delete globalWorkerRegistry[queueTitle]
        }
    })

    worker.on('success', (queue, job, result, duration) => {
        logger.info(
            fileName,
            `Job success ${queue} ${job.class} >> completed (${duration}ms)`
        )
    })

    worker.on('failure', (queue, job, failure, duration) => {
        logger.error(
            fileName,
            `Job failure ${queue} ${job.class} >> ${failure} (${duration}ms)`
        )
    })

    worker.on('error', (error, queue, job) => {
        // Before start, ioredis emits one error per reconnect; the catch below logs one line per attempt.
        if (!worker.started) return
        logger.error(
            fileName,
            `Worker error ${queue} ${job?.class || 'unknown'} >> ${error}`
        )
    })

    // Add polling event to track worker activity - CHANGED TO INFO
    worker.on('poll', (queue) => {
        logger.info(fileName, `Worker polling ${queue}`)
    })

    connectingWorkers[queueTitle] = worker
    try {
        await worker.connect()
        // Clean up stale workers before starting new one
        await cleanupStaleWorkers(worker.queueObject, queueTitle)
        await worker.start()
        // Shutdown began while this start was in flight: let the catch below undo it.
        if (stopping) throw new Error('stopping')
    } catch (error) {
        await worker.end().catch(() => {})
        // end() only closes a client that connected; one that never did would retry forever.
        worker.queueObject.connection.redis?.disconnect()
        delete connectingWorkers[queueTitle]
        if (stopping) return undefined

        const delay = Math.min(1000 * 2 ** attempt, MAX_RETRY_DELAY)
        logger.error(
            fileName,
            `Failed to start worker for ${queueTitle} (attempt ${
                attempt + 1
            }), retrying in ${delay / 1000}s: ${error}`
        )
        retryTimers[queueTitle] = setTimeout(() => {
            delete retryTimers[queueTitle]
            void startWorker(jobType, queueTitle, attempt + 1)
        }, delay)
        return undefined
    }

    delete connectingWorkers[queueTitle]
    globalWorkerRegistry[queueTitle] = worker
    logger.info(fileName, `Worker successfully initialized for ${queueTitle}`)
    return worker
}

export const initWorker = async ({ schedule, team }: InitWorkerProps) => {
    // Set up graceful shutdown. Check for our own handler, not any handler:
    // react-router-serve adds its own SIGTERM/SIGINT listener before this runs.
    // Registered first, so a stop while Redis is unreachable still exits cleanly.
    for (const signal of ['SIGTERM', 'SIGINT'] as const) {
        if (!process.listeners(signal).includes(shutdown)) {
            process.on(signal, shutdown)
        }
    }

    const activeWorkers: Worker[] = []

    const queues: InitWorkerProps = { schedule, team }

    for (const [jobType, isEnabled] of Object.entries(queues)) {
        if (isEnabled) {
            const queueTitle =
                queueTitles[jobType as keyof typeof queueTitles]?.queue

            if (!queueTitle) {
                logger.error(fileName, `Invalid job type: ${jobType}`)
                continue
            }

            // Check if worker already exists
            if (globalWorkerRegistry[queueTitle]) {
                logger.info(fileName, `Worker for ${queueTitle} already exists`)
                activeWorkers.push(globalWorkerRegistry[queueTitle])
                continue
            }

            if (connectingWorkers[queueTitle] || retryTimers[queueTitle]) {
                logger.info(fileName, `Worker for ${queueTitle} is starting`)
                continue
            }

            const worker = await startWorker(jobType, queueTitle)
            if (worker) activeWorkers.push(worker)
        }
    }

    return activeWorkers
}

export async function shutdown() {
    stopping = true
    // Stop pending start-ups: cancel retries, and close clients still connecting
    // (their connect() then fails and they do not retry).
    Object.values(retryTimers).forEach(clearTimeout)
    Object.values(connectingWorkers).forEach((worker) =>
        worker.queueObject.connection.redis?.disconnect()
    )
    logger.info(
        fileName,
        `Gracefully shutting down ${
            Object.keys(globalWorkerRegistry).length
        } workers...`
    )

    try {
        // Give workers time to finish current jobs
        await Promise.all(
            Object.values(globalWorkerRegistry).map(async (worker) => {
                try {
                    await worker.end()
                } catch (error) {
                    logger.error(fileName, `Error ending worker: ${error}`)
                }
            })
        )

        // Clear registry
        Object.keys(globalWorkerRegistry).forEach(
            (key) => delete globalWorkerRegistry[key]
        )

        logger.info(fileName, 'All workers shut down successfully')
        process.exit(0)
    } catch (error) {
        logger.error(fileName, `Error during shutdown: ${error}`)
        process.exit(1)
    }
}
