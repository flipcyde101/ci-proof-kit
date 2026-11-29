import { InputError, requireRecord, requireText } from '../src/common.mjs';

function normalizeFlags(rawFlags, sideLabel) {
  const map = new Map();
  if (Array.isArray(rawFlags)) {
    for (let i = 0; i < rawFlags.length; i += 1) {
      const item = rawFlags[i];
      if (typeof item === 'string') {
        const name = requireText(item, `${sideLabel}.flags[${i}]`, 256).trim();
        if (!name) throw new InputError(`${sideLabel}.flags[${i}] must not be empty.`);
        if (map.has(name)) throw new InputError(`Duplicate flag '${name}' in ${sideLabel}.flags.`);
        map.set(name, { type: 'flag', required: false });
      } else {
        const rec = requireRecord(item, `${sideLabel}.flags[${i}]`);
        const name = requireText(rec.name, `${sideLabel}.flags[${i}].name`, 256).trim();
        if (!name) throw new InputError(`${sideLabel}.flags[${i}].name must not be empty.`);
        if (map.has(name)) throw new InputError(`Duplicate flag '${name}' in ${sideLabel}.flags.`);
        const type = rec.type === undefined ? 'flag' : requireText(rec.type, `${sideLabel}.flags[${i}].type`, 128).trim();
        if (!type) throw new InputError(`${sideLabel}.flags[${i}].type must not be empty.`);
        if (rec.required !== undefined && typeof rec.required !== 'boolean') {
          throw new InputError(`${sideLabel}.flags[${i}].required must be a boolean.`);
        }
        map.set(name, { type, required: Boolean(rec.required) });
      }
    }
    return map;
  }

  const rec = requireRecord(rawFlags, `${sideLabel}.flags`);
  for (const [rawName, val] of Object.entries(rec)) {
    const name = rawName.trim();
    if (!name) throw new InputError(`${sideLabel}.flags contains an empty flag name.`);
    if (typeof val === 'string') {
      const type = requireText(val, `${sideLabel}.flags['${name}']`, 128).trim();
      if (!type) throw new InputError(`${sideLabel}.flags['${name}'] must not be empty.`);
      map.set(name, { type, required: false });
    } else {
      const spec = requireRecord(val, `${sideLabel}.flags['${name}']`);
      const type = spec.type === undefined ? 'flag' : requireText(spec.type, `${sideLabel}.flags['${name}'].type`, 128).trim();
      if (!type) throw new InputError(`${sideLabel}.flags['${name}'].type must not be empty.`);
      if (spec.required !== undefined && typeof spec.required !== 'boolean') {
        throw new InputError(`${sideLabel}.flags['${name}'].required must be a boolean.`);
      }
      map.set(name, { type, required: Boolean(spec.required) });
    }
  }
  return map;
}

function normalizeExitCodes(rawCodes, sideLabel) {
  const map = new Map();
  if (Array.isArray(rawCodes)) {
    for (let i = 0; i < rawCodes.length; i += 1) {
      const item = rawCodes[i];
      if (Number.isInteger(item) && item >= 0 && item <= 255) {
        const key = String(item);
        if (map.has(key)) throw new InputError(`Duplicate exit code ${key} in ${sideLabel}.exitCodes.`);
        map.set(key, 'documented');
      } else {
        const rec = requireRecord(item, `${sideLabel}.exitCodes[${i}]`);
        if (!Number.isInteger(rec.code) || rec.code < 0 || rec.code > 255) {
          throw new InputError(`${sideLabel}.exitCodes[${i}].code must be an integer from 0 to 255.`);
        }
        const key = String(rec.code);
        if (map.has(key)) throw new InputError(`Duplicate exit code ${key} in ${sideLabel}.exitCodes.`);
        const meaning = rec.meaning === undefined ? 'documented' : requireText(rec.meaning, `${sideLabel}.exitCodes[${i}].meaning`, 256).trim();
        if (!meaning) throw new InputError(`${sideLabel}.exitCodes[${i}].meaning must not be empty.`);
        map.set(key, meaning);
      }
    }
    return map;
  }

  const rec = requireRecord(rawCodes, `${sideLabel}.exitCodes`);
  for (const [rawCode, rawMeaning] of Object.entries(rec)) {
    if (!/^\d+$/.test(rawCode)) {
      throw new InputError(`${sideLabel}.exitCodes key '${rawCode}' must be a non-negative integer code.`);
    }
    const numeric = Number(rawCode);
    if (!Number.isInteger(numeric) || numeric < 0 || numeric > 255) {
      throw new InputError(`${sideLabel}.exitCodes key '${rawCode}' must be between 0 and 255.`);
    }
    const meaning = requireText(rawMeaning, `${sideLabel}.exitCodes['${rawCode}']`, 256).trim();
    if (!meaning) throw new InputError(`${sideLabel}.exitCodes['${rawCode}'] must not be empty.`);
    map.set(String(numeric), meaning);
  }
  return map;
}

