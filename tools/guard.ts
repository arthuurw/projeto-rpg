/**
 * Runs before every shell command an agent sends (`.claude/settings.json`) and refuses the ones that could
 * break `main` or expose the repository. It catches mistakes, not intent: a command built at run time gets by.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface Lookup {
  /** The branch checked out in a directory, or null when there is none. */
  branch(directory: string): string | null;
  /** Why the pull request cannot be merged yet, or null when it is from here and every check is green. */
  notGreen(repository: string | null, pullRequest: string | null, directory: string): string | null;
}

const SEPARATORS = new Set(['&&', '||', ';', '|', '&', '\n', '(', ')', '{', '}']);
const PREFIXES = new Set([
  'sudo',
  'command',
  'env',
  'time',
  'nohup',
  'exec',
  'then',
  'do',
  'else',
  'if',
  '!',
]);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'pwsh', 'powershell']);

/** Heredoc bodies and here-strings are text, such as a commit message, unless a shell reads them. */
function withoutHeredocs(script: string): string {
  return script
    .replace(/@(['"])\r?\n[\s\S]*?\r?\n\1@/g, "''")
    .replace(/<<-?[ \t]*(['"]?)(\w+)\1([^\n]*)\n(?:[\s\S]*?\n)?[ \t]*\2(?=\s|\)|$)/g, ' $3');
}

/** Splits a script into simple commands, each a list of words with the quotes taken off. */
export function commandsIn(script: string): string[][] {
  const commands: string[][] = [];
  let words: string[] = [];
  let word: string | null = null;
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };
  const text = withoutHeredocs(script).replace(/[\\`]\r?\n/g, ' ');
  for (let i = 0; i < text.length; i++) {
    const char = text[i] as string;
    if (char === "'" || char === '"') {
      const from = i + 1;
      i = from;
      while (i < text.length && text[i] !== char) i += char === '"' && text[i] === '\\' ? 2 : 1;
      word = (word ?? '') + text.slice(from, i);
    } else if (char === '#' && word === null) {
      while (i + 1 < text.length && text[i + 1] !== '\n') i++;
    } else if (SEPARATORS.has(char) || SEPARATORS.has(text.slice(i, i + 2))) {
      const brace = char === '{' || char === '}';
      if (brace && (word !== null || !/\s|;|^$/.test(text[i + 1] ?? ''))) word = (word ?? '') + char;
      else endCommand();
    } else if (/\s/.test(char)) {
      endWord();
    } else {
      word = (word ?? '') + char;
    }
  }
  endCommand();
  return commands;
}

function withoutPrefixes(words: string[]): string[] {
  let i = 0;
  while (i < words.length) {
    const word = words[i] as string;
    if (word === 'timeout') i += /^-/.test(words[i + 1] ?? '') ? 3 : 2;
    else if (PREFIXES.has(word) || /^\w+=/.test(word)) i++;
    else break;
  }
  return words.slice(i);
}

const programName = (word: string) => (word.split(/[\\/]/).pop() ?? '').replace(/\.exe$/i, '').toLowerCase();

/** `/c/Users` is how Git Bash writes `C:/Users`. */
const nativePath = (path: string) =>
  process.platform === 'win32' ? path.replace(/^\/([a-z])(?=\/|$)/i, '$1:/') : path;

const isMain = (ref: string) => ref.replace(/^refs\/heads\//, '') === 'main';

function refusePush(args: string[], branch: string | null): string | null {
  const flags = args.filter((arg) => arg.startsWith('-'));
  const [, ...refs] = args.filter((arg) => !arg.startsWith('-'));
  const short = (letter: string) => flags.some((flag) => new RegExp(`^-[a-zA-Z]*${letter}`).test(flag));
  if (
    flags.some((flag) => /^--(force|mirror)/.test(flag)) ||
    short('f') ||
    refs.some((ref) => /^\+/.test(ref))
  )
    return 'Force-push rewrites history another session may be using. Add a commit on top instead.';
  if (flags.some((flag) => flag === '--all' || flag === '--branches'))
    return 'Pushing every branch includes main. Push the branch of the issue by name.';
  const targets = refs.length > 0 ? refs.map((ref) => ref.split(':').pop() as string) : [branch ?? ''];
  if (targets.some((target) => isMain(target === 'HEAD' || target === '@' ? (branch ?? '') : target)))
    return 'main only changes through a pull request. Push a branch and open one.';
  return null;
}

function option(args: string[], ...names: string[]): string | null {
  for (const [i, arg] of args.entries()) {
    if (names.includes(arg)) return args[i + 1] ?? null;
    const name = names.find((candidate) => arg.startsWith(`${candidate}=`));
    if (name) return arg.slice(name.length + 1);
    const glued = names.find((candidate) => /^-\w$/.test(candidate) && arg.startsWith(candidate));
    if (glued) return arg.slice(2);
  }
  return null;
}

const EXPOSES = 'Deleting the repository or changing who can see it is up to the owner.';

function refuseGh(args: string[], directory: string, lookup: Lookup): string | null {
  const repository = option(args, '-R', '--repo');
  if (args[0] === 'repo' && args[1] === 'delete') return EXPOSES;
  if (args[0] === 'repo' && args[1] === 'edit' && option(args, '--visibility')) return EXPOSES;
  if (args[0] === 'pr' && args[1] === 'merge') {
    if (args.includes('--disable-auto')) return null;
    const pullRequest = args.slice(2).find((arg, i, rest) => {
      return (
        !arg.startsWith('-') && !/^(-R|--repo|-t|--subject|-b|--body|-F|--body-file)$/.test(rest[i - 1] ?? '')
      );
    });
    // An address says by itself which repository it is of.
    const named = /github\.com\/([^/]+\/[^/]+)\/pull\/\d+/.exec(pullRequest ?? '')?.[1];
    return lookup.notGreen(named ?? repository, pullRequest ?? null, directory);
  }
  if (args[0] !== 'api') return null;

  if (args.some((arg) => /mergePullRequest|enablePullRequestAutoMerge|mergeBranch|updateRef\b/.test(arg)))
    return 'Merge through `gh api -X PUT repos/OWNER/REPO/pulls/N/merge`, which is checked for green tests.';
  const path = args.find((arg) => /^\/?repos\//.test(arg))?.replace(/^\/|\?.*$/g, '');
  const [, owner, name, ...rest] = path?.split('/') ?? [];
  const sends = args.some((arg) => /^(-f|-F|--field|--raw-field|--input)/.test(arg));
  const method = (option(args, '-X', '--method') ?? (sends ? 'POST' : 'GET')).toUpperCase();
  if (!path || method === 'GET') return null;

  const fields = args.join(' ');
  const route = rest.join('/');
  if (route === '' && (method === 'DELETE' || /\b(private|visibility)\b|--input/.test(fields)))
    return EXPOSES;
  const merge = /^pulls\/([^/]+)\/merge$/.exec(route);
  if (merge) return lookup.notGreen(`${owner}/${name}`, merge[1] as string, directory);
  if (route === 'merges' || route === 'git/refs/heads/main' || route.startsWith('contents/'))
    return 'main only changes through a pull request. Commit to a branch and open one.';
  return null;
}

/** Why the script must not run, or null when it may. */
export function refuse(script: string, start: string, lookup: Lookup): string | null {
  let directory = start;
  let switched: string | null = null;
  for (const command of commandsIn(script)) {
    const [program = '', ...args] = withoutPrefixes(command);
    const name = programName(program);
    let reason: string | null = null;
    if (name === 'cd' || name === 'pushd' || name === 'set-location') {
      const target = args.find((arg) => !arg.startsWith('-'));
      if (target) directory = resolve(directory, nativePath(target));
      switched = null;
    } else if (SHELLS.has(name)) {
      const inner = args.findIndex((arg) => /^-(\w*c|command)$/i.test(arg));
      if (inner >= 0) reason = refuse(args.slice(inner + 1).join(' '), directory, lookup);
    } else if (name === 'git') {
      let where = directory;
      while (args[0]?.startsWith('-')) {
        const flag = args.shift();
        if (flag === '-C') where = resolve(where, nativePath(args.shift() ?? '.'));
        else if (flag === '-c') args.shift();
      }
      const [action, ...others] = args;
      if (action === 'push') reason = refusePush(others, switched ?? lookup.branch(where));
      if ((action === 'switch' || action === 'checkout') && !others.includes('--'))
        switched =
          option(others, '-c', '-C', '-b', '-B') ?? others.find((arg) => !arg.startsWith('-')) ?? switched;
    } else if (name === 'gh') {
      reason = refuseGh(args, directory, lookup);
    }
    if (reason) return reason;
  }
  return null;
}

function run(program: string, args: string[], directory: string): string {
  const result = spawnSync(program, args, { cwd: directory, encoding: 'utf8', timeout: 15_000 });
  if (result.status !== 0) throw new Error((result.stderr || String(result.error ?? 'failed')).trim());
  return result.stdout.trim();
}

export interface CheckRun {
  name: string;
  status: string;
  conclusion: string | null;
}

/** Only a finished, successful run counts; a commit without runs has not been tested. */
export function unfinished(runs: CheckRun[]): string | null {
  if (runs.length === 0) return 'no check has run on its last commit';
  const bad = runs.filter((check) => !['success', 'neutral', 'skipped'].includes(check.conclusion ?? ''));
  return bad.length > 0
    ? bad.map((check) => `${check.name}: ${check.conclusion ?? check.status}`).join(', ')
    : null;
}

/** Whoever sends a pull request from a copy also writes the checks it passes, so green proves nothing there. */
export function outsider(base: string, head: string): string | null {
  return base !== '' && head === base
    ? null
    : `comes from ${head || 'a copy that no longer exists'}, and only the owner merges what comes from outside`;
}

interface PullRequest {
  base: { repo: { full_name: string } };
  /** No repository when the copy it came from was deleted. */
  head: { sha: string; repo: { full_name: string } | null };
}

/** `run` answers what a program prints, and throws when it fails. */
export const lookupWith = (run: (program: string, args: string[], directory: string) => string): Lookup => ({
  branch(directory) {
    try {
      return run('git', ['branch', '--show-current'], directory) || null;
    } catch {
      return null;
    }
  },
  notGreen(repository, pullRequest, directory) {
    const advice = 'Wait for CI to pass on the last commit, or fix it, and then merge.';
    try {
      const url = run('git', ['remote', 'get-url', 'origin'], directory);
      const repo = repository ?? /([^/:]+\/[^/]+?)(\.git)?$/.exec(url)?.[1];
      const number = /(\d+)\/?$/.exec(pullRequest ?? '')?.[1];
      if (!number)
        return 'Name the pull request by its number, so that its checks can be read before the merge.';
      const { base, head } = JSON.parse(
        run('gh', ['api', `repos/${repo}/pulls/${number}`], directory),
      ) as PullRequest;
      const stranger = outsider(base.repo.full_name, head.repo?.full_name ?? '');
      if (stranger) return `Pull request ${number} ${stranger}.`;
      const query = `repos/${repo}/commits/${head.sha}/check-runs?per_page=100`;
      const runs = JSON.parse(run('gh', ['api', query, '--jq', '.check_runs'], directory)) as CheckRun[];
      const problem = unfinished(runs);
      return problem ? `Pull request ${number} is not green (${problem}). ${advice}` : null;
    } catch (error) {
      return `The checks of the pull request could not be read (${(error as Error).message}). ${advice}`;
    }
  },
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const call = JSON.parse(input) as { cwd?: string; tool_input?: { command?: string } };
  const reason = refuse(call.tool_input?.command ?? '', call.cwd ?? process.cwd(), lookupWith(run));
  if (reason) {
    // Exit code 2 refuses the command and hands this text to the agent.
    console.error(`Refused by tools/guard.ts: ${reason}`);
    process.exitCode = 2;
  }
}
