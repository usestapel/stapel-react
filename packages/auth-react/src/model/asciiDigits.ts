const DECIMAL = /\p{Nd}/u;

/**
 * Decimal digits of any script as ASCII; everything else is kept. Unicode lays
 * each script's digits out as a run from 0 to 9.
 */
export function asciiDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (char) => {
    const code = char.codePointAt(0) ?? 0;
    let start = code;
    while (DECIMAL.test(String.fromCodePoint(start - 1))) start -= 1;
    return String((code - start) % 10);
  });
}
