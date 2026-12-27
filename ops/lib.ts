/** What the commands of this folder share. They run on the machine of the game, with its environment. */
import { type ChildProcess, spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

/** Root of the version these commands belong to. */
export const ROOT = fileURLToPath(new URL('../', import.meta.url));

/** Something is not as it should be; the message is all whoever runs the command needs. */
export class Refusal extends Error {}

export function say(message: string): void {
  console.log(`${new Date().toISOString()} ${message}`);
}

export function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Refusal(`${name} is not set`);
  return value;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Text for its standard input. */
  input?: string;
}

/** Runs a program to the end and returns what it wrote; throws with what it complained about. */
export async function run(command: string, args: string[], options: RunOptions = {}): Promise<string> {
  const child = spawn(command, args, {
    cwd: options.cwd ?? ROOT,
    env: { ...process.env, ...options.env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  return finish(child, command, options.input);
}

/** Runs a line written by whoever configured the machine, such as how to stop the service. */
export function runLine(line: string, env: NodeJS.ProcessEnv = {}): Promise<string> {
  const child = spawn(line, {
    shell: true,
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  return finish(child, line);
}

function finish(child: ChildProcess, name: string, input?: string): Promise<string> {
  let output = '';
  let complaints = '';
  // By characters: one that comes in two pieces has to stay whole.
  child.stdout?.setEncoding('utf8');
  child.stderr?.setEncoding('utf8');
  child.stdout?.on('data', (chunk) => {
    output += chunk;
  });
  child.stderr?.on('data', (chunk) => {
    complaints += chunk;
  });
  child.stdin?.on('error', () => {});
  child.stdin?.end(input);
  return new Promise((resolve, reject) => {
    child.once('error', (error) => reject(new Refusal(`${name}: ${error.message}`)));
    child.once('close', (code) => {
      if (code === 0) resolve(output);
      else reject(new Refusal(`${name} ended with ${code}: ${complaints.trim().slice(-1500)}`));
    });
  });
}

/** For the PostgreSQL programs: in the environment, where other users of the machine cannot see the password. */
export function pgEnvironment(databaseUrl: string): NodeJS.ProcessEnv {
  const url = new URL(databaseUrl);
  return {
    PGHOST: decodeURIComponent(url.hostname),
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: databaseName(databaseUrl),
  };
}

export function databaseName(databaseUrl: string): string {
  return decodeURIComponent(new URL(databaseUrl).pathname.slice(1));
}

export async function withDatabase<T>(
  databaseUrl: string,
  use: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 });
  await client.connect();
  try {
    return await use(client);
  } finally {
    await client.end();
  }
}

/** Keeps two commands from changing the same installation at once; one that died does not hold it. */
export async function withLock<T>(home: string, work: () => Promise<T>): Promise<T> {
  const lock = join(home, '.operating');
  const owner = join(lock, 'pid');
  try {
    await mkdir(lock);
  } catch {
    const pid = Number(await readFile(owner, 'utf8').catch(() => '0'));
    if (pid > 0 && isAlive(pid)) throw new Refusal(`another command (process ${pid}) is changing ${home}`);
    await mkdir(lock, { recursive: true });
  }
  await writeFile(owner, String(process.pid));
  try {
    return await work();
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Whether this file is the one that was asked to run. */
export function isMain(url: string): boolean {
  return process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(url);
}

/** Runs a command to its end, telling a refusal from a defect. */
export async function main(work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    if (error instanceof Refusal) console.error(`refused: ${error.message}`);
    else console.error(error);
    process.exitCode = 1;
  }
}
