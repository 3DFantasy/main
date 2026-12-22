import '../../tests/helpers/integrationSetup'
import { describe, expect, it } from 'vitest'
import { authLoginAction } from './auth.login.server'
import { createTestAccount } from '../../tests/helpers/factories'

const URL = 'http://localhost/auth/login'

function makeRequest(body: Record<string, string>): Request {
    const fd = new FormData()
    for (const [k, v] of Object.entries(body)) fd.set(k, v)
    return new Request(URL, { method: 'POST', body: fd })
}

const incorrect = { message: 'Incorrect credentials, please try again', code: 402 }

describe('authLoginAction', () => {
    it('throws a redirect with a session cookie on success', async () => {
        await createTestAccount({ email: 'ok@test.local', password: 'password123' })
        const promise = authLoginAction(
            makeRequest({ email: 'ok@test.local', password: 'password123' })
        )
        const res = await promise.then(
            () => undefined,
            (e: unknown) => e
        )
        expect(res).toBeInstanceOf(Response)
        expect((res as Response).headers.get('set-cookie')).toMatch(/^_session=/)
    })

    it('returns the credentials message for a wrong password', async () => {
        await createTestAccount({ email: 'ok@test.local', password: 'password123' })
        expect(
            await authLoginAction(
                makeRequest({ email: 'ok@test.local', password: 'nope' })
            )
        ).toEqual(incorrect)
    })

    it.each([
        ['no fields', {}],
        ['email only', { email: 'ok@test.local' }],
        ['password only', { password: 'password123' }],
        ['empty strings', { email: '', password: '' }],
    ])('returns the credentials message when fields are missing (%s)', async (_, body) => {
        await createTestAccount({ email: 'ok@test.local', password: 'password123' })
        expect(await authLoginAction(makeRequest(body))).toEqual(incorrect)
    })

    it('returns a generic message, not internal error text, for a non-form body', async () => {
        const result = await authLoginAction(
            new Request(URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: '{"email":"a@b.c","password":"x"}',
            })
        )
        expect(result).toEqual({
            message: 'Something went wrong, please try again',
            code: 500,
        })
    })
})
