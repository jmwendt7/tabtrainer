export function scoreStaffRows(cards, maxWidth) {
  const voices = Math.max(1, ...cards.map(card => card.voices));
  const rows = [];
  let row;
  const newRow = () => {
    row = { measures: [], width: 0 };
    rows.push(row);
  };
  for (const card of cards) {
    const columns = card.columns.map((column, index) => {
      const rhythms = Array.from({ length: voices }, (_, i) =>
        column.rhythms[i] ? `${column.rhythms[i].rest ? 'r' : ''}${column.rhythms[i].value}` : '');
      const notes = column.notes.map(notes => notes.map(note => `${note.fret}${note.technique}`).join('/'));
      return { index, rhythms, notes, width: Math.max(3, ...rhythms.map(s => s.length + 1), ...notes.map(s => s.length + 1)) };
    });
    if (!columns.length) columns.push({ index: null, rhythms: Array.from({ length: voices }, (_, i) => i ? '' : 'rest'), notes: [], width: 5 });
    const total = columns.reduce((sum, column) => sum + column.width, 0) + 1;
    if (!row || (row.width && total <= maxWidth && row.width + total > maxWidth)) newRow();
    let part = null;
    for (const column of columns) {
      if (row.width && row.width + column.width + (part ? 0 : 1) > maxWidth) {
        newRow();
        part = null;
      }
      if (!part) {
        part = { index: card.index, continued: row.measures.length === 0 && column !== columns[0], columns: [] };
        row.measures.push(part);
        row.width++;
      }
      part.columns.push(column);
      row.width += column.width;
    }
  }
  return { rows, voices };
}
