import { type AppearanceOptions, appearances, isAppearance } from '@rpg/content';
import { describe, expect, it } from 'vitest';
import { anyChoice, appearanceFor, choicesOf } from '../src/looks-form.ts';

describe('choosing the looks', () => {
  it('offers every option once, and every way to combine them exists', () => {
    const { body, style, color, skin } = choicesOf(appearances);
    expect(body.length * style.length * color.length * skin.length).toBe(
      appearances.body.length * appearances.hair.length * appearances.skin.length,
    );
    for (const cut of style)
      for (const dye of color)
        expect(
          isAppearance(appearanceFor({ body: body[0] ?? '', style: cut, color: dye, skin: skin[0] ?? '' })),
        ).toBe(true);
  });

  it('starts anywhere among them, the first and the last included', () => {
    const { body, style, color, skin } = choicesOf(appearances);
    expect(anyChoice(appearances, () => 0)).toEqual({
      body: body[0],
      style: style[0],
      color: color[0],
      skin: skin[0],
    });
    expect(anyChoice(appearances, () => 0.9999)).toEqual({
      body: body.at(-1),
      style: style.at(-1),
      color: color.at(-1),
      skin: skin.at(-1),
    });
  });

  it('tells the colour from the cut even when the cut has two words', () => {
    const options = {
      ...appearances,
      hair: [{ id: 'short_curls_black', style: 'short_curls', color: '#000000' }],
    } satisfies AppearanceOptions;
    expect(choicesOf(options)).toMatchObject({ style: ['short_curls'], color: ['black'] });
  });
});
