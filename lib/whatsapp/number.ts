export function normalizePakistaniNumber(input: string | null | undefined): string | null {
  const digits = String(input ?? "").replace(/\D/g, "");
  if (!digits) return null;
  // 03XXXXXXXXX -> 923XXXXXXXXX
  if (digits.startsWith("03") && digits.length === 11) return `92${digits.slice(1)}`;
  // 3XXXXXXXXX -> 923XXXXXXXXX
  if (digits.startsWith("3") && digits.length === 10) return `92${digits}`;
  // 923XXXXXXXXX
  if (digits.startsWith("92") && digits.length === 12) return digits;
  // +92 already stripped; 0092...
  if (digits.startsWith("0092") && digits.length === 14) return digits.slice(2);
  return null;
}

export function isValidPakistaniWhatsApp(input: string | null | undefined): boolean {
  return normalizePakistaniNumber(input) !== null;
}