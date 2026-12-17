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

/**
 * The caller must read the current authenticated context on every call.
 * The provider cannot verify the origin of a returned user ID.
 */
export function trustedUserMetadataProvider(
  getUserId: () => string,
): MetadataProvider {
  return () => ({ auth: { userId: getUserId() } });
}
