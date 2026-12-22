import { expectTeamCheckboxesShowState } from '../helpers/checkbox'
import { getTestDb } from '../helpers/db'
import { createTestDepthChart } from '../helpers/factories'
import { expect, test } from '../helpers/fixtures'

test.describe('unsubscribe', () => {
    test('redirects to /home when the account param is not a valid uuid', async ({
        page,
        seedDb: _seedDb,
    }) => {
        // The loader rejects non-UUID account params, returns a message+code,
        // and the component navigates to /home in response.
        await page.goto('/unsubscribe/not-a-uuid/team1')
        await expect(page).toHaveURL(/\/home|\/auth\/login/)
    })

    test('an email link (/unsubscribe/<account uuid>/<chart uuid>) unsubscribes without logging in', async ({
        page,
        seedDb,
    }) => {
        const db = getTestDb()
        const account = await db.account.findUniqueOrThrow({
            where: { email: seedDb.email },
        })
        const chart = await createTestDepthChart({ teamId: 1 })

        await page.goto(`/unsubscribe/${account.uuid}/${chart.uuid}`)
        await page.getByRole('button', { name: 'Unsubscribe', exact: true }).click()

        await expect
            .poll(async () => {
                const row = await db.account.findUniqueOrThrow({
                    where: { id: account.id },
                })
                return [1, 2, 3, 4, 5, 6, 7, 8, 9].every(
                    (i) => row[`team${i}Notification` as keyof typeof row] === false
                )
            })
            .toBe(true)
    })

    test('team checkboxes show a tick and a focus ring, and Space toggles them', async ({
        page,
        seedDb,
    }) => {
        const account = await getTestDb().account.findUniqueOrThrow({
            where: { email: seedDb.email },
        })
        const chart = await createTestDepthChart({ teamId: 1 })

        await page.goto(`/unsubscribe/${account.uuid}/${chart.uuid}`)
        await expectTeamCheckboxesShowState(page)
    })
})
