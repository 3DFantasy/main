import '../helpers/integrationSetup'
import { describe, expect, it } from 'vitest'
import { action, loader } from '../../app/routes/auth.logout'
import { createTestAccount } from '../helpers/factories'
import { authedRequest } from '../helpers/session'

import type { Route } from '../../app/routes/+types/auth.logout'

const URL = 'http://localhost/auth/logout'

describe('/auth/logout', () => {
    it('GET redirects home without touching the session', async () => {
        const res = await loader()
        expect(res.status).toBe(302)
        expect(res.headers.get('location')).toBe('/')
        expect(res.headers.get('set-cookie')).toBeNull()
    })

    it('POST clears the session cookie and redirects to login', async () => {
        const { account } = await createTestAccount()
        const request = await authedRequest(URL, account, { method: 'POST' })
        const res = await action({ request } as Route.ActionArgs)
        expect(res.headers.get('location')).toBe('/auth/login')
        expect(res.headers.get('set-cookie')).toMatch(/^_session=;.*Expires=Thu, 01 Jan 1970/)
    })
})
