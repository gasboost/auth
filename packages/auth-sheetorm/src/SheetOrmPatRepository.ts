import type { PatRepository, StoredPat } from "@gasboost/auth";
import type { SheetDB } from "@gasboost/sheetorm";
import { z } from "zod";

import type {
  SheetOrmPatSchema,
  SheetOrmRecord,
  SheetOrmSchema,
  SheetOrmTableName,
} from "./SheetOrmAuthSchema";

const permissionList = z.array(z.string());

export class SheetOrmPatRepository<
  T extends SheetOrmSchema,
  P extends SheetOrmTableName<T>,
> implements PatRepository {
  constructor(
    private readonly db: SheetDB<T>,
    private readonly schema: SheetOrmPatSchema<T, P>,
  ) {}

  create(pat: StoredPat): undefined {
    const { modelName, fields } = this.schema;
    const record = this.db.definition(modelName).schema.parse({
      [fields.id]: pat.id,
      [fields.userId]: pat.userId,
      [fields.name]: pat.name,
      [fields.tokenHash]: pat.tokenHash,
      [fields.createdAt]: pat.createdAt,
      [fields.expiresAt]: pat.expiresAt,
      [fields.revokedAt]: pat.revokedAt,
      [fields.permissions]:
        pat.permissions === null ? null : JSON.stringify(pat.permissions),
    });
    this.db.transaction(() => {
      const table = this.db.table(modelName);
      const duplicate = table
        .find()
        .some(
          (existing: SheetOrmRecord<T, P>) =>
            existing[fields.id] === pat.id ||
            existing[fields.tokenHash] === pat.tokenHash,
        );
      if (duplicate) throw new Error("PAT already exists");
      table.create([record]);
    });
  }

  listByUserId(userId: string): StoredPat[] {
    const { modelName, fields } = this.schema;
    return this.db
      .find(this.db.query(modelName).and(fields.userId, "=", [userId]))
      .map((record) => this.read(record));
  }

  findByTokenHash(tokenHash: string): StoredPat | null {
    const { modelName, fields } = this.schema;
    const [record] = this.db.find(
      this.db.query(modelName).and(fields.tokenHash, "=", [tokenHash]).limit(1),
    );
    return record ? this.read(record) : null;
  }

  revoke(patId: string, revokedAt: Date): undefined {
    const { modelName, fields } = this.schema;
    this.db.transaction(() => {
      const [record] = this.db.find(
        this.db.query(modelName).and(fields.id, "=", [patId]).limit(1),
      );
      if (record?.[fields.revokedAt] === null) {
        this.db
          .table(modelName)
          .update([{ ...record, [fields.revokedAt]: revokedAt }]);
      }
    });
  }

  private read(record: SheetOrmRecord<T, P>): StoredPat {
    const { fields } = this.schema;
    const permissions = record[fields.permissions] as string | null;
    return {
      id: record[fields.id] as string,
      userId: record[fields.userId] as string,
      name: record[fields.name] as string,
      tokenHash: record[fields.tokenHash] as string,
      createdAt: record[fields.createdAt] as Date,
      expiresAt: record[fields.expiresAt] as Date | null,
      revokedAt: record[fields.revokedAt] as Date | null,
      permissions:
        permissions === null
          ? null
          : permissionList.parse(JSON.parse(permissions)),
    };
  }
}
