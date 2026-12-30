import { useState } from "react";
import { useApp } from "../components/context";
import { Sheet } from "../components/ui";
import { purge, restore, trashEntries, type TrashEntry } from "../lib/actions";

const DAY = 86_400_000;

export function TrashPage() {
  const { backend, raw, run, readOnly } = useApp();
  const [confirm, setConfirm] = useState<TrashEntry[] | null>(null);
  const [now] = useState(() => Date.now());
  const entries = trashEntries(raw);
  const days = (e: TrashEntry) => Math.max(0, Math.floor((now - Date.parse(e.deletedAt)) / DAY));
  const old = entries.filter((e) => days(e) >= 30);

  const purgeAll = (targets: TrashEntry[]) =>
    run(async () => {
      for (const t of targets) await purge(backend, raw, t.table, t.id);
    }, "完全に消しました");

  return (
    <>
      <h1 className="text-2xl font-bold">ゴミ箱</h1>
      <p className="mt-1 text-sm text-sub">写真の容量は、完全に消すと空きます。</p>
      {old.length > 0 && !readOnly && (
        <button className="btn btn-danger mt-4 w-full" onClick={() => setConfirm(old)}>
          30日以上たった{old.length}件を完全に消す
        </button>
      )}
      {!entries.length && <p className="mt-6 text-sub">ゴミ箱は空です。</p>}
      <ul className="mt-4">
        {entries.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-2 border-b border-line py-3">
            <span className="min-w-40 flex-1">
              {e.label}
              <span className="block text-sm text-sub">{days(e) ? `${days(e)}日前` : "今日"}に消しました</span>
            </span>
            {!readOnly && (
              <>
                <button className="btn" onClick={() => void run(() => restore(backend, raw, e.table, e.id), "元に戻しました")}>
                  戻す
                </button>
                <button className="btn btn-danger" onClick={() => setConfirm([e])}>
                  完全に消す
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      {entries.length > 1 && !readOnly && (
        <button className="btn btn-danger mt-6 w-full" onClick={() => setConfirm(entries)}>
          ゴミ箱を空にする（{entries.length}件）
        </button>
      )}
      {confirm && (
        <Sheet title="完全に消しますか？" onClose={() => setConfirm(null)}>
          <p>{confirm.length === 1 ? `「${confirm[0]!.label}」` : `${confirm.length}件`}を写真ごと消します。元には戻せません。</p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button className="btn" onClick={() => setConfirm(null)}>
              やめる
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                setConfirm(null);
                void purgeAll(confirm);
              }}
            >
              完全に消す
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
