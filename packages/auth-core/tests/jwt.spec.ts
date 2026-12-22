import { NodeUtilities } from "@gasboost/fake-node";
import { describe, expect, it, vi } from "vitest";
import { JwtService, JwtVerifier } from "../src/jwt/JwtService";
import { RefreshService } from "../src/jwt/RefreshService";
import { Session } from "../src/domain/Session";
import { User } from "../src/domain/User";
import { AppsScriptAuth } from "../src/AppsScriptAuth";
import { publicApiFixture } from "./helpers/publicApi";
import type { AppsScriptSessionStorage } from "../src/storage/AppsScriptSessionStorage";
import type { AppsScriptAuthRepository } from "../src/storage/AppsScriptAuthRepository";

const options = {
  secret: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
  issuer: "auth",
  audience: "api",
  expiresIn: 60_000,
};

describe("JWT", () => {
  it("requires PropertiesService for a thirty-day session", () => {
    const { config } = publicApiFixture(false, false);
    const lock = {
      getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }),
    } as unknown as GoogleAppsScript.Lock.LockService;
    const runtime = { ...config.runtime, lockService: lock };
    expect(
      () =>
        new AppsScriptAuth({
          ...config,
          runtime,
          session: { storageType: "cache", expiresIn: 30 * 86_400_000 },
          jwt: options,
        }),
    ).toThrow("six hours");
    expect(
      () =>
        new AppsScriptAuth({
          ...config,
          runtime,
          session: { storageType: "properties", expiresIn: 30 * 86_400_000 },
          jwt: options,
        }),
    ).not.toThrow();
  });

  it("extends every existing sign-in and sign-up path without changing hooks", () => {
    const { config } = publicApiFixture();
    const lock = {
      getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }),
    } as unknown as GoogleAppsScript.Lock.LockService;
    const auth = new AppsScriptAuth({
      ...config,
      runtime: { ...config.runtime, lockService: lock },
      session: { storageType: "properties", expiresIn: 86_400_000 },
      jwt: options,
    });
    const appsSignUp = auth.signUp.appsScript({ name: "Alice" });
    const appsSignIn = auth.signIn.appsScript({});
    const emailInput = {
      name: "Bob",
      email: "bob@example.com",
      password: "password123",
    };
    const emailSignUp = auth.signUp.email(emailInput);
    const emailSignIn = auth.signIn.email({
      email: emailInput.email,
      password: emailInput.password,
    });
    for (const result of [appsSignUp, appsSignIn, emailSignUp, emailSignIn]) {
      expect(auth.session.get(result.session.id)).toBeNull();
      expect(result.refreshToken).toMatch(/^r1\./);
      expect(auth.jwt?.verify(result.accessToken!)?.sub).toBe(result.user.id);
      expect(result.hooks).toEqual({ customToken: "public-token" });
    }
  });

  it("produces standard HS256 and checks signature, claims, and expiry", () => {
    const utilities = new NodeUtilities();
    vi.spyOn(utilities, "getUuid").mockReturnValue("jti-1");
    const jwt = new JwtService(options, utilities);
    const now = 1_700_000_000_000;
    const token = jwt.issue("user-1", now);
    const [header, payload] = token.split(".");
    expect(token).toBe(
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJpc3MiOiJhdXRoIiwiYXVkIjoiYXBpIiwiaWF0IjoxNzAwMDAwMDAwLCJleHAiOjE3MDAwMDAwNjAsImp0aSI6Imp0aS0xIn0.TiTXoasS-IGucaf613pLIDHzg41x4XCoKFE7yizWwM0",
    );
    expect(jwt.verify(token, now)?.sub).toBe("user-1");
    expect(
      new JwtVerifier(options, new NodeUtilities()).verify(token, now)?.sub,
    ).toBe("user-1");
    expect(jwt.verify(token, now + 60_000)).toBeNull();
    expect(jwt.verify(`${header}.${payload}.bad`, now)).toBeNull();
    expect(
      new JwtService(
        { ...options, issuer: "other" },
        new NodeUtilities(),
      ).verify(token, now),
    ).toBeNull();
    expect(
      new JwtService(
        { ...options, audience: "other" },
        new NodeUtilities(),
      ).verify(token, now),
    ).toBeNull();
    expect(
      new JwtService(
        { ...options, secret: "AQECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8" },
        new NodeUtilities(),
      ).verify(token, now),
    ).toBeNull();
  });

  it("rejects a correctly signed token with the wrong algorithm or missing claims", () => {
    const utilities = new NodeUtilities();
    const jwt = new JwtService(options, utilities);
    const now = 1_700_000_000_000;
    const encode = (value: unknown) =>
      utilities.base64EncodeWebSafe(JSON.stringify(value)).replace(/=+$/, "");
    const sign = (header: unknown, payload: unknown) => {
      const body = `${encode(header)}.${encode(payload)}`;
      return `${body}.${jwt.signOpaque(body)}`;
    };
    const claims = {
      sub: "user-1",
      iss: "auth",
      aud: "api",
      iat: 1_700_000_000,
      exp: 1_700_000_060,
      jti: "jti-1",
    };
    expect(
      jwt.verify(sign({ alg: "none", typ: "JWT" }, claims), now),
    ).toBeNull();
    expect(
      jwt.verify(
        sign({ alg: "HS256", typ: "JWT" }, { ...claims, jti: undefined }),
        now,
      ),
    ).toBeNull();
    expect(
      jwt.verify(
        sign({ alg: "HS256", typ: "JWT" }, { ...claims, exp: "later" }),
        now,
      ),
    ).toBeNull();
    expect(
      jwt.verify(
        sign({ alg: "HS256", typ: "JWT" }, { ...claims, iat: 1_700_000_001 }),
        now,
      ),
    ).toBeNull();
  });

  it("rotates hashed refresh tokens, extends expiry, and revokes on reuse", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
      const sessions = new Map<string, Session>();
      const storage: AppsScriptSessionStorage = {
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
      const jwt = new JwtService(options, new NodeUtilities());
      const refresh = new RefreshService(
        jwt,
        storage,
        repository,
        undefined,
        new NodeUtilities(),
        lock,
        86_400_000,
      );
      storage.save(
        new Session({
          id: "session-1",
          userId: user.id,
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + 86_400_000),
        }),
      );
      const first = refresh.issue("session-1");
      expect(sessions.get("session-1")?.refreshHash).not.toContain(
        first.refreshToken,
      );
      expect(jwt.verify(first.refreshToken)).toBeNull();
      vi.advanceTimersByTime(1000);
      const second = refresh.refresh(first.refreshToken);
      expect(second.refreshToken).not.toBe(first.refreshToken);
      expect(second.session.expiresAt.getTime()).toBe(Date.now() + 86_400_000);
      expect(() => refresh.refresh(first.refreshToken)).toThrowError(
        expect.objectContaining({ code: "REFRESH_CONFLICT" }),
      );
      vi.advanceTimersByTime(10_001);
      expect(() => refresh.refresh(first.refreshToken)).toThrow();
      expect(sessions.has("session-1")).toBe(false);
      expect(() => refresh.refresh(second.refreshToken)).toThrow();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not return a second token when rotation persistence fails", () => {
    const sessions = new Map<string, Session>();
    let fail = false;
    const storage: AppsScriptSessionStorage = {
      save: (session) => {
        if (fail) throw new Error("write failed");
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
    const service = new RefreshService(
      new JwtService(options, new NodeUtilities()),
      storage,
      repository,
      undefined,
      new NodeUtilities(),
      lock,
      86_400_000,
    );
    storage.save(
      new Session({
        id: "session-1",
        userId: user.id,
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 86_400_000),
      }),
    );
    const first = service.issue("session-1");
    fail = true;
    expect(() => service.refresh(first.refreshToken)).toThrow("write failed");
    fail = false;
    expect(service.refresh(first.refreshToken).refreshToken).not.toBe(
      first.refreshToken,
    );
  });
});
