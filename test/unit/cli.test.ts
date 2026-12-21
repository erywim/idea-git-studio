import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stripAnsiCodes, TerminalOutputBuffer } from '../../src/git/cli';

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
});
