export type Severity = 'critical' | 'high' | 'medium';

export interface Alert {
  /** Which limit it is about. */
  id: string;
  severity: Severity;
  message: string;
}

/** What was measured in the last minute. */
export interface Sample {
  tickP95Ms: number;
  missedTicks: number;
  writeWaitMs: number;
  /** Writes given up on. */
  writeFailures: number;
  players: number;
  /** Shares from 0 to 1; `null` when they cannot be told. */
  memory: number | null;
  disk: number | null;
  /** Since the last good copy; `null` when this machine makes none. */
  backupAgeMs: number | null;
  /** Where the ledger does not match, and how many items are about; `null` before the first check. */
  audit: { lines: number; items: number } | null;
}

const HOUR_MS = 3_600_000;
const REPEAT_MS = HOUR_MS;
const SLOW_TICK_MINUTES = 5;
const CALM_MS = 5 * 60_000;
/** Fewer than this leaving at once says nothing. */
const CROWD = 10;

/** The limits of the TDD, section 9. */
export class Monitor {
  private readonly history: Sample[] = [];
  /** By limit, when it was last told. */
  private readonly told = new Map<string, number>();
  /** By limit, since when it has been fine again. */
  private readonly fineSince = new Map<string, number>();

  /** Takes the measures of a minute and returns what somebody should be told. */
  check(sample: Sample, now: number): Alert[] {
    this.history.push(sample);
    if (this.history.length > SLOW_TICK_MINUTES) this.history.shift();
    const broken = this.broken(sample);
    const alerts = broken.filter(
      ({ id }) => now - (this.told.get(id) ?? Number.NEGATIVE_INFINITY) >= REPEAT_MS,
    );
    for (const { id } of alerts) this.told.set(id, now);
    for (const { id } of broken) this.fineSince.delete(id);
    for (const id of this.told.keys()) {
      // Something that happens at one moment has nothing to come back from.
      if (
        broken.some((alert) => alert.id === id) ||
        (MOMENTS.has(id) && now - (this.told.get(id) ?? 0) < REPEAT_MS)
      )
        continue;
      // Around the limit it comes and goes: only what stays fine is over.
      const since = this.fineSince.get(id) ?? now;
      this.fineSince.set(id, since);
      if (!MOMENTS.has(id) && now - since < CALM_MS) continue;
      this.fineSince.delete(id);
      this.told.delete(id);
      if (!MOMENTS.has(id)) alerts.push({ id, severity: 'medium', message: 'de volta ao normal' });
    }
    return alerts;
  }

  private broken(sample: Sample): Alert[] {
    const alerts: Alert[] = [];
    const add = (id: string, severity: Severity, message: string) => alerts.push({ id, severity, message });
    const slow =
      this.history.length === SLOW_TICK_MINUTES && this.history.every(({ tickP95Ms }) => tickP95Ms > 200);
    if (slow) add('tick', 'high', `tick p95 em ${Math.round(sample.tickP95Ms)} ms há 5 min (limite 200)`);
    if (sample.missedTicks > 10)
      add('missed', 'critical', `${sample.missedTicks} ticks perdidos em 1 min (limite 10)`);
    if (sample.writeWaitMs > 10_000) {
      add('queue', 'high', `gravação esperando há ${Math.round(sample.writeWaitMs / 1000)} s (limite 10)`);
    }
    if (sample.writeFailures > 0)
      add('writes', 'critical', `${sample.writeFailures} gravações recusadas em 1 min`);
    if (sample.audit?.lines) {
      add(
        'ledger',
        'critical',
        `o livro-razão não confere em ${sample.audit.lines} linhas, com ${sample.audit.items} itens de diferença: feche a entrada e as trocas (operator close) e investigue antes de reverter`,
      );
    }
    const before = this.history.at(-2)?.players ?? 0;
    if (before >= CROWD && sample.players <= before / 2) {
      add('players', 'high', `de ${before} para ${sample.players} jogadores em 1 min`);
    }
    for (const [id, name, share] of [
      ['memory', 'memória', sample.memory],
      ['disk', 'disco', sample.disk],
    ] as const) {
      if (share !== null && share > 0.8)
        add(id, 'medium', `${name} em ${Math.round(share * 100)}% (limite 80)`);
    }
    if (sample.backupAgeMs !== null && sample.backupAgeMs > 8 * HOUR_MS) {
      const hours = sample.backupAgeMs / HOUR_MS;
      add(
        'backup',
        'high',
        Number.isFinite(hours) ? `último backup há ${Math.round(hours)} h (limite 8)` : 'nenhum backup feito',
      );
    }
    return alerts;
  }
}

const MOMENTS = new Set(['players', 'writes']);
