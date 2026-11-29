import { InputError, requireRecord, requireText } from '../src/common.mjs';

const DEFAULT_MAX_EXCERPT_LINES = 12;
const MAX_EXCERPT_LINES = 200;
const MAX_XML_NODES = 10_000;
const MAX_XML_DEPTH = 32;

const IGNORE_LINE_RE = /^(?:\s*ok\s+\d+\b|\s*[✓✔]\s+|\s*PASS\s+|\s*#\s*(?:fail|cancelled|skipped)\s+0\b|\s*0\s+(?:failed|failures|errors)\b|\s*(?:failed|failures|errors)\s*:\s*0\b|\s*no\s+errors?\b)/i;

const LOG_FAILURE_PATTERNS = [
  {
    kind: 'test-failure',
    phaseHint: 'test',
    re: /^\s*not ok\s+\d+(?:\s*-\s*|\s+)(.+)$/,
    extract: m => ({ testCase: m[1].trim(), message: m[1].trim() }),
  },
  {
    kind: 'test-failure',
    phaseHint: 'test',
    re: /^\s*[✖×]\s+(.+)$/,
    extract: m => ({ testCase: m[1].trim(), message: m[1].trim() }),
  },
  {
    kind: 'test-suite-failure',
    phaseHint: 'test',
    re: /^\s*FAIL\s+(.+)$/,
    extract: m => ({ suite: m[1].trim(), message: `Suite failed: ${m[1].trim()}` }),
  },
  {
    kind: 'test-failure',
    phaseHint: 'test',
    re: /^\s*FAILED\s+(.+)$/,
    extract: m => ({ testCase: m[1].trim(), message: m[1].trim() }),
  },
  {
    kind: 'test-failure',
    phaseHint: 'test',
    re: /^---\s*FAIL:\s*(.+)$/,
    extract: m => ({ testCase: m[1].trim(), message: m[1].trim() }),
  },
  {
    kind: 'test-failure',
    phaseHint: 'test',
    re: /^\s*●\s+(.+)$/,
    extract: m => ({ testCase: m[1].trim(), message: m[1].trim() }),
  },
  {
    kind: 'error',
    phaseHint: null,
    re: /^\s*([A-Za-z_.$]*?(?:AssertionError|TypeError|ReferenceError|SyntaxError|RangeError|EvalError|URIError|RuntimeError|ValueError|KeyError|Error|Exception|Panic))(?:\s*\[([^\]]+)\])?:\s*(.+)$/,
    extract: m => ({ errorType: m[1], errorCode: m[2] ?? null, message: m[3].trim() }),
  },
  {
    kind: 'error',
    phaseHint: null,
    re: /^\s*(ERROR|FATAL|PANIC)(?:\[([^\]]+)\])?:\s+(.+)$/i,
    extract: m => ({ errorType: m[1].toUpperCase(), errorCode: m[2] ?? null, message: m[3].trim() }),
  },
  {
    kind: 'command-error',
    phaseHint: null,
    re: /^\s*(?:npm ERR!|ERR!)\s+(.+)$/,
    extract: m => ({ errorType: 'ERR!', message: m[1].trim() }),
  },
  {
    kind: 'exit-code',
    phaseHint: null,
    re: /\b(?:process|command|step|task|build|test)\s+(?:exited|failed)\s+(?:with\s+)?(?:exit\s+)?code\s+([1-9]\d*)\b/i,
    extract: (m, line) => ({ errorType: `exit-${m[1]}`, message: line.trim() }),
  },
];

function decodeXmlEntities(value) {
  return value.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|lt|gt|amp|quot|apos);/g, (full, entity) => {
    if (entity === 'lt') return '<';
    if (entity === 'gt') return '>';
    if (entity === 'amp') return '&';
    if (entity === 'quot') return '"';
    if (entity === 'apos') return "'";
    const codePoint = entity.startsWith('#x')
      ? Number.parseInt(entity.slice(2), 16)
      : Number.parseInt(entity.slice(1), 10);
    if (!Number.isInteger(codePoint) || codePoint <= 0 || codePoint > 0x10ffff) return full;
    return String.fromCodePoint(codePoint);
  });
}

function parseAttributes(raw) {
  const attrs = {};
  const attrRe = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = attrRe.exec(raw)) !== null) {
    attrs[match[1]] = decodeXmlEntities(match[2] ?? match[3] ?? '');
  }
  return attrs;
}

