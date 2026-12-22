import { db } from '~/lib/db.server'
import { requireAdmin } from '~/utils/auth/auth.server'
import { generatePassword, sendMail } from '~/utils/index.server'
import { getEmailTemplate } from '~/utils/m365/emailTemplate.server'
import { parseApiCreateAccountAction } from '~/utils/parse/actions/api.createAccount.server'

import type { Account } from '~/types'

export type CreateAccountActionData = {
    account?: Account
    message?: string
    code?: number
    plainText?: string
    api: 'createAccount'
}

export const apiCreateAccountAction = async (request: Request) => {
    await requireAdmin(request)

    const formData = await request.formData()

    const form = await parseApiCreateAccountAction({ formData })

    if (form.isErr) {
        return { ...form.error, api: 'createAccount' }
    }

    // Only used for the email's unsubscribe link, whose page needs a real depth chart.
    const firstDepthChart = await db.depthChart.findFirst({
        orderBy: { id: 'asc' },
        select: { uuid: true },
    })

    const generatedPassword = generatePassword({ length: 20 })

    const createdAccount = await db.account.create({
        data: {
            email: form.value.email,
            password: generatedPassword.hash,
        },
    })

    const emailTitle = `Account created`

    const sendMailResp = await sendMail({
        message: {
            subject: emailTitle,
            body: {
                content: getEmailTemplate({
                    createAccountProps: {
                        title: emailTitle,
                        account: {
                            uuid: createdAccount.uuid,
                            plainText: generatedPassword.plainText,
                        },
                        depthChart: firstDepthChart ?? undefined,
                    },
                }),
                contentType: 'HTML',
            },
            toRecipients: [{ emailAddress: { address: createdAccount.email } }],
            from: {
                emailAddress: {
                    name: 'Test name',
                    address: process.env.MICROSOFT_3DFANTASY_FROM_EMAIL,
                },
            },
        },
        saveToSentItems: 'true',
    })

    if (sendMailResp.isErr) {
        // The email is the only copy of the password: undo the account so the admin can retry.
        await db.account.delete({ where: { id: createdAccount.id } })
        return {
            message: `Account not created: ${sendMailResp.error.message}`,
            code: sendMailResp.error.code,
            api: 'createAccount',
        }
    }

    return {
        code: 200,
        account: createdAccount,
        plainText: generatedPassword.plainText,
        api: 'createAccount',
    }
}
