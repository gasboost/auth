import { describe, expect, it, vi } from "vitest";

import { SignUp } from "../../src/api/SignUp";
import { User } from "../../src/domain/User";
import type { Registration } from "../../src/registration/Registration";
import type { AppsScriptSessionStorage } from "../../src/storage/AppsScriptSessionStorage";

describe("SignUp", () => {
  it("登録したUserでSessionを作成して保存する", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-09T00:00:00.000Z"));

    const user = new User({
      id: "user-1",
      name: "Taro",
      accounts: [],
    });

    const registration = {
      register: vi.fn().mockReturnValue(user),
    } satisfies Registration<{
      name: string;
    }>;

    const sessionStorage = {
      save: vi.fn(),
      get: vi.fn(),
      delete: vi.fn(),
      cleanupExpired: vi.fn(),
    } satisfies AppsScriptSessionStorage;

    const utilities = {
      getUuid: vi.fn(() => "session-1"),
    } as unknown as GoogleAppsScript.Utilities.Utilities;

    const signUp = new SignUp({
      sessionStorage,
      registration,
      utilities,
      expiresIn: 1000 * 60 * 20,
    });

    const input = {
      name: "Taro",
    };

    const result = signUp.execute(input);

    expect(registration.register).toHaveBeenCalledWith(input);

    expect(result).not.toHaveProperty("hooks");
    expect(result.user).toEqual({ id: user.id, name: user.name });
    expect(result.user).not.toHaveProperty("accounts");
    expect(result.session.id).toBe("session-1");
    expect(result.session.userId).toBe("user-1");
    expect(result.session.createdAt).toEqual(
      new Date("2026-09-09T00:00:00.000Z"),
    );
    expect(result.session.expiresAt).toEqual(
      new Date("2026-09-09T00:20:00.000Z"),
    );

    expect(sessionStorage.save).toHaveBeenCalledWith(result.session);

    vi.useRealTimers();
  });

  it("登録に失敗した場合はSessionを保存しない", () => {
    const registration = {
      register: vi.fn().mockImplementation(() => {
        throw new Error("Registration failed");
      }),
    } satisfies Registration<unknown>;

    const sessionStorage = {
      save: vi.fn(),
      get: vi.fn(),
      delete: vi.fn(),
      cleanupExpired: vi.fn(),
    } satisfies AppsScriptSessionStorage;

    const signUp = new SignUp({
      sessionStorage,
      registration,
      utilities: {
        getUuid: vi.fn(() => "session-1"),
      } as unknown as GoogleAppsScript.Utilities.Utilities,
      expiresIn: 1000,
    });

    expect(() => signUp.execute({})).toThrow("Registration failed");

    expect(sessionStorage.save).not.toHaveBeenCalled();
  });

  it("Session保存に失敗した場合はそのエラーを伝播する", () => {
    const user = new User({
      id: "user-1",
      name: "Taro",
      accounts: [],
    });

    const registration = {
      register: vi.fn().mockReturnValue(user),
    } satisfies Registration<unknown>;

    const sessionStorage = {
      save: vi.fn().mockImplementation(() => {
        throw new Error("Storage failed");
      }),
      get: vi.fn(),
      delete: vi.fn(),
      cleanupExpired: vi.fn(),
    } satisfies AppsScriptSessionStorage;

    const signUp = new SignUp({
      sessionStorage,
      registration,
      utilities: {
        getUuid: vi.fn(() => "session-1"),
      } as unknown as GoogleAppsScript.Utilities.Utilities,
      expiresIn: 1000,
    });

    expect(() => signUp.execute({})).toThrow("Storage failed");
  });
  it.each([false, true])(
    "preserves hook errors and rolls back only the session (delete fails: %s)",
    (deleteFails) => {
      const error = new Error("Hook failed");
      const user = new User({ id: "user-1", name: "Taro", accounts: [] });
      const registration = { register: vi.fn().mockReturnValue(user) };
      const sessionStorage = {
        save: vi.fn(),
        get: vi.fn(),
        cleanupExpired: vi.fn(),
        delete: deleteFails
          ? vi.fn().mockImplementation(() => {
              throw new Error("Delete failed");
            })
          : vi.fn(),
      };
      const afterSignIn = vi.fn(() => {
        throw error;
      });
      const signUp = new SignUp({
        registration,
        sessionStorage,
        afterSignIn,
        expiresIn: 1000,
        utilities: {
          getUuid: () => "session-1",
        } as GoogleAppsScript.Utilities.Utilities,
      });
      let caught: unknown;
      try {
        signUp.execute({});
      } catch (cause) {
        caught = cause;
      }
      expect(caught).toBe(error);
      expect(afterSignIn).toHaveBeenCalledOnce();
      expect(afterSignIn).toHaveBeenCalledWith({
        user,
        session: sessionStorage.save.mock.calls[0]![0],
      });
      expect(sessionStorage.delete).toHaveBeenCalledExactlyOnceWith(
        "session-1",
      );
      expect(registration.register).toHaveBeenCalledOnce();
    },
  );
});
