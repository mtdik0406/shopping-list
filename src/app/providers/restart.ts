/** 読み込み直す。読み込み直すまで、呼び出し側を先へ進めず、古い状態で画面を移さない。 */
export function restartApp(): Promise<never> {
  window.location.reload();
  return new Promise<never>(() => undefined);
}
