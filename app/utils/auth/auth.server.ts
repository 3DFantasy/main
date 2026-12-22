import { default as bcrypt, default as bcryptjs } from 'bcryptjs'
import { redirect } from 'react-router'
import { Authenticator } from 'remix-auth'
import { FormStrategy } from 'remix-auth-form'

import { db } from '~/lib/db.server'
import { sessionStorage } from '~/utils/auth/sessionStorage.server'
import { logger } from '~/utils/logger'
import { parseEmail } from '../parse'

export type AuthAccount = {
    id: number
    uuid: string
    email: string
    role: 'ADMIN' | 'USER'
}

// Thrown by the verify callbacks below: its message is safe to show the user.
// Anything else thrown during authenticate() is internal and must not be shown.
export class AuthFormError extends Error {}

const sessionSecret = process.env.SESSION_SECRET

if (!sessionSecret) {
    throw new Error('SESSION_SECRET must be set')
}

// remix-auth v4: Authenticator no longer takes sessionStorage; the caller manages
// the session/cookie write after a successful authenticate() call.
const authenticator = new Authenticator<AuthAccount>()

const loginFormStrategy = new FormStrategy(async ({ form }) => {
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

    const account = await db.account.findUnique({
        where: { email: email },
        omit: { password: false },
    })
    if (!account) {
        // credentials not found
        throw new AuthFormError('Incorrect credentials, please try again')
    }

    const passwordsMatch = await bcryptjs.compare(
        password,
        account.password as string
    )
    if (!passwordsMatch) {
        throw new AuthFormError('Incorrect credentials, please try again')
    }
    return {
        id: account.id,
        uuid: account.uuid,
        email: account.email,
        role: account.role,
    } as AuthAccount
})

authenticator.use(loginFormStrategy, 'login')

const signUpFormStrategy = new FormStrategy(async ({ form }) => {
    const email = form.get('email') as string
    const password = form.get('password') as string
    // form.get() is null or a File when a field is missing, despite the casts.
    if (typeof email !== 'string' || !email) {
        throw new AuthFormError('Not a valid email, try a different one')
    }
    if (typeof password !== 'string') {
        throw new AuthFormError('Password must be 8 characters in length')
    }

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

    if (!account) {
        throw new AuthFormError('Something went wrong creating account')
    }

    return {
        id: account.id,
        uuid: account.uuid,
        email: account.email,
        role: account.role,
    } as AuthAccount
})

authenticator.use(signUpFormStrategy, 'signup')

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
    return (session.get(SESSION_USER_KEY) as AuthAccount | undefined) ?? null
}

export async function requireAuth(request: Request): Promise<AuthAccount> {
    const account = await getCurrentAccount(request)
    if (!account) throw redirect('/auth/login')
    return account
}

// Like requireAuth, but also 403s unless the account is ADMIN. The role is
// re-read from the DB so a demoted admin's 30-day session cookie stops working.
export async function requireAdmin(request: Request): Promise<AuthAccount> {
    const account = await requireAuth(request)
    const current = await db.account.findUnique({
        where: { id: account.id },
        select: { role: true },
    })
    if (current?.role !== 'ADMIN') {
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
