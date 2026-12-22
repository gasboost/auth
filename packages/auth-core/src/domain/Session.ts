export type SessionId = string;

export class Session {
  readonly id: SessionId;
  readonly userId: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  /** SHA-256 of the current refresh token. Absent for legacy sessions. */
  readonly refreshHash?: string;
  readonly rotatedAt?: Date;

  constructor({
    id,
    userId,
    createdAt,
    expiresAt,
    refreshHash,
    rotatedAt,
  }: {
    id: SessionId;
    userId: string;
    createdAt: Date;
    expiresAt: Date;
    refreshHash?: string;
    rotatedAt?: Date;
  }) {
    this.id = id;
    this.userId = userId;
    this.createdAt = createdAt;
    this.expiresAt = expiresAt;
    this.refreshHash = refreshHash;
    this.rotatedAt = rotatedAt;
  }

  isExpired(now: Date): boolean {
    return now > this.expiresAt;
  }
}
