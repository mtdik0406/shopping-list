import { initializeApp } from "firebase/app";
import { type Auth, connectAuthEmulator, getAuth } from "firebase/auth";
import {
  connectFirestoreEmulator,
  type Firestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";

export interface FirebaseServices {
  readonly auth: Auth;
  readonly db: Firestore;
}

let services: FirebaseServices | undefined;

/** 最初に呼ばれたときに初期化する。設定の値は環境変数で受ける（.env.example）。 */
export function firebaseServices(): FirebaseServices {
  services ??= initialize();
  return services;
}

function initialize(): FirebaseServices {
  const env = import.meta.env;
  const projectId = env.VITE_FIREBASE_PROJECT_ID ?? "";
  const app = initializeApp({
    apiKey: env.VITE_FIREBASE_API_KEY ?? "",
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? "",
    projectId,
    appId: env.VITE_FIREBASE_APP_ID ?? "",
  });
  const auth = getAuth(app);
  // 再読み込みの後もオフラインで閲覧・チェックでき、送信待ちが残るのは永続キャッシュだけ（ADR 0016）。
  // 単一タブの設定では、2つ目のタブで永続キャッシュが使えなくなるので、複数タブで共有する。
  const db = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  });

  const authEmulator = env.VITE_FIREBASE_AUTH_EMULATOR_HOST ?? "";
  const firestoreEmulator = env.VITE_FIRESTORE_EMULATOR_HOST ?? "";
  if (authEmulator !== "" || firestoreEmulator !== "") {
    // 実プロジェクトのデータを Emulator 用の操作で壊さないよう、demo- のプロジェクトに限る。
    if (!projectId.startsWith("demo-"))
      throw new Error("Emulator には demo- で始まるプロジェクトで接続する");
    if (authEmulator !== "")
      connectAuthEmulator(auth, `http://${authEmulator}`, {
        disableWarnings: true,
      });
    if (firestoreEmulator !== "") {
      const [host = "", port = ""] = firestoreEmulator.split(":");
      connectFirestoreEmulator(db, host, Number(port));
    }
  }
  return { auth, db };
}
