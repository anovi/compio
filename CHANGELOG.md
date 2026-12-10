# Changelog

## 0.3.0 — 2026-12-10

### Added

- A new color theme for the app.
- A color switcher in the app menu to choose between different color palettes.
- The `£` symbol is now supported and interpreted as GBP—for example, `£20`, `20£`, and `£ 20`.

### Improved

- Results show the currency sign instead of the currency code when the currency has a single-character sign—for example, `$10` instead of `10 USD`.

## 0.2.0 — 2026-09-27

### Added

- Currency amounts can use supported symbols as either a prefix or suffix, with or without a space—for example, `$10`, `23$`, and `€ 23.5`. The `$` symbol is interpreted as USD.
- Multiplying a currency amount by a non-currency value now keeps the currency unit—for example, `10 hours * 2 EUR` produces `20 EUR`.
- Dividing two values with the same unit now produces a unitless ratio—for example, `10 EUR / 10 EUR` produces `1`.

### Improved

- Unit recognition is faster, improving parsing and suggestions in documents that use units or currencies.
