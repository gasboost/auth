import type {
  AuthorizationPolicy,
  EffectivePermissions,
  PermissionOf,
  PermissionRequirement,
  PermissionStatement,
} from "./AuthorizationPolicy";
import type { AuthorizationRepository } from "./AuthorizationRepository";

type PolicyStatement<TPolicy> =
  TPolicy extends AuthorizationPolicy<infer TStatement, string>
    ? TStatement
    : never;

type PolicyRole<TPolicy> = TPolicy extends {
  readonly $types: { readonly role: infer TRole };
}
  ? Extract<TRole, string>
  : never;

type PolicyPermission<TPolicy> = TPolicy extends {
  readonly $types: { readonly permission: infer TPermission };
}
  ? Extract<TPermission, string>
  : never;

export class AppsScriptAuthorization<
  TPolicy extends AuthorizationPolicy<PermissionStatement, string>,
> {
  public readonly role: {
    assign(userId: string, role: PolicyRole<TPolicy>): undefined;
    revoke(userId: string, role: PolicyRole<TPolicy>): undefined;
  };

  public readonly permission: {
    allow(userId: string, permission: PolicyPermission<TPolicy>): undefined;
    deny(userId: string, permission: PolicyPermission<TPolicy>): undefined;
    revoke(userId: string, permission: PolicyPermission<TPolicy>): undefined;
  };

  private readonly policy: TPolicy;
  private readonly repository: AuthorizationRepository;

  constructor({
    policy,
    repository,
  }: {
    policy: TPolicy;
    repository: AuthorizationRepository;
  }) {
    this.policy = policy;
    this.repository = repository;

    this.role = {
      assign: (userId, role) => this.repository.role.assign(userId, role),
      revoke: (userId, role) => this.repository.role.revoke(userId, role),
    };

    this.permission = {
      allow: (userId, permission) =>
        this.repository.permission.set(userId, permission, "allow"),
      deny: (userId, permission) =>
        this.repository.permission.set(userId, permission, "deny"),
      revoke: (userId, permission) =>
        this.repository.permission.revoke(userId, permission),
    };
  }

  public resolve(
    userId: string,
  ): EffectivePermissions<PermissionOf<PolicyStatement<TPolicy>>> {
    const roles = this.repository.role.findByUserId(userId);
    const permissions = this.repository.permission.findByUserId(userId);

    return this.policy.resolve({
      roles,
      permissions,
    }) as EffectivePermissions<PermissionOf<PolicyStatement<TPolicy>>>;
  }

  public can(
    userId: string,
    requirement: PermissionRequirement<PolicyStatement<TPolicy>>,
    permissions?: readonly string[] | null,
  ): boolean {
    const effective = this.resolve(userId);
    if (permissions == null) return this.policy.can(effective, requirement);
    const scope = new Set(permissions);
    return this.policy.can(
      effective.filter((permission) => scope.has(permission)),
      requirement,
    );
  }
}
