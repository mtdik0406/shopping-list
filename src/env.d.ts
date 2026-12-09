/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  readonly VITE_FIREBASE_AUTH_EMULATOR_HOST?: string;
  readonly VITE_FIRESTORE_EMULATOR_HOST?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** 開発用のビルド（APP_VARIANT=dev）か。vite.config.ts の define で置き換える。 */
declare const __DEV_TIMING__: boolean;

/** 画面の見出しに出すアプリの名前。開発用のビルドでは開発用と分かる名前。vite.config.ts の define で置き換える。 */
declare const __APP_NAME__: string;
