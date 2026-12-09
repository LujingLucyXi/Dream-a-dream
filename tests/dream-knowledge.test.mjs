import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { formatKnowledgeContext, retrieveDreamKnowledge } from '../supabase/functions/dream-reading/dream-knowledge.mjs';

const source = { source_title: 'Dreameri benchmark fixture', source_url: null, rights_status: 'cleared', license_id: 'proprietary-project-content', rights_basis: 'Original test fixture; no third-party text.' };
const entries = [
  { ...source, id: 'f1', lens: 'freud', entry_key: 'phone-shattered', entity_terms: ['phone', 'screen'], action_terms: ['drop', 'dropped', 'shatter', 'shattered'], state_terms: ['shattered'], direction_terms: [], outcome_terms: [], evidence_kind: 'first_party_heuristic', content: 'Freud-only fixture.' },
  { ...source, id: 'j1', lens: 'jung', entry_key: 'phone-damaged', entity_terms: ['phone', 'screen'], action_terms: ['drop', 'dropped', 'break', 'broke', 'shatter', 'shattered'], state_terms: ['damaged', 'shattered'], direction_terms: [], outcome_terms: [], evidence_kind: 'first_party_heuristic', content: 'Jung-only fixture.' },
  { ...source, id: 'z1', lens: 'zhougong', entry_key: 'licensed-water-source', entity_terms: ['well', 'water'], action_terms: ['draw', 'drew'], state_terms: ['clear'], direction_terms: [], outcome_terms: [], evidence_kind: 'traditional_source', content: 'Fixture only.' },
  { ...source, id: 'z2', lens: 'zhougong', entry_key: 'water-clears', entity_terms: ['water'], action_terms: [], state_terms: [], state_sequence: ['muddy', 'clear'], direction_terms: [], outcome_terms: [], evidence_kind: 'traditional_source', content: 'Transition fixture only.' },
  { ...source, id: 'z3', lens: 'zhougong', entry_key: 'snake-bites-dreamer', entity_terms: ['snake'], actor_terms: ['snake'], recipient_terms: ['me', 'dreamer'], action_terms: ['bite', 'bit'], state_terms: [], direction_terms: [], outcome_terms: [], evidence_kind: 'traditional_source', content: 'Actor/recipient fixture only.' },
  { ...source, id: 'pending', lens: 'zhougong', entry_key: 'unlicensed-water', entity_terms: ['well', 'water'], action_terms: ['draw', 'drew'], state_terms: ['muddy'], direction_terms: [], outcome_terms: [], evidence_kind: 'traditional_source', content: 'Must never retrieve.', rights_status: 'pending' },
];

test('benchmark fixtures with no authorized corpus entry return no direct entry', async () => {
  const fixtures = JSON.parse(await readFile(new URL('./dream-interpretation-benchmark.json', import.meta.url), 'utf8'));
  for (const fixture of fixtures) {
    const result = retrieveDreamKnowledge({ dream: fixture.dream, lens: 'zhougong', entries: [] });
    assert.equal(result.status, 'no-direct-entry', fixture.id);
    assert.deepEqual(result.matches, [], fixture.id);
  }
});

test('exact match requires entity, action, and known state', () => {
  const result = retrieveDreamKnowledge({ dream: 'I dropped my phone and its screen shattered.', lens: 'freud', entries });
  assert.equal(result.status, 'exact');
  assert.equal(result.matches[0].id, 'f1');
});

test('uncertain state lowers match tier instead of filling the missing state', () => {
  const result = retrieveDreamKnowledge({ dream: 'I drew water from a well, but do not remember whether it was clear or muddy.', lens: 'zhougong', entries });
  assert.equal(result.status, 'near');
  assert.equal(result.matches[0].id, 'z1');
  assert.equal(result.matches.some((row) => row.tier === 'exact'), false);
});

test('ordered state transitions match, while reversed transitions do not', () => {
  const forward = retrieveDreamKnowledge({ dream: 'The water was muddy at first, then became clear.', lens: 'zhougong', entries });
  const reversed = retrieveDreamKnowledge({ dream: 'The water was clear at first, then became muddy.', lens: 'zhougong', entries });
  assert.equal(forward.matches[0].id, 'z2');
  assert.equal(forward.matches[0].tier, 'exact');
  assert.notEqual(reversed.matches[0]?.id, 'z2');
});

test('actor, action and recipient keep distinct scenes apart', () => {
  const bite = retrieveDreamKnowledge({ dream: 'A snake bit me and I woke up frightened.', lens: 'zhougong', entries });
  const seen = retrieveDreamKnowledge({ dream: 'I saw a snake and woke up frightened.', lens: 'zhougong', entries });
  assert.equal(bite.matches[0].id, 'z3');
  assert.equal(bite.matches[0].tier, 'exact');
  assert.equal(seen.matches.some((row) => row.id === 'z3' && row.tier === 'exact'), false);
});

test('selected lens is isolated and unknown lenses retrieve nothing', () => {
  assert.equal(retrieveDreamKnowledge({ dream: 'I dropped a phone and it shattered', lens: 'jung', entries }).matches[0].id, 'j1');
  assert.deepEqual(retrieveDreamKnowledge({ dream: 'I dropped a phone and it shattered', lens: 'freud', entries }).matches.map((row) => row.id), ['f1']);
  assert.deepEqual(retrieveDreamKnowledge({ dream: 'I dropped a phone', lens: 'all', entries }), { lens: null, status: 'no-direct-entry', matches: [] });
});

test('single-symbol overlap is analogy, not an exact scene match', () => {
  const result = retrieveDreamKnowledge({ dream: 'I noticed my phone on the table.', lens: 'freud', entries });
  assert.equal(result.status, 'analogy');
});

test('pending-rights records are never returned', () => {
  const result = retrieveDreamKnowledge({ dream: 'I drew muddy water from a well', lens: 'zhougong', entries });
  assert.equal(result.matches.some((row) => row.id === 'pending'), false);
  assert.notEqual(result.status, 'exact');
});

test('provenance accompanies evidence and no-match context is explicit', () => {
  const hit = formatKnowledgeContext(retrieveDreamKnowledge({ dream: 'I dropped my phone and its screen shattered.', lens: 'freud', entries }));
  assert.match(hit, /Dreameri benchmark fixture/);
  assert.match(hit, /license=proprietary-project-content/);
  const miss = formatKnowledgeContext(retrieveDreamKnowledge({ dream: 'I met a comet', lens: 'zhougong', entries }));
  assert.match(miss, /No direct authorized entry matched/);
});
