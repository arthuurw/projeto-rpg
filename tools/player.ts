/** Logs in through the real routes, as a browser would, keeping the cookies of each side. */
export interface Account {
  /** `Cookie` header for the game server. */
  cookie: string;
}

const pair = (response: Response, name: string) =>
  response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${name}=`))
    ?.split(';', 1)[0] ?? '';

export async function logIn(url: string, user?: string, provider = 'github'): Promise<Account> {
  const manual = { redirect: 'manual' } as const;
  const start = await fetch(`${url}/auth/${provider}`, manual);
  const state = pair(start, 'oauth_state');
  const authorize = await fetch(start.headers.get('location') ?? '', {
    ...manual,
    headers: user ? { cookie: `fake_user=${user}` } : {},
  });
  const callback = await fetch(authorize.headers.get('location') ?? '', {
    ...manual,
    headers: { cookie: state },
  });
  const cookie = pair(callback, 'session');
  if (!cookie) throw new Error(`login failed: ${callback.status} ${callback.headers.get('location')}`);
  return { cookie };
}

export async function createCharacter(
  url: string,
  { cookie }: Account,
  name: string,
  appearance?: unknown,
): Promise<Response> {
  return fetch(`${url}/characters`, {
    method: 'POST',
    headers: { cookie, origin: url, 'content-type': 'application/json' },
    body: JSON.stringify({ name, appearance }),
  });
}
