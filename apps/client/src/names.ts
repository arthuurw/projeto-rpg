/** Names floating over the characters, as plain HTML so that text stays text. */
export function createNames(container: HTMLElement) {
  const labels = new Map<string, HTMLSpanElement>();
  return (visible: Iterable<{ id: string; name: string; x: number; y: number }>): void => {
    const present = new Set<string>();
    for (const { id, name, x, y } of visible) {
      present.add(id);
      let label = labels.get(id);
      if (!label) {
        label = document.createElement('span');
        label.textContent = name;
        labels.set(id, label);
        container.append(label);
      }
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
