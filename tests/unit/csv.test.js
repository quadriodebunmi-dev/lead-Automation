import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeCsvCell, toCsv } from '../../src/utils/csv.js';

test('formula injection is neutralised', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('+1+1'), "'+1+1");
  assert.equal(escapeCsvCell('-1'), "'-1");
  assert.equal(escapeCsvCell('@cmd'), "'@cmd");
  assert.equal(escapeCsvCell('normal text'), 'normal text');
});

test('quotes, commas and newlines are escaped', () => {
  assert.equal(escapeCsvCell('a,b'), '"a,b"');
  assert.equal(escapeCsvCell('He said "hi"'), '"He said ""hi"""');
  assert.equal(escapeCsvCell('line1\nline2'), '"line1\nline2"');
  assert.equal(escapeCsvCell(null), '');
});

test('toCsv writes a header and rows', () => {
  const csv = toCsv(
    [{ name: 'A, Inc', score: 70 }],
    [
      { key: 'name', label: 'Name' },
      { key: 'score', label: 'Score' },
    ],
  );
  assert.equal(csv, 'Name,Score\r\n"A, Inc",70');
});
