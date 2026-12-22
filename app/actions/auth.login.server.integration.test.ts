import '../../tests/helpers/integrationSetup'
import bcryptjs from 'bcryptjs'
import { describe, expect, it, vi } from 'vitest'
import { authLoginAction } from './auth.login.server'
import { createTestAccount } from '../../tests/helpers/factories'

const URL = 'http://localhost/auth/login'

function makeRequest(body: Record<string, string>, ip?: string): Request {
    const fd = new FormData()
    for (const [k, v] of Object.entries(body)) fd.set(k, v)
    return new Request(URL, {
        method: 'POST',
        body: fd,
        headers: ip ? { 'X-Forwarded-For': ip } : {},
    })
}

async function rejection(p: Promise<unknown>): Promise<unknown> {
    return p.then(
        () => undefined,
        (e: unknown) => e
    )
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

    it('gives an unknown email the same message and the same bcrypt work as a wrong password', async () => {
        const compare = vi.spyOn(bcryptjs, 'compare')
        try {
            expect(
                await authLoginAction(
                    makeRequest({ email: 'nobody@test.local', password: 'password123' })
                )
            ).toEqual(incorrect)
            expect(compare).toHaveBeenCalledTimes(1)
        } finally {
            compare.mockRestore()
        }
    })

    it('blocks an IP+email after 10 attempts, even with the right password, but not other IPs', async () => {
        await createTestAccount({ email: 'limited@test.local', password: 'password123' })
        const ip = '203.0.113.7'
        for (let i = 0; i < 10; i++) {
            expect(
                await authLoginAction(
                    makeRequest({ email: 'limited@test.local', password: 'nope' }, ip)
                )
            ).toEqual(incorrect)
        }
        // Email case and whitespace don't make a fresh key.
        expect(
            await authLoginAction(
                makeRequest({ email: ' LIMITED@test.local', password: 'password123' }, ip)
            )
        ).toEqual({ message: 'Too many attempts, please try again in 15 minutes', code: 402 })

        // The last X-Forwarded-For hop is the client IP; another IP still logs in.
        const res = await rejection(
            authLoginAction(
                makeRequest(
                    { email: 'limited@test.local', password: 'password123' },
                    `${ip}, 198.51.100.2`
                )
            )
        )
        expect(res).toBeInstanceOf(Response)
        expect((res as Response).headers.get('location')).toBe('/home')
    })

    it('does not count successful logins towards the limit', async () => {
        await createTestAccount({ email: 'often@test.local', password: 'password123' })
        const ip = '203.0.113.9'
        const login = (password: string) =>
            rejection(
                authLoginAction(makeRequest({ email: 'often@test.local', password }, ip))
            )
        for (let i = 0; i < 9; i++) await login('nope')
        expect(await login('password123')).toBeInstanceOf(Response)
        for (let i = 0; i < 9; i++) await login('nope')
        expect(await login('password123')).toBeInstanceOf(Response)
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
