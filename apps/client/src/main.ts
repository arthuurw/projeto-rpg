import './style.css';
import { monsters, type Tile, worldMap } from '@rpg/content';
import type { ReportReason } from '@rpg/protocol';
import { monsterLevel } from '@rpg/rules';
import { Chat } from './chat.ts';
import { type ConnectionStatus, connect, type Socket } from './connection.ts';
import { enterGame, fetchMe } from './entry.ts';
import { declineOffer, FeedbackForm, forgetDraft, hasDraft, shouldOffer } from './feedback-form.ts';
import { contentText, pickLanguage, translator } from './i18n.ts';
import { markFor } from './journal.ts';
import { createMinimap } from './minimap.ts';
import { createNames } from './names.ts';
import { Orders } from './orders.ts';
import { createToast, Panels } from './panels.ts';
import { randomUuid } from './random-uuid.ts';
import { Stage } from './render/stage.ts';
import { explain } from './skills-panel.ts';
import { SoundControl } from './sound/control.ts';
import { TradeWindow } from './trade-window.ts';
import { WorldState } from './world-state.ts';

const language = pickLanguage(navigator.language);
const text = translator(language);
const debugging = new URLSearchParams(location.search).has('debug');

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`missing #${id}`);
  return found as T;
}

/** Rewriting the same text would make screen readers announce it again. */
function setText(target: HTMLElement, value: string): void {
  if (target.textContent !== value) target.textContent = value;
}

const canvas = element<HTMLCanvasElement>('world');
const minimap = element<HTMLCanvasElement>('minimap');
const reload = element<HTMLButtonElement>('reload');

document.documentElement.lang = language;
canvas.ariaLabel = text('world');
minimap.ariaLabel = text('minimap');
element('tick-label').textContent = text('tick');
element('hint').textContent = text('hint.walk');
reload.textContent = text('reload');
reload.addEventListener('click', () => location.reload());
const logout = element<HTMLButtonElement>('logout');
logout.textContent = text('logout');
const LOGOUT_TIMEOUT_MS = 5000;
/** Aborted when the person leaves the world. */
const leaving = new AbortController();
logout.addEventListener('click', async () => {
  // Out of the world first: whoever is answering questions is not looking after their character.
  leaving.abort();
  document.body.classList.add('left');
  showStatus('leaving');
  // Something written and not sent is never thrown away without asking.
  if ((await shouldOffer()) || hasDraft()) openFeedback();
  else await logOut();
});

async function logOut(): Promise<void> {
  const signal = AbortSignal.timeout(LOGOUT_TIMEOUT_MS);
  await fetch('/auth/logout', { method: 'POST', signal }).catch(() => null);
  forgetDraft();
  // Reloading without having logged out would only show the world again.
  location.assign('/');
}

const dialog = element<HTMLDialogElement>('feedback');
const closeFeedback = element<HTMLButtonElement>('feedback-close');
const opinion = element<HTMLButtonElement>('opinion');
opinion.textContent = text('feedback.give');
opinion.addEventListener('click', openFeedback);
closeFeedback.addEventListener('click', dismissFeedback);
// It would go back to the button, where Enter opens it again instead of talking.
dialog.addEventListener('close', () => opinion.blur());
dialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  dismissFeedback();
});
// The keys that turn the camera, talk and close windows have nothing to do with what is written here.
dialog.addEventListener('keydown', (event) => event.stopPropagation());

/** Over the world, which goes on, or in its place for whoever is leaving. */
function openFeedback(): void {
  const isLeaving = leaving.signal.aborted;
  const form = document.createElement('form');
  form.className = 'feedback';
  element('feedback-form').replaceChildren(form);
  element('feedback-title').textContent = text(isLeaving ? 'feedback.before_leaving' : 'feedback.title');
  closeFeedback.textContent = text(isLeaving ? 'feedback.not_now' : 'feedback.close');
  closeFeedback.disabled = false;
  const feedback = new FeedbackForm({
    form,
    text,
    sendLabel: isLeaving ? 'feedback.send_and_leave' : 'feedback.send',
    onSent() {
      if (isLeaving) return void logOut();
      element('feedback-title').textContent = text('feedback.thanks');
      form.remove();
    },
    // That page says so, and has what was written waiting for whoever logs in again.
    onSignedOut: () => location.assign('/opiniao'),
  });
  if (!dialog.open) dialog.showModal();
  void feedback.load();
}

