/** Add the decimal representations stored in Sheets without rounding to cents or binary-sum noise. */
export function sumTips(values: readonly (number | null)[]): string {
  const parts = values.map(value => {
    const [coefficient, exponent = '0'] = String(value ?? 0).split('e');
    const [whole, fraction = ''] = coefficient.split('.');
    const scale = fraction.length - Number(exponent);
    return { digits: (whole + fraction) + '0'.repeat(Math.max(0, -scale)), scale: Math.max(0, scale) };
  });
  const scale = parts.reduce((maximum, part) => Math.max(maximum, part.scale), 0);
  let total = '0';
  for (const part of parts) {
    const digits = part.digits + '0'.repeat(scale - part.scale);
    let carry = 0;
    let next = '';
    for (let i = total.length - 1, j = digits.length - 1; i >= 0 || j >= 0 || carry; i--, j--) {
      const digit = Number(total[i] ?? 0) + Number(digits[j] ?? 0) + carry;
      next = String(digit % 10) + next;
      carry = Math.floor(digit / 10);
    }
    total = next;
  }
  total = total.padStart(scale + 1, '0');
  const whole = (scale ? total.slice(0, -scale) : total).replace(/^0+(?=\d)/, '');
  const fraction = scale ? total.slice(-scale).replace(/0+$/, '') : '';
  return whole + (fraction ? '.' + fraction : '');
}
