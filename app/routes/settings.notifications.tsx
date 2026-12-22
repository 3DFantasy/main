import {
    Button,
    ButtonGroup,
    Checkbox,
    CheckboxGroup,
    toast,
} from '@heroui/react'
import { useFetcher, useLoaderData, useNavigation, useOutletContext } from 'react-router'
import { useEffect, useState } from 'react'
import { settingsNotificationLoader } from '~/loader/settings.notification.server'

import type { Route } from './+types/settings.notifications'
import type { ActionData } from '~/actions/unsubscribe.server'
import type { LoaderData } from '~/loader/settings.notification.server'
import type { SettingsContext } from '~/routes/settings'

export const meta: Route.MetaFunction = () => {
    return [
        { title: '3DF - Notification Settings' },
        {
            name: '3DF',
            content: 'Modify your 3DF notification application settings',
        },
    ]
}

export async function loader({ request }: Route.LoaderArgs) {
    return settingsNotificationLoader(request)
}

export default function SettingsNotifications() {
    const fetcher = useFetcher<ActionData>()
    const navigation = useNavigation()
    const { teamTitles } = useLoaderData<LoaderData>()
    const { account } = useOutletContext<SettingsContext>()
    const [selected, setSelected] = useState<string[]>(() => {
        if (!account) return []
        const initial: string[] = []
        for (let i = 1; i <= 9; i++) {
            const key = `team${i}Notification`
            if (account[key as keyof typeof account] === true) {
                initial.push(`team${i}`)
            }
        }
        return initial
    })

    useEffect(() => {
        if (fetcher.data) {
            if (fetcher.data.message) {
                toast('Error', {
                    description: fetcher.data.message,
                    variant: 'danger',
                })
            }
            if (fetcher.data.account) {
                toast('Updated', {
                    description:
                        'Email notification subscription preferences have been updated',
                    variant: 'success',
                })
            }
        }
    }, [fetcher.data])

    return (
        <div>
            <h1 className="mb-4">Email Depth Chart Notifications</h1>
            <p className="mb-2">
                Select the teams that you would like to continue to receive new
                depth chart email notifications for:
            </p>
            <CheckboxGroup
                defaultValue={[]}
                value={selected}
                onChange={setSelected}
            >
                {teamTitles.map((team) => {
                    return (
                        <Checkbox key={team.value} value={team.value}>
                            <Checkbox.Content>
                                <Checkbox.Control>
                                    <Checkbox.Indicator />
                                </Checkbox.Control>
                                {team.title}
                            </Checkbox.Content>
                        </Checkbox>
                    )
                })}
            </CheckboxGroup>
            <ButtonGroup className="my-4">
                <Button
                    variant="secondary"
                    isDisabled={navigation.state !== 'idle'}
                    onPress={() => {
                        setSelected([])
                    }}
                >
                    Clear
                </Button>
                <Button
                    variant="secondary"
                    isDisabled={navigation.state !== 'idle'}
                    onPress={() => {
                        if (selected.length < teamTitles.length) {
                            setSelected(
                                teamTitles.map((team) => {
                                    return team.value
                                })
                            )
                        }
                    }}
                >
                    Select All
                </Button>
                <Button
                    variant="primary"
                    isDisabled={navigation.state !== 'idle'}
                    onPress={() => {
                        fetcher.submit(
                            selected.reduce(
                                (acc: any, teamValue: string) => {
                                    acc[teamValue] = true
                                    return acc
                                },
                                {}
                            ),
                            {
                                method: 'POST',
                                action: '/api/unsubscribe',
                            }
                        )
                    }}
                >
                    Update
                </Button>
            </ButtonGroup>
        </div>
    )
}
