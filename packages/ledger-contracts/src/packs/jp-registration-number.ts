// The registration number of a qualified invoice issuer of Japan (適格請求書
// 発行事業者の登録番号): "T" and 13 digits. A company's 13 digits are its
// corporate number (法人番号), whose first digit is a check digit (検査用数字).
// The National Tax Agency gives a sole proprietor 13 digits that are no
// corporate number, and states no check digit for them; the Web-API checks
// only "T" and 13 digits.

const REGISTRATION_NUMBER = /^T([1-9])([0-9]{12})$/u;

/**
 * Whether the 13 digits of a T-number hold the check digit of a corporate
 * number: 9 less the remainder, divided by 9, of the sum of the other 12
 * digits, each counted from the right and the even places doubled. NTA's own
 * number 7000012050002 holds it. A number that fails it can still be a sole
 * proprietor's, so a failure is a reason to look, not a refusal.
 */
export function holdsCorporateCheckDigit(registrationNumber: string): boolean {
  const match = REGISTRATION_NUMBER.exec(registrationNumber);
  if (match === null) return false;
  const [, check, body] = match;
  let sum = 0;
  for (let place = 1; place <= 12; place += 1)
    sum += Number(body![12 - place]) * (place % 2 === 0 ? 2 : 1);
  return 9 - (sum % 9) === Number(check);
}
