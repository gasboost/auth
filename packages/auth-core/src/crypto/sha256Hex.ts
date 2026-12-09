export function sha256Hex(
  utilities: Pick<
    GoogleAppsScript.Utilities.Utilities,
    "computeDigest" | "DigestAlgorithm"
  >,
  value: string,
): string {
  return utilities
    .computeDigest(utilities.DigestAlgorithm.SHA_256, value)
    .map((byte) => (byte & 0xff).toString(16).padStart(2, "0"))
    .join("");
}
