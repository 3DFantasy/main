import { LoaderFunctionArgs } from 'react-router';
import { notificationFields } from '~/actions/unsubscribe.server'
import { db } from '~/lib/db.server'
import { getTeamTitles } from '~/utils/index.server'
import { parseUnsubscribeLoader } from '~/utils/parse/loaders/unsubscribe.server'

import type { Prisma } from '~/lib/db.server'
import type { TeamTitleObj } from '~/utils/getTeamTitles.server'

// Only what the page needs: anyone holding the emailed link can load it.
const accountFields = {
    uuid: true,
    email: true,
    ...notificationFields,
} satisfies Prisma.AccountSelect

export type LoaderData = {
    account: Prisma.AccountGetPayload<{ select: typeof accountFields }>
    teamTitles: TeamTitleObj[]
    message?: string
    code?: number
}

export const unsubscribeLoader = async (
    request: Request,
    params: LoaderFunctionArgs['params']
) => {
    const parsedParams = await parseUnsubscribeLoader({
        params,
    })

    const teamTitles = getTeamTitles()

    if (parsedParams.isErr) {
        return {
            message: parsedParams.error.message,
            code: parsedParams.error.code,
            teamTitles,
        }
    }

    const account = await db.account.findUnique({
        where: {
            uuid: parsedParams.value.accountUUID,
        },
        select: accountFields,
    })

    return { account, teamTitles }
}
