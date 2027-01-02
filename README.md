# はまスイ スタッフガイド

「夢中と挑戦を、未来へ。」というはまスイのコンセプトのもと、はまだスイミングスクールのスタッフが指導・安全・運営の基準をすばやく確認するためのスタッフ向けWebアプリです。

## 正本とアプリの役割

- **Notion**：管理者がマニュアルを作成・編集する唯一の正本（Single Source of Truth）
- **このWebアプリ**：Notion公式APIで取得した内容を、スタッフ向けに検索・階層化して表示する閲覧用インターフェース。振り返りと管理者宛ての要望は公式マニュアルの外にある別々のNotionデータソースに保存します。

このアプリからマニュアル本文を編集・保存することはできません。検索時のAI回答は、公式の原文とスタッフの実践例を区別して表示します。Notionの公開ページをスクレイピングせず、Notion公式SDK/APIをサーバー側から使用します。Notionトークンなどの秘密情報をブラウザへ渡したり、ログへ出力したりしないでください。

## 技術要件

- Next.js（App Router）
- TypeScript（strict）
- Tailwind CSS
- Notion公式SDK（`@notionhq/client`）
- Node.js `>=22.13.0`、npm

## 環境変数

ルートの`.env.example`を`.env.local`へコピーし、値を設定します。秘密情報はGitHubへコミットせず、本番環境ではReplit Secretsへ登録します。

| 変数 | 用途 |
| --- | --- |
| `DATABASE_URL` | Replit PostgreSQLの接続先。公開環境では本番専用の接続先を使用 |
| `GUIDE_ADMIN_PASSWORD` | 管理用パスワード。16文字以上、UTF-8で512バイト以下、前後の空白なし。公開先にだけ設定 |
| `GUIDE_ORIGIN` | 登録リンクと送信元検証に使う固定URL。既定は `https://hamasui-staff-guide.replit.app` |
| `NOTION_TOKEN` | Notion integrationのアクセストークン（サーバー専用） |
| `NOTION_ROOT_PAGE_ID` | 取得を開始するNotionルートページID |
| `NEXT_PUBLIC_SITE_NAME` | 画面に表示するサイト名（既定は「はまスイ指導マニュアル」） |

対象のルートページIDはソースコードへ固定せず、環境ごとに`NOTION_ROOT_PAGE_ID`で設定してください。

振り返り、要望、投稿、メニュー例作成、AIの設定と復旧手順は[スタッフ機能の設定](./GUIDE_SETUP.md)を参照してください。

## Notion integrationの準備

1. Notionの「Settings」から「Connections」または「My integrations」を開き、Internal integrationを作成します。
2. 発行されたトークンを`NOTION_TOKEN`へ設定します。トークンはパスワードと同じように扱い、リポジトリ・画面・ログへ出しません。
3. 取得対象のルートページを開き、ページメニューの「Connections」から作成したintegrationを追加（共有）します。子ページも同じツリー配下に置き、必要なページへのアクセス権を付与してください。
4. ルートページIDを`NOTION_ROOT_PAGE_ID`へ設定します。

## ローカル開発

```bash
cp .env.example .env.local
# .env.localへ公式マニュアルの接続情報を設定
npm install
npm run dev
```

ブラウザで`http://localhost:3000`を開きます。ローカルでは別の空のPostgreSQLとテスト専用の管理用パスワードを設定し、`GUIDE_ORIGIN=http://localhost:3000` を指定してください。管理画面は `/admin` です。提出前・デプロイ前には次も実行してください。

```bash
npm run lint
npm run typecheck
npm run build
npm test
```

## GitHubへの保存

アプリのソースコードはGitHubリポジトリで管理します。`.env`、`.env.local`、その他の環境別秘密ファイルはコミットしません。コミット前に次を確認してください。

```bash
git status
git diff --check
git ls-files | rg '(^|/)\.env'
```

最後のコマンドには`.env.example`だけが表示される状態にします。トークンやパスワードが誤ってコミットされた場合は、値を即時失効・再発行し、Git履歴からの除去も行ってください。

## Replitへの取り込みと起動

