// The register as one JSON document in a key-value backend (KOLCSON-DEC-002, 004).
import { isItem, validateLoan } from './logic.js';

export const STORAGE_KEY = 'kolcsonadtam.v1';
export const SCHEMA = 1;

const serialize = (items) => JSON.stringify({ schema: SCHEMA, items });

// Used for the stored document and for a backup file alike.
function parse(text) {
  try {
    const doc = JSON.parse(text);
    if (doc?.schema !== SCHEMA || !Array.isArray(doc.items) || !doc.items.every(isItem)) return null;
    return doc.items;
  } catch (error) {
    console.error('Parsing the register failed', error);
    return null;
  }
}

export function createStore(backend, newId = () => crypto.randomUUID()) {
  // An unreadable document is reported and left as it is: writing would destroy it.
  function load() {
    try {
      const raw = backend.getItem(STORAGE_KEY);
      const items = raw === null ? [] : parse(raw);
      if (items) return { ok: true, items };
    } catch (error) {
      console.error('Reading the register failed', error);
    }
    return { ok: false, reason: 'unreadable', items: [] };
  }

  function save(items) {
    try {
      backend.setItem(STORAGE_KEY, serialize(items));
      return { ok: true, items };
    } catch (error) {
      console.error('Writing the register failed', error);
      return { ok: false, reason: 'write' };
    }
  }

  function add(input, today) {
    const checked = validateLoan(input, today);
    if (!checked.ok) return { ok: false, reason: 'invalid', invalid: checked.invalid };
    const current = load();
    if (!current.ok) return current;
    return save([...current.items, { id: newId(), ...checked.loan, returnedOn: null }]);
  }

  function change(id, edit) {
    const current = load();
    if (!current.ok) return current;
    const item = current.items.find((i) => i.id === id);
    if (!item) return { ok: false, reason: 'missing' };
    const next = edit(item);
    if (next?.invalid) return { ok: false, reason: 'invalid', invalid: next.invalid };
    return save(current.items.flatMap((i) => {
      if (i.id !== id) return [i];
      return next ? [next] : [];
    }));
  }

  function update(id, input, today) {
    return change(id, (item) => {
      const checked = validateLoan({ ...input, lentOn: input.lentOn || item.lentOn }, today);
      if (!checked.ok) return { invalid: checked.invalid };
      if (item.returnedOn && checked.loan.lentOn > item.returnedOn) return { invalid: ['lentAfterReturn'] };
      return { ...item, ...checked.loan };
    });
  }

  const markReturned = (id, today) => change(id, (item) => ({ ...item, returnedOn: today }));
  const reopen = (id) => change(id, (item) => ({ ...item, returnedOn: null }));
  const remove = (id) => change(id, () => null);

  // The text of a backup file; an unreadable store is handed out as it is.
  function backup() {
    const current = load();
    return current.ok ? serialize(current.items) : backend.getItem(STORAGE_KEY);
  }

  const readBackup = (text) => parse(text);
  const replace = (items) => save(items);

  return { load, add, update, markReturned, reopen, remove, backup, readBackup, replace };
}
