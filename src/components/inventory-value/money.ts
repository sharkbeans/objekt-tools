// Showing the concepts' USD figures in the viewer's currency. Everything is
// worked out in USD; only what's on screen is converted. Dev-only.

export const CURRENCIES = [
  "USD",
  "KRW",
  "JPY",
  "TWD",
  "CNY",
  "HKD",
  "SGD",
  "MYR",
  "PHP",
  "IDR",
  "THB",
  "VND",
  "EUR",
  "GBP",
  "AUD",
  "NZD",
] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

export const asCurrency = (value: unknown): CurrencyCode | null =>
  CURRENCIES.find((code) => code === String(value).toUpperCase()) ?? null;

/**
 * A first guess at the viewer's currency, from the browser's time zone (where
 * the device is set to) and then its language region. Neither asks for
 * location permission. Null when nothing matches a currency we show.
 */
export function guessCurrency(): CurrencyCode | null {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  const byZone = ZONE_CURRENCY[zone];
  if (byZone) return byZone;
  if (zone.startsWith("Europe/")) return "EUR";
  for (const tag of navigator.languages ?? [navigator.language]) {
    const region = new Intl.Locale(tag).maximize().region;
    const byRegion = region && REGION_CURRENCY[region];
    if (byRegion) return byRegion;
  }
  return null;
}

const REGION_CURRENCY: Record<string, CurrencyCode> = {
  US: "USD",
  KR: "KRW",
  JP: "JPY",
  TW: "TWD",
  CN: "CNY",
  HK: "HKD",
  SG: "SGD",
  MY: "MYR",
  PH: "PHP",
  ID: "IDR",
  TH: "THB",
  VN: "VND",
  GB: "GBP",
  AU: "AUD",
  NZ: "NZD",
  ...Object.fromEntries(
    "AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK"
      .split(" ")
      .map((r) => [r, "EUR" as const]),
  ),
};

/** Time zones that tell the country apart (others fall back to language). */
const ZONE_CURRENCY: Record<string, CurrencyCode> = {
  "Asia/Seoul": "KRW",
  "Asia/Tokyo": "JPY",
  "Asia/Taipei": "TWD",
  "Asia/Shanghai": "CNY",
  "Asia/Urumqi": "CNY",
  "Asia/Hong_Kong": "HKD",
  "Asia/Singapore": "SGD",
  "Asia/Kuala_Lumpur": "MYR",
  "Asia/Kuching": "MYR",
  "Asia/Manila": "PHP",
  "Asia/Jakarta": "IDR",
  "Asia/Makassar": "IDR",
  "Asia/Jayapura": "IDR",
  "Asia/Pontianak": "IDR",
  "Asia/Bangkok": "THB",
  "Asia/Ho_Chi_Minh": "VND",
  "Asia/Saigon": "VND",
  "Europe/London": "GBP",
  "Australia/Sydney": "AUD",
  "Australia/Melbourne": "AUD",
  "Australia/Brisbane": "AUD",
  "Australia/Perth": "AUD",
  "Australia/Adelaide": "AUD",
  "Australia/Hobart": "AUD",
  "Australia/Darwin": "AUD",
  "Pacific/Auckland": "NZD",
  "Pacific/Chatham": "NZD",
};

/** USD value of one unit of each currency, as objekt.top publishes it. */
export type UsdRates = Record<string, number>;

export type Money = {
  /** What's shown: USD while the chosen currency has no rate. */
  code: CurrencyCode;
  /** A USD amount, converted and formatted. */
  format: (usd: number | null | undefined) => string;
  /** Like format, with cents up to 100: for a price that gets multiplied. */
  each: (usd: number | null | undefined) => string;
  /** Like format, shortened (₫2.4M) where space is tight. */
  short: (usd: number | null | undefined) => string;
  /** An amount already in `code`, e.g. a seller's own asking price. */
  native: (amount: number) => string;
  /**
   * Like format, with the local symbol ($155, RM 155) instead of the code:
   * for a figure with its code beside it, where "$" alone is unambiguous.
   */
  symbol: (usd: number | null | undefined) => string;
};

export function money(chosen: CurrencyCode, rates: UsdRates | null): Money {
  const rate = chosen === "USD" ? 1 : rates?.[chosen];
  const code = rate ? chosen : "USD";
  const usdPerUnit = rate || 1;
  const digits =
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
    }).resolvedOptions().maximumFractionDigits ?? 2;

  // Cents only matter on small amounts.
  const native = (amount: number, centsUnder = 10) => {
    const d = Math.abs(amount) < centsUnder ? digits : 0;
    return amount.toLocaleString("en-US", {
      style: "currency",
      currency: code,
      minimumFractionDigits: d,
      maximumFractionDigits: d,
    });
  };
  const format = (usd: number | null | undefined) =>
    usd === null || usd === undefined ? "—" : native(usd / usdPerUnit);
  const each = (usd: number | null | undefined) =>
    usd === null || usd === undefined ? "—" : native(usd / usdPerUnit, 100);
  const short = (usd: number | null | undefined) => {
    if (usd === null || usd === undefined) return "—";
    const amount = usd / usdPerUnit;
    return Math.abs(amount) < 100_000
      ? native(amount)
      : amount.toLocaleString("en-US", {
          style: "currency",
          currency: code,
          notation: "compact",
          minimumFractionDigits: 0,
          maximumFractionDigits: 2,
        });
  };
  const symbol = (usd: number | null | undefined) => {
    if (usd === null || usd === undefined) return "—";
    const amount = usd / usdPerUnit;
    const d = Math.abs(amount) < 10 ? digits : 0;
    return amount.toLocaleString("en-US", {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: d,
      maximumFractionDigits: d,
    });
  };
  return { code, format, each, short, native, symbol };
}

/** The share card's headline size: long totals (KRW, VND) have to fit. */
export const totalFontSize = (total: string) =>
  Math.min(104, Math.floor(950 / total.length));
