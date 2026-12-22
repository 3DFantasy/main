import '../../tests/helpers/integrationSetup'
import { err, ok } from 'true-myth/result'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiCreateAccountAction } from './api.createAccount.server'
import {
    createTestAccount,
    createTestDepthChart,
    createTestDepthChartList,
} from '../../tests/helpers/factories'
import { getTestDb } from '../../tests/helpers/db'
import { authCookieFor } from '../../tests/helpers/session'

import type { Account } from '@prisma/client'

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn() }))
vi.mock('~/utils/m365/sendMail.server', () => ({ sendMail }))

async function makeRequest(email: string, as?: Account): Promise<Request> {
    const fd = new FormData()
    fd.set('email', email)
    return new Request('http://localhost/api/createAccount', {
        method: 'POST',
        body: fd,
        headers: as ? { Cookie: await authCookieFor(as) } : {},
    })
}

async function thrown(p: Promise<unknown>): Promise<Response> {
    try {
        await p
    } catch (e) {
        if (e instanceof Response) return e
        throw e
    }
    throw new Error('expected the action to throw a Response')
}

describe('apiCreateAccountAction', () => {
    beforeEach(() => {
        sendMail.mockReset()
        sendMail.mockResolvedValue(ok({ success: true }))
    })

    it('redirects an anonymous caller to login and creates nothing', async () => {
        const res = await thrown(
            apiCreateAccountAction(await makeRequest('victim@test.local'))
        )
        expect(res.status).toBe(302)
        expect(res.headers.get('location')).toBe('/auth/login')
        expect(await getTestDb().account.count()).toBe(0)
        expect(sendMail).not.toHaveBeenCalled()
    })

    it('returns 403 for a signed-in non-admin and creates nothing', async () => {
        const { account } = await createTestAccount({ role: 'USER' })
        const res = await thrown(
            apiCreateAccountAction(await makeRequest('victim@test.local', account))
        )
        expect(res.status).toBe(403)
        expect(
            await getTestDb().account.findUnique({
                where: { email: 'victim@test.local' },
            })
        ).toBeNull()
        expect(sendMail).not.toHaveBeenCalled()
    })

    it('returns 403 when the session says ADMIN but the account was demoted', async () => {
        const { account } = await createTestAccount({ role: 'ADMIN' })
        await getTestDb().account.update({
            where: { id: account.id },
            data: { role: 'USER' },
        })
        const res = await thrown(
            apiCreateAccountAction(await makeRequest('victim@test.local', account))
        )
        expect(res.status).toBe(403)
    })

    it('creates the account for an admin', async () => {
        const { account: admin } = await createTestAccount({ role: 'ADMIN' })
        // The action links the welcome email to depth chart id 1.
        const list = await createTestDepthChartList()
        await getTestDb().depthChart.upsert({
            where: { id: 1 },
            update: {},
            create: {
                id: 1,
                teamId: list.teamId,
                depthChartListId: list.id,
                title: 'Week 1',
                value: 'https://example.com/w1',
                year: 2026,
                season: 'regular',
                week: 1,
            },
        })

        const result = await apiCreateAccountAction(
            await makeRequest('new@test.local', admin)
        )
        expect(result).toMatchObject({ code: 200, api: 'createAccount' })
        expect((result as { account: object }).account).not.toHaveProperty(
            'password'
        )
        expect(
            await getTestDb().account.findUnique({
                where: { email: 'new@test.local' },
            })
        ).not.toBeNull()
        expect(sendMail).toHaveBeenCalledTimes(1)
    })

    const sentHtml = () =>
        sendMail.mock.calls[0][0].message.body.content as string

    it('links the email to the first depth chart when id 1 is gone', async () => {
        const { account: admin } = await createTestAccount({ role: 'ADMIN' })
        await createTestDepthChart()
        await getTestDb().depthChart.deleteMany({ where: { id: 1 } })
        const chart = await getTestDb().depthChart.findFirstOrThrow()

        const result = await apiCreateAccountAction(
            await makeRequest('new@test.local', admin)
        )
        expect(result).toMatchObject({ code: 200, api: 'createAccount' })
        const created = await getTestDb().account.findUniqueOrThrow({
            where: { email: 'new@test.local' },
        })
        expect(sentHtml()).toContain(
            `/unsubscribe/${created.uuid}/${chart.uuid}`
        )
    })

    it('creates the account with a settings link when no depth chart exists', async () => {
        const { account: admin } = await createTestAccount({ role: 'ADMIN' })

        const result = await apiCreateAccountAction(
            await makeRequest('new@test.local', admin)
        )
        expect(result).toMatchObject({ code: 200, api: 'createAccount' })
        expect(sentHtml()).toContain(
            'https://3dfantasy.ca/settings/notifications'
        )
        expect(sentHtml()).not.toContain('/unsubscribe/')
    })

    it('removes the account and returns an error when the email fails', async () => {
        const { account: admin } = await createTestAccount({ role: 'ADMIN' })
        await createTestDepthChart()
        sendMail.mockResolvedValue(err({ message: 'graph down', code: 500 }))

        const result = await apiCreateAccountAction(
            await makeRequest('new@test.local', admin)
        )
        expect(result).toMatchObject({ code: 500, api: 'createAccount' })
        expect((result as { message: string }).message).toMatch(
            /not created.*graph down/i
        )
        expect(result).not.toHaveProperty('plainText')
        expect(
            await getTestDb().account.findUnique({
                where: { email: 'new@test.local' },
            })
        ).toBeNull()
    })
})
