/**
 * The registration numbers a French business is known by, read as the one SIREN they name.
 *
 * Teams that bill as one SIREN read one company register (companyRegister.js), so the number an owner or an agent
 * types on a contract profile decides which records a team reads. Three writings name a SIREN: the SIREN itself (nine
 * digits), a SIRET (fourteen, its first nine), and the intra-community VAT number (FR, two key characters, the SIREN).
 * The VAT number was read as no SIREN at all (review 37), which took a team out of the register it shares.
 */

// A VAT key is written with digits and capital letters, never I or O.
const KEY_CHARACTERS = "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/**
 * The SIREN of a French VAT number whose key holds, or null. A number written as a VAT number with a key that does not
 * match its SIREN names no business: one of the two was mistyped, and nothing says which.
 *   - two digits: the key is (12 + 3 x (SIREN mod 97)) mod 97;
 *   - a letter among the two: the key's value, read in base 24 or 34 by where its letter stands, must leave the same
 *     remainder by 11 as the SIREN plus one plus that value's quotient by 11.
 */
export function vatSiren(registration) {
  const m = /^FR([0-9A-HJ-NP-Z]{2})(\d{9})$/.exec(compact(registration));
  if (!m) return null;
  const [, key, siren] = m, number = Number(siren);
  if (/^\d\d$/.test(key)) return Number(key) === (12 + 3 * (number % 97)) % 97 ? siren : null;
  const first = KEY_CHARACTERS.indexOf(key[0]), second = KEY_CHARACTERS.indexOf(key[1]);
  const value = /\d/.test(key[0]) ? first * 24 + second - 10 : first * 34 + second - 100;
  return (number + 1 + Math.floor(value / 11)) % 11 === value % 11 ? siren : null;
}

/** Whether a number is written as a French VAT number, whatever its key: "FR", two characters, nine digits. */
export const writtenAsVat = (registration) => /^FR[0-9A-Z]{2}\d{9}$/.test(compact(registration));

/** The SIREN a registration number names: a SIREN, a SIRET's first nine digits, or a French VAT number's, else null. */
export function sirenOf(registration) {
  if (writtenAsVat(registration)) return vatSiren(registration);
  const digits = String(registration ?? "").replace(/\D/g, "");
  return /^\d{9}(?:\d{5})?$/.test(digits) ? digits.slice(0, 9) : null;
}

// A number as typed, without the spaces, dots and dashes people group its digits with.
function compact(registration) {
  return String(registration ?? "").toUpperCase().replace(/[\s.\u00a0\u202f-]/g, "");
}
