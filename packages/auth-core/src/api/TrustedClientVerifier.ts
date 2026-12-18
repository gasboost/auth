import type {
  AuthorizationPolicy,
  EffectivePermissions,
  PermissionOf,
  PermissionRequirement,
  PermissionStatement,
} from "../authorization/AuthorizationPolicy";
import { sha256Hex } from "../crypto/sha256Hex";

export type TrustedClient = {
  readonly id: string;
  readonly tokenHash: string;
  readonly permissions?: readonly string[];
};

function validId(id: unknown): id is string {
  return typeof id === "string" && /^[a-zA-Z0-9._-]{1,128}$/.test(id);
}

export class TrustedClientVerifier {
  private readonly clients = new Map<string, Required<TrustedClient>>();

  constructor(
    clients: readonly TrustedClient[],
    private readonly utilities: Parameters<typeof sha256Hex>[0],
  ) {
    if (!Array.isArray(clients)) {
      throw new Error("Invalid trusted client configuration");
    }
    for (const client of clients) {
      const { id, tokenHash, permissions = [] } = client ?? {};
      if (
        !validId(id) ||
        this.clients.has(id) ||
        typeof tokenHash !== "string" ||
        !/^[a-f0-9]{64}$/i.test(tokenHash) ||
        !Array.isArray(permissions)
      ) {
        throw new Error("Invalid trusted client configuration");
      }
      const grants = [...permissions];
      if (
        grants.some(
          (permission) => typeof permission !== "string" || !permission.trim(),
        )
      ) {
        throw new Error("Invalid trusted client configuration");
      }
      this.clients.set(id, {
        id,
        tokenHash: tokenHash.toLowerCase(),
        permissions: grants,
      });
    }
  }

  /** Only explicit grants in this policy. A missing client has no identity. */
  resolve<const TStatement extends PermissionStatement>(
    id: string,
    policy: AuthorizationPolicy<TStatement, string>,
  ): EffectivePermissions<PermissionOf<TStatement>> | null {
    const client = this.clients.get(id);
    if (!client) return null;
    return policy.resolve({
      roles: [],
      permissions: client.permissions.map((permission) => ({
        permission,
        effect: "allow",
      })),
    });
  }

  /** Pass the verified client ID. This check does not authenticate a token. */
  can<const TStatement extends PermissionStatement>(
    id: string,
    policy: AuthorizationPolicy<TStatement, string>,
    requirement: NoInfer<PermissionRequirement<TStatement>>,
  ): boolean {
    const granted = this.resolve(id, policy);
    if (
      granted === null ||
      !requirement ||
      typeof requirement !== "object" ||
      (Object.getPrototypeOf(requirement) !== Object.prototype &&
        Object.getPrototypeOf(requirement) !== null)
    ) {
      return false;
    }
    for (const [resource, actions] of Object.entries(requirement)) {
      if (
        !Object.prototype.hasOwnProperty.call(policy.statement, resource) ||
        !Array.isArray(actions) ||
        !actions.every((action) => policy.statement[resource].includes(action))
      ) {
        return false;
      }
    }
    return policy.can(granted, requirement);
  }

  verify(id: unknown, token: unknown): boolean {
    if (
      !validId(id) ||
      typeof token !== "string" ||
      !/^[!-~]{32,512}$/.test(token)
    ) {
      return false;
    }

    const expected = this.clients.get(id)?.tokenHash;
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
