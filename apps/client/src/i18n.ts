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
  inventory: 'Mochila',
  equipment: 'Equipamento',
  'slot.weapon': 'Arma',
  'slot.shield': 'Escudo',
  'slot.head': 'Cabeça',
  'slot.body': 'Corpo',
  all: 'tudo',
  close: 'Fechar',
  'do.equip': 'Vestir',
  'do.unequip': 'Tirar',
  'do.drop': 'Largar',
  'do.deposit': 'Depositar',
  'do.withdraw': 'Sacar',
  'do.buy': 'Comprar',
  'do.sell': 'Vender',
  'hint.bank': 'Clique em um item da mochila para depositar, ou aqui para sacar.',
  'hint.shop': 'Clique aqui para comprar, ou em um item da mochila para vender.',
  'refused.out_of_map': 'Não dá para ir até lá.',
  'refused.empty_slot': 'Não há nada nesse espaço.',
  'refused.cannot_equip': 'Isso não é de vestir.',
  'refused.inventory_full': 'Sua mochila está cheia.',
  'refused.bank_full': 'Não há mais espaço no banco.',
  'refused.not_enough_coins': 'Você não tem vinténs suficientes.',
  'refused.not_sold': 'A loja não negocia isso.',
  'refused.worthless': 'A loja não paga nada por isso.',
  'refused.not_there': 'Isso não está mais ao seu alcance.',
  'refused.in_transit': 'Espere um instante: isso está mudando de mãos.',
  'refused.busy': 'O servidor está lento para gravar. Largar e pegar voltam em instantes.',
  'refused.not_saved': 'Não foi possível gravar, e nada mudou. Tente de novo.',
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
  inventory: 'Backpack',
  equipment: 'Equipment',
  'slot.weapon': 'Weapon',
  'slot.shield': 'Shield',
  'slot.head': 'Head',
  'slot.body': 'Body',
  all: 'all',
  close: 'Close',
  'do.equip': 'Wear',
  'do.unequip': 'Take off',
  'do.drop': 'Drop',
  'do.deposit': 'Deposit',
  'do.withdraw': 'Withdraw',
  'do.buy': 'Buy',
  'do.sell': 'Sell',
  'hint.bank': 'Click something in your backpack to deposit it, or here to withdraw.',
  'hint.shop': 'Click here to buy, or something in your backpack to sell it.',
  'refused.out_of_map': 'You cannot go there.',
  'refused.empty_slot': 'There is nothing in that space.',
  'refused.cannot_equip': 'That is not something to wear.',
  'refused.inventory_full': 'Your backpack is full.',
  'refused.bank_full': 'There is no more room in the bank.',
  'refused.not_enough_coins': 'You do not have enough vintems.',
  'refused.not_sold': 'The store does not deal in that.',
  'refused.worthless': 'The store pays nothing for that.',
  'refused.not_there': 'That is no longer within your reach.',
  'refused.in_transit': 'Wait a moment: that is changing hands.',
  'refused.busy': 'The server is slow to save. Dropping and picking up will be back shortly.',
  'refused.not_saved': 'It could not be saved, and nothing changed. Try again.',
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
