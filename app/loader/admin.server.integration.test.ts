import '../../tests/helpers/integrationSetup'
import { describe, expect, it } from 'vitest'
import { adminLoader } from './admin.server'
import { createTestAccount } from '../../tests/helpers/factories'
import { getTestDb } from '../../tests/helpers/db'
import { authedRequest } from '../../tests/helpers/session'

const URL = 'http://localhost/admin'

async function thrown(p: Promise<unknown>): Promise<Response> {
    try {
        await p
    } catch (e) {
        if (e instanceof Response) return e
        throw e
    }
    throw new Error('expected the loader to throw a Response')
}

describe('adminLoader', () => {
    it('loads for an admin', async () => {
        const { account } = await createTestAccount({ role: 'ADMIN' })
        const result = await adminLoader(await authedRequest(URL, account))
        expect(result).toHaveProperty('teamTitles')
    })

    it('sends an anonymous visitor to login', async () => {
        const res = await thrown(adminLoader(new Request(URL)))
        expect(res.headers.get('location')).toBe('/auth/login')
    })

    it('sends a non-admin home', async () => {
        const { account } = await createTestAccount({ role: 'USER' })
        const res = await thrown(adminLoader(await authedRequest(URL, account)))
        expect(res.headers.get('location')).toBe('/home')
    })

    it('sends a demoted admin home even though their session says ADMIN', async () => {
        const { account } = await createTestAccount({ role: 'ADMIN' })
        const request = await authedRequest(URL, account)
        await getTestDb().account.update({
            where: { id: account.id },
            data: { role: 'USER' },
        })
        const res = await thrown(adminLoader(request))
        expect(res.headers.get('location')).toBe('/home')
    })
})
