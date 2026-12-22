import '../../tests/helpers/integrationSetup'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiTeamCheckAction } from './api.teamCheck.server'
import { createTestAccount } from '../../tests/helpers/factories'
import { authCookieFor } from '../../tests/helpers/session'

import type { Account } from '@prisma/client'

const { resqueTask } = vi.hoisted(() => ({ resqueTask: vi.fn() }))
vi.mock('~/resque/main.server', () => ({ resqueTask }))

async function makeRequest(as?: Account): Promise<Request> {
    const fd = new FormData()
    fd.set('team1', 'true')
    fd.set('team3', 'true')
    return new Request('http://localhost/api/teamCheck', {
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

describe('apiTeamCheckAction', () => {
    beforeEach(() => resqueTask.mockClear())

    it('redirects an anonymous caller to login and queues nothing', async () => {
        const res = await thrown(apiTeamCheckAction(await makeRequest()))
        expect(res.status).toBe(302)
        expect(res.headers.get('location')).toBe('/auth/login')
        expect(resqueTask).not.toHaveBeenCalled()
    })

    it('returns 403 for a signed-in non-admin and queues nothing', async () => {
        const { account } = await createTestAccount({ role: 'USER' })
        const res = await thrown(apiTeamCheckAction(await makeRequest(account)))
        expect(res.status).toBe(403)
        expect(resqueTask).not.toHaveBeenCalled()
    })

    it('queues the selected team checks for an admin', async () => {
        const { account } = await createTestAccount({ role: 'ADMIN' })
        const result = await apiTeamCheckAction(await makeRequest(account))
        expect(result).toEqual({ count: 2, api: 'teamCheck' })
        expect(resqueTask).toHaveBeenCalledTimes(2)
    })
})
