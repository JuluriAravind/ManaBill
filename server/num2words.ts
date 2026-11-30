const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
  'seventeen', 'eighteen', 'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function below1000(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds > 0) {
    parts.push(`${ONES[hundreds]} hundred`);
    if (rest > 0) parts.push('and');
  }
  if (rest > 0) {
    if (rest < 20) parts.push(ONES[rest]);
    else {
      const tens = Math.floor(rest / 10);
      const ones = rest % 10;
      parts.push(ones > 0 ? `${TENS[tens]}-${ONES[ones]}` : TENS[tens]);
    }
  }
  return parts.join(' ');
}

// Indian numbering system: crore, lakh, thousand.
export function numberToWordsIndian(value: number): string {
  const n = Math.floor(Math.abs(value));
  if (n < 20) return ONES[n];
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (crore > 0) parts.push(`${numberToWordsIndian(crore)} crore`);
  if (lakh > 0) parts.push(`${below1000(lakh)} lakh`);
  if (thousand > 0) parts.push(`${below1000(thousand)} thousand`);
  if (rest > 0) parts.push(below1000(rest));
  return parts.join(' ');
}

export function rupeesInWords(value: number): string {
  const rupees = Math.floor(value);
  const paise = Math.round((value - rupees) * 100);
  const rupeeWords = `${numberToWordsIndian(rupees)} rupee${rupees === 1 ? '' : 's'}`;
  if (paise > 0) return `${rupeeWords} and ${numberToWordsIndian(paise)} paise`;
  return rupeeWords;
}
