import { conversions } from 'convert/conversions';

import { type CurrencyEntry } from './types'; 

/** Every unit spelling accepted by the `convert` package (names, symbols, aliases). */
export const CANONICAL_UNIT_SPELLINGS = Object.freeze(
  [...conversions.values()].flatMap((measure) =>
    measure.units.flatMap((unit) => [...unit.names, ...unit.symbols]),
  ),
);

function buildCanonicalUnitByLower(
  map: Map<string, string[]>,
  collection: readonly string[]
): Map<string, string[]> {
  for (const unit of collection) {
    const lower = unit.toLowerCase();
    let arr = map.get(lower);
    if (!arr) arr = [];
    arr.push(unit);
    map.set(lower, arr);
  }
  return map;
}

/**
 * Symbols shared by several currencies resolve to a single preferred ISO code
 * (e.g. `$` is USD rather than AUD/CAD/…, `£` is GBP rather than SHP/FKP/GIP).
 */
const PREFERRED_CURRENCY_BY_SYMBOL: Readonly<Record<string, string>> = {
  $: 'USD',
  '£': 'GBP',
};

function buildCanonicalCurrencyByLower(
  map: Map<string, string[]>,
  collection: readonly CurrencyEntry[]
): Map<string, string[]> {
  for (const unit of collection) {
    const lower = unit.code.toLowerCase();
    let arr = map.get(lower);
    if (!arr) arr = [];
    arr.push(unit.code);
    map.set(lower, arr);
    if (unit.symbol) {
      const preferred = PREFERRED_CURRENCY_BY_SYMBOL[unit.symbol];
      if (preferred && unit.code !== preferred) continue;
      if (normalizeMeasureUnit(unit.symbol)) continue;
      let arr = map.get(unit.symbol);
      if (!arr) arr = [];
      arr.push(unit.code);
      map.set(unit.symbol, arr);
    }
  }
  return map;
}

const units = buildCanonicalUnitByLower(new Map(), CANONICAL_UNIT_SPELLINGS);

export function normalizeMeasureUnit(unit: string): string | string[] | null {
  const candidates = units.get(unit.toLowerCase()) ?? null;
  if (candidates == null || candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  return candidates.find(c => c === unit) || candidates;
}

const CURRENCIES = __CURRENCIES__;
const currencies = buildCanonicalCurrencyByLower(new Map(), CURRENCIES);

/**
 * Sign of each currency whose symbol reads back as that currency alone: `$` is
 * USD only, and a symbol shared without a preference (`¥`, `kr`) or taken by a
 * measurement unit belongs to no currency. Only symbols with a currency sign
 * character count (`€`, `R$`); letter abbreviations (`DIN`, `zł`, `S/`) and
 * descriptive entries (`K or Ks (pl.)`) are not signs.
 */
const currencySignByCode = new Map<string, string>(
  CURRENCIES.flatMap(({ code, symbol }) => {
    if (!symbol || /\s/.test(symbol) || !/\p{Sc}/u.test(symbol)) return [];
    const codes = currencies.get(symbol);
    return codes?.length === 1 && codes[0] === code ? [[code, symbol] as const] : [];
  }),
);

/** Sign written before an amount of the currency, e.g. `$` for USD; none for CHF or JPY. */
export function getCurrencySign(code: string): string | undefined {
  return currencySignByCode.get(code.toUpperCase());
}

/**
 * Returns canonical unit code (ISO currency or measurement unit spelling).
 * Case insensitive but returns multiple variants when ambiguity met.
 * E.g. "MS" can be either "Ms" or "ms".
 */
export function normalizeUnit(unit: string): string | string[] | null {
  const candidates = currencies.get(unit.toLowerCase()) ??  units.get(unit.toLowerCase()) ?? null;
  if (candidates == null || candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  return candidates.find(c => c === unit) || candidates;
}
