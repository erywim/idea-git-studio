import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatFullDateTime, formatIdeaDate } from '../../src/git/dateFormat';
import { parseBlamePorcelain } from '../../src/git/blame';
import { parseContainedBranchesOutput } from '../../src/git/details';
import { buildLogArgs, parseLogOutput, parseRefDecorations } from '../../src/git/log';
import { DEFAULT_LOG_FILTER } from '../../src/protocol/messages';
import { suggestWorktreePath } from '../../src/git/operations';
import { parseBranchesOutput, parseRemotesOutput, parseUpstreamTrack, parseWorktreesOutput } from '../../src/git/refs';
import { buildRemoteLink, parseRemoteWebUrl } from '../../src/git/remoteUrl';
import { parseFilesFromPatch, parsePorcelainV2Status } from '../../src/git/status';

describe('dateFormat (IDEA Chinese & English rules)', () => {
  const now = new Date(2026, 11, 19, 22, 18, 0); // 2026-12-19 22:18:00
  const ts = (d: Date) => Math.floor(d.getTime() / 1000);

  it('formats zh-CN relative dates matching IDEA 2025.3', () => {
    assert.equal(formatIdeaDate(ts(new Date(2026, 11, 19, 22, 17, 40)), 'zh-CN', now), '刚刚');
    assert.equal(formatIdeaDate(ts(new Date(2026, 11, 19, 22, 10, 0)), 'zh-CN', now), '8 分钟之前');
    assert.equal(formatIdeaDate(ts(new Date(2026, 11, 19, 14, 5, 0)), 'zh-CN', now), '今天 14:05');
    assert.equal(formatIdeaDate(ts(new Date(2026, 11, 18, 12, 30, 0)), 'zh-CN', now), '昨天 12:30');
    assert.equal(formatIdeaDate(ts(new Date(2026, 11, 10, 9, 0, 0)), 'zh-CN', now), '12月10日');
    assert.equal(formatIdeaDate(ts(new Date(2024, 11, 18, 9, 0, 0)), 'zh-CN', now), '2024年12月18日');
  });

  it('formats en relative dates and full date-time', () => {
    assert.equal(formatIdeaDate(ts(new Date(2026, 11, 19, 22, 17, 0)), 'en', now), '1 minute ago');
    assert.equal(formatIdeaDate(ts(new Date(2026, 11, 18, 12, 30, 0)), 'en', now), 'Yesterday 12:30');
    assert.equal(formatFullDateTime(ts(new Date(2026, 11, 19, 22, 3, 17))), '2026-12-19 22:03:17');
  });
});

