import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isNetworkError,
  isRemoteRefMissingError,
  stripAnsiCodes,
  TerminalOutputBuffer,
} from '../../src/git/cli';
import { diffRemoteRefsSnapshot, parseRemoteRefsMap } from '../../src/git/operations';

describe('GitCli TerminalOutputBuffer & ANSI sanitizer', () => {
  it('strips ANSI CSI and OSC escape codes cleanly', () => {
    const raw = '\x1b[32mPASS\x1b[0m \x1b[1mtests/app.test.ts\x1b[22m\n\x1b]0;title\x07Done';
    assert.equal(stripAnsiCodes(raw), 'PASS tests/app.test.ts\nDone');
  });

  it('handles carriage-return progress overwrites across chunks without spamming lines', () => {
    const buf = new TerminalOutputBuffer();
    buf.append('Enumerating objects: 5, done.\n');
    buf.append('Writing objects:  20% (1/5)\r');
    assert.equal(buf.toString(), 'Enumerating objects: 5, done.\nWriting objects:  20% (1/5)');

    buf.append('Writing objects: 100% (5/5), done.\n');
    assert.equal(
      buf.toString(),
      'Enumerating objects: 5, done.\nWriting objects: 100% (5/5), done.'
    );
  });

  it('retains the latest output tail when exceeding maxChars', () => {
    const buf = new TerminalOutputBuffer(40);
    for (let i = 1; i <= 10; i++) {
      buf.append(`hook-step-${i}-output-line\n`);
    }
    const text = buf.toString();
    assert.ok(text.includes('早期日志已截断'));
    assert.ok(text.includes('hook-step-10-output-line'));
    assert.ok(!text.includes('hook-step-1-output-line'));
  });

  it('classifies missing remote ref and network errors accurately', () => {
    assert.equal(
      isRemoteRefMissingError(
        new Error(
          "error: unable to delete 'fix/base-image-mirror': remote ref does not exist\nerror: failed to push some refs to 'codeup.aliyun.com:mosi/MOSS-Hub/mosshub.git'"
        )
      ),
      true
    );
    assert.equal(isRemoteRefMissingError(new Error('remote: Permission denied')), false);

    assert.equal(
      isNetworkError(new Error("fatal: unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com")),
      true
    );
    assert.equal(
      isNetworkError(new Error("ssh: Could not resolve hostname codeup.aliyun.com: nodename nor servname provided")),
      true
    );
    assert.equal(isNetworkError(new Error('CONFLICT (content): Merge conflict in a.txt')), false);
  });

  it('diffs remote tracking ref snapshots into updated, added, and pruned branches', () => {
    const before = parseRemoteRefsMap(
      [
        'aaa111\trefs/remotes/origin/HEAD',
        '111111\trefs/remotes/origin/main',
        '222222\trefs/remotes/origin/fix/stale',
      ].join('\n')
    );
    const after = parseRemoteRefsMap(
      [
        'aaa111\trefs/remotes/origin/HEAD',
        '333333\trefs/remotes/origin/main',
        '444444\trefs/remotes/origin/feat/new',
      ].join('\n')
    );
    const diff = diffRemoteRefsSnapshot(before, after);
    assert.equal(diff.changed, true);
    assert.deepEqual(diff.updatedRefs, ['origin/main']);
    assert.deepEqual(diff.addedRefs, ['origin/feat/new']);
    assert.deepEqual(diff.prunedRefs, ['origin/fix/stale']);

    const same = diffRemoteRefsSnapshot(after, after);
    assert.equal(same.changed, false);
  });
});
