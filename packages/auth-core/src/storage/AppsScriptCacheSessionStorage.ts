import { Session, type SessionId } from "../domain/Session";
import type { AppsScriptSessionStorage } from "./AppsScriptSessionStorage";

export class AppsScriptCacheSessionStorage implements AppsScriptSessionStorage {
  constructor(private readonly storage: GoogleAppsScript.Cache.Cache) {}

  save(session: Session): undefined {
    const expirationInSeconds = Math.floor(
      (session.expiresAt.getTime() - Date.now()) / 1000,
    );

    this.storage.put(session.id, JSON.stringify(session), expirationInSeconds);
  }

  get(id: SessionId): Session | null {
    const value = this.storage.get(id);

    if (!value) {
      return null;
    }

    const data = JSON.parse(value) as {
      id: SessionId;
      userId: string;
      createdAt: string;
      expiresAt: string;
      refreshHash?: string;
      rotatedAt?: string;
    };

    return new Session({
      id: data.id,
      userId: data.userId,
      createdAt: new Date(data.createdAt),
      expiresAt: new Date(data.expiresAt),
      ...(data.refreshHash ? { refreshHash: data.refreshHash } : {}),
      ...(data.rotatedAt ? { rotatedAt: new Date(data.rotatedAt) } : {}),
    });
  }

  delete(id: SessionId): undefined {
    this.storage.remove(id);
  }

  cleanupExpired(): undefined {
    // CacheService handles expiration automatically.
  }
}
