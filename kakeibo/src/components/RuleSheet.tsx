"use client";

import { LABELS, VIEW_NAMES } from "@/lib/labels";
import { nameKey } from "@/lib/receipt";
import type { Category, EntryType, ImportRule } from "@/lib/types";
import { useApp } from "./AppProvider";
import { FormSheet } from "./ui";

/** 家計と副業のカテゴリを見出しで分けた選択肢 */
export function CategoryOptions({ categories, type }: { categories: Category[]; type?: EntryType }) {
  return (["household", "business"] as const).flatMap((account) =>
    (["expense", "income"] as const)
      .filter((t) => !type || t === type)
      .map((t) => (
        <optgroup key={account + t} label={`${VIEW_NAMES[account]}・${LABELS[account][t]}`}>
          {categories
            .filter((c) => c.account_type === account && c.type === t)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.icon} {c.name}
              </option>
            ))}
        </optgroup>
      )),
  );
}

export function RuleSheet({
  item,
  draft,
  type,
  onClose,
}: {
  item?: ImportRule;
  /** 明細から作るときの初期値 */
  draft?: { keyword: string; category_id: string };
  type?: EntryType;
  onClose: () => void;
}) {
  const { store, mutate, categories, notify } = useApp();
  const initial = item ?? draft;
  return (
    <FormSheet
      title={item ? "ルールを編集" : "ルールを追加"}
      onClose={onClose}
      onSubmit={async (form) => {
        const values = { keyword: String(form.get("keyword")).trim(), category_id: String(form.get("category_id")) };
        if (!nameKey(values.keyword)) {
          notify("キーワードには文字か数字を入れてください", true);
          return false;
        }
        return mutate(
          () =>
            item ? store.update("import_rules", item.id, values) : store.insert("import_rules", [values], "reject"),
          "ルールを保存しました",
        );
      }}
      onDelete={
        item &&
        (async () =>
          confirm(`「${item.keyword}」のルールを削除しますか？\n取り込み済みの記録は変わりません。`) &&
          mutate(() => store.remove("import_rules", item.id), "削除しました"))
      }
    >
      <label className="field">
        明細の内容にこの文字が含まれていたら
        <input name="keyword" required maxLength={100} defaultValue={initial?.keyword} placeholder="例：東京電力" />
      </label>
      <label className="field">
        このカテゴリにする
        <select name="category_id" required defaultValue={initial?.category_id ?? ""}>
          <option value="" disabled>
            選んでください
          </option>
          <CategoryOptions categories={categories} type={type} />
        </select>
      </label>
      <p className="text-xs text-sub">
        全角・半角、大文字・小文字、空白の違いは区別しません。複数のルールに当てはまるときは、長い文字のルールを優先します。
      </p>
    </FormSheet>
  );
}
