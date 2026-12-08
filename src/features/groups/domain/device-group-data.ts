/** この起動で、Firestore を使う前に端末のキャッシュを消したか。 */
export type LaunchClearing = "not-requested" | "cleared" | "failed";

/** 端末にグループの内容が残っているかもしれないことを示すもの。 */
export interface GroupDataEvidence {
  /** メモリ上の所属が member・deleting だった。 */
  readonly wasInGroup: boolean;
  /** 所属している間に付けた印が、まだ消えていない。 */
  readonly marked: boolean;
  readonly savedLists: number;
  readonly records: number;
}

export function mayHoldGroupData(evidence: GroupDataEvidence): boolean {
  return (
    evidence.wasInGroup ||
    evidence.marked ||
    evidence.savedLists > 0 ||
    evidence.records > 0
  );
}

/**
 * 読み直した所属で、端末に残したグループの内容をどうするか（FR-007、ui.md S-35）。
 * stillInGroup は、読み直した所属が member・deleting であること。
 * この起動で消していれば、もう残っていない。消せなかったなら、読み込み直しても同じなので、消せないまま進める
 * （頼みは残り、次の起動で消し直す）。
 */
export function groupDataOnDevice(
  stillInGroup: boolean,
  mayHold: boolean,
  clearing: LaunchClearing,
): "keep" | "clear" | "cannot-clear" {
  if (stillInGroup) return "keep";
  if (clearing === "failed") return "cannot-clear";
  if (clearing === "cleared" || !mayHold) return "keep";
  return "clear";
}
