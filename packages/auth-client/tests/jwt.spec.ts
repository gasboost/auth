/// <reference types="google-apps-script" />
import { describe, expect, it, vi } from "vitest";
import { authClient } from "../src/client/authClient";
import { memoryAuthStorage } from "../src/core/AuthStorage";
import { jwtAuthMetadataProvider } from "../src/appsscript/authMetadataProvider";
import { NodeUtilities } from "@gasboost/fake-node";
import { JwtService } from "../../auth-core/src/jwt/JwtService";
import { RefreshService } from "../../auth-core/src/jwt/RefreshService";
import { Session as ServerSession } from "../../auth-core/src/domain/Session";
import { User } from "../../auth-core/src/domain/User";
import type { AppsScriptAuthRepository } from "../../auth-core/src/storage/AppsScriptAuthRepository";
import type { AppsScriptSessionStorage } from "../../auth-core/src/storage/AppsScriptSessionStorage";

type Session = { token: string; refreshToken: string; user: { id: string } };
const token = (expiresAt: number) =>
  `e30.${btoa(JSON.stringify({ exp: Math.floor(expiresAt / 1000) })).replace(/=/g, "")}.signature`;

function fixture() {
  const storage = memoryAuthStorage();
  let next = 0;
  const remote = {
    signIn: vi.fn(async (): Promise<Session> => ({
      token: token(Date.now() + 60_000),
      refreshToken: `refresh-${++next}`,
      user: { id: "user-1" },
    })),
    signUp: vi.fn(async (): Promise<Session> => ({
      token: token(Date.now() + 60_000),
      refreshToken: `refresh-${++next}`,
      user: { id: "user-1" },
    })),
    signOut: vi.fn(async () => {}),
    getSession: vi.fn(async () => null),
    refreshToken: vi.fn(async (): Promise<Session> => ({
      token: token(Date.now() + 60_000),
      refreshToken: `refresh-${++next}`,
      user: { id: "user-1" },
    })),
  };
  const auth = authClient({ remote, storage, jwt: { refreshLeewayMs: 5000 } });
  return { auth, remote, storage };
}

function serverFixture() {
  const storage = memoryAuthStorage();
  const sessions = new Map<string, ServerSession>();
  const sessionStorage: AppsScriptSessionStorage = {
    save: (session) => {
      sessions.set(session.id, session);
      return undefined;
    },
    get: (id) => sessions.get(id) ?? null,
    delete: (id) => {
      sessions.delete(id);
      return undefined;
    },
    cleanupExpired: () => undefined,
  };
  const user = new User({ id: "user-1", name: "Alice", accounts: [] });
  const repository = {
    user: { find: () => user },
  } as unknown as AppsScriptAuthRepository;
  const lock = {
    getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }),
  } as unknown as GoogleAppsScript.Lock.LockService;
  const utilities = new NodeUtilities();
  const jwt = new JwtService(
    {
      secret: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
      issuer: "auth",
      audience: "api",
      expiresIn: 60_000,
    },
    utilities,
  );
  const server = new RefreshService(
    jwt,
    sessionStorage,
    repository,
    undefined,
    utilities,
    lock,
    60_000,
  );
  sessionStorage.save(
    new ServerSession({
      id: "session-1",
      userId: user.id,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    }),
  );
  storage.set(server.issue("session-1").refreshToken);
  let deliver!: () => void;
  const remote = {
    signIn: async (): Promise<Session> => {
      throw new Error("unused");
    },
    signUp: async (): Promise<Session> => {
      throw new Error("unused");
    },
    getSession: async () => null,
    refreshToken: vi.fn((value: string) => {
      const result = server.refresh(value);
      return new Promise<Session>((resolve) => {
        deliver = () =>
          resolve({
            token: result.accessToken,
            refreshToken: result.refreshToken,
            user: { id: result.user.id },
          });
      });
    }),
    signOut: vi.fn(async (value: string) => server.revoke(value)),
  };
  return { storage, sessions, remote, deliver: () => deliver() };
}

