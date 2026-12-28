import { createTestDatabase } from './test-database.ts';

/**
 * Opens and drops a database before any test. A server that has just been installed, as in CI, takes seconds to
 * make the first one, and whichever test came first paid for it out of its own deadline.
 */
export default async function setup(): Promise<void> {
  try {
    await (await createTestDatabase()).drop();
  } catch {
    // Without a database the tests that need one say so themselves, and the others do not care.
  }
}
