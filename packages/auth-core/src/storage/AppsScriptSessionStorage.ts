import type { Session, SessionId } from "../domain/Session";

export interface AppsScriptSessionStorage {
  save(session: Session): undefined;
  get(id: SessionId): Session | null;
  delete(id: SessionId): undefined;
  cleanupExpired(): undefined;
}