1. ReplitでGitHubリポジトリをImportします。
2. ReplitのSecretsに、`.env.example`の必要な変数を登録します。`NOTION_TOKEN`は必ずSecretとして扱い、ソースコードや通常の環境変数ファイルへ貼り付けないでください。
3. Node.js環境で依存関係をインストールします。閲覧専用のAutoscaleはBuild commandを`npm run build:autoscale`、Run commandを`npm run start`にします。
4. 初回はDeploymentのVisibilityを**Password protected**にします。端末認証を確認し、管理者の承認後に同じURLのまま**Public**に切り替えます。個別の端末認証と管理画面の運用は[端末登録と公開手順](./ACCESS.md)を参照してください。
5. Autoscaleでは公式マニュアルの閲覧・検索とメニュー例作成を利用できます。本番の専用接続を設定するとスタッフ全員への振り返り共有と管理者宛ての要望送信も使えます。未設定時は準備中と表示します。メニュー保存・投稿・AIを利用する場合は単一のReserved VMで`npm run build`を使います。各構成の接続と停止手順は[スタッフ機能の設定](GUIDE_SETUP.md)を参照してください。
6. サーバーはReplitの`PORT`を使い、`0.0.0.0`で待ち受けます。`package.json`の`dev`と`start`はこの設定に対応しています。固定ポートや`localhost` bindに変更しないでください。

初回公開時はReplShieldの共通パスワードを通過してから端末認証を検証します。Public切替後は、未登録の端末で登録案内だけが表示されること、登録した端末で検索、Notion本文・画像表示ができることを確認します。ReplShieldの307とアプリ自身の応答を混同しないでください。ReplitのBuild成功だけでは、実際に公開されたURLの表示まで確認できたことにはなりません。

## 更新の反映とキャッシュ

Notionを編集した内容は、通常は5〜10分程度のメモリキャッシュ後に反映されます。詳細画面またはトップ画面の「更新を確認」で手動再取得できます。短時間の連打は簡易レート制限の対象です。再取得に失敗した場合は、利用できる既存キャッシュを表示し続けます。

Autoscaleでは公開ビルド時の索引をサーバー内に用意し、再起動後にルートの閲覧権限を確認してから利用します。全件の更新中も、記事単位でNotionの原文を取得できます。Notion画像URLは期限付きのため、通常は5分のスナップショット更新で新しいURLへ入れ替えます。Notion障害中に古い本文を表示している場合、期限切れ画像は再利用できず、画面には画像の代わりに案内を表示します。

## 障害時の確認

| 症状 | 主な確認箇所 |
| --- | --- |
| 401 Unauthorized | `NOTION_TOKEN`の誤り・失効。integrationを再作成またはトークンを再発行し、Secretsを更新 |
| 403 Forbidden | integrationがルートページまたは対象子ページに共有されているか、権限があるか |
| 404 Not Found | `NOTION_ROOT_PAGE_ID`の値・形式・対象ページの削除や移動 |
| 429 Too Many Requests | 連打やAPI制限。`Retry-After`を尊重し、時間を置いて再試行。無限リトライはしない |
| 500番台・接続エラー・タイムアウト | Notion/Replitの状態、外向き通信、Secrets、URLを確認。一時的な場合は少数回の指数バックオフ後に既存キャッシュを利用 |
| 公開URLがReplitへ307転送される | ReplShieldのパスワード入力への誘導か確認。スタッフ共通のパスワードで再試行 |

エラーログにはトークンなどの秘密値を含めません。401/403/404は設定や共有状態を直してから再取得し、429や一時的な接続障害だけを短時間再試行します。

## 秘密値のローテーション

- **Notion token**：Notion integrationで新しいトークンを発行し、Replit Secretsの`NOTION_TOKEN`を更新してから旧トークンを失効させます。ローカルの`.env.local`も更新します。

値の変更後は再デプロイまたはプロセス再起動を行い、端末登録後の表示とNotion取得を手動確認します。

## 対応範囲外

Webhook、Notion以外からの編集、スタッフ個別アカウント、既読管理、理解度テスト、プッシュ通知、アプリ内の承認、複雑な権限管理、PWA、オフライン対応、画像内文字のOCRは初期版の対象外です。

## デプロイ後の手動確認項目

- 初回はPassword protectedで検証し、管理者の承認後に同じURLをPublicへ変更する
- 未登録の端末は登録案内のみを表示し、検索・画像・APIへのアクセスを拒否する
- 登録済みの端末は追加ログインなしでマニュアルとスタッフ機能を使える
- 旧版へ戻す際は先にPassword protectedへ戻す
- スマートフォン幅でホーム、検索、安全、全マニュアルへ移動できる
- タイトル・見出し・本文・パンくずを日本語で検索できる
- Notionの子ページ、見出し、箇条書き、画像、リンクが表示される
- パンくず、目次、最終更新日、関連ページが表示される
- 「更新を確認」でNotionの変更が反映され、失敗時も既存表示が残る
- 401/403/404/429・接続エラー時に画面がクラッシュせず、秘密値が画面やログに出ない
- `robots.txt`とmeta robotsがクローラーを拒否する
- `npm run lint`、`npm run typecheck`、`npm run build`、`npm test`が成功する
