import '../../tests/helpers/integrationSetup'
import { describe, expect, it } from 'vitest'
import { unsubscribeAction } from './unsubscribe.server'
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
    return new Request('http://localhost/api/unsubscribe', {
        method: 'POST',
        body: fd,
        headers: as ? { Cookie: await authCookieFor(as) } : {},
    })
}

function flags(overrides: Record<string, string> = {}) {
    const body: Record<string, string> = {}
    for (let i = 1; i <= 9; i++) body[`team${i}`] = 'true'
    return { ...body, ...overrides }
}

const notificationKeys = Array.from(
    { length: 9 },
    (_, i) => `team${i + 1}Notification`
).sort()

async function thrown(p: Promise<unknown>): Promise<Response> {
    try {
        await p
    } catch (e) {
        if (e instanceof Response) return e
        throw e
    }
    throw new Error('expected the action to throw a Response')
}

describe('unsubscribeAction', () => {
    it('email-link path: updates the account named by accountUuid and returns only notification flags', async () => {
        const { account } = await createTestAccount()
        const result = await unsubscribeAction(
            await makeRequest({
                accountUuid: account.uuid,
                ...flags({ team1: 'false', team5: 'false', team9: 'false' }),
            })
        )
        expect('account' in result && result.account).toBeTruthy()
        if (!('account' in result) || !result.account) return
        expect(Object.keys(result.account).sort()).toEqual(notificationKeys)
        expect(result.account.team1Notification).toBe(false)
        expect(result.account.team2Notification).toBe(true)
        expect(result.account.team5Notification).toBe(false)
        expect(result.account.team9Notification).toBe(false)

        const reread = await getTestDb().account.findUnique({
            where: { id: account.id },
        })
        expect(reread!.team1Notification).toBe(false)
        expect(reread!.team5Notification).toBe(false)
    })

    it('settings path: a signed-in caller updates their own account, ignoring a form accountId', async () => {
        const { account: me } = await createTestAccount()
        const { account: other } = await createTestAccount()
        const result = await unsubscribeAction(
            await makeRequest(
                { accountId: String(other.id), ...flags({ team2: 'false' }) },
                me
            )
        )
        expect(result).toMatchObject({ account: { team2Notification: false } })
        const db = getTestDb()
        expect((await db.account.findUnique({ where: { id: me.id } }))!.team2Notification).toBe(false)
        expect((await db.account.findUnique({ where: { id: other.id } }))!.team2Notification).toBe(true)
    })

    it('an anonymous caller with only an accountId is sent to login and changes nothing', async () => {
        const { account } = await createTestAccount()
        const res = await thrown(
            unsubscribeAction(
                await makeRequest({
                    accountId: String(account.id),
                    ...flags({ team1: 'false' }),
                })
            )
        )
        expect(res.status).toBe(302)
        expect(res.headers.get('location')).toBe('/auth/login')
        const reread = await getTestDb().account.findUnique({
            where: { id: account.id },
        })
        expect(reread!.team1Notification).toBe(true)
    })

    it('returns 404 for an unknown accountUuid', async () => {
        const result = await unsubscribeAction(
            await makeRequest({
                accountUuid: '00000000-0000-0000-0000-000000000000',
                ...flags(),
            })
        )
        expect(result).toEqual({
            message: 'Account could not be validated',
            code: 404,
        })
    })

    it('returns an error when a flag is malformed', async () => {
        const { account } = await createTestAccount()
        const result = await unsubscribeAction(
            await makeRequest({ accountUuid: account.uuid, ...flags({ team3: 'maybe' }) })
        )
        expect('account' in result).toBe(false)
        expect(result).toMatchObject({ code: 500 })
    })
})
