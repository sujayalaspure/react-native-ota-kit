/**
 * versionRange.ts
 * ───────────────
 * Minimal, dependency-free check of a native app version against the signed
 * `appVersionRange` of a release.
 *
 * Grammar (must match APP_VERSION_RANGE_RE in tools/ota-cli/src/signing.ts):
 *   "*"                      — any version
 *   "<cmp> [<cmp> ...]"      — every comparator must hold
 *   <cmp> := (">=" | "<=" | ">" | "<" | "=")? MAJOR.MINOR.PATCH
 *
 * Anything outside this grammar is rejected (fail closed).
 */

const COMPARATOR_RE = /^(>=|<=|>|<|=)?(\d{1,9})\.(\d{1,9})\.(\d{1,9})$/;

type Version = [number, number, number];

/** Parses an installed app version: "1", "1.2" or "1.2.3" (missing parts = 0). */
export function parseAppVersion(v: string): Version | null {
  const m = /^(\d{1,9})(?:\.(\d{1,9}))?(?:\.(\d{1,9}))?$/.exec(v.trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)];
}

function compare(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

/** True when `appVersion` satisfies `range`; false for any malformed input. */
export function satisfiesAppVersionRange(appVersion: string, range: string): boolean {
  const version = parseAppVersion(appVersion);
  if (!version || typeof range !== 'string') return false;
  if (range === '*') return true;

  const parts = range.split(' ');
  if (parts.length === 0) return false;

  for (const part of parts) {
    const m = COMPARATOR_RE.exec(part);
    if (!m) return false;
    const op = m[1] ?? '=';
    const c = compare(version, [Number(m[2]), Number(m[3]), Number(m[4])]);
    const ok =
      op === '>=' ? c >= 0 :
      op === '<=' ? c <= 0 :
      op === '>'  ? c > 0 :
      op === '<'  ? c < 0 :
      c === 0;
    if (!ok) return false;
  }
  return true;
}
