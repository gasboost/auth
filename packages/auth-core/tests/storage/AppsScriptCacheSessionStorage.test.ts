import { InMemoryCacheService } from "@gasboost/fake-core";
import { describe, expect, it } from "vitest";

import { Session } from "../../src/domain/Session";
import { AppsScriptCacheSessionStorage } from "../../src/storage/AppsScriptCacheSessionStorage";

describe("AppsScriptCacheSessionStorage", () => {
  it("Sessionを保存して取得できる", () => {
    const cacheService = new InMemoryCacheService();
    const storage = new AppsScriptCacheSessionStorage(
      cacheService.getScriptCache(),
    );

    const session = new Session({
      id: "session-1",
      userId: "user-1",
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });

    storage.save(session);

    const restored = storage.get("session-1");

    expect(restored).toEqual(session);
    expect(restored).toBeInstanceOf(Session);
  });

  it("存在しないSessionはnullを返す", () => {
    const cacheService = new InMemoryCacheService();
    const storage = new AppsScriptCacheSessionStorage(
      cacheService.getScriptCache(),
    );

    expect(storage.get("missing-session")).toBeNull();
  });

  it("保存したSessionを削除できる", () => {
    const cacheService = new InMemoryCacheService();
    const storage = new AppsScriptCacheSessionStorage(
      cacheService.getScriptCache(),
    );

    const session = new Session({
      id: "session-1",
      userId: "user-1",
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });

    storage.save(session);

    expect(storage.get("session-1")).not.toBeNull();

    storage.delete("session-1");

    expect(storage.get("session-1")).toBeNull();
  });

  it("cleanupExpiredはCacheServiceのexpirationに委譲する", () => {
    const cacheService = new InMemoryCacheService();
    const storage = new AppsScriptCacheSessionStorage(
      cacheService.getScriptCache(),
    );

    expect(storage.cleanupExpired()).toBeUndefined();
  });
});
