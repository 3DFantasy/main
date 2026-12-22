import { db } from '~/lib/db.server'
import { requireAuth } from '~/utils/auth/auth.server'
import { parseSettingsAccountAction } from '~/utils/parse/actions/settings.account.server'

import type { Account } from '~/types'

export type ActionData = {
    account?: Account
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

    await db.account.update({
        where: {
            email: form.value.email,
        },
        data: {
            password: form.value.newPasswordHash,
        },
    })

    return {
        code: 200,
    }
}
