# おうちMAP（仮称）

写真を撮るだけで、家の中の物の「住所」がわかるアプリです。iPhone（iOS 17以上）/ Mac / Android のブラウザで使えます。

## 進み具合

| フェーズ | 内容 | 状態 |
|---|---|---|
| 0 | 設計 | 完了 |
| 1 | MVP（撮影 → 圧縮 → 検索 → 場所表示） | 完了（iPhoneでの登録まで確認） |
| 2 | 登録・検索の効率化（印、QR、類義語、未整理ボックスなど） | 開発完了・実機での確認待ち |
| 3 | 家族共有 | 未着手 |
| 4 | 整理整頓の支援 | 未着手 |
| 5 | 生活管理（在庫・期限・書類・防災） | 未着手 |
| 6 | 高度な機能 | 未着手 |
| 7 | 一般公開の準備 | 未着手 |

設計書：[技術構成と無料枠](docs/01_技術構成と無料枠.md) / [データベース](docs/02_データベース設計.md) / [画面](docs/03_画面設計.md) / [セキュリティ](docs/04_セキュリティ設計.md) / [機能一覧](docs/05_機能一覧とフェーズ.md)

## 1. まず試す（Mac・登録不要）

Node.js 22 以上が必要です（`node -v` で確認）。

```bash
cd ouchi-map
npm install
npm run dev
```

表示されたURL（通常は http://localhost:5173 ）を開きます。Supabaseを設定する前は**お試しモード**で動き、データはそのブラウザの中だけに保存されます。
お試しのデータは「その他」→「写真も書き出す」で保存し、本番のアプリで「バックアップから復元する」を選ぶと引き継げます。

**スマホで試すとき**：Macと同じWi-Fiにつなぎ、`npm run phone` を実行して、`Network:` に出たURLをスマホで開きます。http のため、圏外での利用と同じ写真のお知らせは動きません。

## 2. Supabaseの設定（端末間でデータを共有する）

1. https://supabase.com で **New project** を押し、おうちMAP専用のプロジェクトを作る（リージョンは Tokyo）。家計簿とは別にします
2. 左メニューの **SQL Editor** に [`supabase/migrations/0001_phase1.sql`](supabase/migrations/0001_phase1.sql) の全文を貼り付けて **Run**。続けて [`0002_phase2.sql`](supabase/migrations/0002_phase2.sql) も同じように実行する（必ず番号の順）
3. **Authentication → Users → Add user → Create new user** で、自分のメールアドレスとパスワードを登録する（Auto Confirm User はオン）
4. **Authentication → Sign In / Providers** で **Allow new users to sign up** をオフにする（他人の登録を防ぐ）
5. `cp .env.example .env.local` を実行し、`.env.local` に次の2つを貼り付ける
   - `VITE_SUPABASE_URL`：Project URL（`https://xxxx.supabase.co`）
   - `VITE_SUPABASE_PUBLISHABLE_KEY`：**Settings → API Keys** の Publishable key（`sb_publishable_` で始まるもの）
6. `npm run dev` を実行し直してログインする

`sb_secret_` で始まる鍵は使いません。どこにも貼らないでください。

## 3. 公開する（Cloudflare Workers）

1. https://dash.cloudflare.com に無料登録し、**Workers & Pages** → **Create application** → **From Git repository** → **GitHub** でこのリポジトリをつなぐ
2. 次のように設定する

   | 項目 | 値 |
   |---|---|
   | Project name | `ouchi-map`（`wrangler.jsonc` の `name` と同じにする。違うと失敗する） |
   | Git branch | `claude/happy-euler-i4ryw9`（既定のブランチに取り込んだ後は、そちらに変える） |
   | Build command | `npm run build` |
   | Deploy command | `npx wrangler deploy`（最初から入っている） |
   | Root directory | `ouchi-map` |

3. **Build variables** に、`.env.local` と同じ2つと、`NODE_VERSION` = `22` を追加する。実行時用の Variables ではなく、ビルド用のほうに入れる
4. デプロイし、表示された `https://ouchi-map.〇〇.workers.dev` を開いてログインする
5. ホーム画面に追加する
   - **iPhone**：Safariの共有ボタン → **ホーム画面に追加**
   - **Android**：Chromeの ⋮ → **ホーム画面に追加**
   - **Mac**：Safariは **ファイル → Dock に追加**、Chromeはアドレスバー右端のボタン

画面のファイルを配るだけなので、アクセスは無料・無制限です。支払い方法を登録する必要はありません。

### 新しいフェーズに更新するとき

**必ずこの順番で**行います。先にアプリだけ新しくすると、SQLを実行するまで使えません（データは消えません）。

1. アプリの「その他」→「写真も書き出す」でバックアップを保存する
2. Supabaseの **SQL Editor** で、まだ実行していない番号のSQLを実行する
3. プルリクエストをマージする（自動で公開される）
4. アプリを開き、「新しい版があります」と出たら更新する

SQLを実行しても、更新前のアプリはそのまま使えます。

## バックアップと復旧

- Supabaseの無料プランには自動バックアップがありません。月に1回ほど「その他」→「写真も書き出す」で保存してください。**家の写真が入っているので、GitHubや共有フォルダーには置かないでください**
- 書き出しは3種類です。**ZIP**（写真も含む）と **JSON**（文字だけ）は復元に使えます。**CSV** は表計算ソフトで見る一覧で、復元には使えません
- 「バックアップから復元する」は、足りない物だけを足します。今ある物は変わりません
- 間違えて消した物は「その他」→「ゴミ箱」から戻せます。自動では完全に消えません
- 約1週間使わないとSupabaseが一時停止します。データは残り、管理画面から再開できます

## 開発用コマンド

```bash
npm test         # 処理とアクセス制御のテスト
npm run e2e      # 画面のテスト（初回だけ npx playwright install chromium が必要）
npm run lint
npm run build
```

`npm run e2e` は、手元で動かした**テスト専用の**Supabaseの接続先を `TEST_SUPABASE_URL`・`TEST_SUPABASE_KEY`・`TEST_SUPABASE_SECRET` に設定すると、クラウド保存のテストも行います。本番のプロジェクトは指定しないでください。

## 開発のルール

- 1フェーズずつ作り、動作確認と承認を終えてから次へ進む
- 既存の機能やデータを無断で消さない。DBの変更は `supabase/migrations/` に番号順のSQLを追加し、適用済みのファイルは書き換えない
- DBを変更する前に、アプリからバックアップを書き出す
- 確認していない機能を「完了」にしない
- 有料サービス、支払い方法の登録が必要なサービスは、承認なしに使わない
- 写真や個人情報を外部のAIへ送らない。秘密鍵・個人情報・家の写真をGitに入れない
