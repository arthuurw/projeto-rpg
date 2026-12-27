import { z } from 'zod';

// Zod compiles validators with `new Function` when it can; the page's security policy forbids that, and
// even probing for it is reported in the console. Whoever uses it has to come through here, because the
// probe happens as soon as the first schema is made.
z.config({ jitless: true });

export { z };
