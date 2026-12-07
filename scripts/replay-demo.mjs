#!/usr/bin/env node
/** Recompute a captured valuation without calling a network or AI provider. */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { valueCompany, buildScenarios, hashValuationInput, MODEL_VERSION } from '../src/core/valuation.ts';
const inputPath = process.argv[2] ? resolve(process.argv[2]) : new URL('../src/data/aster-financials.json', import.meta.url);
const captured = JSON.parse(await readFile(inputPath, 'utf8'));
const financials = captured.financials;
const assumptions = captured.assumptions;
if (!financials || !assumptions) throw new Error('A replay file must contain financials and assumptions.');
if (captured.modelVersion && captured.modelVersion !== MODEL_VERSION) throw new Error('Model version differs; check out the matching version before replaying.');
const result = valueCompany(financials, assumptions);
const fingerprint = await hashValuationInput(financials, assumptions);
if (captured.financialFingerprint) assert.equal(fingerprint, captured.financialFingerprint, 'Financial inputs differ from captured fingerprint.');
if (captured.result) assert.deepEqual(result, captured.result, 'Recomputed valuation differs from captured result.');
if (!process.argv[2]) {
  const expected = JSON.parse(await readFile(new URL('../src/data/aster-expected-results.json', import.meta.url), 'utf8'));
  assert.deepEqual(result, expected.result, 'Bundled reference calculation changed.');
  assert.equal(fingerprint, 'b70750bb3b82bb3379577f4812d4fe66a5880c2d128086d0cf69c9a056d77628');
}
const scenarios = buildScenarios(financials, assumptions);
console.log(JSON.stringify({ verified: true, ticker:financials.ticker, modelVersion: MODEL_VERSION, financialFingerprint:fingerprint, fairValuePerShare:result.fairValuePerShare, scenarios:{bear:scenarios.bear.fairValuePerShare,base:scenarios.base.fairValuePerShare,bull:scenarios.bull.fairValuePerShare}, networkRequests:0, aiCalls:0 }, null, 2));
