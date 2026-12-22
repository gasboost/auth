type SyncMetadataProvider = () => Record<string, unknown> | undefined;

/** GAS backend only. Never forward credentials supplied by a caller. */
export function clientMetadataProvider({
  id,
  token,
}: {
  id: string;
  token: string;
}): SyncMetadataProvider {
  return () => ({ client: { id, token } });
}

/**
 * The caller must read the current authenticated context on every call.
 * The provider cannot verify the origin of a returned user ID.
 */
export function trustedUserMetadataProvider(
  getUserId: () => string,
): SyncMetadataProvider {
  return () => ({ auth: { userId: getUserId() } });
}