describe('git parsers (refs, log, status, blame, remoteUrl)', () => {
  it('parses upstream ahead/behind and branches output', () => {
    assert.deepEqual(parseUpstreamTrack('[ahead 3, behind 2]'), { ahead: 3, behind: 2 });
    const raw = [
      'refs/heads/main\x1fmain\x1f*\x1fabc1234\x1forigin/main\x1f[ahead 1]\x1f1700000000',
      'refs/remotes/origin/feature/login\x1forigin/feature/login\x1f \x1fdef5678\x1f\x1f\x1f1700000010',
      'refs/remotes/origin/HEAD\x1forigin/HEAD\x1f \x1fabc1234\x1f\x1f\x1f1700000000',
    ].join('\n');

    const branches = parseBranchesOutput(raw, [{ type: 'local', name: 'main' }], []);
    assert.equal(branches.length, 2);
    assert.equal(branches[0].isCurrent, true);
    assert.equal(branches[0].isFavorite, true);
    assert.equal(branches[0].ahead, 1);
    assert.equal(branches[1].type, 'remote');
    assert.equal(branches[1].remote, 'origin');
  });

  it('parses remotes output', () => {
    const out = 'origin\tgit@github.com:org/repo.git (fetch)\norigin\tgit@github.com:org/repo.git (push)\n';
    const remotes = parseRemotesOutput(out);
    assert.equal(remotes.length, 1);
    assert.equal(remotes[0].name, 'origin');
  });

  it('parses log decorations and multiline commit messages', () => {
    const refs = parseRefDecorations('HEAD -> main, tag: v1.0.0, origin/main', new Set(['origin']));
    assert.equal(refs.length, 3);
    assert.equal(refs[0].isCurrent, true);
    assert.equal(refs[1].type, 'tag');
    assert.equal(refs[2].type, 'remote');

    const record = [
      'a'.repeat(40),
      'aaaaaaa',
      `${'b'.repeat(40)} ${'c'.repeat(40)}`,
      '张三',
      'zs@example.com',
      '1700000000',
      '张三',
      'zs@example.com',
      '1700000000',
      'HEAD -> main, origin/main',
      'feat: 支持多行提交',
      '第一行详情\n第二行详情',
    ].join('\x1f') + '\x1e';

    const parsed = parseLogOutput(record, new Set(['origin']));
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].parents.length, 2);
    assert.equal(parsed[0].subject, 'feat: 支持多行提交');
    assert.equal(parsed[0].body, '第一行详情\n第二行详情');
  });

  it('appends "--" when filtering by branch names to prevent path/revision ambiguity', () => {
    const args = buildLogArgs(
      { ...DEFAULT_LOG_FILTER, branchPreset: 'custom', branches: ['test'] },
      50
    );
    assert.equal(args[args.length - 2], 'test');
    assert.equal(args[args.length - 1], '--');
  });

  it('parses containing local and remote branches accurately without misclassifying slash-named locals', () => {
    const raw = [
      'HEAD\x1f*',
      'refs/heads/backup/main-rebase-20261202\x1f ',
      'refs/heads/fix/web-base-image-mirror\x1f ',
      'refs/heads/main\x1f*',
      'refs/remotes/origin/HEAD\x1f ',
      'refs/remotes/origin/fix/web-base-image-mirror\x1f ',
      'refs/remotes/origin/main\x1f ',
      'refs/remotes/upstream/main\x1f ',
    ].join('\n');

    const refs = parseContainedBranchesOutput(raw, new Set(['origin', 'upstream']));
    assert.deepEqual(
      refs.map((r) => ({ name: r.name, type: r.type, remote: r.remote, isCurrent: Boolean(r.isCurrent) })),
      [
        { name: 'main', type: 'local', remote: undefined, isCurrent: true },
        { name: 'backup/main-rebase-20261202', type: 'local', remote: undefined, isCurrent: false },
        { name: 'fix/web-base-image-mirror', type: 'local', remote: undefined, isCurrent: false },
        { name: 'origin/main', type: 'remote', remote: 'origin', isCurrent: false },
        { name: 'origin/fix/web-base-image-mirror', type: 'remote', remote: 'origin', isCurrent: false },
        { name: 'upstream/main', type: 'remote', remote: 'upstream', isCurrent: false },
      ]
    );
  });

  it('parses git status --porcelain=v2 -z', () => {
    const sample =
      '1 M. N... 100644 100644 100644 aaa bbb src/a.ts\0' +
      '1 .M N... 100644 100644 100644 aaa bbb src/b.ts\0' +
      '2 R. N... 100644 100644 100644 aaa bbb R100 src/new.ts\0src/old.ts\0' +
      'u UU N... 100644 100644 100644 100644 aaa bbb ccc src/conflict.ts\0' +
      '? src/untracked file.ts\0';

    const st = parsePorcelainV2Status(sample);
    assert.equal(st.stagedFiles.length, 2);
    assert.equal(st.stagedFiles[1].oldPath, 'src/old.ts');
    assert.equal(st.unstagedFiles.length, 1);
    assert.equal(st.conflictedFiles[0].path, 'src/conflict.ts');
    assert.equal(st.untrackedFiles[0].path, 'src/untracked file.ts');
  });

  it('parses blame porcelain output with age buckets and group starts', () => {
    const hash1 = '1'.repeat(40);
    const hash2 = '2'.repeat(40);
    const raw = [
      `${hash1} 1 1 2`,
      'author Alice',
      'author-mail <alice@test.com>',
      'author-time 1700000000',
      'summary initial',
      'filename a.ts',
      '\tconst a = 1;',
      `${hash1} 2 2`,
      '\tconst b = 2;',
      `${hash2} 3 3 1`,
      'author Bob',
      'author-mail <bob@test.com>',
      'author-time 1710000000',
      'summary update',
      'filename a.ts',
      '\tconst c = 3;',
    ].join('\n');

    const lines = parseBlamePorcelain(raw);
    assert.equal(lines.length, 3);
    assert.equal(lines[0].isGroupStart, true);
    assert.equal(lines[1].isGroupStart, false);
    assert.equal(lines[2].isGroupStart, true);
    assert.ok(lines[2].ageBucket > lines[0].ageBucket);
  });

  it('generates web links for GitHub, GitLab, Bitbucket, Gitee', () => {
    assert.equal(parseRemoteWebUrl('git@github.com:foo/bar.git')?.provider, 'github');
    assert.equal(
      buildRemoteLink('git@github.com:foo/bar.git', 'commit', 'abc123'),
      'https://github.com/foo/bar/commit/abc123'
    );
    assert.equal(
      buildRemoteLink('https://gitlab.com/team/app.git', 'branch', 'feature/x'),
      'https://gitlab.com/team/app/-/tree/feature/x'
    );
    assert.equal(
      buildRemoteLink('git@gitee.com:user/proj.git', 'file', 'src/index.ts', 'main'),
      'https://gitee.com/user/proj/blob/main/src/index.ts'
    );
  });

  it('parses git worktree list --porcelain accurately (main, linked, detached, locked, prunable)', () => {
    const raw = [
      'worktree /repo/main-app',
      'HEAD 1111111111111111111111111111111111111111',
      'branch refs/heads/main',
      '',
      'worktree /repo/main-app-wt1',
      'HEAD 2222222222222222222222222222222222222222',
      'branch refs/heads/worktree-agent-a3e60e7a',
      'locked active agent',
      '',
      'worktree /repo/main-app-detached',
      'HEAD 3333333333333333333333333333333333333333',
      'detached',
      'prunable gitdir file points to non-existent location',
      '',
    ].join('\n');

    const wts = parseWorktreesOutput(raw, '/repo/main-app');
    assert.equal(wts.length, 3);
    assert.equal(wts[0].isMain, true);
    assert.equal(wts[0].isCurrent, true);
    assert.equal(wts[0].branch, 'main');

    assert.equal(wts[1].isMain, false);
    assert.equal(wts[1].isCurrent, false);
    assert.equal(wts[1].branch, 'worktree-agent-a3e60e7a');
    assert.equal(wts[1].locked, true);
    assert.equal(wts[1].lockReason, 'active agent');

    assert.equal(wts[2].isDetached, true);
    assert.equal(wts[2].branch, undefined);
    assert.equal(wts[2].prunable, true);
    assert.equal(wts[2].prunableReason, 'gitdir file points to non-existent location');

    assert.equal(
      suggestWorktreePath('/Users/dev/myProject', 'fix/web-base-image-mirror'),
      '/Users/dev/myProject-fix-web-base-image-mirror'
    );
  });

  it('parses file entries and line stats from both Git and IntelliJ IDEA shelf patches', () => {
    const patch = [
      'Index: src/idea.ts',
      '--- a/src/idea.ts',
      '+++ b/src/idea.ts',
      '@@ -1,2 +1,3 @@',
      ' const a = 1;',
      '-const b = 2;',
      '+const b = 3;',
      '+const c = 4;',
      'diff --git a/src/new.ts b/src/new.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/src/new.ts',
      '@@ -0,0 +1,2 @@',
      '+export const x = 1;',
      '+export const y = 2;',
    ].join('\n');

    const files = parseFilesFromPatch(patch);
    assert.equal(files.length, 2);
    assert.deepEqual(files[0], {
      path: 'src/idea.ts',
      oldPath: undefined,
      status: 'M',
      additions: 2,
      deletions: 1,
    });
    assert.deepEqual(files[1], {
      path: 'src/new.ts',
      oldPath: undefined,
      status: 'A',
      additions: 2,
      deletions: 0,
    });
  });
});
