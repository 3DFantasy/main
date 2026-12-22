import { Queue } from 'node-resque'
import { jobs } from '~/resque/jobs.server'
import { queueTitles } from '~/resque/worker.server'
import { logger } from '~/utils/logger'

import type { TeamId } from '~/types'

export type TeamCheckJobProps = {
    teamId: TeamId
}
export type SaveAllDepthChartsJobProps = {
    teamId: TeamId
}

export type ResqueTaskInput = {
    job: 'teamCheck' | 'saveAllDepthCharts'
    teamCheckProps?: TeamCheckJobProps
    saveAllDepthChartsProps?: SaveAllDepthChartsJobProps
}

export const connectionDetails = {
    pkg: 'ioredis',
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT),
    database: 0,
    // node-resque hands only `options` to ioredis: top-level password/username were never sent.
    // Credentials in a redis:// REDIS_HOST still win over these.
    options: {
        password: process.env.REDIS_PASSWORD || undefined,
        username: process.env.REDIS_USERNAME || undefined,
    },
}

const fileName = 'resque/main.server.ts'

export async function resqueTask({
    job,
    teamCheckProps,
    saveAllDepthChartsProps,
}: ResqueTaskInput) {
    const jobDetails = {
        teamCheck: {
            queue: queueTitles['team'].queue,
            props: teamCheckProps,
        },
        saveAllDepthCharts: {
            queue: queueTitles['team'].queue,
            props: saveAllDepthChartsProps,
        },
    }
    const props = jobDetails[job].props
    const queueTitle = jobDetails[job].queue

    if (!queueTitle || !props) {
        throw new Error('Invalid job type')
    }

    // Own copy (connectionDetails is shared), keeping its auth: fail an admin's request in seconds.
    const redisQueue = new Queue(
        {
            connection: {
                ...connectionDetails,
                options: {
                    ...connectionDetails.options,
                    maxRetriesPerRequest: 2,
                    connectTimeout: 2000,
                },
            },
        },
        jobs
    )

    // Add queue event listeners for debugging
    redisQueue.on('error', function (error) {
        logger.error(fileName, `resque:queue error: ${error}`)
    })
    try {
        await redisQueue.connect()

        // Log the enqueue attempt
        logger.info(fileName, `Enqueueing job: ${job} to queue: ${queueTitle}`)

        await redisQueue.enqueue(queueTitle, job, [props])

        logger.info(fileName, `Successfully enqueued job: ${job}`)
    } catch (error) {
        logger.error(fileName, `Failed to enqueue job ${job}: ${error}`)
        throw error
    } finally {
        await redisQueue.end()
        // end() only closes a client that connected; one that never did would retry forever.
        redisQueue.connection.redis?.disconnect()
    }
}
