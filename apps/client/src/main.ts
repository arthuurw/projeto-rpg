import './style.css';
import { type ConnectionState, connect, type Socket } from './connection.ts';
import { pickLanguage, texts } from './i18n.ts';

const language = pickLanguage(navigator.language);
const text = texts[language];

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`missing #${id}`);
  return found as T;
}

const status = element('status');
const tickRow = element('tick-row');
const tick = element('tick');
const reload = element<HTMLButtonElement>('reload');

document.documentElement.lang = language;
element('tick-label').textContent = text.tick;
reload.textContent = text.reload;
reload.addEventListener('click', () => location.reload());

function render(state: ConnectionState): void {
  const label = text[`status.${state.status}`];
  // Rewriting the same text would make screen readers announce it on every tick.
  if (status.textContent !== label) status.textContent = label;
  tickRow.hidden = state.status !== 'online';
  reload.hidden = state.status !== 'outdated';
  if (state.status === 'online') tick.textContent = String(state.tick);
}

const url = new URL('/ws', location.href);
url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
connect({ open: () => new WebSocket(url) as Socket, onState: render });
