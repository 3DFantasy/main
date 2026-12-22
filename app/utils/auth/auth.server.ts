import { default as bcrypt, default as bcryptjs } from 'bcryptjs'
import { redirect } from 'react-router'
import { Authenticator } from 'remix-auth'
import { FormStrategy } from 'remix-auth/form'

import { db } from '~/lib/db.server'
import { clearRateLimit, clientIp, isRateLimited } from '~/utils/auth/rateLimit.server'
import { sessionStorage } from '~/utils/auth/sessionStorage.server'
import { logger } from '~/utils/logger'
import { parseEmail } from '../parse'

export type AuthAccount = {
    id: number
    uuid: string
    email: string
    role: 'ADMIN' | 'USER'
    // Account.sessionVersion when this session was issued; absent in cookies from before it existed.
    sessionVersion?: number
}

// Thrown by the verify callbacks below: its message is safe to show the user.
// Anything else thrown during authenticate() is internal and must not be shown.
export class AuthFormError extends Error {}

const sessionSecret = process.env.SESSION_SECRET

if (!sessionSecret) {
    throw new Error('SESSION_SECRET must be set')
}

const TOO_MANY_ATTEMPTS = 'Too many attempts, please try again in 15 minutes'

// Counts an attempt and throws once this IP has made too many on this email.
// Returns the key so a successful login can clear it.
function checkRateLimit(action: string, request: Request, email: string) {
    const key = `${action}:${clientIp(request)}:${email.trim().toLowerCase()}`
    if (isRateLimited(key)) {
        logger.warn('auth.server.ts', `${action} rate limited: ${key}`)
        throw new AuthFormError(TOO_MANY_ATTEMPTS)
    }
    return key
}

// Compared against when the email is unknown, so that case costs the same bcrypt
// time as a wrong password and the response time doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10)

const loginFormStrategy = new FormStrategy<AuthAccount>(async ({ form, request }) => {
    const email = form.get('email') as string
    const password = form.get('password') as string
    // form.get() is null or a File when a field is missing, despite the casts.
    if (
        typeof email !== 'string' ||
        !email ||
        typeof password !== 'string' ||
        !password
    ) {
        throw new AuthFormError('Incorrect credentials, please try again')
    }
    const rateLimitKey = checkRateLimit('login', request, email)

    const account = await db.account.findUnique({
        where: { email: email },
        omit: { password: false },
    })
    const passwordsMatch = await bcryptjs.compare(
        password,
        account?.password ?? DUMMY_HASH
    )
    // One message for unknown email and wrong password: don't reveal which accounts exist.
    if (!account || !passwordsMatch) {
        throw new AuthFormError('Incorrect credentials, please try again')
    }
    // Only failed logins count towards the limit.
    clearRateLimit(rateLimitKey)
    return {
        id: account.id,
        uuid: account.uuid,
        email: account.email,
        role: account.role,
        sessionVersion: account.sessionVersion,
    } as AuthAccount
})

const signUpFormStrategy = new FormStrategy<AuthAccount>(async ({ form, request }) => {
    const email = form.get('email') as string
    const password = form.get('password') as string
    // form.get() is null or a File when a field is missing, despite the casts.
    if (typeof email !== 'string' || !email) {
        throw new AuthFormError('Not a valid email, try a different one')
    }
    if (typeof password !== 'string') {
        throw new AuthFormError('Password must be 8 characters in length')
    }
    checkRateLimit('signup', request, email)

    const existingAccount = await db.account.findUnique({
        where: { email: email },
        select: { id: true, email: true, uuid: true, role: true },
    })

    if (existingAccount) {
        throw new AuthFormError('Account with that email already exists, login instead?')
    }

    const isEmail = parseEmail(email)
    if (isEmail.isErr) {
        throw new AuthFormError('Not a valid email, try a different one')
    }

    if (password.length <= 7) {
        throw new AuthFormError('Password must be 8 characters in length')
    }

    const salt = bcrypt.genSaltSync(10)
    const passwordHash = bcrypt.hashSync(password, salt)
    const account = await db.account.create({
        data: { email, password: passwordHash },
    })

    return {
        id: account.id,
        uuid: account.uuid,
        email: account.email,
        role: account.role,
        sessionVersion: account.sessionVersion,
    } as AuthAccount
})

// remix-auth v5: strategies are passed to the constructor. The Authenticator
// does not touch the session; the caller commits it after authenticate().
const authenticator = new Authenticator({
    strategies: { login: loginFormStrategy, signup: signUpFormStrategy },
})

export { authenticator }

// Helpers that replace the v3 isAuthenticated patterns. Kept here so the v4
// "manage session yourself" idiom lives in one place rather than every loader.

const SESSION_USER_KEY = 'user'

export async function getCurrentAccount(
    request: Request
): Promise<AuthAccount | null> {
    const session = await sessionStorage.getSession(
        request.headers.get('cookie')
    )
    const user = session.get(SESSION_USER_KEY) as AuthAccount | undefined
    if (!user) return null
    // The cookie lasts 30 days, so check it against the account on every request:
    // a password change (sessionVersion bump), a role change or a deleted account
    // takes effect at once.
    const current = await db.account.findUnique({
        where: { id: user.id },
        select: { role: true, sessionVersion: true },
    })
    if (!current || current.sessionVersion !== (user.sessionVersion ?? 0)) {
        return null
    }
    return { ...user, role: current.role as AuthAccount['role'] }
}

export async function requireAuth(request: Request): Promise<AuthAccount> {
    const account = await getCurrentAccount(request)
    if (!account) throw redirect('/auth/login')
    return account
}

// Like requireAuth, but also 403s unless the account is ADMIN. getCurrentAccount
// reads the role from the DB, so a demoted admin's 30-day session cookie stops working.
export async function requireAdmin(request: Request): Promise<AuthAccount> {
    const account = await requireAuth(request)
    if (account.role !== 'ADMIN') {
        logger.warn('auth.server.ts', `non-admin account ${account.id} denied`)
        throw new Response('Forbidden', { status: 403 })
    }
    return account
}

// Sets the user in the session and returns the Set-Cookie header value.
// Callers throw a Response that includes this header to commit the login.
export async function commitUserSession(
    request: Request,
    account: AuthAccount
): Promise<string> {
    const session = await sessionStorage.getSession(
        request.headers.get('cookie')
    )
    session.set(SESSION_USER_KEY, account)
    return await sessionStorage.commitSession(session)
}

// Destroys the session and returns the Set-Cookie header value clearing it.
export async function destroyUserSession(request: Request): Promise<string> {
    const session = await sessionStorage.getSession(
        request.headers.get('cookie')
    )
    return await sessionStorage.destroySession(session)
}
