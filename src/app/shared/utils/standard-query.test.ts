import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ACTIVE_STANDARD_STATUSES,
  MAX_STANDARD_SEARCH_TOKENS,
  buildLegacyCaseVariants,
  buildStandardSearchIndexFields,
  classifyStandardCodeMatches,
  extractStandardQueryTokens,
  generateStandardSearchTokens,
  isActiveStandardStatus,
  isLikelyCasToken,
  isLikelyInternalIdToken,
  isLikelyStandardCodeToken,
  matchesOperationalStandardQuery,
  normalizeStandardSearchKeyTerm,
  selectPrimaryStandardQueryToken
} from './standard-query';
import type { ReferenceStandard } from '../../core/models/standard.model';

test('defines the operational standard statuses without including soft-deleted records', () => {
  assert.deepEqual(ACTIVE_STANDARD_STATUSES, [
    'AVAILABLE',
    'IN_USE',
    'DEPLETED',
    'ACTIVE'
  ]);
  assert.equal(isActiveStandardStatus('DELETED'), false);
  assert.equal(isActiveStandardStatus(undefined), false);
});

test('accepts every status used by current operational standard workflows', () => {
  for (const status of ACTIVE_STANDARD_STATUSES) {
    assert.equal(isActiveStandardStatus(status), true);
  }
});

test('normalizes search keys and classifies standard code tokens accurately', () => {
  assert.equal(normalizeStandardSearchKeyTerm('  Atrazine   98% '), 'atrazine 98%');
  assert.equal(isLikelyInternalIdToken('A001'), true);
  assert.equal(isLikelyInternalIdToken('CZ05'), true);
  assert.equal(isLikelyInternalIdToken('SDHET'), true);
  assert.equal(isLikelyInternalIdToken('Kho hoa chat'), false);
  assert.equal(isLikelyCasToken('1912-24-9'), true);
  assert.equal(isLikelyCasToken('Atrazine'), false);
  assert.equal(isLikelyStandardCodeToken('LOT-2026A'), true);
  assert.equal(isLikelyStandardCodeToken('Methanol'), false);
});

test('classifyStandardCodeMatches distinguishes exact, ambiguous, and partial matches while ignoring deleted lots', () => {
  const standards = [
    { id: 'std-1', name: 'Atrazine', internal_id: 'CZ05', lot_number: 'LOT-A', status: 'AVAILABLE' },
    { id: 'std-2', name: 'Atrazine Lot 2', internal_id: 'CZ05', lot_number: 'LOT-B', status: 'AVAILABLE' },
    { id: 'std-3', name: 'Deleted Lot', internal_id: 'CZ05', status: 'DELETED' }
  ] as ReferenceStandard[];

  const ambiguous = classifyStandardCodeMatches(standards, 'cz05');
  assert.equal(ambiguous.exactMatches.length, 2);
  assert.equal(ambiguous.ambiguousExact, true);

  const unique = classifyStandardCodeMatches(standards, 'LOT-A');
  assert.equal(unique.exactMatches.length, 1);
  assert.equal(unique.ambiguousExact, false);
  assert.equal(unique.exactMatches[0].id, 'std-1');
});

test('generateStandardSearchTokens indexes mid-name words, chemical names, codes, and bounded prefixes', () => {
  const std: Partial<ReferenceStandard> = {
    id: 'std-24d',
    name: '2,4-Dichlorophenoxyacetic acid',
    chemical_name: '2,4-D',
    internal_id: 'A105',
    lot_number: 'ABC123',
    product_code: 'DRE-C12400000',
    cas_number: '94-75-7',
    manufacturer: 'Dr. Ehrenstorfer',
    status: 'AVAILABLE'
  };

  const fields = buildStandardSearchIndexFields(std);
  assert.equal(fields.lot_number_norm, 'abc123');
  assert.equal(fields.product_code_norm, 'dre-c12400000');
  assert.equal(fields.cas_number_norm, '94-75-7');
  assert.ok(fields.search_tokens.length <= MAX_STANDARD_SEARCH_TOKENS);

  // Mid-name word & prefix tokens are indexed!
  assert.ok(fields.search_tokens.includes('dichlorophenoxyacetic'));
  assert.ok(fields.search_tokens.includes('dich'));
  assert.ok(fields.search_tokens.includes('acid'));
  assert.ok(fields.search_tokens.includes('94-75-7'));
  assert.ok(fields.search_tokens.includes('abc123'));
  assert.ok(fields.search_tokens.includes('a105'));

  assert.equal(selectPrimaryStandardQueryToken('Dichlorophenoxyacetic acid'), 'dichlorophenoxyacetic');
  assert.equal(extractStandardQueryTokens('2,4-Dichlorophenoxyacetic').includes('dichlorophenoxyacetic'), true);
  assert.deepEqual(buildLegacyCaseVariants('Abc123'), ['Abc123', 'ABC123', 'abc123']);
  assert.deepEqual(buildLegacyCaseVariants('ABC123'), ['ABC123', 'abc123']);

  assert.equal(
    matchesOperationalStandardQuery(std as ReferenceStandard, 'dichlorophenoxyacetic 94-75-7'),
    true
  );
  assert.equal(generateStandardSearchTokens(std).length <= MAX_STANDARD_SEARCH_TOKENS, true);
});
