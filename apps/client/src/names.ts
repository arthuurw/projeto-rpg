export interface Label {
  id: string;
  name: string;
  kind: 'player' | 'item' | 'station' | 'node' | 'monster' | 'grave' | 'damage' | 'miss' | 'speech' | 'mark';
  /** Share of health left, for a bar under the name. */
  health?: number | undefined;
  /** Where it goes on the page, in pixels. */
  x: number;
  y: number;
}

/** Names floating over the characters, as plain HTML so that text stays text. */
export function createNames(container: HTMLElement) {
  const labels = new Map<string, HTMLSpanElement>();
  return (visible: Iterable<Label>): void => {
    const present = new Set<string>();
    for (const { id, name, kind, health, x, y } of visible) {
      present.add(id);
      let label = labels.get(id);
      if (!label) {
        label = document.createElement('span');
        label.textContent = name;
        label.className = kind;
        labels.set(id, label);
        container.append(label);
      }
      showHealth(label, health);
      if (label.firstChild?.nodeValue !== name && label.firstChild) label.firstChild.nodeValue = name;
      label.style.left = `${x}px`;
      label.style.top = `${y}px`;
    }
    for (const [id, label] of labels) {
      if (present.has(id)) continue;
      label.remove();
      labels.delete(id);
    }
  };
}

function showHealth(label: HTMLElement, share: number | undefined): void {
  let bar = label.querySelector('meter');
  if (share === undefined) {
    bar?.remove();
    return;
  }
  if (!bar) {
    bar = document.createElement('meter');
    label.append(bar);
  }
  if (bar.value !== share || !bar.style.length) fillMeter(bar, share);
}

/** The style sheet paints as much of it as `--share`. */
export function fillMeter(bar: HTMLMeterElement, value: number): void {
  bar.value = value;
  bar.style.setProperty('--share', `${(100 * value) / bar.max}%`);
}
