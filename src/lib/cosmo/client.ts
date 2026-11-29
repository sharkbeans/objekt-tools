import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { ofetch } from "ofetch";
import { db } from "@/lib/db";
import { cosmoToken } from "@/lib/db/schema";
import type {
  CosmoArtistDetail,
  CosmoRankKind,
  CosmoRankSnapshot,
  CosmoRankTop,
  CosmoSearchResult,
  CosmoUserProfile,
  ValidArtist,
} from "./types";

const COSMO_API = "https://api.cosmo.fans";

const cosmoFetch = ofetch.create({
  baseURL: COSMO_API,
  retry: 2,
  retryDelay: 500,
  timeout: 10000,
  headers: {
    "User-Agent": "objekt-trade",
  },
});

function jwtExpiresAt(token: string): number | null {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split(".")[1], "base64").toString("utf8"),
    ) as { exp?: number };
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

async function getLatestToken() {
  const latest = await db
    .select()
    .from(cosmoToken)
    .orderBy(desc(cosmoToken.id))
    .limit(1)
    .then((rows) => rows[0]);

  if (!latest) {
    throw new Error("No Cosmo token found in database. Seed one first.");
  }

  return latest;
}

function encryptPayload(plaintext: string, keyBase64: string): string {
  const key = Buffer.from(keyBase64, "base64");
  const iv = randomBytes(16);
  const cipher = createCipheriv("aes-256-cbc", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, encrypted]).toString("base64");
}

function decryptPayload(ciphertextBase64: string, keyBase64: string): string {
  const key = Buffer.from(keyBase64, "base64");
  const buf = Buffer.from(ciphertextBase64, "base64");
  const iv = buf.subarray(0, 16);
  const ciphertext = buf.subarray(16);
  const decipher = createDecipheriv("aes-256-cbc", key, iv);
  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

async function refreshAccessToken(tokenRow: {
  id: number;
  refreshToken: string;
}) {
  const key = process.env.COSMO_KEY;
  if (!key) throw new Error("COSMO_KEY env var is not set");

  const body = encryptPayload(
    JSON.stringify({ refreshToken: tokenRow.refreshToken }),
    key,
  );

  const result = await ofetch<{
    credentials: { accessToken: string; refreshToken: string };
  }>(`${COSMO_API}/bff/v3/users/refresh-access-token`, {
    method: "POST",
    body,
    headers: {
      "Content-Type": "text/plain",
      "x-cosmo-encrypted": "1",
    },
  });

  const { accessToken, refreshToken: newRefreshToken } = result.credentials;

  await db
    .update(cosmoToken)
    .set({ accessToken, refreshToken: newRefreshToken })
    .where(eq(cosmoToken.id, tokenRow.id));

  return accessToken;
}

// Refresh the access token when it's within this many ms of expiring. Call
// this on a short interval (e.g. every 2 minutes) so the refresh token is
// always used well before its own expiry — otherwise the refresh chain can
// go stale and require a brand-new login to recover.
const REFRESH_LEAD_TIME_MS = 5 * 60 * 1000;

export async function refreshAccessTokenIfNeeded(): Promise<{
  refreshed: boolean;
}> {
  const token = await getLatestToken();
  const exp = jwtExpiresAt(token.accessToken);

  if (exp !== null && exp - Date.now() > REFRESH_LEAD_TIME_MS) {
    return { refreshed: false };
  }

  await refreshAccessToken(token);
  return { refreshed: true };
}

async function cosmoFetchWithRefresh<T>(
  url: string,
  opts?: Record<string, unknown>,
): Promise<T> {
  const token = await getLatestToken();

  try {
    return await cosmoFetch<T>(url, {
      ...opts,
      headers: { Authorization: `Bearer ${token.accessToken}` },
    });
  } catch (error: unknown) {
    const status =
      error && typeof error === "object" && "status" in error
        ? (error as { status: number }).status
        : undefined;

    if (status === 401 || status === 403) {
      const newAccessToken = await refreshAccessToken(token);
      return await cosmoFetch<T>(url, {
        ...opts,
        headers: { Authorization: `Bearer ${newAccessToken}` },
      });
    }

    throw error;
  }
}

export async function searchUsers(query: string): Promise<CosmoSearchResult> {
  return cosmoFetchWithRefresh("/bff/v3/users/search", {
    params: { nickname: query, skip: 0, take: 100 },
  });
}

export async function fetchUserByNickname(
  nickname: string,
): Promise<{ nickname: string; address: string } | null> {
  try {
    return await cosmoFetchWithRefresh<{ nickname: string; address: string }>(
      `/bff/v3/users/by-nickname/${encodeURIComponent(nickname)}`,
    );
  } catch (error: unknown) {
    const status =
      error && typeof error === "object" && "status" in error
        ? (error as { status: number }).status
        : undefined;
    // Only a genuine 404 means "no such user" — return null so it can be
    // negative-cached. Any other failure (timeout, 5xx, token refresh) is
    // transient and must propagate so callers don't cache a valid user as
    // not-found.
    if (status === 404) return null;
    throw error;
  }
}

/**
 * Proves the stored login works: one cheap authenticated call that throws on
 * failure (after the usual refresh-and-retry on a 401/403). Used by the
 * periodic login check, so unlike `fetchArtistDetail` it never swallows errors.
 */
export async function checkCosmoLogin(): Promise<void> {
  await cosmoFetchWithRefresh("/bff/v3/artists/tripleS");
}

export async function fetchArtistDetail(
  artistId: ValidArtist,
): Promise<CosmoArtistDetail | null> {
  try {
    return await cosmoFetchWithRefresh<CosmoArtistDetail>(
      `/bff/v3/artists/${artistId}`,
    );
  } catch {
    return null;
  }
}

/**
 * The latest daily snapshot of each of a member's ranking boards. Slots can
 * be null (a board that isn't live for that member).
 */
export async function fetchRankSnapshots(
  artistId: ValidArtist,
  memberId: number,
): Promise<(CosmoRankSnapshot | null)[]> {
  return cosmoFetchWithRefresh("/bff/v3/rank/last", {
    params: { artistId, memberId },
  });
}

/**
 * The top `size` entries of one board for the current season. `size` isn't
 * capped at the app's 10 — asking for the snapshot's `maxRank` returns the
 * whole board. There is no season parameter: only the current season.
 */
export async function fetchRankTop(
  artistId: ValidArtist,
  memberId: number,
  kind: CosmoRankKind,
  size: number,
): Promise<CosmoRankTop> {
  return cosmoFetchWithRefresh("/bff/v3/rank/top", {
    params: { artistId, memberId, kind, size },
  });
}

export async function fetchUserProfile(
  cosmoId: number,
  artistId: ValidArtist,
): Promise<CosmoUserProfile> {
  const key = process.env.COSMO_KEY;
  if (!key) throw new Error("COSMO_KEY env var is not set");

  const encrypted = await cosmoFetchWithRefresh<string>(
    `/bff/v3/users/${cosmoId}`,
    {
      params: { artistId },
    },
  );

  return JSON.parse(decryptPayload(encrypted, key)) as CosmoUserProfile;
}
