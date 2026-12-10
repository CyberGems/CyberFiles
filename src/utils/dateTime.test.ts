import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDateTimeForDisplay, formatIsoWithOffset, formatLocalDateTime } from './dateTime';

// A fixed instant, so the tests do not depend on when they run.
const instant = new Date(2026, 9, 31, 8, 20, 39).getTime(); // 31 Oct 2026, 08:20:39 local

test('a missing or unusable timestamp formats as an empty string', () => {
  for (const value of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(formatLocalDateTime(value), '', `${String(value)} must be empty`);
    assert.equal(formatIsoWithOffset(value), '', `${String(value)} must be empty`);
  }
  // A value outside the Date range makes an invalid Date, which must not print NaN.
  assert.equal(formatLocalDateTime(8.64e15 + 1), '');
  assert.equal(formatIsoWithOffset(8.64e15 + 1), '');
});

test('the internal format is sortable: year first, zero padded', () => {
  assert.equal(formatLocalDateTime(new Date(2026, 0, 5, 9, 7).getTime()), '2026-01-05 09:07');
  assert.equal(formatLocalDateTime(new Date(2026, 11, 25, 23, 59).getTime()), '2026-12-25 23:59');
  // Sorting these as strings is what the list relies on.
  const january = formatLocalDateTime(new Date(2026, 0, 5).getTime());
  const october = formatLocalDateTime(new Date(2026, 9, 5).getTime());
  assert.ok(january < october, 'a January date sorts before an October date');
});

test('the ISO format carries the local offset, not a Z', () => {
  const iso = formatIsoWithOffset(instant);
  assert.match(iso, /^2026-10-31T08:20:39[+-]\d{2}:\d{2}$/);
  assert.equal(iso.endsWith('Z'), false, 'a Z would claim UTC, which this is not');
  // The offset matches what the runtime says for this instant.
  const expectedMinutes = -new Date(instant).getTimezoneOffset();
  const sign = expectedMinutes >= 0 ? '+' : '-';
  const absolute = Math.abs(expectedMinutes);
  const expected = `${sign}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}`;
  assert.ok(iso.endsWith(expected), `expected ${expected} in ${iso}`);
});

test('the ISO format round-trips back to the same instant', () => {
  assert.equal(new Date(formatIsoWithOffset(instant)).getTime(), instant);
});

test('universal mode returns the ISO form', () => {
  assert.equal(formatDateTimeForDisplay(instant, undefined, 'universal', 'en'), formatIsoWithOffset(instant));
});

test('a missing timestamp falls back to parsing the saved string', () => {
  // The pane passes the stored `modifiedDate` when the millisecond value is absent.
  const displayed = formatDateTimeForDisplay(undefined, '2026-10-31 08:20', 'universal', 'en');
  assert.ok(displayed.startsWith('2026-10-31T08:20'));
});

test('with no timestamp and no usable fallback, the raw string is kept', () => {
  assert.equal(formatDateTimeForDisplay(undefined, 'not a date', 'application', 'en'), 'not a date');
  assert.equal(formatDateTimeForDisplay(undefined, undefined, 'application', 'en'), '');
});

test('application mode describes a recent time relatively', () => {
  const fiveMinutesAgo = Date.now() - 5 * 60 * 1000;
  const relative = formatDateTimeForDisplay(fiveMinutesAgo, undefined, 'application', 'en');
  // Intl wording differs by runtime, so assert the shape rather than the text.
  assert.match(relative, /\d+/, `expected a relative phrase, got ${relative}`);
  assert.equal(relative.includes('202'), false, 'a recent time is not rendered as a date');

  // Right now, Intl.RelativeTimeFormat returns a word ("now"), not "0 seconds ago".
  const justNow = formatDateTimeForDisplay(Date.now(), undefined, 'application', 'en');
  assert.ok(justNow.length > 0);
  assert.equal(justNow.includes('202'), false, 'the sub-minute case is also relative');
});

test('application mode falls back to a date once the offset exceeds a day', () => {
  const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000;
  const formatted = formatDateTimeForDisplay(twoDaysAgo, undefined, 'application', 'en');
  assert.match(formatted, /202\d/, `expected a date, got ${formatted}`);
});

test('the relative phrase is localized, the forced modes are not', () => {
  const recent = Date.now() - 30 * 60 * 1000;
  const english = formatDateTimeForDisplay(recent, undefined, 'application', 'en');
  const spanish = formatDateTimeForDisplay(recent, undefined, 'application', 'es');
  // Both are relative, and they are not the same string: the language is used.
  assert.match(english, /\d/);
  assert.match(spanish, /\d/);
  assert.notEqual(english, spanish);

  // Universal output is a fixed format in every language.
  for (const language of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
    assert.equal(formatDateTimeForDisplay(instant, undefined, 'universal', language), formatIsoWithOffset(instant));
  }
});

test('system mode follows the environment locale instead of the interface one', () => {
  const system = formatDateTimeForDisplay(instant, undefined, 'system', 'ja');
  const withOtherLanguage = formatDateTimeForDisplay(instant, undefined, 'system', 'en');
  // The language argument is ignored here by design: `undefined` locale means the OS one.
  assert.equal(system, withOtherLanguage);
  assert.match(system, /2026/);
});
