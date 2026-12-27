import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core'
export const accounts = sqliteTable('accounts', {
  id: text().primaryKey(),
  email: text().unique(),
  password: text(),
  profile: text().notNull(),
  cart: text().notNull().default('[]'),
  rev: integer().notNull().default(0),
  ticket: text(),
  expires: integer(),
  phase: integer().notNull().default(0),
  share: text().unique(),
  share_until: integer(),
  dialog: text().notNull().default('{}'),
  turn: integer().notNull().default(0),
})
export const sessions = sqliteTable('sessions', {
  digest: text().primaryKey(),
  uid: text()
    .notNull()
    .references(() => accounts.id),
  expires: integer().notNull(),
})
export const orders = sqliteTable(
  'orders',
  {
    id: text().primaryKey(),
    uid: text()
      .notNull()
      .references(() => accounts.id),
    created: integer().notNull(),
    snapshot: text().notNull(),
    cancelled: integer().notNull().default(0),
  },
  (t) => [index('by_user_time').on(t.uid, t.created)],
)
