# 家計簿＋副業収支アプリ

iPhone / Mac / Android のブラウザで使う、自分専用の家計簿です。

| フェーズ | 内容 | 状態 |
|---|---|---|
| 1 | 記録・サマリー・グラフ・固定費・予算 | 完了 |
| 2 | 副業収支の分離・確定申告用CSV | 完了 |
| 3 | レシート撮影で自動入力 | 完了 |
| 4 | 銀行・カード明細CSVの取り込み | 未着手 |
| 5 | PWA・バックアップ・ダークモード・公開 | 未着手 |

## 動かし方（Mac）

Node.js 22 以上が必要です（`node -v` で確認。なければ https://nodejs.org からLTS版を入れます）。

```bash
cd kakeibo
npm install
npm run dev
```

http://localhost:3000 を開きます。Supabase を設定する前は**お試しモード**で動き、データはそのブラウザの中だけに保存されます。
お試しモードのデータは、Supabase には引き継がれません。

### iPhone / Android で確認する

1. Mac とスマホを同じ Wi-Fi につなぐ
2. `npm run dev` を止めて（Control + C）、`npm run phone` を実行する
3. 別のターミナルで `ipconfig getifaddr en0` を実行し、Mac のIPアドレスを調べる
4. スマホで `http://（IPアドレス）:3000` を開く

Mac で受信接続の許可を聞かれたら「許可」を選びます。確認が終わったら Control + C で止めてください。

## Supabase の設定（端末間でデータを共有する）

1. https://supabase.com で無料アカウントを作り、「New project」でプロジェクトを作る（リージョンは Tokyo）
2. 左メニューの **SQL Editor** に [`supabase/schema.sql`](supabase/schema.sql) の全文を貼り付けて **Run**
3. **Authentication → Users → Add user → Create new user** で自分のメールアドレスとパスワードを登録する（Auto Confirm User はオン）
4. **Authentication → Sign In / Providers** で **Allow new users to sign up** をオフにする（他人の登録を防ぐ）
5. `cp .env.example .env.local` を実行し、`.env.local` に次の2つを貼り付ける
   - `NEXT_PUBLIC_SUPABASE_URL`：Project URL（画面上部の **Connect** などに表示される `https://xxxx.supabase.co`）
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`：**Settings → API Keys** の Publishable key（`sb_publishable_` で始まるもの）
6. アプリを起動し直してログインする

`sb_secret_` で始まる Secret key は使いません。どこにも貼らないでください。

## 使い方

- **家計 / 副業 / 合計タブ**：表示する収支を切り替えます。家計と副業は別々に集計されます
- **＋ボタン**：収入・支出を記録。記録をタップすると編集・削除できます
- **ホーム**：収支、1日あたり使える額、予算の使用率、グラフ
- **固定費**：登録しておき「○月に反映」でまとめて記録。31日指定は、短い月では月末日になります
- **集計**：年間の合計、月ごとの表、内訳。期間と対象を選んでCSVに書き出せます
- **設定**：月の予算とカテゴリの編集

「1日あたり使える額」は、予算があれば「予算 − 支出」、なければ「収入 − 支出」を、今日を含む残り日数で割った額です。

### 副業の記録のコツ

- 「通信費按分」には、スマホ代などの全額ではなく、副業で使った割合を掛けた金額を入力します（例：8,000円 × 20% = 1,600円）。割合の根拠はメモに残しておくと安心です
- CSVは申告書そのものではなく、集計の元データです。売上を記録する日付や申告が必要かどうかは、国税庁の案内か税務署で確認してください
- CSVで `=` `+` `-` `@` から始まる内容には、数式として実行されないよう先頭に `'` が付きます

### レシートの読み取り

「＋」→「レシートを撮る」または「写真から選ぶ」で、日付・合計金額・店名を読み取ります。自動では保存されないので、写真と見比べて確認してから保存してください。

- **きれいに撮るコツ**：明るい場所で、レシートを平らに伸ばし、真上から画面いっぱいに写す
- 読み取りは [Tesseract.js](https://github.com/naptha/tesseract.js)（無料・回数制限なし）を使い、すべて端末の中で行います。写真は外部に送信されず、アプリにも保存されません
- 初回だけ約6MBの部品を読み込みます。Wi-Fi での利用がおすすめです
- 数字の読み違いは起こります。感熱紙のかすれ、しわ、手書きは苦手です
- 店名とカテゴリの対応は `src/lib/receipt.ts` の `STORES` に追加できます
- 副業の経費のレシートは、原本か写真を別に保管してください

## 無料枠の上限（2026年12月時点）

| サービス | 主な上限 | 注意点 |
|---|---|---|
| [Supabase Free](https://supabase.com/pricing) | DB 500MB、ストレージ 1GB、転送量 5GB、稼働プロジェクト2つ | 約1週間ほとんど使わないと[一時停止](https://supabase.com/kb/faqs/platform/free-project-pausing)する。データは残り、管理画面から再開できる |
| [Vercel Hobby](https://vercel.com/docs/limits/fair-use-guidelines) | 転送量 月100GB が目安 | 個人・非商用に限る。超過すると課金ではなく停止される |

## 開発用コマンド

```bash
npm test        # 集計・保存処理のテスト
npm run lint
npm run build
```
