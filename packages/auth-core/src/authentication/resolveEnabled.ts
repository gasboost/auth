export type EnabledSetting = boolean | (() => boolean);

export function resolveEnabled(setting: EnabledSetting): boolean {
  const value = typeof setting === "function" ? setting() : setting;
  if (typeof value !== "boolean") {
    throw new TypeError("Authentication setting must return a boolean");
  }
  return value;
}
