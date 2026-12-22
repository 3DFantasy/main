import { data } from 'react-router'
import { db } from '~/lib/db.server'
import { commitUserSession, requireAuth } from '~/utils/auth/auth.server'
import { parseSettingsAccountAction } from '~/utils/parse/actions/settings.account.server'

export type ActionData = {
    message?: string
    code?: number
}

export const settingsAccountAction = async (request: Request) => {
    const authAccount = await requireAuth(request)

    const formData = await request.formData()

    const form = await parseSettingsAccountAction({
        formData,
        email: authAccount.email,
    })

    if (form.isErr) {
        return form.error
    }

    // Bumping sessionVersion signs out every other session of this account;
    // this one is re-issued with the new version so it stays signed in.
    const { sessionVersion } = await db.account.update({
        where: {
            email: form.value.email,
        },
        data: {
            password: form.value.newPasswordHash,
            sessionVersion: { increment: 1 },
        },
        select: { sessionVersion: true },
    })
    const cookie = await commitUserSession(request, {
        ...authAccount,
        sessionVersion,
    })

    return data({ code: 200 }, { headers: { 'Set-Cookie': cookie } })
}
