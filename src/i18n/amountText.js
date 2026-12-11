// An onchain amount as the owner reads numbers: their grouping and decimal sign, every digit the amount has.
// The services give amounts as decimal strings (ethers' formatUnits) that a Number would round; Intl reads a
// string as the exact decimal it writes, so nothing is lost however long it is. Trailing zeros are dropped
// ("50000.0" reads "50,000"). Anything that is not a plain decimal is shown as given.
const DECIMAL = /^-?\d+(?:\.(\d+))?$/;

export function amountText(value, locale) {
  const text = String(value ?? '').trim();
  const match = DECIMAL.exec(text);
  if (!match) return text;
  const digits = (match[1] || '').replace(/0+$/, '').length;
  return new Intl.NumberFormat(locale, { maximumFractionDigits: Math.min(digits, 100) }).format(text);
}
