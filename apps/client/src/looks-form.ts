import { type Appearance, type AppearanceOptions, appearances } from '@rpg/content';
import type { TextKey } from './i18n.ts';

/** What the form asks for: hair is chosen in two steps, the cut and the colour. */
export interface Choice {
  body: string;
  style: string;
  color: string;
  skin: string;
}

type HairOption = AppearanceOptions['hair'][number];
const colorOf = ({ id, style }: HairOption) => id.slice(style.length + 1);

export function choicesOf(options: AppearanceOptions): Record<keyof Choice, string[]> {
  return {
    body: options.body.map(({ id }) => id),
    style: [...new Set(options.hair.map(({ style }) => style))],
    color: [...new Set(options.hair.map(colorOf))],
    skin: options.skin.map(({ id }) => id),
  };
}

export function anyChoice(options: AppearanceOptions, random: () => number): Choice {
  const pick = (from: string[]) => from[Math.floor(random() * from.length)] as string;
  const { body, style, color, skin } = choicesOf(options);
  return { body: pick(body), style: pick(style), color: pick(color), skin: pick(skin) };
}

export function appearanceFor({ body, style, color, skin }: Choice): Appearance {
  return { body, hair: `${style}_${color}`, skin };
}

/** Fills `place` with the options, one group for each, and tells of every change. */
export function askLooks(
  place: HTMLElement,
  text: (key: TextKey) => string,
  nameOf: (key: string) => string,
  choice: Choice,
  onChange: (choice: Choice) => void,
): void {
  const swatches: Partial<Record<keyof Choice, (id: string) => string | undefined>> = {
    color: (id) => appearances.hair.find((option) => colorOf(option) === id)?.color,
    skin: (id) => appearances.skin.find((option) => option.id === id)?.color,
  };
  const groups = Object.entries(choicesOf(appearances)) as Array<[keyof Choice, string[]]>;
  place.replaceChildren(
    ...groups.map(([part, ids]) => {
      const group = document.createElement('fieldset');
      const legend = document.createElement('legend');
      legend.textContent = text(`looks.${part}`);
      const options = ids.map((id) => {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = part;
        input.value = id;
        input.checked = choice[part] === id;
        input.addEventListener('change', () => {
          choice[part] = id;
          onChange(choice);
        });
        const name = nameOf(`appearance.${part}.${id}`);
        const color = swatches[part]?.(id);
        label.append(input);
        if (color) {
          // The colour says it to whoever sees it, and the name to whoever does not.
          input.ariaLabel = name;
          label.className = 'swatch';
          label.title = name;
          label.style.setProperty('--swatch', color);
        } else label.append(name);
        return label;
      });
      group.append(legend, ...options);
      return group;
    }),
  );
}
