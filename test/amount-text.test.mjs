import test from 'node:test';
import assert from 'node:assert/strict';
import { amountText } from '../src/i18n/amountText.js';

// A claimable balance or a stake is read in the owner's number format, and never rounded: the services give amounts
// as decimal strings longer than a Number holds, and a reward shown short of what the contract pays is untrue.
const spaced = (text) => text.replace(/[  ]/g, ' ');

test('an amount keeps every digit, grouped and pointed as the owner writes numbers', () => {
  const avalon = '123456789012345678901.234567890123456789';
  assert.equal(amountText(avalon, 'en'), '123,456,789,012,345,678,901.234567890123456789');
  assert.equal(spaced(amountText(avalon, 'fr')), '123 456 789 012 345 678 901,234567890123456789');
  assert.equal(amountText(avalon, 'es'), '123.456.789.012.345.678.901,234567890123456789');
  assert.equal(spaced(amountText(avalon, 'ru')), '123 456 789 012 345 678 901,234567890123456789');
});

test('trailing zeros go, whole amounts read whole, and what is not a decimal is shown as given', () => {
  assert.equal(spaced(amountText('50000.0', 'fr')), '50 000');
  assert.equal(amountText('1.250', 'en'), '1.25');
  assert.equal(amountText(1000, 'ja'), '1,000');
  assert.equal(amountText('0.0', 'en'), '0');
  assert.equal(amountText('—', 'en'), '—');
  assert.equal(amountText('1e21', 'en'), '1e21');
});
