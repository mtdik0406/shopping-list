import { isPermissionDenied } from "./error-code";
import type { ObserveError } from "@/shared/utils/observer";

export function toObserveError(error: unknown): ObserveError {
  return isPermissionDenied(error)
    ? { code: "no-access" }
    : { code: "other", cause: error };
}
