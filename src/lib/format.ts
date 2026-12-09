/**
 * Money shown the Nepali way: "Rs" and lakh/crore grouping (Rs 28,50,420).
 * Amounts are in rupees. Grouping is done by hand rather than with Intl, so the
 * server and every phone produce exactly the same text.
 */

const LAKH = 1_00_000;
const CRORE = 1_00_00_000;

/** "12345678" → "1,23,45,678": the last 3 digits, then groups of 2. */
function groupLakh(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ",");
  return `${rest},${last3}`;
}

function withSign(negative: boolean, text: string): string {
  return negative ? `-${text}` : text;
}

/** Rs 28,50,420. Paisa are shown (Rs 1,234.50) only when there are some. */
export function formatRs(rupees: number): string {
  const paisa = Math.round(Math.abs(rupees) * 100);
  const whole = Math.floor(paisa / 100);
  const fraction = paisa % 100;
  const text = `Rs ${groupLakh(String(whole))}${fraction ? `.${String(fraction).padStart(2, "0")}` : ""}`;
  return withSign(rupees < 0 && paisa > 0, text);
}

/** Short form for number cards: Rs 28.5 L, Rs 1.2 Cr. Below one lakh, the full amount. */
export function formatRsShort(rupees: number): string {
  const abs = Math.abs(rupees);
  if (Math.round(abs) < LAKH) return formatRs(rupees);

  const tenthsOfLakh = Math.round(abs / (LAKH / 10));
  const [unit, tenths] =
    tenthsOfLakh < 1000
      ? ["L", tenthsOfLakh]
      : ["Cr", Math.round(abs / (CRORE / 10))];

  const whole = groupLakh(String(Math.floor(tenths / 10)));
  const decimal = tenths % 10 ? `.${tenths % 10}` : "";
  return withSign(rupees < 0, `Rs ${whole}${decimal} ${unit}`);
}

/** A number card's amount, as the mockup: in full (Rs 2,85,75,000) below 100 crore, then short (Rs 120 Cr). Takes paisa. */
export function moneyCard(paisa: number): string {
  const rupees = paisa / 100;
  return Math.abs(rupees) >= 100 * CRORE ? formatRsShort(rupees) : formatRs(rupees);
}
