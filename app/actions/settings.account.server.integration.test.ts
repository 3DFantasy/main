import '../../tests/helpers/integrationSetup'
import bcrypt from 'bcryptjs'
import { describe, expect, it } from 'vitest'
import { settingsAccountAction } from './settings.account.server'
import { createTestAccount } from '../../tests/helpers/factories'
import { getTestDb } from '../../tests/helpers/db'
import { authCookieFor } from '../../tests/helpers/session'

import type { Account } from '@prisma/client'

async function makeRequest(
    body: Record<string, string>,
    as?: Account
): Promise<Request> {
    const fd = new FormData()
    for (const [k, v] of Object.entries(body)) fd.set(k, v)
    return new Request('http://localhost/settings/account', {
        method: 'POST',
        body: fd,
        headers: as ? { Cookie: await authCookieFor(as) } : {},
    })
}

const change = (currentPassword: string) => ({
    currentPassword,
    newPassword: 'newPassword456',
    newPasswordConfirm: 'newPassword456',
})

describe('settingsAccountAction', () => {
    it('sends an anonymous caller to login and changes nothing', async () => {
        const { account, plaintextPassword } = await createTestAccount()
        let res: unknown
        try {
            await settingsAccountAction(
                await makeRequest({ email: account.email, ...change(plaintextPassword) })
            )
        } catch (e) {
            res = e
        }
        expect(res).toBeInstanceOf(Response)
        expect((res as Response).headers.get('location')).toBe('/auth/login')
        const reread = await getTestDb().account.findUnique({ where: { id: account.id } })
        expect(bcrypt.compareSync(plaintextPassword, reread!.password)).toBe(true)
    })

    it("changes the session account's password, ignoring the form email, and returns no account row", async () => {
        const { account: me, plaintextPassword } = await createTestAccount({
            password: 'shared-password',
        })
        const { account: other } = await createTestAccount({
            password: 'shared-password',
        })
        const result = await settingsAccountAction(
            await makeRequest({ email: other.email, ...change(plaintextPassword) }, me)
        )
        expect(result).toEqual({ code: 200 })

        const db = getTestDb()
        const meNow = await db.account.findUnique({ where: { id: me.id } })
        const otherNow = await db.account.findUnique({ where: { id: other.id } })
        expect(bcrypt.compareSync('newPassword456', meNow!.password)).toBe(true)
        expect(bcrypt.compareSync('shared-password', otherNow!.password)).toBe(true)
    })
})
