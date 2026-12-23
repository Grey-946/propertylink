export function normalizeTanzaniaPhone(
  phone: string,
): string | null {
  const cleaned = phone.replace(/[\s()-]/g, "");

  let normalized: string;

  if (/^0[67]\d{8}$/.test(cleaned)) {
    normalized = "+255" + cleaned.slice(1);
  } else if (/^255[67]\d{8}$/.test(cleaned)) {
    normalized = "+" + cleaned;
  } else if (/^\+255[67]\d{8}$/.test(cleaned)) {
    normalized = cleaned;
  } else {
    return null;
  }

  return normalized;
}