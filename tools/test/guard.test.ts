import { spawnSync } from 'node:child_process';
import { describe, expect, test } from 'vitest';
import { type Lookup, lookupWith, outsider, refuse, unfinished } from '../guard.ts';

const on = (branch: string, problem: string | null = null) => {
  const asked: unknown[] = [];
  const lookup: Lookup = {
    branch: () => branch,
    notGreen: (repository, pullRequest) => {
      asked.push([repository, pullRequest]);
      return problem;
    },
  };
  return { asked, refuse: (script: string) => refuse(script, process.cwd(), lookup) };
};

describe('push', () => {
  test.each([
    'git push origin main',
    'git push -u origin HEAD:main',
    'git push origin HEAD:refs/heads/main',
    'git push origin :main',
    'git push origin --delete main',
    'git push --all origin',
    'git -C . push origin main',
    'git add -A && git commit -m "x" && git push origin main 2>&1 | tail -3',
    'cd apps\nGIT_TRACE=1 timeout 60 git push origin main',
    'bash -c "git push origin main"',
    'if true; then git push origin main; fi',
    'git switch main && git push',
  ])('to main is refused: %s', (script) => {
    expect(on('feat/x').refuse(script)).toMatch(/main/);
  });

  test.each(['git push', 'git push origin', 'git push origin HEAD', 'git push -u origin @'])(
    'without naming main is refused while on it: %s',
    (script) => {
      expect(on('main').refuse(script)).toMatch(/main/);
      expect(on('feat/x').refuse(script)).toBeNull();
    },
  );

  test.each([
    'git push --force',
    'git push -f origin feat/x',
    'git push -uf origin feat/x',
    'git push --force-with-lease origin feat/x',
    'git push origin +feat/x',
    'git push --mirror',
  ])('that rewrites history is refused: %s', (script) => {
    expect(on('feat/x').refuse(script)).toMatch(/Force-push/);
  });

  test.each([
    'git push -u origin feat/x',
    'git push origin feat/main-menu',
    'git push origin --delete feat/x',
    'git switch -c feat/x origin/main && git push -u origin HEAD',
    'git fetch origin main && git merge origin/main && git push',
    'git commit -m "never git push --force origin main"',
    'echo "git push origin main"',
    "git commit -F - <<'EOF'\ndocs: x\n\ngit push --force origin main\nEOF\ngit push",
    "git commit -m \"$(cat <<'EOF'\nfix: it's fine\n\ngit push origin main\nEOF\n)\" && git push",
    "git commit -m @'\ngit push origin main\n'@",
    '# git push origin main\ngit status',
  ])('of a branch goes through: %s', (script) => {
    expect(on('feat/x').refuse(script)).toBeNull();
  });
});

describe('merge', () => {
  test.each([
    ['gh pr merge 7 --squash', [null, '7']],
    ['gh pr merge --merge -R a/b 7', ['a/b', '7']],
    ['gh pr merge https://github.com/c/d/pull/7', ['c/d', 'https://github.com/c/d/pull/7']],
    ['gh pr merge -R a/b https://github.com/c/d/pull/7', ['c/d', 'https://github.com/c/d/pull/7']],
    ['gh api -X PUT repos/a/b/pulls/7/merge -f merge_method=merge', ['a/b', '7']],
    ['gh api --method=PUT /repos/a/b/pulls/7/merge', ['a/b', '7']],
  ])('waits for green checks: %s', (script, pullRequest) => {
    const red = on('feat/x', 'browser: failure');
    expect(red.refuse(script)).toBe('browser: failure');
    expect(red.asked).toEqual([pullRequest]);
    expect(on('feat/x').refuse(script)).toBeNull();
  });

  test.each([
    'gh api repos/a/b/merges -f base=main -f head=feat/x',
    'gh api -X PATCH repos/a/b/git/refs/heads/main -f sha=1',
    'gh api -X PUT repos/a/b/contents/README.md -f message=x',
    "gh api graphql -f query='mutation { mergePullRequest(input: {}) { clientMutationId } }'",
  ])('around the pull request is refused: %s', (script) => {
    expect(on('feat/x').refuse(script)).not.toBeNull();
  });

  test('counts only finished and successful checks', () => {
    const check = (status: string, conclusion: string | null) => ({ name: 'browser', status, conclusion });
    expect(unfinished([])).toMatch(/no check/);
    expect(unfinished([check('completed', 'success'), check('in_progress', null)])).toBe(
      'browser: in_progress',
    );
    expect(unfinished([check('completed', 'failure')])).toBe('browser: failure');
    expect(unfinished([check('completed', 'cancelled')])).toBe('browser: cancelled');
    expect(unfinished([check('completed', 'success')])).toBeNull();
  });
});