function extractLocation(text) {
  const patterns = [
    /\(([^()\r\n]+?):(\d+):(\d+)\)/,
    /\bat\s+([^\s()\r\n]+?):(\d+):(\d+)/,
    /\b([A-Za-z0-9_./\\-]+\.(?:[mc]?[jt]sx?|py|go|rs|java|rb|cs)):(\d+)(?::(\d+))?/,
  ];
  for (const re of patterns) {
    const match = re.exec(text);
    if (match) {
      return {
        file: match[1].replace(/\\/g, '/'),
        line: Number.parseInt(match[2], 10),
        column: match[3] ? Number.parseInt(match[3], 10) : null,
      };
    }
  }
  return { file: null, line: null, column: null };
}

function detectPhaseFromLine(line) {
  const lower = line.toLowerCase();
  if (/\b(cleanup|clean up|teardown|afterall|aftereach|post-test|postrun)\b/.test(lower)) return 'cleanup';
  if (/\b(running tests|test suite|vitest|jest|pytest|node --test|go test|mocha)\b/.test(lower)) return 'test';
  if (/\b(compile|compiling|building|build step|webpack|tsc|vite build)\b/.test(lower)) return 'build';
  return null;
}

function isContinuationLine(line) {
  if (!line.trim()) return false;
  if (/^\s+(?:at\s+|Expected|Received|actual|expected|operator|stack|Error|---|\.\.\.|[>|E]\s|\^|~)/i.test(line)) {
    return true;
  }
  if (/^\s{2,}\S/.test(line)) return true;
  return false;
}

