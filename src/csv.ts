/**
 * Parses delimited text (RFC 4180): quoted fields may contain the delimiter,
 * line breaks and doubled quotes. Stops after `limit` rows.
 */
export function parseCsv(text: string, delimiter = ",", limit = Infinity) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (; i < text.length && rows.length < limit; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (char === '"' && field === "") quoted = true;
    else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if ((field || row.length) && rows.length < limit) {
    row.push(field);
    rows.push(row);
  }
  return { rows, truncated: i < text.length };
}
export function delimiterFor(path: string) {
  return /\.tsv$/i.test(path) ? "\t" : ",";
}
