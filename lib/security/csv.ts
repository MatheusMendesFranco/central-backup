/** Quote cells and force potential spreadsheet formulas to be interpreted as text. */
export function csvCell(value: unknown): string {
  const text = String(value ?? "");
  const neutralized = /^[\s\u0000-\u001f]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text) ? `'${text}` : text;
  return `"${neutralized.replaceAll('"', '""')}"`;
}
