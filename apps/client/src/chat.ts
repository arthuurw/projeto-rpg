import { MAX_SPEECH_LENGTH } from '@rpg/protocol';
import type { TextKey } from './i18n.ts';
import type { WorldState } from './world-state.ts';

export interface ChatOptions {
  state: WorldState;
  text: (key: TextKey) => string;
  say: (text: string) => void;
  /** Somebody's name was clicked. */
  onPerson: (person: { id: string; name: string }, at: { x: number; y: number }) => void;
}

/** What has been said nearby, and the line to say something. */
export class Chat {
  private readonly options: ChatOptions;
  private readonly lines = document.getElementById('chat-lines') as HTMLElement;
  private shown = 0;

  constructor(options: ChatOptions) {
    this.options = options;
    const { text, say } = options;
    const form = document.getElementById('chat-form') as HTMLFormElement;
    const input = document.getElementById('chat-input') as HTMLInputElement;
    this.lines.ariaLabel = text('chat');
    input.placeholder = text('chat.hint');
    input.ariaLabel = text('chat.hint');
    input.maxLength = MAX_SPEECH_LENGTH;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const said = input.value.trim();
      input.value = '';
      if (said) say(said);
      // Back to the world, where the keys turn the camera.
      input.blur();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      input.blur();
    });
    // A button that was pressed, or dragged, would keep the keyboard, and Enter would press it again: buying,
    // instead of talking. Whoever goes through them with the keyboard stays where they are.
    const release = () => {
      const { activeElement } = document;
      if (activeElement instanceof HTMLButtonElement && !activeElement.closest('dialog'))
        activeElement.blur();
    };
    for (const over of ['pointerup', 'dragend', 'drop']) window.addEventListener(over, release);
    window.addEventListener('click', ({ detail }) => detail > 0 && release());
    window.addEventListener('keydown', (event) => {
      const { target } = event;
      const busy = target instanceof HTMLInputElement || target instanceof HTMLButtonElement;
      if (event.key !== 'Enter' || busy) return;
      event.preventDefault();
      input.focus();
    });
  }

  /** To be called every frame; only does something when somebody has spoken. */
  refresh(): void {
    const { state, onPerson } = this.options;
    for (; this.shown < state.chat.length; this.shown++) {
      const line = state.chat[this.shown];
      if (!line) continue;
      const { id, name, text: said } = line;
      const row = document.createElement('p');
      const author = document.createElement('button');
      author.type = 'button';
      author.textContent = name;
      author.onclick = () => {
        const { left, top } = author.getBoundingClientRect();
        if (id !== state.selfId) onPerson({ id, name }, { x: left, y: top });
      };
      // Always as text: whatever it says, it is only something somebody wrote.
      row.append(author, document.createTextNode(`: ${said}`));
      this.lines.append(row);
      while (this.lines.children.length > 60) this.lines.firstElementChild?.remove();
      this.lines.scrollTop = this.lines.scrollHeight;
    }
  }
}
