import type { TextKey } from './i18n.ts';

export const MAX_ANSWER_LENGTH = 1000;
const DRAFT = 'feedback-draft:';
const GRADES = ['1', '2', '3', '4', '5'];
const RETURNS = ['yes', 'maybe', 'no'] as const;
/** On the way out nobody waits longer than this to know whether there is something to ask. */
const OFFER_TIMEOUT_MS = 2000;

export interface Answers {
  fun: number | null;
  willReturn: string | null;
  liked: string | null;
  disliked: string | null;
}

/** What `/feedback` says to whoever is logged in. */
interface Mine {
  account: string;
  today: (Answers & { revision: string }) | null;
  offer: boolean;
}

/** Kept in the tab until it is sent, with whose it is and which answer it was going to replace. */
export interface Draft {
  account: string;
  basedOn: string | null;
  answers: Answers;
}

const NOTHING: Answers = { fun: null, willReturn: null, liked: null, disliked: null };

/** What the form starts with: nothing written, here or elsewhere, is left out. */
export function startingAnswers(
  { account, today }: Pick<Mine, 'account' | 'today'>,
  draft: Draft | null,
): Answers {
  if (draft?.account !== account) return today ?? NOTHING;
  if (!today || draft.basedOn === today.revision) return draft.answers;
  return {
    fun: draft.answers.fun ?? today.fun,
    willReturn: draft.answers.willReturn ?? today.willReturn,
    liked: both(today.liked, draft.answers.liked),
    disliked: both(today.disliked, draft.answers.disliked),
  };
}

const isSame = (one: Answers, other: Answers) =>
  (['fun', 'willReturn', 'liked', 'disliked'] as const).every(
    (question) => one[question] === other[question],
  );

function both(sent: string | null, written: string | null): string | null {
  if (!sent || !written) return sent ?? written;
  if (written.includes(sent)) return written;
  return sent.includes(written) ? sent : `${sent}\n\n${written}`;
}

function readDraft(account: string): Draft | null {
  try {
    return JSON.parse(sessionStorage.getItem(DRAFT + account) ?? 'null') as Draft | null;
  } catch {
    return null;
  }
}

const draftKeys = () => Object.keys(sessionStorage).filter((key) => key.startsWith(DRAFT));

/** Whether somebody wrote something here that was not sent. */
export function hasDraft(): boolean {
  return draftKeys().some((key) => {
    const { answers } = readDraft(key.slice(DRAFT.length)) ?? {};
    return answers !== undefined && Object.values(answers).some((answer) => answer !== null);
  });
}

/** To be called when somebody leaves on purpose: the next one here may be someone else. */
export function forgetDraft(): void {
  for (const key of draftKeys()) sessionStorage.removeItem(key);
}

/** Whether to ask before leaving. Not knowing in time is a no. */
export async function shouldOffer(): Promise<boolean> {
  try {
    const response = await fetch('/feedback', { signal: AbortSignal.timeout(OFFER_TIMEOUT_MS) });
    return response.status === 200 && ((await response.json()) as Mine).offer;
  } catch {
    return false;
  }
}

export async function declineOffer(): Promise<void> {
  await fetch('/feedback/decline', { method: 'POST', signal: AbortSignal.timeout(OFFER_TIMEOUT_MS) }).catch(
    () => null,
  );
}

interface FeedbackFormOptions {
  form: HTMLFormElement;
  text: (key: TextKey) => string;
  sendLabel: TextKey;
  onSent: () => void;
  /** The login is over; what was written stays in the tab. */
  onSignedOut: () => void;
}

/** The four questions, the same in the game and on the page of their own. */
export class FeedbackForm {
  private readonly options: FeedbackFormOptions;
  private readonly fields: HTMLFieldSetElement;
  private readonly problem = document.createElement('p');
  private readonly send = document.createElement('button');
  /** `null` until what was sent before is known: sending now could erase it. */
  private mine: Mine | null = null;

