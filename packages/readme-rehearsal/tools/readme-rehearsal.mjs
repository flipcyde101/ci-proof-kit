import { spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, realpathSync, rmdirSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { InputError, requireArray, requireRecord, requireText } from '../src/common.mjs';

const SHELL_LANGUAGES = new Set(['sh', 'bash', 'zsh', 'shell', 'powershell', 'pwsh', 'cmd', 'console']);

export const ALLOWLISTED_NODE_COMMANDS = Object.freeze({
  'node --version': ['--version'],
  'node -v': ['-v'],
  'node --help': ['--help'],
  'node -h': ['-h'],
});

export function normalizeCommand(command) {
  return String(command).replace(/\r\n/g, '\n').trim();
}

export function isAllowlistedCommand(command) {
  return Object.hasOwn(ALLOWLISTED_NODE_COMMANDS, normalizeCommand(command));
}

function parseCommentDirective(lineText) {
  const match = /^\s*<!--\s*(?:readme-rehearsal|rehearsal|rehearse)\b(?:\s*:\s*([A-Za-z0-9_.-]+)|\s+id\s*=\s*["']?([A-Za-z0-9_.-]+)["']?)?\s*-->\s*$/i.exec(lineText);
  if (!match) return null;
  return { optedIn: true, id: match[1] ?? match[2] ?? null };
}

function parseInfoString(info) {
  const trimmed = info.trim();
  if (!trimmed) return { language: '', optedIn: false, id: null };

  const tokens = trimmed.replace(/[{},]/g, ' ').split(/\s+/).filter(Boolean);
  const rawLanguage = tokens[0].replace(/^(?:\.|language-|lang-)/i, '');
  const language = rawLanguage.replace(/^rehearsal.*$/i, '').toLowerCase() || rawLanguage.toLowerCase();
  let optedIn = false;
  let id = null;

  for (const token of tokens) {
    if (/^rehears(?:al|e)$/i.test(token)) {
      optedIn = true;
      continue;
    }
    const colonMatch = /^rehears(?:al|e):([A-Za-z0-9_.-]+)$/i.exec(token);
    if (colonMatch) {
      optedIn = true;
      id = colonMatch[1];
      continue;
    }
    const idMatch = /^id=["']?([A-Za-z0-9_.-]+)["']?$/i.exec(token);
    if (idMatch) {
      id = idMatch[1];
    }
  }

  return { language, optedIn, id };
}

export const POWERSHELL_FENCE_LANGUAGES = Object.freeze(['powershell', 'pwsh', 'ps1', 'psm1', 'ps', 'posh', 'powershell-core']);

export function extractShellBlocks(markdown, extraLanguages = []) {
  const extra = new Set(extraLanguages);
  const lines = markdown.split(/\r?\n/);
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[i]);
    if (!fenceMatch) {
      i += 1;
      continue;
    }

    const fenceChar = fenceMatch[1][0];
    const fenceLen = fenceMatch[1].length;
    const infoParsed = parseInfoString(fenceMatch[2]);
    const fenceLine = i + 1;

    let directive = null;
    if (i > 0) directive = parseCommentDirective(lines[i - 1]);

    const bodyLines = [];
    let j = i + 1;
    let closed = false;
    while (j < lines.length) {
      const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRe.test(lines[j])) {
        closed = true;
        break;
      }
      bodyLines.push({ line: j + 1, text: lines[j] });
      j += 1;
    }

    const isShell = SHELL_LANGUAGES.has(infoParsed.language) || extra.has(infoParsed.language);
    const optedIn = infoParsed.optedIn || Boolean(directive?.optedIn);
    const id = infoParsed.id ?? directive?.id ?? null;

    if (isShell || optedIn) {
      const nonEmpty = bodyLines.filter(entry => entry.text.trim().length > 0);
      const commandLine = nonEmpty.length > 0 ? nonEmpty[0].line : fenceLine + 1;
      const command = nonEmpty.map(entry => entry.text.trim()).join('\n');
      blocks.push({
        id,
        language: infoParsed.language || 'unknown',
        optedIn,
        closed,
        fenceLine,
        line: commandLine,
        command,
        normalizedCommand: normalizeCommand(command),
        allowlisted: isAllowlistedCommand(command),
      });
    }

    i = closed ? j + 1 : lines.length;
  }

  return blocks;
}

export function rehearseAllowlist({ markdown, scratchRoot } = {}) {
  const text = requireText(markdown, 'markdown');
  const rootText = requireText(scratchRoot, 'scratchRoot', 4096).trim();
  if (!isAbsolute(rootText)) throw new InputError('Supply an absolute task-owned scratchRoot.');
  const stat = lstatSync(rootText);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new InputError('scratchRoot must be a regular directory.');
  const baseDir = realpathSync(rootText);

  const blocks = extractShellBlocks(text);
  const scratchDir = mkdtempSync(join(baseDir, 'readme-rehearsal-'));
  if (dirname(realpathSync(scratchDir)) !== baseDir) throw new InputError('Scratch directory identity changed.');
  const observations = [];
  const skipped = [];

  try {
    for (const block of blocks) {
      if (!block.optedIn) {
        skipped.push({ id: block.id, line: block.line, command: block.command, executed: false, reason: 'not-opted-in' });
        continue;
      }
      if (!block.allowlisted || !block.closed) {
        skipped.push({
          id: block.id,
          line: block.line,
          command: block.command,
          executed: false,
          reason: block.closed ? 'not-allowlisted' : 'unclosed-fence',
        });
        continue;
      }

      const args = ALLOWLISTED_NODE_COMMANDS[block.normalizedCommand];
      const child = spawnSync(process.execPath, args, {
        cwd: scratchDir,
        shell: false,
        windowsHide: true,
        env: {
          TEMP: scratchDir,
          TMP: scratchDir,
          ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
        },
        encoding: 'utf8',
        timeout: 5000,
      });

      observations.push({
        id: block.id ?? block.normalizedCommand,
        command: block.command,
        exit: child.status ?? 1,
        output: `${child.stdout ?? ''}${child.stderr ?? ''}`,
        line: block.line,
        executed: true,
      });
    }
  } finally {
    rmdirSync(scratchDir);
  }

  return {
    observations,
    skipped,
    allowlistedCommands: Object.keys(ALLOWLISTED_NODE_COMMANDS),
  };
}

const POWERSHELL_LANGUAGES = new Set(POWERSHELL_FENCE_LANGUAGES);

function parseEdition(value, label) {
  const text = requireText(value, label, 32).trim().toLowerCase();
  if (text === 'desktop') return 'Desktop';
  if (text === 'core') return 'Core';
  throw new InputError(label + " must be 'Desktop' or 'Core'.");
}

function parseVersion(value, label) {
  const text = requireText(value, label, 64).trim();
  const match = /^(\d+)\.(\d+)(?:\.\d+)?/.exec(text);
  if (!match) throw new InputError(label + ' must look like 5.1 or 7.4.2.');
  return { text, major: Number(match[1]), minor: Number(match[2]) };
}

function versionLessThan(left, right) {
  return left.major !== right.major ? left.major < right.major : left.minor < right.minor;
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Static text check against a supplied contract. Never runs the snippet or any PowerShell.
function evaluatePowerShellCompat(input, blocks) {
  let environment = null;
  if (input.powershell !== undefined) {
    const rec = requireRecord(input.powershell, 'powershell');
    environment = {
      edition: parseEdition(rec.edition, 'powershell.edition'),
      version: parseVersion(rec.version, 'powershell.version'),
      recorded: rec.recorded === true,
    };
  }
  const rawContracts = input.typeContracts === undefined ? [] : requireArray(input.typeContracts, 'typeContracts', 256);
  const contracts = rawContracts.map((item, idx) => {
    const rec = requireRecord(item, `typeContracts[${idx}]`);
    const type = requireText(rec.type, `typeContracts[${idx}].type`, 256).trim();
    const member = requireText(rec.member, `typeContracts[${idx}].member`, 256).trim();
    if (!type || !member) throw new InputError(`typeContracts[${idx}] requires non-empty type and member.`);
    const requiredEdition = parseEdition(rec.requiredEdition, `typeContracts[${idx}].requiredEdition`);
    const minVersion = parseVersion(rec.minVersion, `typeContracts[${idx}].minVersion`);
    const nativePrerequisite = requireText(rec.nativePrerequisite, `typeContracts[${idx}].nativePrerequisite`, 512).trim();
    if (!nativePrerequisite) throw new InputError(`typeContracts[${idx}].nativePrerequisite must be non-empty text.`);
    const typePattern = escapeRegExp(type.replace(/^System\./i, '')).replace(/\\\./g, '\\s*\\.\\s*');
    const pattern = new RegExp(`\\[\\s*(?:System\\s*\\.\\s*)?${typePattern}\\s*\\]\\s*::\\s*${escapeRegExp(member)}\\b`, 'i');
    return { type, member, requiredEdition, minVersion, nativePrerequisite, prerequisiteObserved: rec.prerequisiteObserved === true, pattern };
  });

  const findings = [];
  for (const block of blocks) {
    if (!POWERSHELL_LANGUAGES.has(block.language)) continue;
    const commandLines = block.command.split('\n');
    for (const contract of contracts) {
      const hit = commandLines.findIndex(text => contract.pattern.test(text));
      if (hit < 0) continue;
      let verdict;
      let reason;
      if (!environment || !environment.recorded) {
        verdict = 'unknown';
        reason = 'environment-not-recorded';
      } else if (
        environment.edition !== contract.requiredEdition ||
        versionLessThan(environment.version, contract.minVersion)
      ) {
        verdict = 'incompatible';
        reason = 'recorded-environment-below-minimum';
      } else if (!contract.prerequisiteObserved) {
        verdict = 'unknown';
        reason = 'native-prerequisite-unobserved';
      } else {
        verdict = 'compatible';
        reason = null;
      }
      findings.push({
        id: block.id,
        fenceLine: block.fenceLine,
        line: block.line,
        snippetLine: hit + 1,
        type: contract.type,
        member: contract.member,
        verdict,
        reason,
        minimum: { edition: contract.requiredEdition, version: contract.minVersion.text },
        nativePrerequisite: contract.nativePrerequisite,
        prerequisiteObserved: contract.prerequisiteObserved,
      });
    }
  }

  const status = findings.some(f => f.verdict === 'incompatible')
    ? 'blocked'
    : findings.some(f => f.verdict === 'unknown')
      ? 'unknown'
      : findings.length === 0
        ? 'no-match'
        : 'ready';
  return {
    executed: false,
    status,
    consequentialExecutionAllowed: status === 'ready' || status === 'no-match',
    environment: environment && { edition: environment.edition, version: environment.version.text, recorded: environment.recorded },
    findings,
  };
}

export function analyze(input) {
  requireRecord(input);
  const markdown = requireText(input.markdown, 'markdown');
  const rawObservations = input.observations === undefined ? [] : requireArray(input.observations, 'observations', 2048);
  const rawExpected = input.expected === undefined ? [] : requireArray(input.expected, 'expected', 2048);

  const observationsById = new Map();
  const observationsByCommand = new Map();
  const observations = rawObservations.map((item, idx) => {
    const rec = requireRecord(item, `observations[${idx}]`);
    const id = requireText(rec.id, `observations[${idx}].id`, 256).trim();
    const command = requireText(rec.command, `observations[${idx}].command`, 4096);
    const output = requireText(rec.output, `observations[${idx}].output`, 1_048_576);
    if (!id || !command.trim()) {
      throw new InputError(`observations[${idx}] requires non-empty id and command.`);
    }
    if (!Number.isInteger(rec.exit)) {
      throw new InputError(`observations[${idx}].exit must be an integer.`);
    }
    if (observationsById.has(id)) {
      throw new InputError(`Duplicate observation id '${id}'.`);
    }
    const obs = { id, command, normalizedCommand: normalizeCommand(command), exit: rec.exit, output };
    observationsById.set(id, obs);
    if (!observationsByCommand.has(obs.normalizedCommand)) {
      observationsByCommand.set(obs.normalizedCommand, obs);
    }
    return obs;
  });

  const expectationsById = new Map();
  const expected = rawExpected.map((item, idx) => {
    const rec = requireRecord(item, `expected[${idx}]`);
    const id = requireText(rec.id, `expected[${idx}].id`, 256).trim();
    const contains = requireText(rec.contains, `expected[${idx}].contains`, 65_536);
    if (!id || !contains) {
      throw new InputError(`expected[${idx}] requires non-empty id and contains.`);
    }
    let expectedExit = 0;
    if (rec.exit !== undefined) {
      if (!Number.isInteger(rec.exit)) throw new InputError(`expected[${idx}].exit must be an integer.`);
      expectedExit = rec.exit;
    }
    const entry = { id, contains, exit: expectedExit };
    const bucket = expectationsById.get(id) ?? [];
    bucket.push(entry);
    expectationsById.set(id, bucket);
    return entry;
  });

  const allBlocks = extractShellBlocks(markdown);
  const optedInBlocks = allBlocks.filter(b => b.optedIn);
  const skippedBlocks = allBlocks
    .filter(b => !b.optedIn)
    .map(b => ({
      language: b.language,
      fenceLine: b.fenceLine,
      line: b.line,
      executed: false,
      reason: 'not-opted-in',
    }));

  const matchedObservationIds = new Set();
  const matchedExpectationIds = new Set();

  const examples = optedInBlocks.map((block, idx) => {
    const obs = block.id
      ? observationsById.get(block.id)
      : observationsByCommand.get(block.normalizedCommand);

    if (!block.closed) {
      return {
        index: idx,
        id: block.id,
        language: block.language,
        fenceLine: block.fenceLine,
        line: block.line,
        command: block.command,
        allowlisted: block.allowlisted,
        status: 'failed',
        reason: 'unclosed-fence',
        observedExit: null,
        missingContains: [],
      };
    }

    if (!block.command.trim()) {
      return {
        index: idx,
        id: block.id,
        language: block.language,
        fenceLine: block.fenceLine,
        line: block.line,
        command: block.command,
        allowlisted: false,
        status: 'unrun',
        reason: 'empty-command',
        observedExit: null,
        missingContains: [],
      };
    }

    if (!obs) {
      return {
        index: idx,
        id: block.id,
        language: block.language,
        fenceLine: block.fenceLine,
        line: block.line,
        command: block.command,
        allowlisted: block.allowlisted,
        status: 'unrun',
        reason: 'missing-observation',
        observedExit: null,
        missingContains: [],
      };
    }

    matchedObservationIds.add(obs.id);
    const expKey = block.id ?? obs.id;
    const checks = expectationsById.get(expKey) ?? [];
    if (checks.length > 0) matchedExpectationIds.add(expKey);

    if (obs.normalizedCommand !== block.normalizedCommand) {
      return {
        index: idx,
        id: block.id ?? obs.id,
        language: block.language,
        fenceLine: block.fenceLine,
        line: block.line,
        command: block.command,
        observedCommand: obs.command,
        allowlisted: block.allowlisted,
        status: 'failed',
        reason: 'command-mismatch',
        observedExit: obs.exit,
        missingContains: [],
      };
    }

    const allowedExits = checks.length > 0 ? [...new Set(checks.map(c => c.exit))] : [0];
    if (!allowedExits.includes(obs.exit)) {
      return {
        index: idx,
        id: block.id ?? obs.id,
        language: block.language,
        fenceLine: block.fenceLine,
        line: block.line,
        command: block.command,
        allowlisted: block.allowlisted,
        status: 'failed',
        reason: 'exit-mismatch',
        expectedExit: allowedExits[0],
        observedExit: obs.exit,
        missingContains: [],
      };
    }

    const missingContains = checks
      .map(c => c.contains)
      .filter(snippet => !obs.output.includes(snippet));

    if (missingContains.length > 0) {
      return {
        index: idx,
        id: block.id ?? obs.id,
        language: block.language,
        fenceLine: block.fenceLine,
        line: block.line,
        command: block.command,
        allowlisted: block.allowlisted,
        status: 'failed',
        reason: 'output-mismatch',
        observedExit: obs.exit,
        missingContains,
      };
    }

    return {
      index: idx,
      id: block.id ?? obs.id,
      language: block.language,
      fenceLine: block.fenceLine,
      line: block.line,
      command: block.command,
      allowlisted: block.allowlisted,
      status: 'passed',
      reason: null,
      observedExit: obs.exit,
      missingContains: [],
    };
  });

  const unmatchedObservations = observations
    .filter(obs => !matchedObservationIds.has(obs.id))
    .map(obs => ({ id: obs.id, command: obs.command }));
  const unmatchedExpectations = expected
    .filter(exp => !matchedExpectationIds.has(exp.id))
    .map(exp => ({ id: exp.id, contains: exp.contains }));

  const counts = {
    optedIn: examples.length,
    passed: examples.filter(e => e.status === 'passed').length,
    failed: examples.filter(e => e.status === 'failed').length,
    unrun: examples.filter(e => e.status === 'unrun').length,
    skippedArbitrary: skippedBlocks.length,
  };

  let status = 'passed';
  if (counts.failed > 0) status = 'failed';
  else if (counts.unrun > 0 || counts.optedIn === 0) status = 'unrun';

  const powershellCompat =
    input.powershell === undefined && input.typeContracts === undefined
      ? undefined
      : evaluatePowerShellCompat(input, extractShellBlocks(markdown, POWERSHELL_FENCE_LANGUAGES));
  const compatNote = powershellCompat
    ? ` PowerShell compatibility ${powershellCompat.status}: ${powershellCompat.findings.length} type finding(s), none executed.`
    : '';

  return {
    ...(powershellCompat ? { powershellCompat } : {}),
    summary: `README rehearsal ${status}: ${counts.passed} passed, ${counts.failed} failed, ${counts.unrun} unrun (${counts.skippedArbitrary} arbitrary shell block(s) skipped).${compatNote}`,
    status,
    executed: false,
    counts,
    examples,
    skippedBlocks,
    unmatchedObservations,
    unmatchedExpectations,
  };
}
