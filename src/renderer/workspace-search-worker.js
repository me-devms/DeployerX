// Isolate user-provided expressions so the renderer can cancel an expensive match.
self.onmessage = ({ data: { query, regex, records } }) => {
  let pattern;
  try {
    if (regex) pattern = new RegExp(query, 'iu');
  } catch {
    self.postMessage({ error: 'Invalid regular expression. Check the pattern and try again.' });
    return;
  }

  const lower = query.toLowerCase();
  const matches = text => regex ? pattern.test(text) : text.toLowerCase().includes(lower);
  const results = [];
  records.forEach(({ title, fields, lines }, index) => {
    let rank;
    let row;
    if (matches(title)) {
      rank = title.toLowerCase() === lower ? 0 : 1;
    } else if (fields.some(matches) || (!regex && matches([title, ...fields].join(' ')))) {
      rank = 2;
    } else if (lines) {
      row = lines.findLastIndex(line => line && matches(line));
      if (row < 0) return;
      rank = 3;
    } else return;
    results.push({ index, rank, row });
  });
  self.postMessage({ results: results.sort((a, b) => a.rank - b.rank) });
};
