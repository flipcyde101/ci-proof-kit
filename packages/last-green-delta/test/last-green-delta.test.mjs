import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../tools/last-green-delta.mjs';
import { InputError } from '../src/common.mjs';

test('newer unrelated Linux pass is excluded from Windows comparison and image/lock drift appear', () => {
  const result = analyze({
    current: {
      source: 'git:main@abc123',
      lock: 'lock:sha256-new',
      image: 'mcr.microsoft.com/windows:ltsc2025',
      command: 'node --test',
      lane: 'windows-x64',
    },
    passing: [
      {
        at: '2026-11-27T11:00:00Z',
        source: 'git:main@abc123',
        lock: 'lock:sha256-new',
        image: 'ubuntu:24.04',
        command: 'node --test',
        lane: 'linux-x64',
      },
      {
        at: '2026-11-27T08:00:00Z',
        source: 'git:main@abc123',
        lock: 'lock:sha256-old',
        image: 'mcr.microsoft.com/windows:ltsc2022',
        command: 'node --test',
        lane: 'windows-x64',
      },
      {
        at: '2026-11-26T08:00:00Z',
        source: 'git:main@000111',
        lock: 'lock:sha256-older',
        image: 'mcr.microsoft.com/windows:ltsc2022',
        command: 'node --test',
        lane: 'windows-x64',
      },
    ],
  });

  assert.equal(result.status, 'drifted');
  assert.equal(result.comparableLane, 'windows-x64');
  assert.equal(result.baseline.at, '2026-11-27T08:00:00.000Z');
  assert.equal(result.baseline.lane, 'windows-x64');
  assert.deepEqual(result.changedFields, ['lock', 'image']);
  assert.deepEqual(result.unchangedFields, ['source', 'command']);
  assert.deepEqual(result.changes, {
    lock: { baseline: 'lock:sha256-old', current: 'lock:sha256-new' },
    image: {
      baseline: 'mcr.microsoft.com/windows:ltsc2022',
      current: 'mcr.microsoft.com/windows:ltsc2025',
    },
  });
  assert.equal(result.excludedPassing.length, 1);
  assert.equal(result.excludedPassing[0].lane, 'linux-x64');
  assert.equal(result.excludedPassing[0].reason, 'different-lane');
});

test('missing evidence fields and no comparable pass stay explicit as unknown', () => {
  const noMatch = analyze({
    current: {
      source: 's1',
      lock: 'l1',
      image: 'i1',
      command: 'cmd1',
      lane: 'windows-x64',
    },
    passing: [
      {
        at: '2026-11-27T09:00:00Z',
        source: 's1',
        lock: 'l1',
        image: 'i1',
        command: 'cmd1',
        lane: 'linux-x64',
      },
    ],
  });
  assert.equal(noMatch.status, 'no-comparable-pass');
  assert.equal(noMatch.baseline, null);
  assert.deepEqual(noMatch.unknownFields, ['source', 'lock', 'image', 'command']);

  const partial = analyze({
    current: {
      source: 's1',
      lock: null,
      image: 'i1',
      command: 'cmd1',
      lane: 'windows-x64',
    },
    passing: [
      {
        at: '2026-11-27T09:00:00-07:00',
        source: 's1',
        lock: 'l1',
        image: 'i1',
        command: 'cmd1',
        lane: 'windows-x64',
      },
    ],
  });
  assert.equal(partial.status, 'unknown');
  assert.deepEqual(partial.unknownFields, ['lock']);
  assert.deepEqual(partial.unchangedFields, ['source', 'image', 'command']);
});

test('malformed timestamps throw InputError', () => {
  assert.throws(() => analyze({
    current: { source: 's', lock: 'l', image: 'i', command: 'c', lane: 'win' },
    passing: [{ at: 'not-a-timestamp', source: 's', lock: 'l', image: 'i', command: 'c', lane: 'win' }],
  }), InputError);
});
