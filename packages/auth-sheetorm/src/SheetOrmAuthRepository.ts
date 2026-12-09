import type { AppsScriptAuthRepository } from "@gasboost/auth";
import type { SheetDB } from "@gasboost/sheetorm";

import { SheetOrmAccountRepository } from "./SheetOrmAccountRepository";
import type {
  SheetOrmAuthSchema,
  SheetOrmPatSchema,
  SheetOrmSchema,
  SheetOrmTableName,
} from "./SheetOrmAuthSchema";
import { SheetOrmPatRepository } from "./SheetOrmPatRepository";
import { SheetOrmPasswordCredentialRepository } from "./SheetOrmPasswordCredentialRepository";
import { SheetOrmUserRepository } from "./SheetOrmUserRepository";

export class SheetOrmAuthRepository<
  T extends SheetOrmSchema,
  U extends SheetOrmTableName<T>,
  A extends SheetOrmTableName<T>,
  R extends SheetOrmTableName<T>,
  P extends SheetOrmTableName<T> = SheetOrmTableName<T>,
> implements AppsScriptAuthRepository {
  public readonly pat?: SheetOrmPatRepository<T, P>;

  public readonly account: SheetOrmAccountRepository<T, U, A, R>;
  public readonly user: SheetOrmUserRepository<T, U, A, R>;
  public readonly passwordCredential: SheetOrmPasswordCredentialRepository<
    T,
    U,
    A,
    R
  >;

  constructor({
    db,
    schema,
  }: {
    db: SheetDB<T>;
    schema: SheetOrmAuthSchema<T, U, A, R> & { pat?: SheetOrmPatSchema<T, P> };
  }) {
    if (schema.pat) this.pat = new SheetOrmPatRepository(db, schema.pat);

    this.account = new SheetOrmAccountRepository(db, schema);

    this.user = new SheetOrmUserRepository({
      db,
      schema,
    });

    this.passwordCredential = new SheetOrmPasswordCredentialRepository({
      db,
      schema,
    });
  }
}
