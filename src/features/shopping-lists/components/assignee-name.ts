import type { AssigneeLabel } from "../domain/assignee";

/** 担当の呼び方（ui.md 第4章）。 */
export function assigneeName(label: AssigneeLabel): string {
  switch (label.type) {
    case "self":
      return "自分";
    case "partner":
      return label.nickname;
    case "former":
      return "以前のメンバー";
  }
}
