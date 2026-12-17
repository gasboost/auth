import type { MetadataProvider } from "@gasboost/client";

/** GAS backend only. Never forward credentials supplied by a caller. */
export function clientMetadataProvider({
  id,
  token,
}: {
  id: string;
  token: string;
}): MetadataProvider {
  return () => ({ client: { id, token } });
}

/** Read from the authenticated context on every call. */
export function trustedUserMetadataProvider(
  getUserId: () => string,
): MetadataProvider {
  return () => ({ auth: { userId: getUserId() } });
}
