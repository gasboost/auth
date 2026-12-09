import { sha256Hex } from "../crypto/sha256Hex";
import type { PatDTO } from "../dto/PatDTO";
import type { AppsScriptAuthRepository } from "../storage/AppsScriptAuthRepository";
import type { PatRepository, StoredPat } from "../storage/PatRepository";

export type CreatePatInput = {
  readonly name: string;
  readonly expiresAt: Date | null;
  readonly permissions: readonly string[] | null;
};

export type CreatePatResult = {
  readonly pat: PatDTO;
  readonly token: string;
};

const tokenPattern =
  /^gasboost_pat_[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/;

function toDTO(pat: StoredPat): PatDTO {
  return {
    id: pat.id,
    userId: pat.userId,
    name: pat.name,
    createdAt: new Date(pat.createdAt),
    expiresAt: pat.expiresAt === null ? null : new Date(pat.expiresAt),
    revokedAt: pat.revokedAt === null ? null : new Date(pat.revokedAt),
    permissions: pat.permissions === null ? null : [...pat.permissions],
  };
}

// Driver errors can embed a row or search term containing the stored digest.
function accessPatRepository<T>(operation: () => T): T {
  try {
    return operation();
  } catch {
    throw new Error("PAT repository operation failed");
  }
}

export class AppsScriptAuthPat {
  constructor(
    private readonly repository: PatRepository,
    private readonly users: Pick<AppsScriptAuthRepository["user"], "find">,
    private readonly utilities: Pick<
      GoogleAppsScript.Utilities.Utilities,
      "getUuid" | "computeDigest" | "DigestAlgorithm"
    >,
  ) {}

  create(userId: string, input: CreatePatInput): CreatePatResult {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name) throw new Error("PAT name is required");
    const { expiresAt, permissions } = input;
    const now = new Date();
    if (
      expiresAt !== null &&
      (!(expiresAt instanceof Date) || !(expiresAt.getTime() > now.getTime()))
    ) {
      throw new Error("PAT expiration must be a future date or null");
    }
    if (
      permissions !== null &&
      (!Array.isArray(permissions) ||
        [...permissions].some(
          (permission) => typeof permission !== "string" || !permission.trim(),
        ))
    ) {
      throw new Error(
        "PAT permissions must be an array of permissions or null",
      );
    }
    if (!this.users.find(userId)) throw new Error("User not found");

    const token = `gasboost_pat_${this.utilities.getUuid()}`;
    if (token.length !== 49 || !tokenPattern.test(token)) {
      throw new Error("PAT generation requires a UUID v4");
    }

    const pat: StoredPat = {
      // Use a separate digest for the public ID so it cannot authenticate.
      id: `pat_${sha256Hex(this.utilities, `pat-id:${token}`).slice(0, 32)}`,
      userId,
      name,
      tokenHash: sha256Hex(this.utilities, token),
      createdAt: now,
      expiresAt: expiresAt === null ? null : new Date(expiresAt),
      revokedAt: null,
      permissions: permissions === null ? null : [...permissions],
    };
    accessPatRepository(() => this.repository.create(pat));
    return { pat: toDTO(pat), token };
  }

  list(userId: string): PatDTO[] {
    return accessPatRepository(() => this.repository.listByUserId(userId)).map(
      toDTO,
    );
  }

  revoke(patId: string): void {
    accessPatRepository(() => this.repository.revoke(patId, new Date()));
  }

  verify(token: string): PatDTO | null {
    if (
      typeof token !== "string" ||
      token.length !== 49 ||
      !tokenPattern.test(token)
    ) {
      return null;
    }
    const tokenHash = sha256Hex(this.utilities, token);
    const pat = accessPatRepository(() =>
      this.repository.findByTokenHash(tokenHash),
    );
    if (
      !pat ||
      pat.tokenHash !== tokenHash ||
      pat.revokedAt !== null ||
      (pat.expiresAt !== null && !(pat.expiresAt.getTime() > Date.now())) ||
      !this.users.find(pat.userId)
    ) {
      return null;
    }
    return toDTO(pat);
  }
}
