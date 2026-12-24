// Pure helpers for the Data and Git Graph panels (no DOM, so they can be tested).

// CSV/TSV -> rows of cells. Each cell keeps where it sits in the text, so an edit replaces only that cell.
export function parseCsv(text, delim) {
  const rows = [];
  let row = [], i = 0;
  const n = text.length;
  while (i < n || row.length) {
    const s = i;
    let v = '';
    if (text[i] === '"') {
      i++;
      while (i < n) {
        if (text[i] === '"') { if (text[i + 1] === '"') { v += '"'; i += 2; continue; } i++; break; }
        v += text[i++];
      }
    }
    while (i < n && text[i] !== delim && text[i] !== '\n') v += text[i++];
    row.push({ v, s, e: i });
    if (text[i] === delim) { i++; if (i >= n) row.push({ v: '', s: i, e: i }); else continue; }
    rows.push({ cells: row, end: i });
    row = [];
    i++;
  }
  return rows;
}

export const csvEncode = (v, delim) => (v.includes(delim) || /["\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);

export function csvSet(text, row, col, value, delim) {
  const c = row.cells[col], enc = csvEncode(value, delim);
  if (c) return text.slice(0, c.s) + enc + text.slice(c.e);
  return text.slice(0, row.end) + delim.repeat(col - row.cells.length + 1) + enc + text.slice(row.end); // short row
}

const num = (v) => (v !== null && String(v).trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : null);

// Filter text: "abc" contains, "=abc" equals, ">5", "<5".
export function matches(value, filter) {
  if (!filter) return true;
  const v = String(value === null || value === undefined ? '' : value);
  const op = filter[0], rest = filter.slice(1);
  if (op === '=') return v === rest;
  if ((op === '>' || op === '<') && num(rest) !== null) return num(v) !== null && (op === '>' ? num(v) > num(rest) : num(v) < num(rest));
  return v.toLowerCase().includes(filter.toLowerCase());
}

export function compare(a, b) {
  const x = num(a), y = num(b);
  if (x !== null && y !== null) return x - y;
  return String(a === null ? '' : a).localeCompare(String(b === null ? '' : b), undefined, { numeric: true });
}

// Commits (newest first, { hash, parents }) -> for each row: its lane and the line segments to draw.
export function graphLanes(commits) {
  let lanes = [];
  const free = () => { const i = lanes.indexOf(null); if (i >= 0) return i; lanes.push(null); return lanes.length - 1; };
  return commits.map((c) => {
    let at = lanes.indexOf(c.hash);
    if (at < 0) at = free();
    const top = [], through = [], bottom = [];
    lanes.forEach((h, i) => {
      if (h === c.hash) { top.push(i); lanes[i] = null; } else if (h) through.push(i);
    });
    c.parents.forEach((p, k) => {
      let j = lanes.indexOf(p);
      if (j < 0) { j = k === 0 ? at : free(); lanes[j] = p; }
      bottom.push(j);
    });
    const width = Math.max(at + 1, lanes.length, ...top.map((i) => i + 1));
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop();
    return { lane: at, top, through, bottom, width };
  });
}