  constructor(options: FeedbackFormOptions) {
    this.options = options;
    const { form, text } = options;
    this.fields = document.createElement('fieldset');
    this.fields.className = 'questions';
    this.fields.append(
      this.choices('fun', text('feedback.fun'), GRADES, (grade) => grade),
      this.choices('willReturn', text('feedback.return'), RETURNS, (answer) =>
        text(`feedback.${answer as (typeof RETURNS)[number]}`),
      ),
      this.question('liked', text('feedback.liked')),
      this.question('disliked', text('feedback.disliked')),
    );
    const about = document.createElement('p');
    about.className = 'about';
    about.textContent = text('feedback.about');
    this.problem.className = 'problem';
    this.problem.role = 'alert';
    this.send.type = 'submit';
    form.noValidate = true;
    form.replaceChildren(this.fields, about, this.problem, this.send);
    form.addEventListener('input', () => this.keep());
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void (this.mine ? this.submit() : this.load());
    });
  }

  /** Brings what was already answered today; nothing can be written before that. */
  async load(problem: TextKey | null = null): Promise<void> {
    this.mine = null;
    this.busy(true);
    this.say(null);
    const response = await fetch('/feedback').catch(() => null);
    if (response?.status === 401) return this.options.onSignedOut();
    const mine = response?.status === 200 ? ((await response.json().catch(() => null)) as Mine | null) : null;
    this.send.disabled = false;
    if (!mine) {
      this.say('feedback.unread');
      return;
    }
    this.mine = mine;
    const draft = readDraft(mine.account);
    // It had been taken, and only the answer to it was lost on the way.
    if (problem === 'feedback.joined' && draft && mine.today && isSame(draft.answers, mine.today))
      return this.sent();
    this.fill(startingAnswers(mine, draft));
    this.busy(false);
    if (problem) this.say(problem);
    else if (!draft && hasDraft()) this.say('feedback.other_account');
  }

  private async submit(): Promise<void> {
    if (!this.mine) return;
    const answers = this.answers();
    if (Object.values(answers).every((answer) => answer === null)) return this.say('feedback.empty');
    if ([answers.liked, answers.disliked].some((said) => said && said.length > MAX_ANSWER_LENGTH)) {
      return this.say('feedback.too_long');
    }
    this.keep();
    this.busy(true);
    const { account, today } = this.mine;
    const basedOn = today?.revision ?? null;
    const response = await fetch('/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...answers, basedOn, account }),
    }).catch(() => null);
    this.busy(false);
    if (response?.status === 204) this.sent();
    else if (response?.status === 401) this.options.onSignedOut();
    else if (response?.status === 409) await this.load('feedback.joined');
    else this.say(response?.status === 429 ? 'feedback.too_many' : 'feedback.failed');
  }

  private sent(): void {
    if (this.mine) sessionStorage.removeItem(DRAFT + this.mine.account);
    this.say(null);
    // Closed meanwhile, there may be another form in its place.
    if (this.options.form.isConnected) this.options.onSent();
  }

  /** `null` for no problem. A problem turns the button into another try. */
  private say(problem: TextKey | null): void {
    const { text, sendLabel } = this.options;
    this.problem.textContent = problem ? text(problem) : '';
    const again = problem === 'feedback.failed' || problem === 'feedback.unread';
    this.send.textContent = text(again ? 'feedback.again' : sendLabel);
  }

  private busy(busy: boolean): void {
    this.fields.disabled = busy;
    this.send.disabled = busy;
  }

  private keep(): void {
    if (!this.mine) return;
    const { account, today } = this.mine;
    const draft: Draft = { account, basedOn: today?.revision ?? null, answers: this.answers() };
    try {
      sessionStorage.setItem(DRAFT + account, JSON.stringify(draft));
    } catch {
      // Without room for it, what was written is still in the form.
    }
  }

  private answers(): Answers {
    const { form } = this.options;
    const said = (name: string) => {
      const value = new FormData(form).get(name);
      return typeof value === 'string' && value.trim() ? value.trim() : null;
    };
    const fun = said('fun');
    return {
      fun: fun === null ? null : Number(fun),
      willReturn: said('willReturn'),
      liked: said('liked'),
      disliked: said('disliked'),
    };
  }

  private fill({ fun, willReturn, liked, disliked }: Answers): void {
    const { form } = this.options;
    for (const input of form.querySelectorAll('input')) {
      input.checked = input.value === (input.name === 'fun' ? String(fun) : willReturn);
    }
    for (const area of form.querySelectorAll('textarea')) {
      area.value = (area.name === 'liked' ? liked : disliked) ?? '';
    }
  }

  private choices(
    name: string,
    question: string,
    values: readonly string[],
    label: (value: string) => string,
  ): HTMLElement {
    const group = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = question;
    group.append(legend);
    for (const value of values) {
      const row = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = name;
      input.value = value;
      let was = false;
      for (const about of ['pointerdown', 'keydown']) {
        row.addEventListener(about, () => {
          was = input.checked;
        });
      }
      // Choosing the same again takes it back: no question has to be answered.
      input.addEventListener('click', () => {
        if (!was) return;
        was = false;
        input.checked = false;
        this.keep();
      });
      row.append(input, label(value));
      group.append(row);
    }
    return group;
  }

  private question(name: string, question: string): HTMLElement {
    const row = document.createElement('label');
    const area = document.createElement('textarea');
    area.name = name;
    area.maxLength = MAX_ANSWER_LENGTH;
    area.rows = 3;
    row.append(question, area);
    return row;
  }
}
