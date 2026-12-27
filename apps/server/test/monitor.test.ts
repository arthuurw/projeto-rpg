import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Alerts, post } from '../src/alerts.ts';
import { Monitor, type Sample } from '../src/monitor.ts';

const HOUR = 3_600_000;
const MINUTE = 60_000;
const fine: Sample = {
  tickP95Ms: 5,
  missedTicks: 0,
  writeWaitMs: 0,
  writeFailures: 0,
  players: 30,
  memory: 0.5,
  disk: 0.5,
  backupAgeMs: HOUR,
  audit: { lines: 0, items: 0 },
};
afterEach(() => vi.restoreAllMocks());

describe('limits', () => {
  it.each<[string, Partial<Sample>, Partial<Sample>, string]>([
    ['missed', { missedTicks: 11 }, { missedTicks: 10 }, 'critical'],
    ['queue', { writeWaitMs: 10_001 }, { writeWaitMs: 10_000 }, 'high'],
    ['writes', { writeFailures: 1 }, { writeFailures: 0 }, 'critical'],
    ['ledger', { audit: { lines: 1, items: 3 } }, { audit: null }, 'critical'],
    ['memory', { memory: 0.81 }, { memory: 0.8 }, 'medium'],
    ['disk', { disk: 0.81 }, { disk: null }, 'medium'],
    ['backup', { backupAgeMs: 8 * HOUR + 1 }, { backupAgeMs: 8 * HOUR }, 'high'],
    ['backup', { backupAgeMs: Number.POSITIVE_INFINITY }, { backupAgeMs: null }, 'high'],
  ])('%s', (id, beyond, within, severity) => {
    expect(new Monitor().check({ ...fine, ...within }, 0)).toEqual([]);
    expect(new Monitor().check({ ...fine, ...beyond }, 0)).toMatchObject([{ id, severity }]);
  });

  it('a slow tick, only after five minutes in a row', () => {
    const monitor = new Monitor();
    const slow = { ...fine, tickP95Ms: 201 };
    for (let minute = 0; minute < 4; minute++) expect(monitor.check(slow, minute)).toEqual([]);
    expect(monitor.check(slow, 4)).toMatchObject([{ id: 'tick', severity: 'high' }]);
    const other = new Monitor();
    for (let minute = 0; minute < 10; minute++) {
      expect(other.check(minute % 4 === 3 ? fine : slow, minute)).toEqual([]);
    }
  });

  it('half of the players gone in a minute, when there were enough to tell', () => {
    const leaving = (from: number, to: number) => {
      const monitor = new Monitor();
      monitor.check({ ...fine, players: from }, 0);
      return monitor.check({ ...fine, players: to }, 1).map(({ id }) => id);
    };
    expect(leaving(30, 15)).toEqual(['players']);
    expect(leaving(30, 16)).toEqual([]);
    expect(leaving(9, 0)).toEqual([]);
  });

  it('is told once an hour while it lasts, and once when it is over', () => {
    const monitor = new Monitor();
    const full = { ...fine, disk: 0.9 };
    const told = (sample: Sample, now: number) => monitor.check(sample, now).map(({ message }) => message);
    expect(told(full, 0)).toEqual(['disco em 90% (limite 80)']);
    expect(told(full, HOUR - 1)).toEqual([]);
    expect(told(full, HOUR)).toEqual(['disco em 90% (limite 80)']);
    // Coming and going around the limit is still the same problem.
    expect(told(fine, HOUR + MINUTE)).toEqual([]);
    expect(told(full, HOUR + 2 * MINUTE)).toEqual([]);
    expect(told(fine, HOUR + 3 * MINUTE)).toEqual([]);
    expect(told(fine, HOUR + 7 * MINUTE)).toEqual([]);
    expect(told(fine, HOUR + 8 * MINUTE)).toEqual(['de volta ao normal']);
    expect(told(fine, HOUR + 9 * MINUTE)).toEqual([]);
  });

  it('does not say that lost writes are back to normal', () => {
    const monitor = new Monitor();
    expect(monitor.check({ ...fine, writeFailures: 2 }, 0)).toHaveLength(1);
    expect(monitor.check(fine, 1)).toEqual([]);
    expect(monitor.check({ ...fine, writeFailures: 2 }, 2)).toEqual([]);
    expect(monitor.check({ ...fine, writeFailures: 2 }, HOUR)).toHaveLength(1);
  });
});

describe('the webhook', () => {
  async function webhook(...answers: Array<[status: number, headers?: Record<string, string>]>) {
    const received: Array<{ content: string; allowed_mentions: unknown }> = [];
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => {
        body += chunk;
      });
      request.on('end', () => {
        received.push(JSON.parse(body));
        const [status, headers] = answers.shift() ?? [204];
        response.writeHead(status, headers).end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/secret-token`;
    return { url, received, close: () => server.close() };
  }

  it('is told in order, without calling anyone, and again after being asked to wait', async () => {
    const lines = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const { url, received, close } = await webhook([429, { 'retry-after': '0.05' }]);
    const alerts = new Alerts(url);
    alerts.send({ id: 'disk', severity: 'medium', message: 'disco em 90%' });
    alerts.send({ id: 'ledger', severity: 'critical', message: 'não confere' });
    await vi.waitFor(() => expect(received).toHaveLength(3));
    expect(received.map(({ content }) => content)).toEqual([
      '**[MÉDIA] disk**: disco em 90%',
      '**[MÉDIA] disk**: disco em 90%',
      '**[CRÍTICA] ledger**: não confere',
    ]);
    expect(received[0]?.allowed_mentions).toEqual({ parse: [] });
    expect(JSON.stringify(lines.mock.calls)).toContain('alert.not_sent');
    expect(JSON.stringify(lines.mock.calls)).not.toContain('secret-token');
    close();
  });

  it('is given up on when it no longer exists, and tried later when it is only down', async () => {
    const lines = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const { url, close } = await webhook([404], [500]);
    expect(await post(url, 'x')).toBeNull();
    expect(await post(url, 'x')).toBeGreaterThan(0);
    close();
    expect(await post('http://127.0.0.1:1/secret-token', 'x')).toBeGreaterThan(0);
    expect(JSON.stringify(lines.mock.calls)).toContain('alert.not_sent');
    expect(JSON.stringify(lines.mock.calls)).not.toContain('secret-token');
  });
});
