import { sha256Hex } from "../crypto/sha256Hex";

export class PasswordResetToken {
  constructor(public readonly value: string) {}
  static generate(
    utilities: GoogleAppsScript.Utilities.Utilities,
  ): PasswordResetToken {
    const token = utilities.getUuid();
    return new PasswordResetToken(token);
  }

  public hash(utilities: GoogleAppsScript.Utilities.Utilities): string {
    return sha256Hex(utilities, this.value);
  }
}
