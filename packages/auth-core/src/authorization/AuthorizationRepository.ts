import type { StoredPermissionOverride } from "./AuthorizationPolicy";

export interface AuthorizationRepository {
  readonly role: {
    findByUserId(userId: string): readonly string[];
    assign(userId: string, role: string): undefined;
    revoke(userId: string, role: string): undefined;
  };

  readonly permission: {
    findByUserId(userId: string): readonly StoredPermissionOverride[];
    set(
      userId: string,
      permission: string,
      effect: StoredPermissionOverride["effect"],
    ): undefined;
    revoke(userId: string, permission: string): undefined;
  };
}
