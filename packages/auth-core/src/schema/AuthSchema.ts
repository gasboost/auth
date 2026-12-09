const patFields = {
  id: "id",
  userId: "userId",
  name: "name",
  tokenHash: "tokenHash",
  createdAt: "createdAt",
  expiresAt: "expiresAt",
  revokedAt: "revokedAt",
  permissions: "permissions",
} as const;

type PatField = keyof typeof patFields;

export type PatSchema = {
  modelName: string;
  fields: Record<PatField, string>;
};

type PatSchemaOptions = {
  modelName?: string;
  fields?: Partial<PatSchema["fields"]>;
};
type ResolvedPatSchema<P> = {
  modelName: PropertyOrDefault<P, "modelName", "pat">;
  fields: {
    [K in PatField]: PropertyOrDefault<Fields<P>, K, (typeof patFields)[K]>;
  };
};

type OptionalPatSchema<P> = P extends PatSchemaOptions
  ? { pat: ResolvedPatSchema<P> }
  : { pat?: undefined };

export type AuthSchemaOptions = {
  pat?: PatSchemaOptions;
  user?: {
    modelName?: string;
    fields?: {
      id?: string;
      name?: string;
    };
  };
  account?: {
    modelName?: string;
    fields?: {
      id?: string;
      userId?: string;
      provider?: string;
      providerAccountId?: string;
      passwordHash?: string;
    };
  };
  passwordReset?: {
    modelName?: string;
    fields?: {
      id?: string;
      accountId?: string;
      tokenHash?: string;
      expiresAt?: string;
      enabled?: string;
    };
  };
};

export type AuthSchema = {
  pat?: PatSchema;
  user: {
    modelName: string;
    fields: {
      id: string;
      name: string;
    };
  };
  account: {
    modelName: string;
    fields: {
      id: string;
      userId: string;
      provider: string;
      providerAccountId: string;
      passwordHash: string;
    };
  };
  passwordReset: {
    modelName: string;
    fields: {
      id: string;
      accountId: string;
      tokenHash: string;
      expiresAt: string;
      enabled: string;
    };
  };
};

type Section<O, K extends PropertyKey> = K extends keyof O ? O[K] : undefined;

type Fields<T> = [T] extends [null | undefined]
  ? undefined
  : "fields" extends keyof NonNullable<T>
    ? NonNullable<T>["fields"]
    : undefined;

type PropertyOrDefault<T, K extends PropertyKey, Default extends string> = [
  T,
] extends [null | undefined]
  ? Default
  : K extends keyof NonNullable<T>
    ? Exclude<NonNullable<T>[K], undefined> extends infer Value
      ? [Value] extends [never]
        ? Default
        : Value extends string
          ? Value
          : Default
      : Default
    : Default;

export type ResolveAuthSchema<O extends AuthSchemaOptions> = OptionalPatSchema<
  Section<O, "pat">
> & {
  user: {
    modelName: PropertyOrDefault<Section<O, "user">, "modelName", "user">;
    fields: {
      id: PropertyOrDefault<Fields<Section<O, "user">>, "id", "id">;
      name: PropertyOrDefault<Fields<Section<O, "user">>, "name", "name">;
    };
  };

  account: {
    modelName: PropertyOrDefault<Section<O, "account">, "modelName", "account">;
    fields: {
      id: PropertyOrDefault<Fields<Section<O, "account">>, "id", "id">;
      userId: PropertyOrDefault<
        Fields<Section<O, "account">>,
        "userId",
        "userId"
      >;
      provider: PropertyOrDefault<
        Fields<Section<O, "account">>,
        "provider",
        "provider"
      >;
      providerAccountId: PropertyOrDefault<
        Fields<Section<O, "account">>,
        "providerAccountId",
        "providerAccountId"
      >;
      passwordHash: PropertyOrDefault<
        Fields<Section<O, "account">>,
        "passwordHash",
        "passwordHash"
      >;
    };
  };

  passwordReset: {
    modelName: PropertyOrDefault<
      Section<O, "passwordReset">,
      "modelName",
      "passwordReset"
    >;
    fields: {
      id: PropertyOrDefault<Fields<Section<O, "passwordReset">>, "id", "id">;
      accountId: PropertyOrDefault<
        Fields<Section<O, "passwordReset">>,
        "accountId",
        "accountId"
      >;
      tokenHash: PropertyOrDefault<
        Fields<Section<O, "passwordReset">>,
        "tokenHash",
        "tokenHash"
      >;
      expiresAt: PropertyOrDefault<
        Fields<Section<O, "passwordReset">>,
        "expiresAt",
        "expiresAt"
      >;
      enabled: PropertyOrDefault<
        Fields<Section<O, "passwordReset">>,
        "enabled",
        "enabled"
      >;
    };
  };
};

export function resolveAuthSchema<const O extends AuthSchemaOptions>(
  options: O,
): ResolveAuthSchema<O> {
  return {
    ...(options.pat
      ? {
          pat: {
            modelName: options.pat.modelName ?? "pat",
            fields: {
              id: options.pat.fields?.id ?? patFields.id,
              userId: options.pat.fields?.userId ?? patFields.userId,
              name: options.pat.fields?.name ?? patFields.name,
              tokenHash: options.pat.fields?.tokenHash ?? patFields.tokenHash,
              createdAt: options.pat.fields?.createdAt ?? patFields.createdAt,
              expiresAt: options.pat.fields?.expiresAt ?? patFields.expiresAt,
              revokedAt: options.pat.fields?.revokedAt ?? patFields.revokedAt,
              permissions:
                options.pat.fields?.permissions ?? patFields.permissions,
            },
          },
        }
      : {}),
    user: {
      modelName: options.user?.modelName ?? "user",
      fields: {
        id: options.user?.fields?.id ?? "id",
        name: options.user?.fields?.name ?? "name",
      },
    },
    account: {
      modelName: options.account?.modelName ?? "account",
      fields: {
        id: options.account?.fields?.id ?? "id",
        userId: options.account?.fields?.userId ?? "userId",
        provider: options.account?.fields?.provider ?? "provider",
        providerAccountId:
          options.account?.fields?.providerAccountId ?? "providerAccountId",
        passwordHash: options.account?.fields?.passwordHash ?? "passwordHash",
      },
    },
    passwordReset: {
      modelName: options.passwordReset?.modelName ?? "passwordReset",
      fields: {
        id: options.passwordReset?.fields?.id ?? "id",
        accountId: options.passwordReset?.fields?.accountId ?? "accountId",
        tokenHash: options.passwordReset?.fields?.tokenHash ?? "tokenHash",
        expiresAt: options.passwordReset?.fields?.expiresAt ?? "expiresAt",
        enabled: options.passwordReset?.fields?.enabled ?? "enabled",
      },
    },
  } as ResolveAuthSchema<O>;
}
