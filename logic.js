// Pure rules of the register (KOLCSON-DEC-004). No DOM, no storage.

export const OVERDUE_DAYS = 30;

export function localDay(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function isDay(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  return localDay(new Date(y, m - 1, d)) === value;
}

export function validateLoan({ thing, borrower, lentOn }, today) {
  const loan = {
    thing: String(thing ?? '').trim(),
    borrower: String(borrower ?? '').trim(),
    lentOn: lentOn || today,
  };
  const invalid = [];
  if (!loan.thing) invalid.push('thing');
  if (!loan.borrower) invalid.push('borrower');
  if (!isDay(loan.lentOn) || loan.lentOn > today) invalid.push('lentOn');
  return invalid.length ? { ok: false, invalid } : { ok: true, invalid, loan };
}

const isText = (value) => typeof value === 'string' && value.trim() !== '';

export function isItem(item) {
  return Boolean(item)
    && isText(item.id)
    && isText(item.thing)
    && isText(item.borrower)
    && isDay(item.lentOn)
    && (item.returnedOn === null || isDay(item.returnedOn));
}

// Counted in UTC from the calendar days, so a clock change cannot shorten a day.
function daysBetween(from, to) {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000;
}

export function isOverdue(item, today) {
  return item.returnedOn === null && daysBetween(item.lentOn, today) >= OVERDUE_DAYS;
}

// Oldest first, so the overdue loans are always on top.
export function outstanding(items) {
  return items.filter((i) => i.returnedOn === null).sort((a, b) => a.lentOn.localeCompare(b.lentOn));
}

export function history(items) {
  return items.filter((i) => i.returnedOn !== null).sort((a, b) => b.returnedOn.localeCompare(a.returnedOn));
}