describe('a pull request', () => {
  test('from this repository may be merged', () => {
    expect(outsider('a/b', 'a/b')).toBeNull();
  });

  test.each([
    ['a/b', 'stranger/b'],
    ['a/b', ''],
    ['', ''],
  ])('to %j from %j is left to the owner', (base, head) => {
    expect(outsider(base, head)).toMatch(/only the owner/);
  });

  const verdict = (from: string | null, conclusion: string) =>
    lookupWith((program, args) => {
      if (program === 'git') return 'https://github.com/a/b.git';
      if (args[1] === 'repos/a/b/pulls/7')
        return JSON.stringify({
          base: { repo: { full_name: 'a/b' } },
          head: { sha: 'abc', repo: from === null ? null : { full_name: from } },
        });
      if (args[1]?.startsWith('repos/a/b/commits/abc/check-runs'))
        return JSON.stringify([{ name: 'check', status: 'completed', conclusion }]);
      throw new Error(`not expected: ${args.join(' ')}`);
    }).notGreen(null, '7', '.');

  test('is judged by where GitHub says it came from, and then by its checks', () => {
    expect(verdict('a/b', 'success')).toBeNull();
    expect(verdict('a/b', 'failure')).toMatch(/not green \(check: failure\)/);
    expect(verdict('stranger/b', 'success')).toMatch(/comes from stranger\/b/);
    expect(verdict(null, 'success')).toMatch(/no longer exists/);
  });
});

describe('repository', () => {
  test.each([
    'gh repo edit --visibility public --accept-visibility-change-consequences',
    'gh repo edit a/b --visibility=public',
    'gh repo delete a/b --yes',
    'gh api -X PATCH repos/a/b -F private=false',
    'gh api -X PATCH repos/a/b -f visibility=public',
    'gh api -X DELETE repos/a/b',
  ])('stays private and in place: %s', (script) => {
    expect(on('feat/x').refuse(script)).toMatch(/owner/);
  });

  test.each([
    "gh api 'repos/a/b/pulls?state=all' --jq '.[].number'",
    'gh api repos/a/b/pulls/7/merge',
    'gh api repos/a/b/pulls -f title=x -f head=feat/x -f base=main -f body="private is a word"',
    'gh api repos/a/b/issues/7/comments -f body=ok',
    'gh api -X DELETE repos/a/b/git/refs/heads/feat/x',
    'gh repo edit --description x',
    'gh pr create --title x --body "gh pr merge 7"',
  ])('is read and worked on freely: %s', (script) => {
    const { asked, refuse: decide } = on('feat/x', 'browser: failure');
    expect(decide(script)).toBeNull();
    expect(asked).toEqual([]);
  });
});

test('the hook answers with the exit code that refuses a command', () => {
  const hook = (command: string) =>
    spawnSync(process.execPath, ['tools/guard.ts'], {
      input: JSON.stringify({ tool_name: 'Bash', cwd: process.cwd(), tool_input: { command } }),
      encoding: 'utf8',
    });
  const refused = hook('git push origin main');
  expect(refused.status).toBe(2);
  expect(refused.stderr).toMatch(/main only changes through a pull request/);
  expect(hook('git status').status).toBe(0);
});
