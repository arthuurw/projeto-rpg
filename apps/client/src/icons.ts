const files = import.meta.glob<string>('./assets/icons/*.svg', {
  eager: true,
  query: '?url',
  import: 'default',
});

/** Address of the picture of an item. */
export function iconOf(item: string): string {
  const url = files[`./assets/icons/${item}.svg`];
  if (!url) throw new Error(`no icon for ${item}`);
  return url;
}
