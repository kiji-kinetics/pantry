const REGISTRATION_NUMBER = /^T([1-9])([0-9]{12})$/u;

export function holdsCorporateCheckDigit(registrationNumber: string): boolean {
  const match = REGISTRATION_NUMBER.exec(registrationNumber);
  if (match === null) return false;
  const [, check, body] = match;
  let sum = 0;
  for (let place = 1; place <= 12; place += 1)
    sum += Number(body![12 - place]) * (place % 2 === 0 ? 2 : 1);
  return 9 - (sum % 9) === Number(check);
}
