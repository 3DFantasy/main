import { redirect } from 'react-router'
import { requireAdmin } from '~/utils/auth/auth.server'
import { getTeamTitles } from '~/utils/index.server'

import type { TeamTitleObj } from '~/utils/getTeamTitles.server'

export type LoaderData = {
    teamTitles: TeamTitleObj[]
}

export const adminLoader = async (request: Request) => {
    try {
        await requireAdmin(request)
    } catch (e) {
        // Non-admins go home rather than to a 403 page.
        if (e instanceof Response && e.status === 403) throw redirect('/home')
        throw e
    }

    const teamTitles = getTeamTitles()

    return {
        teamTitles,
    }
}
