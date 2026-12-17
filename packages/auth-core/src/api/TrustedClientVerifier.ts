import { sha256Hex } from "../crypto/sha256Hex";

export type TrustedClient = {
  readonly id: string;
  readonly tokenHash: string;
};

function validId(id: unknown): id is string {
  return typeof id === "string" && /^[a-zA-Z0-9._-]{1,128}$/.test(id);
}

export class TrustedClientVerifier {
  private readonly hashes = new Map<string, string>();

  constructor(
    clients: readonly TrustedClient[],
    private readonly utilities: Parameters<typeof sha256Hex>[0],
  ) {
    for (const { id, tokenHash } of clients) {
      if (
        !validId(id) ||
        this.hashes.has(id) ||
        typeof tokenHash !== "string" ||
        !/^[a-f0-9]{64}$/i.test(tokenHash)
      ) {
        throw new Error("Invalid trusted client configuration");
      }
      this.hashes.set(id, tokenHash.toLowerCase());
    }
  }

  verify(id: unknown, token: unknown): boolean {
    if (
      !validId(id) ||
      typeof token !== "string" ||
      !/^[!-~]{32,512}$/.test(token)
    ) {
      return false;
    }

    const expected = this.hashes.get(id);
    if (expected === undefined) return false;

    // Compare all 64 hex characters without exiting on a mismatched prefix.
    let actual: string;
    try {
      actual = sha256Hex(this.utilities, token);
    } catch {
      // Runtime errors may contain the input passed to computeDigest.
      return false;
    }
    let difference = expected.length ^ actual.length;
    for (let i = 0; i < expected.length; i++) {
      difference |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
    }
    return difference === 0;
  }
}
