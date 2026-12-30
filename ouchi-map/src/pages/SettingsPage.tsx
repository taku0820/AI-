import { useRef, useState } from "react";
import { Link } from "react-router";
import { useApp } from "../components/context";
import { Sheet } from "../components/ui";
import { inboxPhotos, trashEntries } from "../lib/actions";
import { exportCsv, exportJson, exportZip, parseBackup, restoreBackup, type Backup } from "../lib/backup";
import { capacity, LIMIT_BYTES, type Level } from "../lib/capacity";
import { QUALITIES, type Quality } from "../lib/image";
import { getExportedAt, getQuality, getTheme, setExportedAt, setQuality, setTheme, type Theme } from "../lib/settings";
import { errorText, formatBytes } from "../lib/util";

const LEVEL_TEXT: Record<Level, string> = {
  ok: "",
  notice: "残りが少なくなってきました。画質を「容量優先」にすると長く使えます。",
  warn: "もうすぐ保存できなくなります。写真を書き出し、不要な写真を消してください。",
  stop: "新しい写真は保存できません。ゴミ箱を空にするか、不要な写真を消してください。",
};

export function SettingsPage() {
  const { backend, data, raw, run, notify, readOnly, isDemo, signOut } = useApp();
  const [quality, changeQuality] = useState(getQuality);
  const [theme, changeTheme] = useState(getTheme);
  const [progress, setProgress] = useState<string | null>(null);
  const [backup, setBackup] = useState<Backup | null>(null);
  const [exportedAt, updateExportedAt] = useState(getExportedAt);
  const [leaving, setLeaving] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const { used, percent, level } = capacity(raw.photos);
  const photoBytes = data.photos.reduce((sum, p) => sum + p.bytes, 0);

  async function save(kind: "zip" | "json" | "csv") {
    setProgress("書き出しています…");
    try {
      const blob =
        kind === "zip"
          ? await exportZip(backend, raw, (d, t) => setProgress(`写真 ${d} / ${t}枚`))
          : kind === "json"
            ? exportJson(raw)
            : exportCsv(raw);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ouchi-${kind === "csv" ? "list" : "backup"}-${new Date().toLocaleDateString("sv-SE")}.${kind}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      if (kind !== "csv") {
        setExportedAt();
        updateExportedAt(getExportedAt());
      }
      notify("書き出しました");
    } catch (e) {
      notify(errorText(e), true);
    }
    setProgress(null);
  }

  async function open(f: File) {
    try {
      setBackup(await parseBackup(f));
    } catch (e) {
      notify(errorText(e), true);
    }
  }

  async function restore(b: Backup) {
    setBackup(null);
    setProgress("復元しています…");
    await run(async () => {
      await restoreBackup(backend, raw, b, (d, t) => setProgress(`写真 ${d} / ${t}枚`));
    }, "復元しました");
    setProgress(null);
  }

  async function clean() {
    setProgress("確認しています…");
    try {
      const known = new Set(raw.photos.flatMap((p) => [p.path, p.thumb_path]));
      const orphans = await backend.files.findOrphans(raw.householdId, known);
      if (orphans.length) await backend.files.remove(orphans);
      notify(orphans.length ? `不要なファイルを${orphans.length}個消しました` : "不要なファイルはありませんでした");
    } catch (e) {
      notify(errorText(e), true);
    }
    setProgress(null);
  }

  return (
    <>
      <h1 className="text-2xl font-bold">その他</h1>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <Link to="/inbox" className="btn">
          未整理（{inboxPhotos(data).length}枚）
        </Link>
        <Link to="/qr" className="btn">
          QRを印刷
        </Link>
      </div>

      <h2 className="heading">写真の容量</h2>
      <div className="rounded-xl bg-soft p-4">
        <div
          role="meter"
          aria-label="写真の容量"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
          className="h-3 overflow-hidden rounded-full bg-line"
        >
          <div className={`h-full ${level === "ok" || level === "notice" ? "bg-accent" : "bg-danger"}`} style={{ width: `${Math.min(100, percent)}%` }} />
        </div>
        <p className="mt-2 text-sm">
          {formatBytes(used)} / {formatBytes(LIMIT_BYTES)}（{percent.toFixed(1)}%）・写真 {raw.photos.length}枚
        </p>
        {level !== "ok" && (
          <p role="alert" className="mt-1 text-sm font-bold">
            {LEVEL_TEXT[level]}
          </p>
        )}
        <Link to="/trash" className="btn mt-3 w-full bg-page">
          ゴミ箱（{trashEntries(raw).length}件）
        </Link>
      </div>

      <fieldset className="mt-6">
        <legend className="heading mt-0">これから撮る写真の画質（この端末だけ）</legend>
        {(Object.keys(QUALITIES) as Quality[]).map((q) => (
          <label key={q} className="flex min-h-12 items-center gap-3">
            <input
              type="radio"
              name="quality"
              className="size-5 accent-accent"
              checked={quality === q}
              onChange={() => {
                setQuality(q);
                changeQuality(q);
              }}
            />
            <span>
              {QUALITIES[q].label} <span className="text-sm text-sub">{QUALITIES[q].hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <fieldset className="mt-6">
        <legend className="heading mt-0">画面の明るさ（この端末だけ）</legend>
        <div className="flex flex-wrap gap-2">
          {(["auto", "light", "dark"] as Theme[]).map((t) => (
            <label key={t} className="chip">
              <input
                type="radio"
                name="theme"
                className="sr-only"
                checked={theme === t}
                onChange={() => {
                  setTheme(t);
                  changeTheme(t);
                }}
              />
              {{ auto: "端末に合わせる", light: "明るい", dark: "暗い" }[t]}
            </label>
          ))}
        </div>
      </fieldset>

      <h2 className="heading">バックアップ</h2>
      <p className="mb-3 text-sm text-sub">
        自動バックアップはありません。月に1回ほど書き出してください。家の写真が入るため、ほかの人に渡さないでください。
        {exportedAt && <> 前回：{new Date(exportedAt).toLocaleDateString("ja-JP")}</>}
      </p>
      <div className="space-y-3">
        <button className="btn btn-main w-full" disabled={progress !== null} onClick={() => void save("zip")}>
          {progress ?? `写真も書き出す（ZIP・約${formatBytes(photoBytes + 1000)}）`}
        </button>
        <button className="btn w-full" disabled={progress !== null} onClick={() => void save("json")}>
          文字だけ書き出す（JSON）
        </button>
        <button className="btn w-full" disabled={progress !== null} onClick={() => void save("csv")}>
          一覧表を書き出す（CSV・復元には使えません）
        </button>
        {!readOnly && (
          <button className="btn w-full" disabled={progress !== null} onClick={() => file.current?.click()}>
            バックアップから復元する
          </button>
        )}
      </div>
      <input
        ref={file}
        data-testid="backup"
        type="file"
        accept=".zip,.json,application/zip,application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void open(f);
        }}
      />

      {!readOnly && (
        <>
          <h2 className="heading">お手入れ</h2>
          <button className="btn w-full" disabled={progress !== null} onClick={() => void clean()}>
            保存に失敗して残ったファイルを掃除する
          </button>
        </>
      )}

      {!isDemo && (
        <button className="btn mt-8 w-full" onClick={() => setLeaving(true)}>
          ログアウト
        </button>
      )}

      {backup && (
        <Sheet title="復元しますか？" onClose={() => setBackup(null)}>
          <p>
            {new Date(backup.exportedAt).toLocaleString("ja-JP")}のバックアップです。
            <br />
            場所 {backup.places.length}か所・持ち物 {backup.items.length}点・写真 {backup.photos.length}枚・印 {backup.markers.length}個
          </p>
          <p className="mt-2 text-sm text-sub">今のデータに足りない物だけを足します。今ある物と、ゴミ箱の中の物は変わりません。</p>
          <button className="btn btn-main mt-4 w-full" onClick={() => void restore(backup)}>
            足りない物を足す
          </button>
        </Sheet>
      )}
      {leaving && (
        <Sheet title="ログアウトしますか？" onClose={() => setLeaving(false)}>
          <p>この端末に残している控えを消します。クラウドのデータは消えません。</p>
          <button className="btn btn-main mt-4 w-full" onClick={() => void signOut()}>
            ログアウトする
          </button>
        </Sheet>
      )}
    </>
  );
}
