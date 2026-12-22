import '../../tests/helpers/integrationSetup'
import { describe, expect, it } from 'vitest'
import { settingsLoader } from './settings.server'
import { createTestAccount } from '../../tests/helpers/factories'
import { authedRequest } from '../../tests/helpers/session'

describe('settingsLoader', () => {
    it('returns the signed-in account without its password hash', async () => {
        const { account } = await createTestAccount()
        const result = await settingsLoader(
            await authedRequest('http://localhost/settings/account', account)
        )
        expect(result.account!.email).toBe(account.email)
        expect(result.account).not.toHaveProperty('password')
    })
})