function analyzeLog(text, lines, maxExcerptLines) {
  let currentPhase = null;
  let earliest = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNo = i + 1;
    const phaseUpdate = detectPhaseFromLine(line);
    if (phaseUpdate) currentPhase = phaseUpdate;

    if (!line.trim() || IGNORE_LINE_RE.test(line)) continue;

    for (const pattern of LOG_FAILURE_PATTERNS) {
      const match = pattern.re.exec(line);
      if (!match) continue;

      const extracted = pattern.extract(match, line);
      const linePhase = detectPhaseFromLine(line);
      const phase = linePhase ?? pattern.phaseHint ?? currentPhase ?? 'unknown';

      const excerptLines = [line];
      let j = i + 1;
      let inTapYaml = false;
      while (j < lines.length && excerptLines.length < maxExcerptLines) {
        const nextLine = lines[j];
        if (/^\s*---\s*$/.test(nextLine)) {
          inTapYaml = true;
          excerptLines.push(nextLine);
          j += 1;
          continue;
        }
        if (inTapYaml) {
          excerptLines.push(nextLine);
          j += 1;
          if (/^\s*\.\.\.\s*$/.test(nextLine)) inTapYaml = false;
          continue;
        }
        if (isContinuationLine(nextLine)) {
          excerptLines.push(nextLine);
          j += 1;
          continue;
        }
        break;
      }

      const endLine = lineNo + excerptLines.length - 1;
      const loc = extractLocation(excerptLines.join('\n'));
      const file = loc.file ?? (extracted.suite && /\.[A-Za-z0-9]+$/.test(extracted.suite) ? extracted.suite : null);

      earliest = {
        kind: pattern.kind,
        phase,
        errorType: extracted.errorType ?? null,
        errorCode: extracted.errorCode ?? null,
        message: extracted.message,
        sourceLines: { start: lineNo, end: endLine },
        excerpt: excerptLines,
        attribution: {
          suite: extracted.suite ?? null,
          testCase: extracted.testCase ?? null,
          file,
          line: loc.line,
          column: loc.column,
        },
      };
      break;
    }

    if (earliest) break;
  }

  if (earliest) {
    const where = earliest.attribution.testCase
      ? ` in '${earliest.attribution.testCase}'`
      : earliest.attribution.file
        ? ` at ${earliest.attribution.file}${earliest.attribution.line ? ':' + earliest.attribution.line : ''}`
        : '';
    return {
      summary: `Earliest ${earliest.phase === 'unknown' ? '' : earliest.phase + ' '}failure at lines ${earliest.sourceLines.start}-${earliest.sourceLines.end}${where}: ${earliest.message}`,
      format: 'log',
      status: 'failed',
      verdict: 'failed',
      failure: earliest,
      evidence: {
        totalLines: lines.length,
        passSignals: [],
        failureSignals: [earliest.kind],
      },
    };
  }

  const failedCountLine = lines.findIndex(line => /^\s*#\s*fail\s+0*[1-9]\d*\s*$/i.test(line));
  if (failedCountLine !== -1) {
    const lineNumber = failedCountLine + 1;
    const message = lines[failedCountLine].trim();
    return {
      summary: `Failed test count reported at line ${lineNumber}: ${message}`,
      format: 'log',
      status: 'failed',
      verdict: 'failed',
      failure: {
        kind: 'test-summary',
        phase: 'test',
        errorType: null,
        errorCode: null,
        message,
        sourceLines: { start: lineNumber, end: lineNumber },
        excerpt: [message],
        attribution: { suite: null, testCase: null, file: null, line: null, column: null },
      },
      evidence: { totalLines: lines.length, passSignals: [], failureSignals: ['test-summary'] },
    };
  }

  const passSignals = [];
  let tapTests = null;
  let tapPass = null;
  let tapFail = null;
  let tapCancelled = 0;

  for (const line of lines) {
    const tMatch = /^\s*#\s*tests\s+(\d+)\s*$/i.exec(line);
    if (tMatch) tapTests = Number.parseInt(tMatch[1], 10);
    const pMatch = /^\s*#\s*pass\s+(\d+)\s*$/i.exec(line);
    if (pMatch) tapPass = Number.parseInt(pMatch[1], 10);
    const fMatch = /^\s*#\s*fail\s+(\d+)\s*$/i.exec(line);
    if (fMatch) tapFail = Number.parseInt(fMatch[1], 10);
    const cMatch = /^\s*#\s*cancelled\s+(\d+)\s*$/i.exec(line);
    if (cMatch) tapCancelled = Number.parseInt(cMatch[1], 10);

    if (/\b([1-9]\d*)\s+passed\b/i.test(line) && !/\b([1-9]\d*)\s+failed\b/i.test(line)) {
      passSignals.push(line.trim());
    } else if (/\b(?:all tests passed|build succeeded)\b/i.test(line)) {
      passSignals.push(line.trim());
    } else if (/\b(?:process|command|step|build|test)\s+(?:exited|completed)\s+(?:with\s+)?(?:exit\s+)?code\s+0\b/i.test(line)) {
      passSignals.push(line.trim());
    } else if (/^\s*PASS\s+\S+/.test(line)) {
      passSignals.push(line.trim());
    }
  }

  const tapGreen = tapPass !== null && tapPass > 0 && tapFail === 0 && tapCancelled === 0 && (tapTests === null || tapPass <= tapTests);
  if (tapGreen) {
    passSignals.push(`# pass ${tapPass}, # fail 0`);
  }

  if (tapCancelled === 0 && (tapGreen || passSignals.length > 0)) {
    return {
      summary: `Green log: no failures found and ${passSignals.length} pass signal(s) observed.`,
      format: 'log',
      status: 'green',
      verdict: 'green',
      failure: null,
      evidence: {
        totalLines: lines.length,
        passSignals: [...new Set(passSignals)],
        failureSignals: [],
      },
    };
  }

  return {
    summary: 'Unresolved log: no supported failure or sufficient green completion evidence found.',
    format: 'log',
    status: 'unknown',
    verdict: 'unresolved',
    failure: null,
    evidence: {
      totalLines: lines.length,
      passSignals: [],
      failureSignals: [],
    },
  };
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function assertSafeXml(text) {
  let i = 0;
  let seenRootContent = false;
  let xmlDeclCount = 0;

  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt === -1) break;
    if (!seenRootContent && text.slice(i, lt).trim().length > 0) {
      seenRootContent = true;
    }

    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4);
      if (end === -1) return { malformed: true };
      i = end + 3;
      continue;
    }

    if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9);
      if (end === -1) return { malformed: true };
      seenRootContent = true;
      i = end + 3;
      continue;
    }

    if (text.startsWith('<!', lt)) {
      throw new InputError('Unsafe XML declaration rejected (DTD/ENTITY/declaration constructs are not allowed).');
    }

    if (text.startsWith('<?', lt)) {
      const end = text.indexOf('?>', lt + 2);
      if (end === -1) throw new InputError('Unsafe or unterminated XML processing instruction rejected.');
      const target = text.slice(lt + 2, end).trim();
      const isXmlDecl = /^xml(?:\s|$)/i.test(target);
      if (!isXmlDecl || xmlDeclCount > 0 || seenRootContent) {
        throw new InputError('Unsafe XML processing instruction rejected.');
      }
      xmlDeclCount += 1;
      i = end + 2;
      continue;
    }

    seenRootContent = true;
    const gt = text.indexOf('>', lt + 1);
    if (gt === -1) return { malformed: true };
    i = gt + 1;
  }

  return { malformed: false };
}

