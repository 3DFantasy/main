import { redirect } from 'react-router'
import { destroyUserSession } from '~/utils/auth/auth.server'

import type { Route } from './+types/auth.logout'

export const meta: Route.MetaFunction = () => {
    return [
        { title: '3DF - Logout' },
        {
            name: '3DF/auth/logout',
            content: 'Logout route for 3DFantasy application',
        },
    ]
}

// Logout is POST-only. A GET must not sign anyone out: a link, an <img> on
// another site or a link prefetch would otherwise do it without the user asking.
export async function loader() {
    return redirect('/')
}

export async function action({ request }: Route.ActionArgs) {
    return redirect('/auth/login', {
        headers: { 'Set-Cookie': await destroyUserSession(request) },
    })
}

export default function Logout() {}
