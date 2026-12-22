import { db } from '~/lib/db.server'
import { requireAuth } from '~/utils/auth/auth.server'
import { parseUnsubscribeAction } from '~/utils/parse/actions/unsubscribe.server'

import type { Prisma } from '~/lib/db.server'

export const notificationFields = {
    team1Notification: true,
    team2Notification: true,
    team3Notification: true,
    team4Notification: true,
    team5Notification: true,
    team6Notification: true,
    team7Notification: true,
    team8Notification: true,
    team9Notification: true,
} satisfies Prisma.AccountSelect

export type ActionData = {
    account: Prisma.AccountGetPayload<{ select: typeof notificationFields }>
    message?: string
    code?: number
}

export const unsubscribeAction = async (request: Request) => {
    const formData = await request.formData()

    // Email links carry the account's random UUID (/unsubscribe/<uuid>/...), so
    // it identifies the account there; otherwise only the session does. Never a
    // form accountId: ids are sequential and guessable.
    const accountUuid = formData.get('accountUuid')
    const where =
        typeof accountUuid === 'string' && accountUuid
            ? { uuid: accountUuid }
            : { id: (await requireAuth(request)).id }

    const form = parseUnsubscribeAction({ formData })

    if (form.isErr) {
        return {
            message: form.error.message,
            code: form.error.code,
        }
    }

    const existing = await db.account.findUnique({ where, select: { id: true } })
    if (!existing) {
        return { message: 'Account could not be validated', code: 404 }
    }

    const updatedAccount = await db.account.update({
        where: { id: existing.id },
        select: notificationFields,
        data: {
            team1Notification: form.value.team1,
            team2Notification: form.value.team2,
            team3Notification: form.value.team3,
            team4Notification: form.value.team4,
            team5Notification: form.value.team5,
            team6Notification: form.value.team6,
            team7Notification: form.value.team7,
            team8Notification: form.value.team8,
            team9Notification: form.value.team9,
        },
    })

    return {
        account: updatedAccount,
    }
}