function parseJunitSubset(text) {
  const safety = assertSafeXml(text);
  if (safety.malformed) return { malformed: true };

  const stack = [];
  let nodeCount = 0;
  let seenJunitRoot = false;
  let suiteCount = 0;
  let testCaseCount = 0;
  let declaredTests = 0;
  let declaredFailures = 0;
  let declaredErrors = 0;
  const failures = [];

  let i = 0;
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt === -1) break;

    if (stack.length > 0) {
      const top = stack[stack.length - 1];
      if (top.name === 'failure' || top.name === 'error') {
        top.text += decodeXmlEntities(text.slice(i, lt));
      }
    }

    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4);
      if (end === -1) return { malformed: true };
      i = end + 3;
      continue;
    }

    if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9);
      if (end === -1) return { malformed: true };
      if (stack.length > 0) {
        const top = stack[stack.length - 1];
        if (top.name === 'failure' || top.name === 'error') {
          top.text += text.slice(lt + 9, end);
        }
      }
      i = end + 3;
      continue;
    }

    if (text.startsWith('<?', lt)) {
      const end = text.indexOf('?>', lt + 2);
      if (end === -1) return { malformed: true };
      i = end + 2;
      continue;
    }

    const gt = text.indexOf('>', lt + 1);
    if (gt === -1) return { malformed: true };

    const rawTag = text.slice(lt + 1, gt).trim();
    if (!rawTag) return { malformed: true };

    if (rawTag.startsWith('/')) {
      const closeName = rawTag.slice(1).trim().toLowerCase();
      if (stack.length === 0 || stack[stack.length - 1].name !== closeName) {
        return { malformed: true };
      }
      const popped = stack.pop();
      popped.endLine = lineNumberAt(text, gt);
      if ((popped.name === 'failure' || popped.name === 'error') && popped.inTestCase) {
        failures.push(popped);
      }
      if (popped.name === 'testcase') {
        for (const item of failures) {
          if (item.tcNode === popped) item.tcEndLine = popped.endLine;
        }
      }
      i = gt + 1;
      continue;
    }

    const selfClosing = rawTag.endsWith('/');
    const body = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
    const spaceIdx = body.search(/\s/);
    const rawName = spaceIdx === -1 ? body : body.slice(0, spaceIdx);
    const name = rawName.toLowerCase();
    if (name === 'xi:include' || rawName.toLowerCase().includes(':include')) {
      throw new InputError('Unsafe XML include directive rejected.');
    }

    nodeCount += 1;
    if (nodeCount > MAX_XML_NODES) {
      throw new InputError(`JUnit XML exceeds bounded node limit (${MAX_XML_NODES}).`);
    }

    const attrs = spaceIdx === -1 ? {} : parseAttributes(body.slice(spaceIdx + 1));
    const startLine = lineNumberAt(text, lt);

    if (name === 'testsuites' || name === 'testsuite') {
      seenJunitRoot = true;
    }
    if (name === 'testsuite') {
      suiteCount += 1;
      if (attrs.tests && /^\d+$/.test(attrs.tests)) declaredTests += Number.parseInt(attrs.tests, 10);
      if (attrs.failures && /^\d+$/.test(attrs.failures)) declaredFailures += Number.parseInt(attrs.failures, 10);
      if (attrs.errors && /^\d+$/.test(attrs.errors)) declaredErrors += Number.parseInt(attrs.errors, 10);
    }
    if (name === 'testcase') {
      seenJunitRoot = true;
      testCaseCount += 1;
    }

    const activeSuite = [...stack].reverse().find(node => node.name === 'testsuite');
    const activeTestCase = [...stack].reverse().find(node => node.name === 'testcase');

    const node = {
      name,
      attrs,
      startLine,
      endLine: startLine,
      suite: activeSuite?.attrs?.name ?? null,
      testCase: activeTestCase?.attrs?.name ?? null,
      classname: activeTestCase?.attrs?.classname ?? null,
      tcStartLine: activeTestCase?.startLine ?? startLine,
      tcEndLine: startLine,
      tcNode: activeTestCase ?? null,
      inTestCase: Boolean(activeTestCase),
      text: '',
    };

    if (selfClosing) {
      if ((name === 'failure' || name === 'error') && activeTestCase) {
        failures.push(node);
      }
    } else {
      if (stack.length + 1 > MAX_XML_DEPTH) {
        throw new InputError(`JUnit XML exceeds bounded nesting depth (${MAX_XML_DEPTH}).`);
      }
      stack.push(node);
    }

    i = gt + 1;
  }

  if (stack.length !== 0 || !seenJunitRoot) return { malformed: true };

  return {
    malformed: false,
    suiteCount,
    testCaseCount,
    declaredTests,
    declaredFailures,
    declaredErrors,
    failures,
  };
}

