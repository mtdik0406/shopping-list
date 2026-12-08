import type { Result } from "@/shared/utils/result";
import type { NameError } from "@/shared/domain/name-policy";

/** リスト名が上限を超えたときの文言「名前は50文字以内」（ui.md 6.3）。 */
export function listNameError(
  resolved: Result<unknown, NameError>,
): string | undefined {
  return !resolved.ok && resolved.error.code === "name-too-long"
    ? `名前は${String(resolved.error.max)}文字以内`
    : undefined;
}
