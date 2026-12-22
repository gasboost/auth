import { AuthError, AUTH_ERROR_CODES } from "../errors";
import { Session } from "../domain/Session";
import { SessionDTO } from "../dto/SessionDTO";
import { UserDTO } from "../dto/UserDTO";
import type { UserDataProvider } from "../api/UserData";
import { resolveUser } from "../api/UserData";
import type { AppsScriptAuthRepository } from "../storage/AppsScriptAuthRepository";
import type { AppsScriptSessionStorage } from "../storage/AppsScriptSessionStorage";
import { JwtService } from "./JwtService";

const conflictWindowMs = 10_000;
const unauthorized = () =>
  new AuthError({
    code: AUTH_ERROR_CODES.UNAUTHORIZED,
    message: "Unauthorized",
  });

/** The refresh token is opaque to callers; its authenticated session ID is only an index. */
export class RefreshService<TData = never> {
  constructor(
    private readonly jwt: JwtService,
    private readonly storage: AppsScriptSessionStorage,
    private readonly repository: AppsScriptAuthRepository,
    private readonly userData: UserDataProvider<TData> | undefined,
    private readonly utilities: GoogleAppsScript.Utilities.Utilities,
    private readonly lockService: GoogleAppsScript.Lock.LockService,
    private readonly sessionTtl: number,
  ) {}

  private locked<T>(operation: () => T): T {
    const lock = this.lockService.getScriptLock();
    lock.waitLock(30_000);
    try {
      return operation();
    } finally {
      lock.releaseLock();
    }
  }

  private parse(token: string): string | null {
    if (typeof token !== "string" || token.length > 512) return null;
    const parts = token.split(".");
    if (
      parts.length !== 4 ||
      parts[0] !== "r1" ||
      !/^[A-Za-z0-9_-]+$/.test(parts[1]) ||
      !/^[A-Za-z0-9_-]+$/.test(parts[2]) ||
      !this.jwt.verifyOpaque(parts.slice(0, 3).join("."), parts[3])
    )
      return null;
    return parts[1];
  }

  private token(sessionId: string): string {
    const nonce = `${this.utilities.getUuid().replace(/-/g, "")}${this.utilities.getUuid().replace(/-/g, "")}`;
    const body = `r1.${sessionId}.${nonce}`;
    return `${body}.${this.jwt.signOpaque(body)}`;
  }

  /** Complete a successful legacy login without repeating authentication or hooks. */
  issue(sessionId: string) {
    return this.locked(() => {
      const session = this.storage.get(sessionId);
      if (!session || session.expiresAt.getTime() <= Date.now())
        throw unauthorized();
      const refreshToken = this.token(session.id);
      const next = new Session({
        ...session,
        refreshHash: this.jwt.hash(refreshToken),
      });
      this.storage.save(next);
      if (this.storage.get(session.id)?.refreshHash !== next.refreshHash) {
        this.storage.delete(session.id);
        throw new Error("Session storage must preserve refreshHash");
      }
      return { accessToken: this.jwt.issue(session.userId), refreshToken };
    });
  }

  refresh(refreshToken: string) {
    const sessionId = this.parse(refreshToken);
    if (!sessionId) throw unauthorized();
    return this.locked(() => {
      const session = this.storage.get(sessionId);
      const now = Date.now();
      if (
        !session ||
        session.expiresAt.getTime() <= now ||
        !session.refreshHash
      )
        throw unauthorized();
      if (session.refreshHash !== this.jwt.hash(refreshToken)) {
        // Concurrent tabs may submit the previous token while one rotation is in flight.
        if (
          session.rotatedAt &&
          now - session.rotatedAt.getTime() < conflictWindowMs
        ) {
          throw new AuthError({
            code: AUTH_ERROR_CODES.REFRESH_CONFLICT,
            message: "Refresh conflict",
          });
        }
        this.storage.delete(session.id);
        throw unauthorized();
      }
      const baseUser = this.repository.user.find(session.userId);
      if (!baseUser) {
        this.storage.delete(session.id);
        throw unauthorized();
      }
      const user = resolveUser(baseUser, this.userData);
      const nextToken = this.token(session.id);
      const next = new Session({
        id: session.id,
        userId: session.userId,
        createdAt: session.createdAt,
        expiresAt: new Date(now + this.sessionTtl),
        refreshHash: this.jwt.hash(nextToken),
        rotatedAt: new Date(now),
      });
      this.storage.save(next);
      if (this.storage.get(session.id)?.refreshHash !== next.refreshHash) {
        this.storage.delete(session.id);
        throw new Error("Session storage failed to persist rotation");
      }
      return {
        user: new UserDTO<TData>(user),
        session: new SessionDTO(next),
        accessToken: this.jwt.issue(session.userId, now),
        refreshToken: nextToken,
      };
    });
  }

  revoke(refreshToken: string): void {
    const sessionId = this.parse(refreshToken);
    if (!sessionId) throw unauthorized();
    this.locked(() => {
      const session = this.storage.get(sessionId);
      if (!session || !session.refreshHash) throw unauthorized();
      if (session.refreshHash !== this.jwt.hash(refreshToken)) {
        if (
          session.rotatedAt &&
          Date.now() - session.rotatedAt.getTime() < conflictWindowMs
        ) {
          throw new AuthError({
            code: AUTH_ERROR_CODES.REFRESH_CONFLICT,
            message: "Refresh conflict",
          });
        }
        this.storage.delete(session.id);
        throw unauthorized();
      }
      this.storage.delete(session.id);
    });
  }
}
