/** Latin letters are listed one by one: look-alikes such as `ɑ` or `ø` would let one player pass for another. */
const LETTER = 'A-Za-záàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ';
const NAME = new RegExp(`^(?=.{3,16}$)[${LETTER}][${LETTER}0-9]*(?: [${LETTER}0-9]+)*$`);

/** Returns the name as it should be stored, or `null` when it is not allowed. */
export function parseName(text: string): string | null {
  // A keyboard may send an accent as a separate code point.
  const name = text.normalize('NFC');
  return NAME.test(name) ? name : null;
}

/** Two names with the same key are the same name: case and accents do not tell people apart. */
export function nameKey(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
