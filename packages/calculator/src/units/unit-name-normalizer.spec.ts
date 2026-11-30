import assert from 'node:assert';

import { getCurrencySign, normalizeUnit } from './unit-name-normalizer';


describe('normalizeUnit', () => {
  it('returns canonical abbr', () => {
    assert.strictEqual(normalizeUnit('KM'), 'km');
    assert.strictEqual(normalizeUnit('eur'), 'EUR');
  });

  it('resolves shared currency symbols to the preferred code', () => {
    assert.strictEqual(normalizeUnit('$'), 'USD');
    assert.strictEqual(normalizeUnit('£'), 'GBP');
    assert.strictEqual(normalizeUnit('€'), 'EUR');
  });

  it('returns multiple variants on ambiguity', () => {
    assert.strictEqual(normalizeUnit('ms'), 'ms');
    assert.deepStrictEqual(normalizeUnit('MS'), ['Ms', 'ms']);
    assert.strictEqual(normalizeUnit('Ms'), 'Ms');
  });
});

describe('getCurrencySign', () => {
  it('returns the sign of a currency', () => {
    assert.strictEqual(getCurrencySign('EUR'), '€');
    assert.strictEqual(getCurrencySign('rub'), '₽');
    assert.strictEqual(getCurrencySign('BRL'), 'R$');
  });

  it('reserves shared signs for the preferred currency', () => {
    assert.strictEqual(getCurrencySign('USD'), '$');
    assert.strictEqual(getCurrencySign('GBP'), '£');
    assert.strictEqual(getCurrencySign('CAD'), undefined);
    assert.strictEqual(getCurrencySign('GIP'), undefined);
  });

  it('skips signs shared without a preference or taken by a measurement unit', () => {
    assert.strictEqual(getCurrencySign('JPY'), undefined);
    assert.strictEqual(getCurrencySign('SEK'), undefined);
    assert.strictEqual(getCurrencySign('TMT'), undefined);
  });

  it('skips letter abbreviations, descriptive symbols and unknown codes', () => {
    assert.strictEqual(getCurrencySign('RSD'), undefined);
    assert.strictEqual(getCurrencySign('PLN'), undefined);
    assert.strictEqual(getCurrencySign('PEN'), undefined);
    assert.strictEqual(getCurrencySign('MMK'), undefined);
    assert.strictEqual(getCurrencySign('km'), undefined);
  });
});
