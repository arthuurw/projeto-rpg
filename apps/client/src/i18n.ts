const pt = {
  tick: 'Tick',
  'status.connecting': 'Conectando…',
  'status.online': 'Conectado',
  'status.offline': 'Sem conexão. Tentando de novo…',
  'status.outdated': 'Há uma versão nova do jogo. Recarregue a página para continuar.',
  reload: 'Recarregar',
};

export type TextKey = keyof typeof pt;
export type Language = 'pt' | 'en';

const en: Record<TextKey, string> = {
  tick: 'Tick',
  'status.connecting': 'Connecting…',
  'status.online': 'Connected',
  'status.offline': 'Connection lost. Trying again…',
  'status.outdated': 'There is a new version of the game. Reload the page to continue.',
  reload: 'Reload',
};

export const texts: Record<Language, Record<TextKey, string>> = { pt, en };

export function pickLanguage(preferred: string | undefined): Language {
  return /^pt\b/i.test(preferred ?? '') ? 'pt' : 'en';
}
