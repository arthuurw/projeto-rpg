/** The page where whoever stopped playing says why, without going into the world. */
import './style.css';
import { fetchMe, showLogin } from './entry.ts';
import { FeedbackForm, forgetDraft, hasDraft } from './feedback-form.ts';
import { pickLanguage, translator } from './i18n.ts';

const language = pickLanguage(navigator.language);
const text = translator(language);
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

document.documentElement.lang = language;
element('page-title').textContent = text('feedback.title');
element('to-game').textContent = text('feedback.to_game');

const form = element<HTMLFormElement>('feedback-form');
const links = element('page-links');
const logout = element<HTMLButtonElement>('page-logout');
logout.textContent = text('logout');
logout.addEventListener('click', async () => {
  if (hasDraft() && !confirm(text('feedback.discard'))) return;
  logout.disabled = true;
  await fetch('/auth/logout', { method: 'POST' }).catch(() => null);
  forgetDraft();
  location.assign('/opiniao');
});

const feedback = new FeedbackForm({
  form,
  text,
  sendLabel: 'feedback.send',
  onSent() {
    form.hidden = true;
    element('page-text').textContent = text('feedback.thanks');
  },
  onSignedOut: askToLogIn,
});

function askToLogIn(): void {
  form.hidden = true;
  links.hidden = true;
  element('page-text').textContent = text(hasDraft() ? 'feedback.log_in_again' : 'feedback.log_in');
  fetchMe().then(
    (me) => {
      if ('providers' in me) showLogin(me.providers, text, '/opiniao');
      else location.reload();
    },
    () => {
      element('entry-error').textContent = text('status.unreachable');
    },
  );
}

form.hidden = false;
links.hidden = false;
void feedback.load();
