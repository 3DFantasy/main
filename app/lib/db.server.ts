import { PrismaClient } from '@prisma/client'

// Password hashes never leave the server: every account query omits them unless
// it opts back in with `omit: { password: false }` (login and password change only).
const newClient = () =>
    new PrismaClient({ omit: { account: { password: true } } })
type Db = ReturnType<typeof newClient>

let db: Db
declare global {
    var __db: Db | undefined
}

if (process.env.NODE_ENV === 'production') {
    db = newClient()
    db.$connect()
} else if (process.env.NODE_ENV === 'test') {
    // Test runs against a real Postgres test DB; DATABASE_URL is set via .env.test.
    db = newClient()
} else {
    if (!global.__db) {
        global.__db = newClient()
        global.__db.$connect()
    }
    db = global.__db
}

export * from '@prisma/client'
export { db }
