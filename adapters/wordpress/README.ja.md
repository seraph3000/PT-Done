# WordPress アダプター

[English](README.md)

PT-Done 第2版・改訂3の共通アダプター契約による実装例です。共通UI、設定API、翻訳辞書、設定保存処理、Redmineアダプターには変更を加えません。`adapters/index.js` の明示登録のみ必要です。実WordPressへの写真投稿・下書き作成を確認済みです。すべてのWordPress環境での動作を保証するものではありません。

## 設定

- WordPress 5.6以降の Application Passwords、REST API `/wp-json/` を利用できるセルフホスト型WordPress。WordPress.com独自のOAuth API、独自投稿タイプ、クエリ形式 `?rest_route=` は対象外です。
- 接続先URLはWordPressのREST APIルートの直前まで（例 `https://example.test/blog`）。HTTPSが必要です。テスト用のリテラルループバック `http://127.0.0.1` / `http://[::1]` のみ例外です。リダイレクトは拒否します。
- WordPressのユーザープロフィールで発行したApplication Passwordを使用します。通常のログインパスワードではありません。必要な権限は `edit_posts` と `upload_files`、公開の場合は `publish_posts` です。WordPress側の追加制約は別途適用されます。
- 設定画面でWordPressを選択し、URL・ユーザー名・Application Passwordを入力して接続確認。既存タグを任意で複数選択し、記事の状態（下書き／公開）、GPS本文記載を設定して保存します。タグの新規作成は行いません。
- ブログ名・カテゴリは保存時に取得します。投稿画面でカテゴリを任意選択できます。未選択時はWordPress側の既定カテゴリに委ねます。タグやカテゴリは設定の再保存で更新されます。
- 下書きが既定で、公開には明示設定が必要です。**下書きでもアップロードされたメディアファイル自体が公開URLから閲覧可能なことがあります。** GPS本文記載OFFは画像内Exifの削除を意味しません。公開サービスで機密画像や位置情報を含む原本を扱う場合は投稿先側の公開・メタデータ処理設定も確認してください。

## Application Password の発行手順

1. WordPress管理画面（`wp-admin`）へ通常どおりログインします。
2. 「ユーザー」→「プロフィール」を開き、「アプリケーションパスワード」欄へ移動します。
3. 新しいアプリケーションパスワード名に `PT-Done` 等を入力し、追加します。
4. 表示された24文字の英数字のパスワードを控え、PT-DoneのApplication Password欄に入力します。ユーザー名は同じWordPressログイン名です。発行した秘密値は再表示されないため、紛失時は再発行してください。
5. 接続確認を実行し、必要な設定を選択して保存します。使用を終了する場合はWordPressのプロフィールから発行したパスワードを取り消せます。

## 切り替えと投稿状態

設定画面でWordPressを選択し、接続確認・設定保存を行うとWordPressが有効になります。Redmineに戻す場合も選択後に保存してください。各アダプターの設定は保持されますが、題名プレフィックス・最大添付容量は共通です。タグと記事状態はWordPressの設定画面で変更し保存します。投稿画面で記事状態をその都度指定する方式ではありません。保存済みの状態が次の投稿に適用されます。

下書き（既定）では記事は公開されません。後からWordPress管理画面で編集・公開できます。公開を選択して保存すると、以後の投稿は公開状態で作成されます。切り替えても以前の記事状態は変更しません。下書きはメディアの非公開を保証しない点に注意してください。

## 接続トラブル

| 症状 | 確認点 |
|---|---|
| 設定項目が正しくありません | ベースURLがHTTPSか、`/wp-json/` 自体をURL欄に入れていないか、必須項目があるか |
| 接続確認・設定保存が失敗（502） | REST APIの有効性、ユーザー名、Application Passwordの発行・有効性、権限、HTTPS証明書・リダイレクト |
| WordPressが `401 rest_not_logged_in` を返す | 通常のログインパスワードを使用していないか、Application Passwordが発行済みか、AuthorizationヘッダーがWordPressへ届くか |
| 投稿に失敗 | WordPress/PHP/ホスティング側の容量・MIME制限、権限、メディアライブラリに残った画像を確認 |

管理者がREST認証を単独で切り分ける例（`curl.exe` はWindowsの場合。秘密値はコマンドに含めず、入力を求められたときにApplication Passwordを入力）：

```sh
curl -i --user "your-login" "https://example.test/blog/wp-json/wp/v2/users/me?context=edit&_fields=id,capabilities"
```

HTTP 200ならユーザー認証は成立しています。必要なcapabilitiesも確認してください。401は認証未成立を示し、原因を一意に特定するものではありません。WordPressの「ツール」→「サイトヘルス」でAuthorizationヘッダーの状態も確認できます。サイトヘルスの結果だけで外部クライアントからの認証成功は保証されません。ロリポップのPHPモジュール版環境では、未発行だったApplication Passwordを発行することで認証・保存・投稿が成功しました。サーバー設定変更は不要でした。

## 動作

`GET /wp-json/` でサイト名、`GET /wp-json/wp/v2/users/me` で認証と権限、`categories` と `tags` で分類を取得。`POST /wp-json/wp/v2/media` に原本をmultipartで転送し、メディアIDと画像URLを取得します。続いて `POST /wp-json/wp/v2/posts` に、題名、HTMLエスケープ済み説明、画像、アイキャッチ、タグ、選択カテゴリ、記事状態を渡します。投稿結果は共通契約に正規化します。下書きのリンク閲覧にはWordPressへのログイン等が必要な場合があります。

写真をPT-Done側で加工しません。ただしWordPress側の変換・縮小・派生画像・Exif処理・対応MIME・容量制限はWordPress側の責務です。PT-Doneが認識するHEIC等もWordPress側で拒否されることがあります。記事作成失敗時にアップロード済みメディアが残る場合があります。誤削除を避けるため自動削除・自動再送は行いません。

## セキュリティ

認証情報はサーバー側のみ、公開設定には登録有無のみを返します。接続URLまたはユーザー名の変更時はApplication Passwordの再入力が必要です。接続確認、設定保存、投稿すべてに任意の `WORDPRESS_ALLOWED_URLS` を適用できます（カンマ区切り、正規化済みの完全一致、明示的な空値は全拒否）。例：

```dotenv
WORDPRESS_ALLOWED_URLS=https://example.test/blog
```

環境変数は管理者が設定します。URL許可リストだけでDNS解決先を固定するわけではありません。共通のHTTPセキュリティ・アクセス制御は従来どおり必要です。分類取得は100ページ、各100件、全体60秒を上限とします。エラー応答の本文や認証情報は利用者・ログに転送しません。

## 検証

`npm test` で既存テストとWordPress用の模擬HTTPサーバー、共通UIの模擬DOM、結合テストを実行してください。WordPress追加直後はAlmaLinux 9で全78件PASS。共通UI等の修正後の自動テストは82件（全件再実行は未確認）。実WordPressで認証・設定保存・写真付き下書き記事の作成と表示を確認し、配備後のアダプター切替・保存・カテゴリ取得も確認済みです。公開モード、GPSの全条件、全画像形式、すべてのWordPress環境での実機検証は未完了です。

公式資料：[Authentication](https://developer.wordpress.org/rest-api/using-the-rest-api/authentication/)、[Media](https://developer.wordpress.org/rest-api/reference/media/)、[Posts](https://developer.wordpress.org/rest-api/reference/posts/)、[Pagination](https://developer.wordpress.org/rest-api/using-the-rest-api/pagination/)。
