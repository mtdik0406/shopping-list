import {
  type Firestore,
  runTransaction,
  type Transaction,
} from "firebase/firestore";
import { errorCodeOf, isPermissionDenied } from "./error-code";
import { err } from "@/shared/utils/result";

const MAX_ATTEMPTS = 5;

/**
 * 読んだ文書がコミットの前に相手の書き込みで変わる・消されると、版の不一致ではなく Rules の拒否が返ることがある
 * （ADR 0011「影響」）。拒否されたら読み直して数回まで試し直す。読み直した状態で成り立たなければ、
 * run がその理由を返す。
 */
export async function retryOnPermissionDenied<T>(
  run: () => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (!isPermissionDenied(error) || attempt >= MAX_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
    }
  }
}

/** Rules に拒否されたら試し直すトランザクション。 */
export function transact<T>(
  db: Firestore,
  body: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return retryOnPermissionDenied(() => runTransaction(db, body));
}

/** トランザクションはオフラインでは unavailable で失敗し、送信待ちにならない（ADR 0016）。その失敗を offline として返す。 */
export async function online<T>(
  run: () => Promise<T>,
): Promise<
  T | { readonly ok: false; readonly error: { readonly code: "offline" } }
> {
  try {
    return await run();
  } catch (error) {
    if (errorCodeOf(error) === "unavailable") return err({ code: "offline" });
    throw error;
  }
}
