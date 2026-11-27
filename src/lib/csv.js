// Cells starting with = + - @ are run as formulas by spreadsheet apps, so
// prefix them with a quote (CSV injection).
function cell(value) {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replaceAll('"', '""')}"`;
}

// Excel drops the leading zero from 09171234567 unless the cell is a text
// formula. Only digits are kept, so nothing else can reach the formula.
export const excelText = (digits) => ({ raw: `="${String(digits).replace(/\D/g, '')}"` });

export function toCsv(header, rows) {
  const line = (cells) => cells.map((c) => (c && typeof c === 'object' && 'raw' in c ? c.raw : cell(c))).join(',');
  // The byte order mark makes Excel read the file as UTF-8 (Ñ, é).
  return '﻿' + [header, ...rows].map(line).join('\r\n') + '\r\n';
}
