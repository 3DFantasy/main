import '../../../tests/helpers/integrationSetup'
import { describe, expect, it } from 'vitest'
import { getCurrentAccount } from './auth.server'
import { sessionStorage } from './sessionStorage.server'
import { createTestAccount } from '../../../tests/helpers/factories'
import { getTestDb } from '../../../tests/helpers/db'
import { authCookieFor } from '../../../tests/helpers/session'

const asRequest = (cookie: string) =>
    new Request('http://localhost/home', { headers: { Cookie: cookie } })

describe('getCurrentAccount', () => {
    it('accepts a cookie issued before sessionVersion existed while the account is still on version 0', async () => {
        const { account } = await createTestAccount()
        const session = await sessionStorage.getSession()
        session.set('user', {
            id: account.id,
            uuid: account.uuid,
            email: account.email,
            role: account.role,
        })
        const legacy = await sessionStorage.commitSession(session)
        expect(await getCurrentAccount(asRequest(legacy))).toMatchObject({
            id: account.id,
        })

        await getTestDb().account.update({
            where: { id: account.id },
            data: { sessionVersion: 1 },
        })
        expect(await getCurrentAccount(asRequest(legacy))).toBeNull()
    })

    it('rejects the cookie of a deleted account', async () => {
        const { account } = await createTestAccount()
        const cookie = await authCookieFor(account)
        await getTestDb().account.delete({ where: { id: account.id } })
        expect(await getCurrentAccount(asRequest(cookie))).toBeNull()
    })

    it('returns the role from the DB, not the cookie', async () => {
        const { account } = await createTestAccount({ role: 'ADMIN' })
        const cookie = await authCookieFor(account)
        await getTestDb().account.update({
            where: { id: account.id },
            data: { role: 'USER' },
        })
        expect(await getCurrentAccount(asRequest(cookie))).toMatchObject({
            role: 'USER',
        })
    })
})