async function dismissFeedback(): Promise<void> {
  if (!leaving.signal.aborted) return dialog.close();
  closeFeedback.disabled = true;
  await declineOffer();
  await logOut();
}

/** There is no going on from these in this page. */
const OVER = ['outdated', 'taken', 'signed_out', 'banned', 'closed'];

function showStatus(
  status: ConnectionStatus | 'loading' | 'failed' | 'unreachable' | 'leaving',
  until?: number | null,
): void {
  const online = status === 'online';
  const label = [text(`status.${status}`), ...(until === undefined ? [] : [when(until)])].join(' ');
  setText(element('status'), online ? label : '');
  element('tick-row').hidden = !online;
  element('connection').hidden = !online;
  element('notice').hidden = online;
  setText(element('notice-text'), online ? '' : label);
  reload.hidden = ![...OVER, 'failed', 'unreachable'].includes(status);
}

/** End of a sanction, in words. */
function when(until: number | null): string {
  if (until === null) return text('until.never');
  const date = new Date(until).toLocaleString(language, { dateStyle: 'short', timeStyle: 'short' });
  return `${text('until')} ${date}.`;
}

function start(stage: Stage, state: WorldState, sound: SoundControl): Orders {
  const url = new URL('/ws', location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const toast = createToast(element('toast'));
  const inLanguage = (key: string) => contentText(language, key);
  const orders = new Orders((intent) => send(intent));
  const send = connect({
    open: () => new WebSocket(url) as Socket,
    leaving: leaving.signal,
    tab: randomUuid(),
    onStatus(status, until) {
      showStatus(status, until);
      if (OVER.includes(status)) sound.stop();
      // A refused connection does not say why; an ended login shows up here.
      if (status === 'offline') {
        fetchMe().then(
          (me) => {
            if (!('character' in me)) location.reload();
          },
          () => {},
        );
      }
    },
    onMessage(message) {
      state.apply(message);
      orders.hear(message);
      if (message.type === 'rejected') {
        const why = explain(message.reason, orders.about(message.seq), state, text, inLanguage);
        toast(message.until === undefined ? why : `${why} ${when(message.until)}`);
      }
    },
  });
  stage.onPick = (pick) => {
    if (pick.kind === 'tile') orders.go({ action: 'walk', target: pick.tile });
    else if (pick.kind === 'item') orders.go({ action: 'pick_up', target: pick.id });
    else if (pick.kind === 'monster') orders.go({ action: 'attack', target: pick.id });
    else if (pick.kind === 'grave') orders.go({ action: 'open_grave', target: pick.id });
    else if (pick.kind === 'node') orders.go({ action: 'gather', target: pick.id });
    else orders.go({ action: 'use', target: pick.id });
  };
  const report = (target: string, reason: ReportReason) => send({ type: 'report', target, reason });
  const panels = new Panels({ state, orders, text, contentText: inLanguage, toast, report });
  const tradeWindow = new TradeWindow({ state, orders, text, contentText: inLanguage, toast });
  const openPerson: Stage['onPerson'] = (person, at) => panels.openPersonMenu(person, at);
  const chat = new Chat({
    state,
    text,
    say: (said) => send({ type: 'say', text: said }),
    onPerson: openPerson,
  });
  stage.onPerson = openPerson;
  const labels = {
    item: (id: string) => inLanguage(`item.${id}`),
    station: (id: string) => inLanguage(`station.${id}`),
    resource: (id: string) => inLanguage(`resource.${id}`),
    monster: (kind: string) => {
      const level = monsters[kind] ? monsterLevel(monsters[kind]) : 0;
      return `${inLanguage(`monster.${kind}`)} (${text('level')} ${level})`;
    },
    grave: text('grave'),
    mark: (station: string) => markFor(station, state),
    miss: text('miss'),
  };

  const drawMinimap = createMinimap(minimap, worldMap);
  const drawNames = createNames(element('names'));
  leaving.signal.addEventListener('abort', () => stage.stop());
  const refresh = () => {
    if (leaving.signal.aborted) return;
    const { self } = state;
    if (self) {
      setText(element('region'), contentText(language, `region.${worldMap.regionAt(self.x, self.y).id}`));
      setText(element('tick'), String(state.tick));
      drawMinimap(state);
    }
    showMaintenance(state);
    showFirstStep(state);
    panels.refresh();
    tradeWindow.refresh();
    chat.refresh();
    drawNames(stage.labels(labels));
    sound.refresh();
    if (debugging) showDebug(stage, state, sound);
    requestAnimationFrame(refresh);
  };
  refresh();
  return orders;
}

/** Where someone who has done nothing yet was when they arrived; the first step puts the hint away. */
let arrived: Tile | null = null;
let knowsHow = false;

function showFirstStep({ self, quests, skills }: WorldState): void {
  if (self && !arrived) arrived = { x: self.x, y: self.y };
  const hasPlayed = quests.length > 0 || Object.values(skills).some((xp) => xp > 0);
  knowsHow ||=
    hasPlayed || (self !== undefined && arrived !== null && (self.x !== arrived.x || self.y !== arrived.y));
  element('hint').hidden = knowsHow || !self;
}

function showMaintenance({ maintenanceAt }: WorldState): void {
  const notice = element('maintenance');
  notice.hidden = maintenanceAt === null;
  if (maintenanceAt === null) return;
  const seconds = Math.max(0, Math.ceil((maintenanceAt - performance.now()) / 1000));
  const left = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  setText(notice, `${text('maintenance')} ${left}`);
}

function showDebug({ info }: Stage, { self, entities }: WorldState, sound: SoundControl): void {
  element('debug').hidden = false;
  setText(
    element('debug'),
    [
      `fps ${info.fps.toFixed(0)}`,
      `calls ${info.calls}`,
      `triangles ${info.triangles}`,
      `entities ${entities.size}`,
      `sounds ${sound.info.playing}`,
      `tile ${self?.x},${self?.y}`,
    ].join('\n'),
  );
}

function showWorld(visible: boolean): void {
  for (const id of ['world', 'surroundings', 'connection', 'logout', 'opinion', 'names', 'chat'])
    element(id).hidden = !visible;
}

async function play(): Promise<void> {
  showWorld(true);
  showStatus('loading');
  const state = new WorldState();
  const stage = await Stage.load(canvas, worldMap, state);
  // Only then the server is called: it does not wait long for a page that opens a connection and says nothing.
  await stage.drawn();
  if (leaving.signal.aborted) return stage.stop();
  const sound = new SoundControl(state, () => stage.yaw, text, leaving.signal);
  const orders = start(stage, state, sound);
  // Lets the browser tests click on a tile, cross the map and look at what the page knows.
  if (debugging) {
    const { ground, effects } = stage;
    Object.assign(window, {
      rpg: {
        state,
        orders,
        ground,
        effects,
        sound: sound.info,
        people: () => stage.people,
        screenOf: (tile: Tile) => stage.screenOf(tile),
      },
    });
  }
}

showWorld(false);
enterGame(text, (key) => contentText(language, key)).then(
  () =>
    play().catch((error: unknown) => {
      console.error(error);
      showStatus('failed');
    }),
  (error: unknown) => {
    console.error(error);
    showStatus('unreachable');
  },
);
