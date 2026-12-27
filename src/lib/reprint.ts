/**
 * Reprint Series ("RS") objekts: past seasons' FCOs and DCOs re-released from
 * 28 Dec 2026. A reprint is a different objekt from the original with the same
 * number — it is traded, priced and matched on its own — but it fills the same
 * grid slot, and any grid holding one pays out an RS Special.
 *
 * Written before the first one was minted, so how Cosmo spells them is not
 * known. Word is that they stay Z collections with an RS mark added. Everything
 * that needs to know goes through this file: "101RS", "101ZRS", "101RSZ",
 * "101Z-RS" and "101Z (RS)" are all read, and so is a plain "101Z" whose
 * collectionId carries the RS instead. The rest of the app only sees the
 * canonical code, "101" or "101RS".
 */

const REPRINT_NO = /^(\d{3})([AZ]?)[\s_-]*[([]?RS[)\]]?([AZ]?)$/i;
/** The RS in a collectionId. Also run by Postgres, so keep to what both read. */
export const REPRINT_MARK =
  "(^|[^A-Za-z0-9])RS($|[^A-Za-z0-9])|[0-9]{3}[AZ]?RS[AZ]?$";
const REPRINT_ID = new RegExp(REPRINT_MARK, "i");

type CollectionRef = {
  collectionNo?: string | null;
  collectionId?: string | null;
};

export function isReprint(item: CollectionRef): boolean {
  return (
    REPRINT_NO.test(item.collectionNo?.trim() ?? "") ||
    REPRINT_ID.test(item.collectionId ?? "")
  );
}

/** "101Z" -> "101", "101ZRS" -> "101RS". Anything else is left as it is. */
export function stripVariantSuffix(collectionNo: string): string {
  const reprint = collectionNo.trim().match(REPRINT_NO);
  if (reprint) return `${reprint[1]}RS`;
  return collectionNo.replace(/[az]$/i, "");
}

/** The number a grid slot goes by, shared by an original and its reprint. */
export function slotNumber(collectionNo: string): string {
  return stripVariantSuffix(collectionNo).replace(/RS$/, "");
}

/** The A/Z letter of a collection number in lower case, "" when it has none. */
export function variantLetter(collectionNo: string): string {
  const reprint = collectionNo.trim().match(REPRINT_NO);
  if (reprint) return (reprint[2] || reprint[3]).toLowerCase();
  return collectionNo.match(/[az]$/i)?.[0].toLowerCase() ?? "";
}

/**
 * The code people write, without its season: "101" or "101RS". Prefer this to
 * `stripVariantSuffix` wherever a collectionId is at hand, since it also
 * recognises a reprint that only its id gives away.
 */
export function collectionCode(
  item: CollectionRef & { collectionNo: string },
): string {
  const code = stripVariantSuffix(item.collectionNo);
  return isReprint(item) && !code.endsWith("RS") ? `${code}RS` : code;
}

/** A searched code naming a reprint, "101RS" or "101ZRS"; null for others. */
export function parseReprintTerm(
  term: string,
): { number: string; letter: string } | null {
  if (!REPRINT_NO.test(term.trim())) return null;
  return { number: slotNumber(term), letter: variantLetter(term) };
}

/** Whether a searched code names this reprint, however it is spelled. */
export function matchesReprintTerm(
  term: string,
  item: CollectionRef & { collectionNo: string },
): boolean {
  const wanted = parseReprintTerm(term);
  return (
    wanted !== null &&
    isReprint(item) &&
    item.collectionNo.toLowerCase().startsWith(wanted.number + wanted.letter)
  );
}

// A code or a range of them, then anything said about its copies.
const CODE = "[A-Za-z]{0,3}\\d{3}[AZaz]?";
const COPIES = "(?:\\s*(?:x\\d+|\\(x?\\d+\\)|\\(?#\\d+x?\\)?))?";
const REPRINT_AFTER_CODE = new RegExp(
  `(?<![A-Za-z\\d$.#])(${CODE}(?:\\s*[-~]\\s*${CODE})?)(${COPIES})(?:[-_]|\\s+)?(?:(RS)|\\(\\s*(RS)(?:\\s+(?:only|ver\\.?|version))?\\s*\\))(?![A-Za-z\\d])`,
  "gi",
);
const REPRINT_BEFORE_CODE =
  /(?<![A-Za-z\d])\(?RS\)?[:\s]+(?=(?:[A-Za-z]{2,}[:\s]+){0,2}[A-Za-z]{1,3}\d{3}(?!\d))/i;
const NEGATED = /(?:\bno|\bnot|\bnon|\bwithout)[\s-]*\(?$/i;
const ORIGINALS = /\bOG\b/i;
// A bare number beside a "$" is a price, not a code.
const LONE_CODE =
  /(?<![A-Za-z\d$.#])([A-Za-z]{1,3}\d{3}[AZaz]?|\d{3}[AZaz]?(?!\s*\$(?!\d)))(?![A-Za-z\d$])/g;

/**
 * Write a trade line's reprints as "A101RS", however the trader spelled them,
 * so everything reading the line needs to know only that form.
 *
 *   "A101 RS", "A101 (RS)", "A101rs x2"  → that code is a reprint
 *   "A101-A108 RS"                       → the whole range is
 *   "RS A101 A102", "RS SeoYeon A101"    → the rest of the line, up to "OG"
 *
 * "A101 A102 RS" marks only A102: which reading was meant is a guess, and
 * "no RS" marks nothing. "Rs 300" after a code is rupees, not a reprint.
 */
export function normalizeReprints(line: string): string {
  if (!/RS/i.test(line)) return line;
  const glued = line.replace(
    REPRINT_AFTER_CODE,
    (whole, codes: string, copies: string, bare: string, ...rest) => {
      const text = rest[rest.length - 1] as string;
      const offset = rest[rest.length - 2] as number;
      const after = text.slice(offset + whole.length);
      const attached = /[\d](?:[AZaz])?[-_]?RS$/i.test(whole);
      if (bare && !attached && bare !== "RS" && /^\s*\.?\s*\d/.test(after))
        return whole;
      return `${codes}RS${copies}`;
    },
  );
  const lead = REPRINT_BEFORE_CODE.exec(glued);
  if (!lead || NEGATED.test(glued.slice(0, lead.index))) return glued;
  const before = glued.slice(0, lead.index);
  const after = glued.slice(lead.index + lead[0].length);
  const end = after.search(ORIGINALS);
  const reprints = end < 0 ? after : after.slice(0, end);
  return `${before}${reprints.replace(LONE_CODE, "$1RS")}${end < 0 ? "" : after.slice(end)}`;
}
