'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {createWrongBookMatcher} = require('./matcher');

const matcher = createWrongBookMatcher({
  topics: [{id: 'co:cache', subject: 'co'}, {id: 'os:pages', subject: 'os'}],
  questions: [
    {id: '2023-18', year: 2023, number: 18, type: 'choice', subject: 'co', topics: ['co:cache']},
    {id: '2024-44', year: 2024, number: 44, type: 'comprehensive', subject: 'os', topics: ['os:pages']},
  ],
});
const time = '2026-04-01T12:00:00.000Z';

function card(overrides = {}) {
  const fields = {
    question_id: 'qid-abc012',
    chapter_id: '408:co:cache',
    source: '23年真题',
    question_number: '18',
    question_type: '选择题',
    wrong_count: '1',
    ...overrides,
  };
  return {
    name: '错题卡.md',
    text: '\uFEFF---\r\n' + Object.entries(fields).map(([key, value]) => key + ': ' + value).join('\r\n')
      + '\r\n---\r\n\nsource: 2009年408真题 第1题',
  };
}

test('matches current source forms, using the official number from the card or source', () => {
  assert.deepEqual(matcher.match(card()), {kind: 'matched', id: '2023-18', crossSubject: false});
  assert.deepEqual(matcher.match(card({source: '"2023年408真题 第１８题"', question_number: ''})),
    {kind: 'matched', id: '2023-18', crossSubject: false});
  assert.equal(matcher.match(card({source: '408真题', question_number: ''})).reason, 'identity');
  assert.equal(matcher.match(card({source: '2023年408真题 第19题'})).reason, 'conflict');
  assert.equal(matcher.match(card({source: '2025年408真题'})).reason, 'unavailable');
});

test('excludes specialty sources and zero wrongs, and checks the original question type and subject', () => {
  for (const source of ['老汤计组专项训练第18题', '23年真题改编', '2023年408模拟卷']) {
    assert.equal(matcher.match(card({source})).kind, 'exercise');
  }
  assert.equal(matcher.match(card({wrong_count: '0'})).kind, 'zero');
  assert.equal(matcher.match(card({question_type: '综合题'})).reason, 'type');
  assert.equal(matcher.match(card({chapter_id: '408:os:pages'})).reason, 'subject');
  assert.equal(matcher.match(card({chapter_id: 'math:gs:1'})).kind, 'ignored');
});

test('maps comprehensive questions by original identity and deduplicates cards on each scan', () => {
  const comprehensive = card({source: '2024年408真题 第44题', question_number: '', question_type: '综合题'});
  const scan = matcher.scan([card(), card(), comprehensive, card({source: '408真题'})], time);
  assert.deepEqual(scan.ids, ['2024-44', '2023-18']);
  assert.deepEqual(scan.summary, {cards: 4, matchedCards: 3, exercises: 0, zero: 0, crossSubject: 1});
  assert.equal(scan.pending[0].reason, 'identity');
  assert.deepEqual(matcher.validateSnapshot(scan), scan);
  assert.equal(matcher.validateSnapshot({...scan, ids: ['1900-1']}), null);
  assert.equal(matcher.validateSnapshot({...scan, pending: [{reason: '__proto__'}]}), null);
  assert.deepEqual(matcher.scan([comprehensive], time).ids, ['2024-44']);
});
