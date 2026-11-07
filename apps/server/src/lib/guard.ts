/**
 * In-transaction assertion for D1 batches. D1 batches are atomic, but a conditional INSERT or
 * UPDATE that matches no rows does NOT abort them, which makes "check, then write" sequences
 * raceable (API review H1). `assert` inserts NULL into a NOT NULL column when `condition` is
 * false, which raises a constraint error and rolls back the WHOLE batch.
 *
 * `condition` is an SQL boolean expression; bind its parameters via `params` (?1, ?2, …).
 */
export function assert(db: D1Database, condition: string, ...params: unknown[]): D1PreparedStatement {
  return db.prepare(`INSERT INTO guard (x) SELECT NULL WHERE NOT (${condition})`).bind(...params);
}
