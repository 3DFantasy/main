import { resqueTask } from '~/resque/main.server'
import { requireAdmin } from '~/utils/auth/auth.server'
import { parseApiTeamCheckAction } from '~/utils/parse/actions/api.teamCheck.server'

import type { TeamId } from '~/types'

export type TeamCheckActionData = {
    message?: string
    code?: number
    count: number
    api: 'teamCheck'
}

export const apiTeamCheckAction = async (request: Request) => {
    await requireAdmin(request)

    let count = 0

    const formData = await request.formData()

    const form = parseApiTeamCheckAction({ formData })

    if (form.isErr) {
        return {
            message: form.error.message,
            code: form.error.code,
            count,
            api: 'teamCheck',
        }
    }

    const enqueues: Promise<void>[] = []
    for (let i = 1; i <= 9; i++) {
        const teamKey = `team${i}`
        if (
            form.value.teamCheck[teamKey as keyof typeof form.value.teamCheck]
        ) {
            enqueues.push(
                resqueTask({
                    job: 'teamCheck',
                    teamCheckProps: {
                        teamId: i as TeamId,
                    },
                })
            )
        }
    }

    // Awaited: an un-awaited rejection (e.g. Redis down) crashes the whole web process.
    const results = await Promise.allSettled(enqueues)
    count = results.filter((r) => r.status === 'fulfilled').length

    if (count < results.length) {
        return {
            message: `Queued ${count} of ${results.length} team checks: the job queue (Redis) is unreachable. Try again once it is back.`,
            code: 503,
            count,
            api: 'teamCheck',
        }
    }

    return {
        count,
        api: 'teamCheck',
    }
}
