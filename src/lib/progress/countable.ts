import { isReprint } from "@/lib/reprint";

export const PROGRESS_EXCLUDED_CLASS = "Welcome";
export const PROGRESS_EXCLUDED_COLLECTION_NO = "100Z";

type ProgressCountableInput = {
  class?: string | null;
  collectionNo?: string | null;
  collectionId?: string | null;
};

/**
 * Whether a collection counts towards "owned / total". Reprints are shown but
 * not counted: they came out years after the seasons they belong to, and
 * counting them would take 100% away from everyone who had finished one.
 */
export function isCollectionProgressCountable(
  collection: ProgressCountableInput,
): boolean {
  const className = collection.class?.trim().toLowerCase();
  const collectionNo = collection.collectionNo?.trim().toUpperCase();

  return (
    className !== PROGRESS_EXCLUDED_CLASS.toLowerCase() &&
    collectionNo !== PROGRESS_EXCLUDED_COLLECTION_NO &&
    !isReprint(collection)
  );
}
