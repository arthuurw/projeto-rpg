import type { TextKey } from './i18n.ts';

type Providers = Array<'discord' | 'github'>;

/** What `/me` says about whoever opened the page. */
export type Me = { providers: Providers } | { character: { name: string } | null };

export async function fetchMe(): Promise<Me> {
  const response = await fetch('/me');
  if (response.status !== 200 && response.status !== 401) throw new Error(`/me answered ${response.status}`);
  return (await response.json()) as Me;
}

function element<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

/** Offers the ways to log in, and says what went wrong with the last try. */
export function showLogin(providers: Providers, text: (key: TextKey) => string, from: string): void {
  const reason = new URLSearchParams(location.search).get('login');
  if (reason === 'failed' || reason === 'denied' || reason === 'closed') {
    element('entry-error').textContent = text(`login.${reason}`);
  } else if (providers.length === 0) element('entry-error').textContent = text('login.none');
  element('login').hidden = false;
  element('one-account').textContent = text('login.one_account');
  element('providers').replaceChildren(
    ...providers.map((provider) => {
      const link = document.createElement('a');
      link.href = `/auth/${provider}?from=${encodeURIComponent(from)}`;
      link.textContent = text(`login.${provider}`);
      return link;
    }),
  );
}

/**
 * Takes the person through login and character creation; resolves once there is a character to play.
 * A login leaves the page, so then it never resolves.
 */
export async function enterGame(text: (key: TextKey) => string): Promise<void> {
  const me = await fetchMe();
  if ('character' in me && me.character) return;
  const entry = element('entry');
  const error = element('entry-error');
  entry.hidden = false;

  if ('providers' in me) {
    showLogin(me.providers, text, '/');
    return new Promise(() => {});
  }

  const form = element<HTMLFormElement>('create');
  const input = element<HTMLInputElement>('name');
  const submit = element<HTMLButtonElement>('create-submit');
  form.hidden = false;
  // Whoever came in through the wrong service has to be able to go back.
  element('logout').hidden = false;
  (form.querySelector('label') as HTMLLabelElement).textContent = text('create.label');
  element('name-hint').textContent = text('create.hint');
  submit.textContent = text('create.submit');
  input.focus();

  await new Promise<void>((resolve) => {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      submit.disabled = true;
      error.textContent = '';
      const response = await fetch('/characters', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: input.value }),
      }).catch(() => null);
      const body = (await response?.json().catch(() => null)) as { error?: string } | null;
      submit.disabled = false;
      if (response?.status === 201 || body?.error === 'has_character') return resolve();
      if (response?.status === 401) return location.reload();
      const reason = body?.error;
      error.textContent = text(
        reason === 'invalid_name' || reason === 'name_taken' ? `create.${reason}` : 'create.failed',
      );
    });
  });
  entry.hidden = true;
}
