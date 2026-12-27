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
  'status.signed_out': 'Sua sessão terminou. Recarregue para entrar de novo.',
  'status.unreachable': 'O servidor do jogo não respondeu. Tente recarregar daqui a pouco.',
  logout: 'Sair',
  'login.discord': 'Entrar com Discord',
  'login.github': 'Entrar com GitHub',
  'login.one_account':
    'Cada serviço abre uma conta diferente. Entre sempre pelo mesmo para reencontrar seu personagem.',
  'login.failed':
    'Não foi possível entrar. O serviço pode estar fora do ar; entrar pelo outro abriria outra conta.',
  'login.denied': 'O login foi cancelado.',
  'login.closed': 'O jogo está fechado a convidados, e esta conta não está na lista.',
  'login.none': 'Nenhuma forma de login está configurada neste servidor.',
  'create.label': 'Nome do seu personagem',
  'create.hint': 'De 3 a 16 caracteres: letras, números e espaços, começando por letra.',
  'create.submit': 'Criar personagem',
  'create.invalid_name': 'Este nome não é permitido.',
  'create.name_taken': 'Este nome já está em uso.',
  'create.failed': 'Não foi possível criar o personagem. Tente de novo.',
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
  'status.signed_out': 'Your session ended. Reload to log in again.',
  'status.unreachable': 'The game server did not answer. Try reloading in a moment.',
  logout: 'Log out',
  'login.discord': 'Log in with Discord',
  'login.github': 'Log in with GitHub',
  'login.one_account':
    'Each service opens a separate account. Always use the same one to find your character again.',
  'login.failed':
    'Logging in failed. The service may be down; using the other one would open a different account.',
  'login.denied': 'The login was cancelled.',
  'login.closed': 'The game is invite-only, and this account is not on the list.',
  'login.none': 'This server has no way to log in configured.',
  'create.label': 'Name your character',
  'create.hint': '3 to 16 characters: letters, numbers and spaces, starting with a letter.',
  'create.submit': 'Create character',
  'create.invalid_name': 'This name is not allowed.',
  'create.name_taken': 'This name is already taken.',
  'create.failed': 'The character could not be created. Try again.',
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
