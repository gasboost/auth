import type { SessionId } from "../domain/Session";
import type { AppsScriptSessionStorage } from "../storage/AppsScriptSessionStorage";

export class AppsScriptAuthSignOut {
  constructor(private readonly sessionStorage: AppsScriptSessionStorage) {}

  public execute(sessionId: SessionId): void {
    this.sessionStorage.delete(sessionId);
  }
}
