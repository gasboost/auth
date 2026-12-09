import { describe, expect, it, vi } from "vitest";

import { AppsScriptAuthSignOut } from "../../src/api/AppsScriptAuthSignOut";
import type { AppsScriptSessionStorage } from "../../src/storage/AppsScriptSessionStorage";

function createSessionStorage() {
  return {
    save: vi.fn(),
    get: vi.fn(),
    delete: vi.fn(),
    cleanupExpired: vi.fn(),
  } satisfies AppsScriptSessionStorage;
}

describe("AppsScriptAuthSignOut", () => {
  it("Sessionを削除する", () => {
    const sessionStorage = createSessionStorage();

    const signOut = new AppsScriptAuthSignOut(sessionStorage);

    signOut.execute("session-1");

    expect(sessionStorage.delete).toHaveBeenCalledWith("session-1");
  });

  it("SessionStorageの削除エラーをそのまま返す", () => {
    const sessionStorage = createSessionStorage();

    vi.mocked(sessionStorage.delete).mockImplementation(() => {
      throw new Error("delete failed");
    });

    const signOut = new AppsScriptAuthSignOut(sessionStorage);

    expect(() => signOut.execute("session-1")).toThrow("delete failed");
  });
});
