import assert from 'node:assert/strict';
import { scoreStaffRows } from './score-layout.js';

const column = (fret, rhythm = '1/4') => ({
  rhythms: [{ value: rhythm, rest: fret === null }],
  notes: [fret === null ? [] : [{ fret, technique: '' }], []]
});
const cards = [
  { index: 0, voices: 1, columns: [column(3), column(5)] },
  { index: 1, voices: 2, columns: [column(7), column(null), column(9), column(12)] },
  { index: 2, voices: 0, columns: [] }
];
const { rows, voices } = scoreStaffRows(cards, 12);
assert.equal(voices, 2);
assert.deepEqual(rows.map(row => row.measures.map(measure => [
  measure.index, measure.continued, measure.columns.map(c => c.index)
])), [
  [[0, false, [0, 1]]],
  [[1, false, [0, 1]]],
  [[1, true, [2, 3]]],
  [[2, false, [null]]]
]);
assert.equal(rows[1].measures[0].columns[1].rhythms[0], 'r1/4');
assert.equal(rows[3].measures[0].columns[0].rhythms.length, 2);
assert.ok(rows.every(row => row.width <= 12));
const short = scoreStaffRows([cards[0], { ...cards[0], index: 1 }], 20);
assert.deepEqual(short.rows.map(row => row.measures.map(m => m.index)), [[0, 1]]);
const wide = scoreStaffRows([{ index: 0, voices: 1, columns: [column(0, '123456789/123456789')] }], 5);
assert.equal(wide.rows[0].measures[0].columns.length, 1);
console.log('score layout ok');
