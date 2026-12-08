const digitsOf = (value: string | null | undefined) => (value || '').replace(/\D/g, '');

/**
 * Comparable identity of a phone number. Brazilian numbers are stored with and without
 * the country code and the mobile "9", so they compare by area code + last eight digits.
 */
export function phoneMatchKey(value: string | null | undefined) {
  let digits = digitsOf(value);
  if (digits.length >= 12 && digits.startsWith('55')) digits = digits.slice(2);
  if (digits.length === 10 || digits.length === 11) return `${digits.slice(0, 2)}:${digits.slice(-8)}`;
  return digits.length >= 8 ? digits.slice(-10) : '';
}

/** The part sent to the contacts search: wide enough to find every stored variant of the number. */
export function phoneSearchDigits(value: string | null | undefined) {
  const digits = digitsOf(value);
  return digits.length >= 8 ? digits.slice(-8) : '';
}

export function samePhoneNumber(a: string | null | undefined, b: string | null | undefined) {
  const left = phoneMatchKey(a);
  return Boolean(left) && left === phoneMatchKey(b);
}
