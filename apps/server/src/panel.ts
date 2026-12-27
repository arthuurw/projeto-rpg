import { createServer, type Server } from 'node:http';
import { contentTexts } from '@rpg/content';
import type { GameNumbers } from './db/operation.ts';
import type { Sample } from './monitor.ts';

export interface PanelState {
  version: string;
  since: Date;
  tick: number;
  connections: number;
  sample: Sample | null;
  off: string[];
}

const LOCAL = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

/** For whoever has access to the machine, through a tunnel; it only listens there. */
export function createPanel(state: () => PanelState, numbers: () => Promise<GameNumbers>): Server {
  return createServer((request, response) => {
    // A page open on the same machine could reach it under a name of its own.
    if (!LOCAL.test(request.headers.host ?? '')) {
      response.writeHead(421).end();
      return;
    }
    if (request.url !== '/' || request.method !== 'GET') {
      response.writeHead(404).end();
      return;
    }
    numbers().then(
      (game) => {
        response.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
        });
        response.end(render(state(), game));
      },
      () => response.writeHead(503).end('banco de dados fora do ar'),
    );
  });
}

function render(state: PanelState, game: GameNumbers): string {
  const { sample } = state;
  const share = (value: number | null | undefined) => (value == null ? '-' : `${Math.round(value * 100)}%`);
  const hours = (ms: number | null | undefined) =>
    ms == null ? 'não feito aqui' : Number.isFinite(ms) ? `há ${(ms / 3_600_000).toFixed(1)} h` : 'nunca';
  const named = (key: string, id: string) => contentTexts.pt[`${key}.${id}`] ?? id;
  return `<!doctype html><html lang="pt"><meta charset="utf-8"><meta http-equiv="refresh" content="10">
<title>Projeto RPG: operação</title>
<style>body{font:15px system-ui;margin:2rem;max-width:60rem;background:#14202b;color:#e8e2d4}
table{border-collapse:collapse;margin:.5rem 0 1.5rem}td,th{padding:.25rem .8rem;border-bottom:1px solid #33475a;text-align:right}
td:first-child,th:first-child{text-align:left}h2{margin-top:2rem;font-size:1.1rem;color:#f2b544}</style>
<h1>Projeto RPG</h1>
<p>Versão ${plain(state.version)}, no ar desde ${state.since.toISOString()}. ${state.off.length > 0 ? `<b>Desligado: ${plain(state.off.map((name) => (name === 'entrance' ? 'entrada' : 'trocas')).join(', '))}</b>` : ''}</p>
<h2>Agora</h2>
${table(
  ['Medida', 'Valor'],
  [
    ['Tick', state.tick],
    ['Conexões', state.connections],
    ['Jogadores no mundo', sample?.players ?? '-'],
    ['Tick p95 no último minuto', sample ? `${sample.tickP95Ms} ms` : '-'],
    ['Ticks perdidos no último minuto', sample?.missedTicks ?? '-'],
    ['Espera na fila de gravação', sample ? `${Math.round(sample.writeWaitMs)} ms` : '-'],
    ['Memória', share(sample?.memory)],
    ['Disco', share(sample?.disk)],
    ['Último backup', hours(sample?.backupAgeMs)],
    ['Diferenças no livro-razão', sample?.audit ? sample.audit.lines : 'ainda não conferido'],
  ],
)}
<h2>Retorno</h2>
${table(
  ['Medida', 'Contas', 'De', 'Alvo'],
  [
    [
      'Jogaram em 3 dias distintos da 2ª semana',
      game.secondWeek.playedOnThreeDays,
      game.secondWeek.accounts,
      '5 de 10 (alfa)',
    ],
    ['Voltaram no 7º dia', game.seventhDay.returned, game.seventhDay.accounts, '20% (MVP aberto)'],
  ],
)}
<h2>Por dia</h2>
${table(
  ['Dia', 'Pico simultâneo', 'Contas ativas', 'Contas novas', 'Vinténs criados', 'Vinténs destruídos'],
  game.days.map(({ day, peak, active, fresh, coinsMade, coinsSpent }) => [
    day,
    peak,
    active,
    fresh,
    coinsMade,
    coinsSpent,
  ]),
)}
<h2>Mortes por monstro, 14 dias</h2>
${table(
  ['Monstro', 'Mortes'],
  game.deaths.map(({ key, value }) => [named('monster', key), value]),
)}
<h2>Tempo por habilidade, 14 dias</h2>
${table(
  ['Habilidade', 'Horas'],
  game.skills.map(({ key, value }) => [named('skill', key), (value / 3600).toFixed(1)]),
)}
</html>`;
}

function table(head: string[], rows: Array<Array<string | number>>): string {
  const line = (cells: Array<string | number>, tag: string) =>
    `<tr>${cells.map((cell) => `<${tag}>${plain(String(cell))}</${tag}>`).join('')}</tr>`;
  return `<table>${line(head, 'th')}${rows.map((row) => line(row, 'td')).join('')}</table>`;
}

function plain(text: string): string {
  return text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);
}
