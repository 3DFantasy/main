import '../../tests/helpers/integrationSetup'
import { describe, expect, it } from 'vitest'
import { authSignupAction } from './auth.signup.server'
import { createTestAccount } from '../../tests/helpers/factories'
import { getTestDb } from '../../tests/helpers/db'

function makeRequest(body: Record<string, string>, search = ''): Request {
    const fd = new FormData()
    for (const [k, v] of Object.entries(body)) fd.set(k, v)
    return new Request(`http://localhost/auth/signup${search}`, {
        method: 'POST',
        body: fd,
        // Signup is limited per IP: a fresh one per request keeps tests from tripping it.
        headers: { 'Fly-Client-IP': `test-${Math.random()}` },
    })
}

describe('authSignupAction', () => {
    it('throws a redirect Response and creates the account on success', async () => {
        const promise = authSignupAction(
            makeRequest({ email: 'fresh@test.local', password: 'password123' })
        )
        await expect(promise).rejects.toBeInstanceOf(Response)

        const account = await getTestDb().account.findUnique({
            where: { email: 'fresh@test.local' },
        })
        expect(account).not.toBeNull()
    })

    it('returns 402 when the email is already taken', async () => {
        await createTestAccount({ email: 'dupe@test.local' })
        const result = await authSignupAction(
            makeRequest({ email: 'dupe@test.local', password: 'password123' })
        )
        expect(result).toMatchObject({
            message: expect.stringMatching(/already exists/i),
            code: 402,
        })
    })

    it('returns 402 when the email is not a valid format', async () => {
        const result = await authSignupAction(
            makeRequest({ email: 'not-an-email', password: 'password123' })
        )
        expect(result).toMatchObject({
            message: expect.stringMatching(/not a valid email/i),
            code: 402,
        })
    })

    it('returns 402 when the password is shorter than 8 chars', async () => {
        const result = await authSignupAction(
            makeRequest({ email: 'short-pw@test.local', password: 'short' })
        )
        expect(result).toMatchObject({
            message: expect.stringMatching(/8 characters/i),
            code: 402,
        })
    })

    it.each([
        ['no fields', {}, /not a valid email/i],
        ['email only', { email: 'only@test.local' }, /8 characters/i],
        ['password only', { password: 'password123' }, /not a valid email/i],
        ['empty email', { email: '', password: 'password123' }, /not a valid email/i],
    ])(
        'returns a user-facing 402 and creates nothing when fields are missing (%s)',
        async (_, body, message) => {
            const result = await authSignupAction(makeRequest(body))
            expect(result).toEqual({
                message: expect.stringMatching(message),
                code: 402,
            })
            expect(await getTestDb().account.count()).toBe(0)
        }
    )

    it('returns a generic message, not internal error text, for a non-form body', async () => {
        const result = await authSignupAction(
            new Request('http://localhost/auth/signup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: '{"email":"json@test.local","password":"password123"}',
            })
        )
        expect(result).toEqual({
            message: 'Something went wrong, please try again',
            code: 500,
        })
        expect(await getTestDb().account.count()).toBe(0)
    })

    it('preserves nextUrl in the success redirect', async () => {
        let response: Response | undefined
        try {
            await authSignupAction(
                makeRequest(
                    { email: 'nexturl@test.local', password: 'password123' },
                    '?nextUrl=/settings'
                )
            )
        } catch (e) {
            if (e instanceof Response) response = e
        }
        expect(response).toBeDefined()
        expect(response!.headers.get('location')).toBe('/home?nextUrl=/settings')
    })

    it('rejects an over-long email before it is counted', async () => {
        const fd = () => {
            const f = new FormData()
            f.set('email', `${'a'.repeat(250)}@t.co`)
            f.set('password', 'password123')
            return f
        }
        for (let i = 0; i < 11; i++) {
            const request = new Request('http://localhost/auth/signup', {
                method: 'POST',
                body: fd(),
                headers: { 'Fly-Client-IP': '203.0.113.11' },
            })
            expect(await authSignupAction(request)).toEqual({
                message: 'Not a valid email, try a different one',
                code: 402,
            })
        }
    })

    it('blocks an IP after 10 attempts, whatever the email', async () => {
        const req = (i: number) => {
            const fd = new FormData()
            fd.set('email', `not-an-email-${i}`)
            fd.set('password', 'password123')
            return new Request('http://localhost/auth/signup', {
                method: 'POST',
                body: fd,
                headers: { 'Fly-Client-IP': '203.0.113.8' },
            })
        }
        for (let i = 0; i < 10; i++) {
            expect(await authSignupAction(req(i))).toEqual({
                message: 'Not a valid email, try a different one',
                code: 402,
            })
        }
        expect(await authSignupAction(req(10))).toEqual({
            message: 'Too many attempts, please try again in 15 minutes',
            code: 402,
        })
    })
})
