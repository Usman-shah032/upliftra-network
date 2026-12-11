/**
 * Fake node-postgres pool for offline tests of the Drizzle store.
 *
 * Drizzle's node-postgres driver only needs `pool.query(config, values)`,
 * `pool.connect()` and, on the connected client, `query` and `release`.
 * This double records every statement (text, values, which client,
 * whether array row mode was requested) and answers from responders the
 * test registers; unmatched statements return no rows. No socket is ever
 * created, so the offline network guard is never even consulted.
 *
 * The class name must contain "Pool": the driver decides whether to
 * `connect()` for a transaction by looking at the constructor name.
 */

export interface RecordedQuery {
  readonly text: string
  readonly values: readonly unknown[]
  /** `pool` for statements outside a transaction, otherwise the client number. */
  readonly client: 'pool' | number
  readonly arrayRows: boolean
}

export interface FakeResult {
  readonly rows?: readonly unknown[]
  readonly rowCount?: number
}

export type FakeResponder = (query: RecordedQuery) => FakeResult | Error | undefined

export interface ClientLifecycle {
  readonly id: number
  released: boolean
  releasedWithError: boolean
}

export class FakePool {
  readonly queries: RecordedQuery[] = []
  readonly responders: FakeResponder[] = []
  readonly clients: ClientLifecycle[] = []

  /** Registers a responder; the first responder returning a value answers the statement. */
  respond(matcher: RegExp | ((query: RecordedQuery) => boolean), result: FakeResult | Error | ((query: RecordedQuery) => FakeResult | Error)): void {
    const matches = typeof matcher === 'function' ? matcher : (query: RecordedQuery) => matcher.test(query.text)
    this.responders.push((query) => (matches(query) ? (typeof result === 'function' ? result(query) : result) : undefined))
  }

  private answer(query: RecordedQuery): Promise<{ rows: unknown[]; rowCount: number }> {
    this.queries.push(query)
    for (const responder of this.responders) {
      const result = responder(query)
      if (result === undefined) continue
      if (result instanceof Error) return Promise.reject(result)
      const rows = [...(result.rows ?? [])]
      return Promise.resolve({ rows, rowCount: result.rowCount ?? rows.length })
    }
    return Promise.resolve({ rows: [], rowCount: 0 })
  }

  query(config: { text: string; rowMode?: string }, values: unknown[] = []): Promise<unknown> {
    return this.answer({ text: config.text, values, client: 'pool', arrayRows: config.rowMode === 'array' })
  }

  connect(): Promise<{ query: FakePool['query']; release: (err?: Error) => void }> {
    const lifecycle: ClientLifecycle = { id: this.clients.length + 1, released: false, releasedWithError: false }
    this.clients.push(lifecycle)
    return Promise.resolve({
      query: (config, values = []) =>
        this.answer({ text: config.text, values, client: lifecycle.id, arrayRows: config.rowMode === 'array' }),
      release: (err?: Error) => {
        lifecycle.released = true
        lifecycle.releasedWithError = err !== undefined
      },
    })
  }

  /** Statement texts in order, lower-cased and whitespace-normalised. */
  texts(): string[] {
    return this.queries.map((query) => query.text.replace(/\s+/g, ' ').trim().toLowerCase())
  }

  /** A PostgreSQL-shaped error with a SQLSTATE and optional constraint name. */
  static pgError(code: string, constraint?: string): Error {
    const error = new Error('fake database error') as Error & { code: string; constraint?: string }
    error.code = code
    if (constraint) error.constraint = constraint
    return error
  }
}