function analyzeJunit(text, lines, maxExcerptLines) {
  const parsed = parseJunitSubset(text);
  if (parsed.malformed) {
    return {
      summary: 'Unknown JUnit result: input is malformed or outside the bounded JUnit XML subset.',
      format: 'junit',
      status: 'unknown',
      verdict: 'unresolved',
      failure: null,
      evidence: {
        totalLines: lines.length,
        suiteCount: 0,
        testCaseCount: 0,
      },
    };
  }

  if (parsed.failures.length > 0) {
    const first = parsed.failures[0];
    const useTestCaseSpan = first.tcEndLine - first.tcStartLine + 1 <= maxExcerptLines;
    const excerptStart = useTestCaseSpan ? first.tcStartLine : first.startLine;
    const excerptEnd = useTestCaseSpan
      ? first.tcEndLine
      : Math.min(first.endLine, excerptStart + maxExcerptLines - 1);
    const excerpt = lines.slice(excerptStart - 1, excerptEnd);
    const message = (first.attrs.message ?? first.text.trim().split(/\r?\n/)[0] ?? `${first.name} reported`).trim();
    const loc = extractLocation(first.text);

    return {
      summary: `Earliest JUnit ${first.name} at lines ${excerptStart}-${excerptEnd}${first.testCase ? ` in '${first.testCase}'` : ''}: ${message}`,
      format: 'junit',
      status: 'failed',
      verdict: 'failed',
      failure: {
        kind: first.name,
        phase: 'test',
        errorType: first.attrs.type ?? first.name,
        errorCode: null,
        message,
        sourceLines: { start: excerptStart, end: excerptEnd },
        excerpt,
        attribution: {
          suite: first.suite,
          testCase: first.testCase,
          classname: first.classname,
          file: loc.file,
          line: loc.line,
          column: loc.column,
        },
      },
      evidence: {
        totalLines: lines.length,
        suiteCount: parsed.suiteCount,
        testCaseCount: parsed.testCaseCount,
        failureCount: parsed.failures.length,
      },
    };
  }

  if (parsed.declaredFailures > 0 || parsed.declaredErrors > 0) {
    return {
      summary: 'Unresolved JUnit result: suite attributes report failures or errors without any failure detail element.',
      format: 'junit',
      status: 'unknown',
      verdict: 'unresolved',
      failure: null,
      evidence: {
        totalLines: lines.length,
        suiteCount: parsed.suiteCount,
        testCaseCount: parsed.testCaseCount,
        declaredFailures: parsed.declaredFailures,
        declaredErrors: parsed.declaredErrors,
      },
    };
  }

  if (parsed.testCaseCount > 0 || parsed.declaredTests > 0) {
    const total = Math.max(parsed.testCaseCount, parsed.declaredTests);
    return {
      summary: `Green JUnit report: ${total} test case(s), 0 failures.`,
      format: 'junit',
      status: 'green',
      verdict: 'green',
      failure: null,
      evidence: {
        totalLines: lines.length,
        suiteCount: parsed.suiteCount,
        testCaseCount: parsed.testCaseCount,
        declaredTests: parsed.declaredTests,
      },
    };
  }

  return {
    summary: 'Unresolved JUnit result: zero test cases observed.',
    format: 'junit',
    status: 'unknown',
    verdict: 'unresolved',
    failure: null,
    evidence: {
      totalLines: lines.length,
      suiteCount: parsed.suiteCount,
      testCaseCount: 0,
    },
  };
}

export function analyze(input) {
  requireRecord(input);
  const format = requireText(input.format, 'format', 16).trim().toLowerCase();
  if (format !== 'log' && format !== 'junit') {
    throw new InputError("format must be 'log' or 'junit'.");
  }
  const text = requireText(input.text, 'text', 1_048_576);
  let maxExcerptLines = DEFAULT_MAX_EXCERPT_LINES;
  if (input.maxExcerptLines !== undefined) {
    if (!Number.isInteger(input.maxExcerptLines) || input.maxExcerptLines < 1 || input.maxExcerptLines > MAX_EXCERPT_LINES) {
      throw new InputError(`maxExcerptLines must be an integer from 1 to ${MAX_EXCERPT_LINES}.`);
    }
    maxExcerptLines = input.maxExcerptLines;
  }

  const lines = text.split(/\r?\n/);
  if (!text.trim()) {
    return {
      summary: 'Unresolved input: supplied text is empty.',
      format,
      status: 'unknown',
      verdict: 'unresolved',
      failure: null,
      evidence: {
        totalLines: text === '' ? 0 : lines.length,
      },
    };
  }

  return format === 'junit'
    ? analyzeJunit(text, lines, maxExcerptLines)
    : analyzeLog(text, lines, maxExcerptLines);
}