function normalizeFields(rawFields, sideLabel) {
  const map = new Map();
  if (Array.isArray(rawFields)) {
    for (let i = 0; i < rawFields.length; i += 1) {
      const rec = requireRecord(rawFields[i], `${sideLabel}.fields[${i}]`);
      const name = requireText(rec.name ?? rec.path, `${sideLabel}.fields[${i}].name`, 512).trim();
      const type = requireText(rec.type, `${sideLabel}.fields[${i}].type`, 128).trim();
      if (!name || !type) throw new InputError(`${sideLabel}.fields[${i}] requires non-empty name and type.`);
      if (map.has(name)) throw new InputError(`Duplicate field '${name}' in ${sideLabel}.fields.`);
      map.set(name, type);
    }
    return map;
  }

  const rec = requireRecord(rawFields, `${sideLabel}.fields`);
  for (const [rawName, rawType] of Object.entries(rec)) {
    const name = rawName.trim();
    const type = requireText(rawType, `${sideLabel}.fields['${rawName}']`, 128).trim();
    if (!name || !type) throw new InputError(`${sideLabel}.fields['${rawName}'] requires non-empty field name and type.`);
    map.set(name, type);
  }
  return map;
}

function parseSide(side, label) {
  const rec = requireRecord(side, label);
  return {
    flags: normalizeFlags(rec.flags, label),
    exitCodes: normalizeExitCodes(rec.exitCodes, label),
    fields: normalizeFields(rec.fields, label),
  };
}

export function analyze(input) {
  requireRecord(input);
  const before = parseSide(input.before, 'before');
  const after = parseSide(input.after, 'after');

  const breaking = [];
  const additive = [];
  const unchanged = [];

  const allFlags = [...new Set([...before.flags.keys(), ...after.flags.keys()])].sort();
  for (const key of allFlags) {
    const prev = before.flags.get(key);
    const next = after.flags.get(key);
    if (prev && !next) {
      breaking.push({ surface: 'flags', kind: 'flag-removed', key, before: prev, after: null, detail: `Public flag '${key}' was removed.` });
    } else if (!prev && next) {
      if (next.required) {
        breaking.push({ surface: 'flags', kind: 'required-flag-added', key, before: null, after: next, detail: `New mandatory flag '${key}' breaks existing invocations.` });
      } else {
        additive.push({ surface: 'flags', kind: 'flag-added', key, before: null, after: next, detail: `Optional public flag '${key}' was added.` });
      }
    } else if (prev.type !== next.type || (!prev.required && next.required)) {
      breaking.push({ surface: 'flags', kind: 'flag-changed', key, before: prev, after: next, detail: `Public flag '${key}' changed contract.` });
    } else if (prev.required && !next.required) {
      additive.push({ surface: 'flags', kind: 'flag-relaxed', key, before: prev, after: next, detail: `Flag '${key}' became optional.` });
    } else {
      unchanged.push({ surface: 'flags', key, value: next });
    }
  }

  const allCodes = [...new Set([...before.exitCodes.keys(), ...after.exitCodes.keys()])].sort((a, b) => Number(a) - Number(b));
  for (const key of allCodes) {
    const prev = before.exitCodes.get(key);
    const next = after.exitCodes.get(key);
    if (prev !== undefined && next === undefined) {
      breaking.push({ surface: 'exitCodes', kind: 'exit-code-removed', key, before: prev, after: null, detail: `Exit code ${key} was removed.` });
    } else if (prev === undefined && next !== undefined) {
      additive.push({ surface: 'exitCodes', kind: 'exit-code-added', key, before: null, after: next, detail: `Exit code ${key} was added.` });
    } else if (prev !== next) {
      breaking.push({ surface: 'exitCodes', kind: 'exit-code-changed', key, before: prev, after: next, detail: `Exit code ${key} changed meaning from '${prev}' to '${next}'.` });
    } else {
      unchanged.push({ surface: 'exitCodes', key, value: next });
    }
  }

  const allFields = [...new Set([...before.fields.keys(), ...after.fields.keys()])].sort();
  for (const key of allFields) {
    const prev = before.fields.get(key);
    const next = after.fields.get(key);
    if (prev !== undefined && next === undefined) {
      breaking.push({ surface: 'fields', kind: 'field-removed', key, before: prev, after: null, detail: `JSON field '${key}' was removed.` });
    } else if (prev === undefined && next !== undefined) {
      additive.push({ surface: 'fields', kind: 'field-added', key, before: null, after: next, detail: `JSON field '${key}' (${next}) was added.` });
    } else if (prev !== next) {
      breaking.push({ surface: 'fields', kind: 'field-type-changed', key, before: prev, after: next, detail: `JSON field '${key}' changed type from '${prev}' to '${next}'.` });
    } else {
      unchanged.push({ surface: 'fields', key, value: next });
    }
  }

  const compatible = breaking.length === 0;
  const status = !compatible ? 'breaking' : additive.length > 0 ? 'compatible-additive' : 'unchanged';

  return {
    summary: compatible
      ? `Compatibility preserved (${status}): 0 breaking, ${additive.length} additive, ${unchanged.length} unchanged item(s).`
      : `Compatibility broken: ${breaking.length} breaking, ${additive.length} additive, ${unchanged.length} unchanged item(s).`,
    compatible,
    status,
    counts: {
      breaking: breaking.length,
      additive: additive.length,
      unchanged: unchanged.length,
    },
    breaking,
    additive,
    unchanged,
  };
}
