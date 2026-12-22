import { redirect } from 'react-router'
import {
    AuthFormError,
    authenticator,
    commitUserSession,
} from '~/utils/auth/auth.server'
import { logger } from '~/utils/logger'

export type ActionData = {
    message?: string
    code?: number
}

export const authSignupAction = async (request: Request) => {
    const url = new URL(request.url)
    const nextUrl = url.searchParams.get('nextUrl')

    let account
    try {
        account = await authenticator.authenticate('signup', request)
    } catch (exception) {
        if (exception instanceof Response) throw exception
        if (exception instanceof AuthFormError) {
            return { message: exception.message, code: 402 }
        }
        // Prisma/form-parsing errors carry paths and source lines: log, don't show.
        logger.error(
            'actions/auth.signup.server.ts',
            exception instanceof Error
                ? (exception.stack ?? exception.message)
                : String(exception)
        )
        return { message: 'Something went wrong, please try again', code: 500 }
    }

    const cookie = await commitUserSession(request, account)
    throw redirect(`/home${nextUrl ? `?nextUrl=${nextUrl}` : ''}`, {
        headers: { 'Set-Cookie': cookie },
    })
}
