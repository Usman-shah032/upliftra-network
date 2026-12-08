import { customType, pgSchema } from 'drizzle-orm/pg-core'
import { DATABASE_SCHEMA } from '../constants.js'

/**
 * The single `pgSchema('upliftra')` declaration shared by every table module.
 * It lives apart from `index.ts` so that table modules can import it without
 * creating an import cycle through the barrel.
 */
export const upliftra = pgSchema(DATABASE_SCHEMA)

/**
 * `bytea` is not a built-in drizzle-orm 0.45 column type; this custom type
 * renders the PostgreSQL type name exactly and passes Buffers through
 * node-postgres unchanged.
 */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea'
  },
})
