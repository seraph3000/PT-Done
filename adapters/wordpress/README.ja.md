# WordPress アダプター（検証用）

[English](README.md)

PT-Done 第2版・改訂3の共通アダプター契約による実装例です。共通UI、設定API、翻訳辞書、設定保存処理、Redmineアダプターには変更を加えません。`adapters/index.js` の明示登録のみ必要です。実WordPressによる検証前の参考実装であり、正式対応やすべての環境での動作を保証するものではありません。

## 設定

- WordPress 5.6以降の Application Passwords、REST API `/wp-json/` を利用できるセルフホスト型WordPress。WordPress.com独自のOAuth API、独自投稿タイプ、クエリ形式 `?rest_route=` は対象外です。
- 接続先URLはWordPressのREST APIルートの直前まで（例 `https://example.test/blog`）。HTTPSが必要です。テスト用のリテラルループバック `http://127.0.0.1` / `http://[::1]` のみ例外です。リダイレクトは拒否します。
- WordPressのユーザープロフィールで発行したApplication Passwordを使用します。通常のログインパスワードではありません。必要な権限は `edit_posts` と `upload_files`、公開の場合は `publish_posts` です。WordPress側の追加制約は別途適用されます。
- 設定画面でWordPressを選択し、URL・ユーザー名・Application Passwordを入力して接続確認。既存タグを任意で複数選択し、記事の状態（下書き／公開）、GPS本文記載を設定して保存します。タグの新規作成は行いません。
- ブログ名・カテゴリは保存時に取得します。投稿画面でカテゴリを任意選択できます。未選択時はWordPress側の既定カテゴリに委ねます。タグやカテゴリは設定の再保存で更新されます。
- 下書きが既定で、公開には明示設定が必要です。**下書きでもアップロードされたメディアファイル自体が公開URLから閲覧可能なことがあります。** GPS本文記載OFFは画像内Exifの削除を意味しません。公開サービスで機密画像や位置情報を含む原本を扱う場合は投稿先側の公開・メタデータ処理設定も確認してください。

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

`npm test` で既存テストとWordPress用の模擬HTTPサーバー、共通UIの模擬DOM、結合テストを実行してください。実WordPressでは専用の検証サイトで認証、権限、タグ・カテゴリ、下書きと公開、GPSの4条件、画像と記事の表示、実対応形式を確認してから正式対応とします。

公式資料：[Authentication](https://developer.wordpress.org/rest-api/using-the-rest-api/authentication/)、[Media](https://developer.wordpress.org/rest-api/reference/media/)、[Posts](https://developer.wordpress.org/rest-api/reference/posts/)、[Pagination](https://developer.wordpress.org/rest-api/using-the-rest-api/pagination/)。
