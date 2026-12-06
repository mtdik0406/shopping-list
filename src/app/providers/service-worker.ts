interface RegisterOptions {
  onNeedRefresh?: () => void;
  onRegisteredSW?: (
    url: string,
    registration: ServiceWorkerRegistration | undefined,
  ) => void;
}

type Register = (
  options: RegisterOptions,
) => (reloadPage?: boolean) => Promise<void>;

/**
 * 新しい版の Service Worker を、画面が隠れたとき（ほかのアプリやタブに切り替えたとき）に入れ替えて再読み込みする。
 * 表示中に再読み込みすると、入力中の内容が消える。
 * 開いたままの画面はページを移動しないので、ブラウザが更新を確かめない。画面が表示に戻るたびに確かめる。
 */
export function registerServiceWorker(register: Register, doc = document) {
  let needRefresh = false;
  const updateServiceWorker = register({
    onNeedRefresh: () => {
      needRefresh = true;
    },
    onRegisteredSW: (_url, registration) => {
      doc.addEventListener("visibilitychange", () => {
        if (doc.visibilityState === "visible")
          void registration?.update().catch(() => undefined);
      });
    },
  });
  doc.addEventListener("visibilitychange", () => {
    if (needRefresh && doc.visibilityState === "hidden")
      void updateServiceWorker(true);
  });
}
