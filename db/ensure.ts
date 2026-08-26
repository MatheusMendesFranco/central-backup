/**
 * Production schema changes are owned exclusively by the checked-in Drizzle
 * migrations. Sites applies them before the Worker is published.
 */
const ready = Promise.resolve();

export function ensureSchema() {
  return ready;
}
