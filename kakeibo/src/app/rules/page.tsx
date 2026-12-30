"use client";

import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { RuleSheet } from "@/components/RuleSheet";
import { LABELS, VIEW_NAMES } from "@/lib/labels";
import type { ImportRule } from "@/lib/types";

export default function RulesPage() {
  const { rules, categories } = useApp();
  const [editing, setEditing] = useState<{ item?: ImportRule } | null>(null);
  return (
    <>
      <h1 className="mb-4 text-center text-lg font-bold">カテゴリの自動判定ルール</h1>
      <section className="card">
        <p className="text-sm text-sub">
          明細CSVを取り込むとき、内容に含まれる文字でカテゴリを決めます。ルールがない明細は、アプリ内の店名辞書で推測します。
        </p>
        <ul className="mt-2 divide-y divide-line">
          {rules.map((r) => {
            const c = categories.find((x) => x.id === r.category_id);
            return (
              <li key={r.id}>
                <button
                  className="flex w-full items-center gap-3 py-2.5 text-left"
                  onClick={() => setEditing({ item: r })}
                >
                  <span className="min-w-0 flex-1 truncate">{r.keyword}</span>
                  <span className="text-sm text-sub">
                    {c && `${c.icon} ${c.name}（${VIEW_NAMES[c.account_type]}・${LABELS[c.account_type][c.type]}）`}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {rules.length === 0 && <p className="py-3 text-sm">まだルールはありません。</p>}
        <button className="btn-secondary mt-2 w-full" onClick={() => setEditing({})}>
          ＋ ルールを追加
        </button>
      </section>
      <Link href="/import" className="btn-secondary mt-3 flex items-center justify-center">
        明細CSVを取り込む
      </Link>
      {editing && <RuleSheet item={editing.item} onClose={() => setEditing(null)} />}
    </>
  );
}
