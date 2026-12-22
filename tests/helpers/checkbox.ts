import { expect, type Page } from '@playwright/test'

// HeroUI draws the box, tick and focus ring only inside Checkbox.Control; without it
// checked and unchecked team rows look the same and keyboard focus is invisible.
export async function expectTeamCheckboxesShowState(page: Page) {
    const rows = page.locator('[data-slot="checkbox"]')
    await expect(rows).toHaveCount(9)
    const row = rows.first()
    const control = row.locator('[data-slot="checkbox-control"]')
    await expect(control).toBeVisible()
    await expect(row.locator('[data-slot="checkbox-indicator"]')).toBeVisible()

    // The accent fill is the control's ::before; the focus ring is its box-shadow.
    const fill = () => control.evaluate((el) => getComputedStyle(el, '::before').opacity)
    const ring = () => control.evaluate((el) => getComputedStyle(el).boxShadow)
    const box = row.getByRole('checkbox')
    const wasChecked = await box.isChecked()
    await expect.poll(fill).toBe(wasChecked ? '1' : '0')
    const ringBefore = await ring()

    await box.focus()
    await page.keyboard.press('Space')
    await expect(box).toBeChecked({ checked: !wasChecked })
    if (wasChecked) await expect(row).not.toHaveAttribute('data-selected')
    else await expect(row).toHaveAttribute('data-selected', 'true')
    await expect.poll(fill).toBe(wasChecked ? '0' : '1')
    await expect.poll(ring).not.toBe(ringBefore)
}
