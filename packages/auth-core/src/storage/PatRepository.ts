import type { PatDTO } from "../dto/PatDTO";

export type StoredPat = PatDTO & { readonly tokenHash: string };

export interface PatRepository {
  /** Insert without replacing an existing ID or credential. */
  create(pat: StoredPat): undefined;
  listByUserId(userId: string): readonly StoredPat[];
  findByTokenHash(tokenHash: string): StoredPat | null;
  /** Only set revokedAt on an existing, unrevoked row. */
  revoke(patId: string, revokedAt: Date): undefined;
}
