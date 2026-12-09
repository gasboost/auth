import type { KeyedTableDefinition } from "@gasboost/table";
import { z } from "zod";

import {
  resolveAuthSchema,
  type AuthSchema,
  type AuthSchemaOptions,
  type PatSchema,
  type ResolveAuthSchema,
} from "./AuthSchema";

type UserShape<S extends AuthSchema> = {
  [K in S["user"]["fields"]["id"] | S["user"]["fields"]["name"]]: z.ZodString;
};

type AccountShape<S extends AuthSchema> = {
  [
    K in
      | S["account"]["fields"]["id"]
      | S["account"]["fields"]["userId"]
      | S["account"]["fields"]["provider"]
      | S["account"]["fields"]["providerAccountId"]
      | S["account"]["fields"]["passwordHash"]
  ]: K extends S["account"]["fields"]["provider"]
    ? z.ZodEnum<{ emailPassword: "emailPassword"; appsScript: "appsScript" }>
    : K extends S["account"]["fields"]["passwordHash"]
      ? z.ZodNullable<z.ZodString>
      : z.ZodString;
};

type PasswordResetShape<S extends AuthSchema> = {
  [
    K in
      | S["passwordReset"]["fields"]["id"]
      | S["passwordReset"]["fields"]["accountId"]
      | S["passwordReset"]["fields"]["tokenHash"]
      | S["passwordReset"]["fields"]["expiresAt"]
      | S["passwordReset"]["fields"]["enabled"]
  ]: K extends S["passwordReset"]["fields"]["expiresAt"]
    ? z.ZodDate
    : K extends S["passwordReset"]["fields"]["enabled"]
      ? z.ZodBoolean
      : z.ZodString;
};

function ensureUniqueFieldNames(
  modelName: string,
  fields: Record<string, string>,
) {
  const fieldNames = Object.values(fields);
  if (new Set(fieldNames).size !== fieldNames.length) {
    throw new Error(`Field names for '${modelName}' must be unique.`);
  }
}

function keyedTable<
  const N extends string,
  const S extends z.ZodObject,
  const PK extends string,
>(definition: { name: N; schema: S; primaryKey: PK }) {
  return definition as KeyedTableDefinition<N, S> & { readonly primaryKey: PK };
}

type PatShape<S extends PatSchema> = {
  [K in keyof S["fields"] as S["fields"][K] & string]: K extends
    "expiresAt" | "revokedAt"
    ? z.ZodNullable<z.ZodDate>
    : K extends "createdAt"
      ? z.ZodDate
      : K extends "permissions"
        ? z.ZodNullable<z.ZodString>
        : z.ZodString;
};

function createPatDefinition<const S extends PatSchema>(schema: S) {
  ensureUniqueFieldNames(schema.modelName, schema.fields);
  const tableSchema = z.object({
    [schema.fields.id]: z.string(),
    [schema.fields.userId]: z.string(),
    [schema.fields.name]: z.string(),
    [schema.fields.tokenHash]: z.string(),
    [schema.fields.createdAt]: z.date(),
    [schema.fields.expiresAt]: z.date().nullable(),
    [schema.fields.revokedAt]: z.date().nullable(),
    [schema.fields.permissions]: z.string().nullable(),
  } as PatShape<S>);
  return keyedTable({
    name: schema.modelName as S["modelName"],
    schema: tableSchema,
    primaryKey: schema.fields.id as S["fields"]["id"],
  });
}

type PatDefinition<S> = S extends PatSchema
  ? { pat: ReturnType<typeof createPatDefinition<S>> }
  : { pat?: undefined };

export function createAuthTables<
  const O extends AuthSchemaOptions = Record<never, never>,
>(options: O = {} as O) {
  const schema = resolveAuthSchema(options);

  ensureUniqueFieldNames(schema.user.modelName, schema.user.fields);
  ensureUniqueFieldNames(schema.account.modelName, schema.account.fields);
  ensureUniqueFieldNames(
    schema.passwordReset.modelName,
    schema.passwordReset.fields,
  );

  const userSchema = z.object({
    [schema.user.fields.id]: z.string(),
    [schema.user.fields.name]: z.string(),
  } as UserShape<typeof schema>);

  const accountSchema = z.object({
    [schema.account.fields.id]: z.string(),
    [schema.account.fields.userId]: z.string(),
    [schema.account.fields.provider]: z.enum(["emailPassword", "appsScript"]),
    [schema.account.fields.providerAccountId]: z.string(),
    [schema.account.fields.passwordHash]: z.string().nullable(),
  } as AccountShape<typeof schema>);

  const passwordResetSchema = z.object({
    [schema.passwordReset.fields.id]: z.string(),
    [schema.passwordReset.fields.accountId]: z.string(),
    [schema.passwordReset.fields.tokenHash]: z.string(),
    [schema.passwordReset.fields.expiresAt]: z.date(),
    [schema.passwordReset.fields.enabled]: z.boolean(),
  } as PasswordResetShape<typeof schema>);

  const tables = {
    schema,
    user: keyedTable({
      name: schema.user.modelName,
      schema: userSchema,
      primaryKey: schema.user.fields.id,
    }),
    account: keyedTable({
      name: schema.account.modelName,
      schema: accountSchema,
      primaryKey: schema.account.fields.id,
    }),
    passwordReset: keyedTable({
      name: schema.passwordReset.modelName,
      schema: passwordResetSchema,
      primaryKey: schema.passwordReset.fields.id,
    }),
  } as const;

  return (
    schema.pat ? { ...tables, pat: createPatDefinition(schema.pat) } : tables
  ) as typeof tables & PatDefinition<ResolveAuthSchema<O>["pat"]>;
}
