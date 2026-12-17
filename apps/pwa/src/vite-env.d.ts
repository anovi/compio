/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

/** Parsed from `src/units/currencies-list.csv` via Vite `define` in `vite.config.ts`. */
declare const __CURRENCIES__: readonly import('./units/parse-currencies-csv').CurrencyEntry[];

interface ImportMetaEnv {
  /** Supabase project URL, e.g. `https://<ref>.supabase.co`. Accounts are off without it. */
  readonly VITE_SUPABASE_URL?: string
  /** Supabase publishable (public) key. Accounts are off without it. */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
}