describe("JWT client", () => {
  it("does not revoke a different session signed in by another tab", async () => {
    const storage = memoryAuthStorage();
    const oldToken = "r1.session-a.old.signature";
    const newToken = "r1.session-b.new.signature";
    storage.set(oldToken);
    let rejectLogout!: (error: unknown) => void;
    const remote = {
      signIn: async (): Promise<Session> => ({
        token: token(Date.now() + 60_000),
        refreshToken: newToken,
        user: { id: "user-b" },
      }),
      signUp: async (): Promise<Session> => {
        throw new Error("unused");
      },
      getSession: async () => null,
      refreshToken: async (): Promise<Session> => {
        throw new Error("unused");
      },
      signOut: vi.fn(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectLogout = reject;
          }),
      ),
    };
    const first = authClient({ remote, storage, jwt: {} });
    const second = authClient({ remote, storage, jwt: {} });
    const logout = first.signOut();
    await second.signIn(undefined);
    rejectLogout({ code: "REFRESH_CONFLICT" });
    await expect(logout).rejects.toEqual({ code: "REFRESH_CONFLICT" });
    expect(remote.signOut).toHaveBeenCalledTimes(1);
    expect(remote.signOut).toHaveBeenCalledWith(oldToken);
    expect(storage.get()).toBe(newToken);
    expect(second.getSession()?.user.id).toBe("user-b");
  });

  it("shares refresh across concurrent restore and sync", async () => {
    const { auth, remote, storage } = fixture();
    storage.set("refresh-old");
    let resolve!: (session: Session) => void;
    remote.refreshToken.mockImplementationOnce(
      () =>
        new Promise<Session>((done) => {
          resolve = done;
        }),
    );
    const first = auth.restoreSession();
    const second = auth.restoreSession();
    const syncing = auth.sync();
    expect(remote.refreshToken).toHaveBeenCalledTimes(1);
    resolve({
      token: token(Date.now() + 60_000),
      refreshToken: "refresh-new",
      user: { id: "user-1" },
    });
    expect((await first)?.refreshToken).toBe("refresh-new");
    expect((await second)?.refreshToken).toBe("refresh-new");
    expect((await syncing).synchronized).toBe(true);
    expect(storage.get()).toBe("refresh-new");
  });

  it("keeps access tokens in memory and refreshes only near expiry", async () => {
    const { auth, remote, storage } = fixture();
    const first = await auth.signIn(undefined);
    expect(storage.get()).toBe(first.refreshToken);
    expect(await auth.getAccessToken()).toBe(first.token);
    expect(remote.refreshToken).not.toHaveBeenCalled();
    const metadata = jwtAuthMetadataProvider(auth);
    expect(await metadata()).toEqual({
      "@gasboost/auth": { token: first.token },
    });
    expect(storage.get()).toBe(first.refreshToken);
  });

  it("shares one refresh across concurrent RPCs and restores from storage", async () => {
    const { auth, remote, storage } = fixture();
    storage.set("refresh-old");
    const [a, b, c] = await Promise.all([
      auth.getAccessToken(),
      auth.getAccessToken(),
      auth.getAccessToken(),
    ]);
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(remote.refreshToken).toHaveBeenCalledTimes(1);
    expect(storage.get()).toBe("refresh-1");
    const reload = authClient({ remote, storage, jwt: {} });
    await reload.restoreSession();
    expect(remote.refreshToken).toHaveBeenCalledWith("refresh-1");
    expect(reload.getToken()).toBeTruthy();
  });

  it("does not revive a session after sign out wins a refresh race", async () => {
    const { auth, remote, storage } = fixture();
    storage.set("refresh-old");
    let resolve!: (value: Session) => void;
    remote.refreshToken.mockImplementationOnce(
      () =>
        new Promise<Session>((done) => {
          resolve = done;
        }),
    );
    const pending = auth.getAccessToken();
    await auth.signOut();
    resolve({
      token: token(Date.now() + 60_000),
      refreshToken: "refresh-late",
      user: { id: "user-1" },
    });
    expect(await pending).toBeNull();
    expect(storage.get()).toBeNull();
    expect(auth.getToken()).toBeNull();
  });

  it("revokes the rotated server session when refresh wins over signOut in one tab", async () => {
    const { storage, sessions, remote, deliver } = serverFixture();
    const oldToken = storage.get()!;
    const auth = authClient({ remote, storage, jwt: {} });
    const refreshing = auth.getAccessToken();
    const signingOut = auth.signOut();
    await vi.waitFor(() =>
      expect(remote.signOut).toHaveBeenCalledWith(oldToken),
    );
    expect(sessions.get("session-1")?.refreshHash).toBeTruthy();
    deliver();
    await signingOut;
    expect(await refreshing).toBeNull();
    expect(remote.signOut).toHaveBeenCalledTimes(2);
    expect(remote.signOut.mock.calls[1]?.[0]).not.toBe(oldToken);
    expect(sessions.has("session-1")).toBe(false);
    expect(storage.get()).toBeNull();
    expect(auth.getToken()).toBeNull();
  });

  it("retries signOut with the token saved by another tab", async () => {
    const { storage, sessions, remote, deliver } = serverFixture();
    const oldToken = storage.get()!;
    const firstTab = authClient({ remote, storage, jwt: {} });
    const secondTab = authClient({ remote, storage, jwt: {} });
    const refreshing = firstTab.getAccessToken();
    const signingOut = secondTab.signOut();
    await vi.waitFor(() =>
      expect(remote.signOut).toHaveBeenCalledWith(oldToken),
    );
    deliver();
    await refreshing;
    await signingOut;
    expect(remote.signOut).toHaveBeenCalledTimes(2);
    expect(remote.signOut.mock.calls[1]?.[0]).not.toBe(oldToken);
    expect(sessions.has("session-1")).toBe(false);
    expect(storage.get()).toBeNull();
  });

  it("revokes the old rotation without clearing a newer sign-in", async () => {
    const { storage, sessions, remote, deliver } = serverFixture();
    const auth = authClient({ remote, storage, jwt: {} });
    const refreshing = auth.getAccessToken();
    const signingOut = auth.signOut();
    await vi.waitFor(() => expect(remote.signOut).toHaveBeenCalledTimes(1));
    remote.signIn = async () => ({
      token: token(Date.now() + 60_000),
      refreshToken: "new-login",
      user: { id: "user-2" },
    });
    await auth.signIn(undefined);
    deliver();
    await signingOut;
    expect(await refreshing).toBe(auth.getToken());
    expect(sessions.has("session-1")).toBe(false);
    expect(storage.get()).toBe("new-login");
    expect(auth.getSession()?.user.id).toBe("user-2");
  });

  it("preserves refresh state on network failure and clears it on confirmed rejection", async () => {
    const { auth, remote, storage } = fixture();
    storage.set("refresh-old");
    remote.refreshToken.mockRejectedValueOnce(new Error("offline"));
    await expect(auth.getAccessToken()).rejects.toThrow("offline");
    expect(storage.get()).toBe("refresh-old");
    remote.refreshToken.mockRejectedValueOnce({ code: "UNAUTHORIZED" });
    await expect(auth.getAccessToken()).rejects.toEqual({
      code: "UNAUTHORIZED",
    });
    expect(storage.get()).toBeNull();
  });

  it("uses a newer token written by another tab after a refresh conflict", async () => {
    const { auth, remote, storage } = fixture();
    storage.set("refresh-old");
    remote.refreshToken.mockImplementationOnce(async () => {
      storage.set("refresh-other-tab");
      throw { code: "REFRESH_CONFLICT" };
    });
    expect(await auth.getAccessToken()).toBeTruthy();
    expect(remote.refreshToken).toHaveBeenNthCalledWith(2, "refresh-other-tab");
    expect(storage.get()).toBe("refresh-1");
  });

  it("does not repeatedly submit a token after rotated-token storage fails", async () => {
    const { remote } = fixture();
    let saved = "refresh-old";
    const storage = {
      get: () => saved,
      set: (_value: string) => {
        throw new Error("storage full");
      },
      remove: () => {
        saved = "";
      },
    };
    const auth = authClient({ remote, storage, jwt: {} });
    await expect(auth.getAccessToken()).rejects.toThrow("storage full");
    expect(remote.refreshToken).toHaveBeenCalledTimes(1);
    await expect(auth.getAccessToken()).rejects.toThrow("Re-login required");
    expect(remote.refreshToken).toHaveBeenCalledTimes(1);
  });
});
