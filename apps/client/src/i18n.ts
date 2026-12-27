import { contentTexts } from '@rpg/content';

const pt = {
  tick: 'Tick',
  minimap: 'Minimapa',
  world: 'Mundo do jogo. Clique no chão para andar; use as setas para girar a câmera.',
  'status.loading': 'Carregando…',
  'status.failed':
    'Não foi possível carregar o jogo. Verifique se o navegador permite gráficos 3D e recarregue.',
  'status.connecting': 'Conectando…',
  'status.online': 'Conectado',
  'status.offline': 'Sem conexão. Tentando de novo…',
  'status.outdated': 'Há uma versão nova do jogo. Recarregue a página para continuar.',
  'status.taken': 'Este personagem foi aberto em outro lugar.',
  reload: 'Recarregar',
};

export type TextKey = keyof typeof pt;
export type Language = 'pt' | 'en';

const en: Record<TextKey, string> = {
  tick: 'Tick',
  minimap: 'Minimap',
  world: 'Game world. Click the ground to walk; use the arrow keys to turn the camera.',
  'status.loading': 'Loading…',
  'status.failed': 'The game could not be loaded. Check that your browser allows 3D graphics and reload.',
  'status.connecting': 'Connecting…',
  'status.online': 'Connected',
  'status.offline': 'Connection lost. Trying again…',
  'status.outdated': 'There is a new version of the game. Reload the page to continue.',
  'status.taken': 'This character was opened somewhere else.',
  reload: 'Reload',
};

const texts: Record<Language, Record<TextKey, string>> = { pt, en };

export function pickLanguage(preferred: string | undefined): Language {
  return /^pt\b/i.test(preferred ?? '') ? 'pt' : 'en';
}

export function translator(language: Language): (key: TextKey) => string {
  return (key) => texts[language][key];
}

/** Text of a content key, such as `region.vazante`. */
export function contentText(language: Language, key: string): string {
  return contentTexts[language][key] ?? key;
}
