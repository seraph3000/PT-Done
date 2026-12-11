# PT-Done アダプター開発仕様書

[English](ADAPTER.md) | 日本語

- 仕様: 第2版 改訂3（2026-12-08）
- 対象バージョン: v1.0.1（製品バージョンは変更しない）
- 状態: **実装済み・基本動作検証済み**。
- 同梱アダプター: Redmine、WordPress。
- 実装形式: Node.js / CommonJS

本書は投稿先を追加する開発者向けの共通契約を定義する。公開済み v1.0.1 の旧契約は [旧版仕様書](https://github.com/seraph3000/PT-Done/blob/v1.0.1/docs/ADAPTER.ja.md) を参照する。以下は改訂3の実装に対応する契約である。

## 1. 設計方針

PT-Done は写真投稿専用の共通フロントエンドと投稿基盤である。Redmine は最初のアダプターであり、本体の前提条件ではない。

- Photo. Tap. Done.（撮る。タップ。以上。）を維持する。1回の投稿で写真1枚を送信し、投稿先に1件のレコードを作成する。内部の `files` は配列のままとする。
- 投稿画面・設定画面は共通とする。両画面に現在のアダプター名を表示し、設定画面では利用するアダプターを選択できる。
- 接続情報、投稿先固有の設定項目、項目名、選択肢、依存関係、投稿先固有の認証・変換・通信はアダプターが吸収する。
- 共通 UI、共通ルート、共通設定処理に `adapter === 'redmine'` 等のサービス別分岐を設けない。新規アダプターのために本体の HTML、JavaScript、CSS、共通翻訳辞書を改修する必要がない構造とする。
- アダプターの追加・修正は原則として当該アダプターのディレクトリ内で完結させる。本体側の変更は登録表への追加など必要最小限とし、共通基盤の変更が不可避な場合は理由を明示して別途検討する。開発者の工数・学習コスト・保守負担を抑え、翻訳ファイルや共通ページの改修を要求しない。
- 写真受付、形式・容量検証、Exif/GPS 抽出、題名・説明の生成、一時ファイル管理、設定保存、HTTP セキュリティ処理は共通基盤の責務とする。GPS の本文記載はアダプター単位の設定で制御し、既定値は OFF とする。原本の Exif/GPS は変更せず、写真の加工、圧縮、リサイズを本体では行わない。
- 投稿先の API をブラウザから直接呼び出さない。写真・レコードの管理、編集、削除は投稿先の責務とする。
- 同時に有効な投稿先は1つとする。複数投稿先への同時送信や独自ユーザー管理は対象外とする。

## 2. ファイル構成と責務

実装構成。1アダプター＝1ディレクトリとし、入口を `index.js` に統一する。

```text
PT-Done/
├── adapters/
│   ├── index.js               # 登録表・生成・公開設定
│   ├── redmine/
│   │   ├── index.js           # 共通契約の実装
│   │   └── client.js          # REST 通信（分離する場合）
│   ├── wordpress/
│   │   ├── index.js
│   │   └── client.js
│   └── <id>/
│       └── index.js           # 新規アダプターの入口
├── core/                     # 設定・スキーマ検証・Exif・安全対策・翻訳
├── routes/                   # 共通 API（旧 API は互換層へ分離）
├── public/                   # 共通投稿画面・設定画面・共通翻訳
├── data/data.json             # サーバー側設定（Git 対象外）
├── tmp/                       # 専用一時ファイル領域
└── test/                      # 共通契約・アダプター・回帰テスト
```

| 共通基盤 | アダプター |
|---|---|
| 設定フォームの生成・入力操作 | 設定項目と依存関係の宣言 |
| 設定値の構造検証と保存 | 認証・業務上の設定値検証 |
| 投稿画面の描画 | 投稿先名、分類ラベル、分類選択肢 |
| 写真受付・メタデータ生成 | 投稿先固有のデータ変換 |
| 共通 API とエラー処理 | API 通信・結果の正規化 |
| 共通辞書・翻訳解決 | 共通翻訳キーの指定。必要なら英語表示名を指定 |

## 3. 登録とインスタンス生成

`adapters/index.js` の明示的な `Map` 登録方式を維持する。

```javascript
const registry = new Map([
    ['redmine', require('./redmine')],
    ['wordpress', require('./wordpress')]
    // 新規アダプターはここに登録する
]);
```

登録名は `^[a-z][a-z0-9-]*$` に一致する一意な識別子とし、ディレクトリ名、`adapter` と `adapters.<name>` のキーに一致させる。`__proto__`、`prototype`、`constructor` 等の危険な名前は受け付けない。登録名の照合は `Map` と own-property 判定を用いる。設定値を `require()` のパスとして利用しない。

例: `redmine`、`wordpress`、`github-issues`。表示名は正式名称（Redmine、WordPress 等）とする。クラス名は `RedmineAdapter`、`WordPressAdapter` 等を推奨する。外部リポジトリ名は `pt-done-adapter-<id>` を推奨する。内部ファイル名・分割方法は自由で、`client.js` や個別 README は必須ではない。

各クラスは CommonJS で公開する。静的な定義と既定設定はネットワーク通信なしで取得可能とし、登録時に定義の整合性を検証する。インスタンスには自身の保存設定のみを渡す。リクエスト間で状態が保持されることを前提としない。

未登録の指定は HTTP 400 として拒否する。新規インストールでは Redmine を初期選択とするが、これは配布時の既定値であり、UI や共通ルートの特別扱いではない。既定設定は登録されたクラスの `defaultConfig()` から取得する。

## 4. 保存設定と公開設定

v1.0.1 の `data.json` 構造および Redmine 固有の保存キーを維持する（値は例）。

```json
{
  "adapter": "redmine",
  "common": { "prefix": "Travel" },
  "upload": { "max_files": 1, "max_file_size_mb": 50 },
  "adapters": {
    "redmine": {
      "url": "https://example.test/redmine",
      "api_key": "example-key",
      "project_id": 19,
      "project_name": "Travel",
      "tracker_id": 4,
      "include_gps": false,
      "categories": [{ "id": 8, "name": "Sightseeing" }]
    }
  }
}
```

共通のプレフィックスと容量はアダプター切替後も共通設定として扱う。未選択のアダプターの保存値を消去しない。未設定の登録済みアダプターは自身の既定値で初期化し、設定保存成功時まで永続化しない。未登録アダプターの保存値は公開せず、無関係な設定を変更しない。

`publicConfig()` は公開可能なキーを明示してコピーを返す。秘密値は返さず、登録有無のみを `api_key_set` 等の boolean で返す。固有の保存スキーマは共通 UI に公開契約として強制しない。画面に必要な値と存在フラグは第5章の設定項目定義で指定する。設定項目のキーと秘密フラグのキーは衝突させない。

`prepareSettings()` の成功後のみ共通処理が有効アダプターと設定を原子的に保存する。接続確認、選択肢取得、画面上でのアダプター切替だけでは保存内容を変更しない。v1.0.1 の設定から必須の移行作業を要求しない。ただし `include_gps` が未保存の旧設定も OFF と解釈するため、従来の GPS 本文記載を継続する場合は設定で明示的に ON にする。

## 5. 設定画面の宣言的定義

### 5.1 アダプター定義

`static definition()` は JSON 化できる定義を返す。以下は Redmine の例であり、共通項目名として `project_id` や `tracker_id` を強制するものではない。

```json
{
  "id": "redmine",
  "name": "Redmine",
  "checkConnection": true,
  "fields": [
    { "key": "url", "labelKey": "url", "group": "connection", "type": "url", "required": true, "maxLength": 1024 },
    { "key": "api_key", "labelKey": "api_key", "group": "connection", "type": "password", "required": true, "presenceKey": "api_key_set", "maxLength": 1024, "dependsOn": ["url"] },
    { "key": "project_id", "labelKey": "project", "group": "destination", "type": "select", "required": true, "optionsSource": "remote", "dependsOn": ["url", "api_key"] },
    { "key": "tracker_id", "labelKey": "tracker", "group": "destination", "type": "select", "required": true, "optionsSource": "remote", "dependsOn": ["project_id"] },
    { "key": "include_gps", "labelKey": "include_gps", "helpKey": "gps_original_notice", "group": "destination", "type": "boolean" }
  ]
}
```

| 属性 | 契約 |
|---|---|
| `id`, `name` | 登録名、画面に表示する名称 |
| `checkConnection` | 接続確認ボタンを表示するか |
| `fields` | 宣言順に表示する設定項目（空配列可） |
| `key` | 保存・入力キー |
| `labelKey`, `label` | 共通翻訳キー、または英語の表示文字列。少なくとも一方を指定。独自キーの場合は `label` を代替表示として指定 |
| `helpKey`, `help` | 任意の補足説明。翻訳キーまたは英語文字列 |
| `group` | `connection` または `destination`。共通 UI の区分であり固有の概念ではない |
| `type` | `text`, `url`, `password`, `select`, `multiselect`, `boolean` |
| `required` | 必須入力。秘密値には保存済み資格情報の扱いを適用 |
| `maxLength` | テキスト系の最大 UTF-16 コード単位数（正の整数） |
| `presenceKey` | `password` 型に必須の保存有無フラグ名 |
| `optionsSource` | 選択型に必須。`static` または `remote` |
| `options` | 静的選択肢。`static` の場合に必須 |
| `dependsOn` | 依存する項目のキー配列。依存先は `fields` の宣言順で必ず当該項目より前に置く。省略時は依存なし |

許可型のみを実装する。任意 HTML、CSS、JavaScript、任意 API URL は定義に含めない。キー・翻訳・型・選択肢・依存先を登録時に検証し、重複キー、未知の型、存在しない依存先、循環依存、危険なプロパティ名を拒否する。翻訳ファイルの同梱は不要（第8章）。`boolean` はチェックボックスで表示し、JSON の真偽値のみを受け付ける。未選択の `false` も有効値である。

### 5.2 選択肢

共通選択肢の形式は `{ value: string, label: string, parentValue?: string, labelKey?: string }` とする。`label` は通常の表示文字列または翻訳の代替文字列、`labelKey` は固定選択肢の翻訳用、`parentValue` は任意の階層表示用である。

```json
[
  { "value": "1", "label": "Travel" },
  { "value": "19", "label": "2026", "parentValue": "1" }
]
```

ID の数値化・固有型への変換はアダプターの責務。共通 UI では値を文字列として扱い、`multiselect` は重複のない文字列配列として送信する。選択肢の値は空でない一意な文字列とし、不明な親はルート表示、循環する親関係は安全に解消または拒否する。外部の名称は翻訳せず、テキストとして表示する。

動的選択肢は `getFieldOptions(fieldKey, input)` で取得する。サーバーは選択中の登録済みアダプターと定義済みの remote 項目のみを受け付け、任意のメソッドや接続先 URL をクライアントから指定させない（接続先 URL の入力値自体はアダプターの許可ポリシーで検証する）。

### 5.3 画面の動作

1. 登録済みアダプター一覧と公開設定を取得し、保存中のアダプターを初期選択する。
2. 選択したアダプターの定義に従って固有設定フォームを生成する。設定済みの秘密値は復元せず、保存有無を表示する。
3. 共通設定（題名プレフィックス、最大添付容量）は固有フォームとは別に表示する。
4. 接続確認が定義されている場合は、入力中の接続情報で確認し、依存条件を満たす remote 選択肢を取得する。必須・任意を問わず、依存条件を満たす remote 項目が未取得の間は保存を無効にする。未取得の値は送信せず、取得済みの空の選択値と区別する。同じ依存条件で再取得する際は保存済みまたは編集中の選択値を保持し、取得成功後に有効な値だけを復元する。依存項目を変更した場合は復元候補も破棄する。
5. 依存項目の変更時は後続の選択値・選択肢を推移的に無効化する。秘密値の入力・保存有無も接続先の変更時に適切に扱う。既存値は再取得した選択肢に存在する場合だけ復元する。非同期応答が現在のアダプター・入力条件と一致しない場合は破棄する。
6. 設定保存時に共通設定と選択中アダプターの入力を送信し、サーバー側で検証する。保存に失敗しても以前の有効アダプターと保存設定は維持する。

共通処理は宣言された型・必須・長さ・許可キー・選択値の形を検証する。認証、接続先ポリシー、動的選択肢の所属・有効性はアダプターが再検証する。クライアントの選択肢や `required` 表示を信頼して検証を省略しない。

## 6. 共通アダプターインターフェース

| メソッド | 戻り値 | 実行方式 |
|---|---|---|
| `static definition()` | 第5章の宣言的定義 | 同期 |
| `static defaultConfig()` | 初期保存設定 | 同期 |
| `static translations()` | 固有の追加翻訳辞書 | 同期・任意（未実装なら空辞書） |
| `publicConfig()` | 公開可能な設定 | 同期 |
| `isConfigured()` | boolean | 同期 |
| `getSubmissionContext()` | 投稿画面用情報（第7章） | 同期 |
| `checkConnection(input = {})` | 成功時は戻り値不要、失敗時は例外 | async、定義で有効な場合必須 |
| `getFieldOptions(fieldKey, input = {})` | 第5.2節の選択肢配列 | async、remote 項目がある場合必須 |
| `prepareSettings(input = {})` | 検証済みの新しい保存設定 | async |
| `submit({ files, subject, description, categoryId })` | 正規化投稿結果 | async |

`isConfigured()` は保存設定の成立と現在の管理者ポリシーへの適合を確認する。ネットワーク疎通確認ではない。`checkConnection()` は入力中の接続情報で疎通・認証を確認するが、投稿の成功を保証するものではない。

`prepareSettings()` は接続確認、設定の所属・整合性確認、キャッシュ更新を行い、保存用オブジェクトを返す。直接ファイルを書き換えない。秘密値が空欄の場合の再利用条件（URL、ユーザー名等の認証対象が同一であること）はアダプターが管理する。認証対象の変更時に旧秘密値を別の接続先へ送信しない。

`getDestinations()`、旧 `getOptions()`、`getCategories()` は v1.0.1 の契約である。新共通契約では必須としない。Redmine 内部の補助処理または旧 API 互換層で継続利用してよい。

### 6.1 投稿入力と結果

既存の `submit()` の入力・戻り値は維持する。

```javascript
{
    files: [{ path: '/tmp/upload-example/photo', filename: 'photo.jpg', contentType: 'image/jpeg' }],
    subject: 'Travel_20261205_123456',
    description: 'Date taken: 2026-12-05 12:34:56\nFile size: 3.12 MB',
    categoryId: 8
}
```

`files[].path` は検証済み一時ファイル（拡張子なしの場合あり）。`filename` は元の名前、`contentType` はシグネチャ検証済み MIME タイプ。`categoryId` はアダプターが返した分類 ID の元の型、未選択は `null`。共通処理が生成した題名・説明を投稿先の形式に安全に変換する。GPS 記載ポリシーを適用した説明が渡されるため、アダプターが再抽出・追記する必要はない。投稿先固有の題名長・書式等はアダプターで検証し、必要なら明示的なエラーとする。

```javascript
{ id: 101, subject: 'Travel_20261205_123456', url: 'https://example.test/redmine/issues/101' }
```

`id` は作成済みレコードの文字列または数値 ID、`subject` は登録後の題名、`url` は HTTP/HTTPS の参照 URL（利用できない場合は `null`）。登録が確定してから返す。URL を返さなくても投稿成功は成立する。外部 API の失敗を成功として扱わない。共通ルートの `finally` が写真を削除するため、一時パスだけを保存して後から読み込む実装は不可。

## 7. 投稿画面と共通 API

### 7.1 投稿画面

投稿画面は保存済みの有効アダプターの名前と投稿先名を表示する。Redmine のプロジェクト、WordPress のブログ名、その他サービスの投稿先のいずれも、アダプターが返す情報で描画する。

`getSubmissionContext()` の Redmine 例（秘密値なし・ネットワーク通信なし）:

```json
{
  "destination": { "labelKey": "project", "name": "Travel" },
  "includeGps": false,
  "category": {
    "labelKey": "category",
    "required": true,
    "options": [{ "id": 8, "name": "Sightseeing" }]
  }
}
```

`destination` または `category` は該当概念がなければ `null`。共通側がアダプター ID・名称・`isConfigured()`・共通設定を付加する。分類選択肢は保存済み情報から取得し、通常の投稿ごとにリモート問い合わせを行わない。分類 ID は文字列化して一意であることを検証する。分類なし・任意・必須を区別し、未選択時は任意または分類なしの場合に限り `null` を渡す。必須分類の候補がない場合は設定不備として投稿を拒否する。

`destination` と `category` のラベルも設定項目と同じ共通翻訳キーまたは英語文字列を使用する。`includeGps` はアダプターが保存済み設定から決定する真偽値で、未指定は `false`。本文への GPS 記載だけを制御し、原本には影響しない（第8章）。

撮影・写真選択、プレビュー、時計、題名プレフィックス、投稿ボタン、結果表示は従来の共通操作を維持する。投稿前に動的フォームを増やさず、サービス固有の投稿種別やタグ等は原則として初期設定で固定する。分類ラベルはサービスに応じて変更できる。

### 7.2 共通 API

すべて Express 内部パス。プロキシの公開パス `/post/` 等とは区別する。

| HTTP | パス | 契約 |
|---|---|---|
| GET | `/api/adapters` | 登録済みの定義・翻訳を返す（秘密値なし） |
| GET | `/api/settings` | 共通設定と登録済みアダプターの公開設定を返す（既存外形維持） |
| POST | `/api/settings/check-connection` | `{ adapter, input }` → `checkConnection(input)`、成功時 `{ success: true }` |
| POST | `/api/settings/field-options` | `{ adapter, field, input }` → `getFieldOptions(field, input)`、`{ options: [...] }` |
| PUT | `/api/settings` | 既存の `{ adapter, common, upload, adapters: { [adapter]: input } }` 形式で検証・保存 |
| GET | `/api/submission-context` | `{ adapter: { id, name }, configured, common, upload, destination, category, includeGps }` |
| POST | `/api/upload` | 現行 multipart 受付、共通検証、`submit()` |

`GET /api/adapters` は `{ adapters: [{ ...definition, translations }] }`。翻訳を提供しないアダプターの `translations` は空辞書とする。未保存の登録済みアダプターの公開設定は既定設定から生成してよい。秘密値は一切返さない。設定・投稿先情報は `Cache-Control: no-store` とする。

設定確認・選択肢取得ではリクエストの登録名を明示的に使用し、保存済みの有効アダプターとは分離する。PUT の成功時のみ有効アダプターを切り替える。投稿は保存済みの有効アダプターに限る。新 UI は multipart に `adapter` を付加し、保存中の ID と不一致なら HTTP 409（設定の再読込を促す）とする。これは投稿先の任意選択機能ではない。旧クライアントの省略時の扱いは第11章を参照。同一アダプター内の設定変更に対する完全な同時実行制御は今回の範囲外であり、単一信頼ドメインの運用を前提とする。

multipart は `photos`、`category_id`、`locale` および新 UI の `adapter` のみ許可する。フィールド上限はテキスト3、ファイル1、parts 5 とする。重複・ネスト・未知の項目を拒否する。分類の検証は保存中アダプターの `getSubmissionContext()` に対して行う。成功は HTTP 201。

```json
{"success":true,"id":101,"issue_id":101,"subject":"Travel_20261205_123456","url":"https://example.test/redmine/issues/101"}
```

新 UI は `id` を使用し、`issue_id` は旧クライアント用の別名として残す。共通 UI の投稿完了文言はサービスに依存しない。参照 URL は HTTP/HTTPS のみを許可し、安全なリンク属性を維持する。

## 8. エラー・翻訳・セキュリティ

設定入力エラーは `Error` に `status = 400` と許可された翻訳キー `code` を設定する。共通 API は `{ error, error_code }` の形式を維持する。未知のキーは共通の安全なエラーにフォールバックする。通信エラーは HTTP 502、容量超過は 413、未対応形式は 415、設定不備は 400 または既存の内部設定エラー 500 とする。外部 API の任意のステータスや秘密を含むエラー本文をそのまま転送しない。ログにも認証情報を残さない。

共通文言・サービス横断の用語は `public/locales/` の5ロケール（`ja`, `en`, `zh-Hans`, `zh-Hant`, `ko`）に集約する。`url`、`username`、`password`、`api_key`、`application_password`、`project`、`tracker`、`blog`、`repository`、`category`、`tag`、`title`、`status`、`draft`、`publish`、`include_gps`、`gps_original_notice` 等の共通用語を扱う。既存キーを優先して再利用する。

アダプター開発者は共通辞書のキーを指定するだけでよい。共通辞書にない固有用語は英語の `label` / `help` を直接指定すれば動作する。翻訳の追加は任意であり、5言語のファイル作成や本体辞書の改修を PR の条件にしない。追加翻訳を提供する場合に限り `static translations()` を実装し、`adapter.<id>.*` に名前空間を限定する。共通辞書を上書きしない。解決順は選択言語の辞書 → 英語の辞書 → 英語の代替文字列とする。未登録のエラーキーは安全な共通エラーにフォールバックする。外部の投稿先名・分類名・ファイル名・プレフィックス・Exif 値、アダプター名は原則として翻訳しない。既存5ロケールを維持する。

全画面はテキスト描画と宣言的 DOM 構築を使用し、外部名・翻訳・エラーの HTML 挿入や任意スクリプト実行を禁止する。v1.0.1 の Host 検証、`X-PT-Done: 1`、Fetch Metadata、CSP、MIME 検証、multipart 制限、239 UTF-16 コード単位のプレフィックス上限、1024 MiB の容量設定上限、Exif 正規化、0700/0600 の新規作成権限、一時ファイル清掃を維持する。既存ディレクトリの権限を自動変更しない。

各アダプターは接続先 URL、認証情報の再利用条件、タイムアウト、リダイレクト拒否、ページング上限、投稿先の書式を検証する。Redmine の `REDMINE_ALLOWED_URLS` を維持し、追加アダプターにも同等の管理者向け接続先制限を設ける。認証をプロキシ側に委ねる単一信頼ドメインという前提は変えない。詳細は [セキュリティ運用ガイド](SECURITY.ja.md)。

### GPS の本文記載と画像原本

- GPS の抽出と説明生成は共通処理が担当する。本文・説明欄への記載の可否はアダプター側が決める。対応するアダプターは固有の真偽値設定（例 `include_gps`）を宣言し、設定画面から変更可能にする。非対応なら項目を定義せず、`includeGps` は `false` または省略する。
- 初期値はすべて OFF。保存されていない旧設定も OFF とし、明示的な `true` の場合のみ座標を説明に含める。共通投稿ルートは同一の保存設定から `getSubmissionContext()` を取得し、そのポリシーを説明生成へ渡す。クライアントの投稿パラメーターで上書きさせない。OFF 時に座標を本文、タイトル等へ再追加しない。
- GPS の本文記載が OFF でも原本内の Exif/GPS は残り得る。設定画面の補足文言でこの差を明示する。画像は従来どおり原本を送信し、削除・圧縮・リサイズ・変換を PT-Done で行わない。投稿先が行うメタデータ削除・画像管理は投稿先の責務であり、その実施を PT-Done は保証しない。
- GPS 設定と記事の公開状態は別の設定であり、アダプターごとに保持する。

#### GPS 記載の判定表

| Exif 内の有効な GPS 座標 | 設定 | 本文・説明欄への出力 |
|---|---|---|
| あり | ON | GPS 座標を記載する |
| あり | OFF | GPS 項目を出力しない |
| なし | ON | 「GPS情報なし」と記載する |
| なし | OFF | GPS 項目を出力しない |

OFF の場合は「GPS情報なし」も出力しない。ON の場合、Exif に有効な緯度・経度の組がないときは GPS 情報なしとして扱う。座標の型・有限値・範囲の検証は既存の安全対策を維持し、緯度・経度がともに 0 の有効な座標も「あり」とする。GPS 情報なしの文言は共通ロケールで管理する（既存キーがあれば再利用し、なければ `gps_no_info` 等の共通キーを整備する）。各アダプターの翻訳ファイルは不要。4条件とも添付する原本画像は変更しない。

## 9. 実装例と新規追加手順

### 9.1 Redmine と WordPress の対応例

| 概念 | Redmine | WordPress |
|---|---|---|
| 接続 | URL・API キー | サイト URL・ユーザー名・Application Password |
| 投稿先表示 | プロジェクト名 | サイト／ブログ名 |
| 固有設定 | プロジェクト・トラッカー | 記事の公開状態、必要に応じてタグ等 |
| 投稿時の分類 | カテゴリ | カテゴリ（またはアダプターが定義する分類） |
| 題名・説明 | チケット題名・説明欄 | 記事タイトル・本文 |
| 添付 | アップロードトークン | メディア ID |
| 結果 | チケット ID・URL | 記事 ID・URL |

トラッカーとタグは同一の意味ではない。投稿先、投稿種別、タグ等を共通の必須概念にせず、必要な項目だけを設定定義に含める。WordPress の投稿先が単一サイトならプロジェクト相当の選択欄は不要で、保存時に取得したブログ名を投稿画面へ返せばよい。

Redmine は既存 REST クライアントを利用する。プロジェクト取得は `project_id` の選択肢、トラッカー取得は `tracker_id` の選択肢を返す内部処理に変換する。投稿処理は既存のアップロード→トークン取得→チケット作成の流れを維持する。

WordPress はメディアアップロード→メディア ID→記事作成を行う。画像を本文に挿入しアイキャッチにも指定する。記事状態は下書きが既定、公開は明示選択とする。タグは既存タグを複数選択可能、カテゴリは投稿時に任意選択。Application Password の発行、画像形式・容量、メディア公開等の注意点は [WordPress アダプター説明](../adapters/wordpress/README.ja.md) を参照。

WordPress の追加は `adapters/wordpress/` と `adapters/index.js` の登録だけで成立した（テスト・文書追加を除く）。共通 UI、共通 API、設定保存、共通ロケール、Redmine 実装の変更を必要としなかった。

### 9.2 新規アダプター追加手順

1. 投稿先の認証方式、投稿単位、画像転送、固有設定、分類、公開範囲を決める。
2. `adapters/<id>/index.js` にアダプタークラスを追加し、第5〜8章の契約を実装する。通信クライアントの分離、固有翻訳の追加は任意。共通キーまたは英語の表示名で動作する。
3. `adapters/index.js` の明示的登録表に追加する。
4. アダプターの単体テスト、共通契約テスト、模擬サービスでの結合テスト、実環境でのブラウザ投稿を確認する。
5. アダプター固有の導入・運用手順を用意し、PR を提出する。

**新規サービス追加を理由とした共通 UI・共通 API・共通設定処理・共通ロケールの変更は不要であることを合格条件とする。** アダプターの追加・修正は原則として当該ディレクトリ内で完結させ、登録表への追加と必要なテスト以外の本体変更を極力避ける。未対応の入力型等が本当に必要な場合は理由を明記し、サービス専用分岐ではなく共通契約の拡張として別途提案する。

## 10. テストと受入条件

```bash
npm ci --engine-strict
npm test
```

v1.0.1 の60件（単体25件、結合35件）の検証内容を回帰テストとして維持する。契約変更でテストの呼出方法を変更しても、検証内容を削除しない。結合テストは実際の `createApp()` を使用する。詳細は [テストガイド](../test/README.ja.md)。

追加する検証項目:

- 旧 `data.json` で Redmine の設定読込・保存・投稿が成立し、固有設定が失われない。
- 少なくとも Redmine と性質の異なる第2のアダプター（WordPress。テスト用実装も併用）を同一の共通画面・API で扱える。
- 共通 UI のコードにアダプター ID による分岐がない。固有フォーム、任意分類・分類なし、複数選択、階層、アダプター名・投稿先名の表示が定義から成立する。
- 未保存アダプターの接続確認、切替、設定保存失敗、依存項目変更、遅延応答、古い投稿画面からの投稿を正しく処理する。
- 未登録 ID、不正定義、未定義フィールド、無効な選択肢、秘密値再利用・漏洩、HTML 注入、許可外 URL を拒否する。
- 既存の画像形式、Exif/GPS、投稿結果、HTTP セキュリティ、一時ファイル削除、多言語表示の検証を維持する。第8章の GPS 判定表4条件をすべて検証する。OFF（旧設定・非対応を含む）では GPS 項目自体が出力されず、ON で座標なしの場合は共通ロケールの「GPS情報なし」が出力されること、有効な (0, 0) が欠損扱いにならないことを確認する。全条件で画像原本のハッシュが一致し、投稿パラメーターで GPS ポリシーを上書きできないことを確認する。
- 固有翻訳ファイルなしのアダプターが共通ロケールと英語の代替表示だけで設定・投稿できる。共通辞書の追加変更や画面のサービス別改修を要求しない。
- 第2のアダプター追加時の差分を確認し、アダプターディレクトリ、登録表、必要なテスト・説明以外にサービス固有の変更がないことを検証する。
- Windows・AlmaLinux の自動テストと、実ブラウザでの CSP・設定・写真投稿・プロキシ経由の動作確認を行う。

改訂3・WordPress追加直後の自動テスト78件はAlmaLinux 9ですべてPASS。その後、動的選択肢の取得失敗・再取得・依存変更と、Redmineの不完全なページングを検証する回帰テスト4件を追加し、全82件とした。追加4件を含む修正関連の単体テスト25件はNode.js 22.16.0でPASS。修正後の全82件の再実行は未確認。実Redmine・WordPressへの写真投稿、WordPress下書き記事の作成、配備先での切替・保存・カテゴリ取得を確認済み。実環境の公開モード・全対応形式等は未確認であり、模擬テストの結果と区別する。

## 11. v1.0.1 との互換性・範囲外

- 既存の Redmine 保存形式、インストール手順の基本構成、1写真1投稿、既定50 MiB、セキュリティ対策を維持する。GPS の本文記載は既定 OFF へ変更する（意図的な動作変更）。
- 旧 `POST /api/settings/projects`、`POST /api/settings/project-options` は Redmine 向け互換 API として分離する。有効アダプターが Redmine でない場合は拒否する。共通設定画面はこれらを使わない。旧 `GET /api/settings`・PUT の外形と公開設定キーを維持し、旧 `issue_id` を結果に残す。
- 旧 multipart クライアントが `adapter` を省略した場合は、Redmine が有効な場合に限り従来互換として許可する。新 UI は必ず ID を指定する。互換層のサービス固有処理は共通処理から隔離する。
- 今回は動的プラグイン読込、複数サービス同時投稿、投稿ごとの自由入力フォーム、独立したプラグイン配布規約、複数枚投稿、投稿管理機能、再送重複排除を追加しない。
- `getCapabilities()` による投稿先の対応形式・容量制限の自動取得は今回の必須契約に含めない。必要な固有限界はアダプターが検証・文書化する。

## 12. 実装と検証範囲

ディレクトリ単位のアダプター、宣言的フォーム、依存選択肢、共通ロケール優先、GPS本文記載の既定OFF、共通投稿コンテキストを実装した。`include_gps` / `includeGps`、複数選択型、旧API互換層、WordPressの下書き既定も実装に反映済み。製品バージョンと仕様書の版番号は別管理とする。

参照実装: 改訂3の共通基盤更新とWordPressアダプター更新。実環境検証の範囲は第10章のとおり。

## 付録 A. アダプター命名例（参考）

第3章の命名規則に基づく参考例。次表は対応済み一覧でも開発予定一覧でもなく、動作保証を示すものではない。同梱アダプターは Redmine と WordPress。各サービスへの対応可否は API の提供状況、認証方式、利用規約、画像投稿機能等に依存し、本表では検証していない。一覧外のサービスも命名規則に従って自由に開発できる。

| 対象システム | アダプター ID／ディレクトリ名 | 分類 |
|---|---|---|
| Redmine | `redmine` | チケット管理 |
| Backlog | `backlog` | チケット管理 |
| Jira Cloud | `jira-cloud` | チケット管理 |
| Jira Data Center | `jira-dc` | チケット管理 |
| GitHub Issues | `github-issues` | チケット管理 |
| GitLab Issues | `gitlab-issues` | チケット管理 |
| Trac | `trac` | チケット管理 |
| MantisBT | `mantisbt` | チケット管理 |
| Trello | `trello` | タスク管理 |
| Asana | `asana` | タスク管理 |
| WordPress | `wordpress` | CMS・ブログ |
| Drupal | `drupal` | CMS |
| Ghost | `ghost` | CMS・ブログ |
| Blogger | `blogger` | ブログ |
| Movable Type | `movable-type` | CMS・ブログ |
| Notion | `notion` | 情報管理 |
| Nextcloud | `nextcloud` | ファイル管理 |
| ownCloud | `owncloud` | ファイル管理 |
| Immich | `immich` | 写真管理 |
| PhotoPrism | `photoprism` | 写真管理 |
| Google Drive | `google-drive` | ファイル管理 |
| OneDrive | `onedrive` | ファイル管理 |
| Dropbox | `dropbox` | ファイル管理 |
| Discord | `discord` | コミュニケーション |
| Slack | `slack` | コミュニケーション |
| Microsoft Teams | `microsoft-teams` | コミュニケーション |
| Reddit | `reddit` | SNS・掲示板 |
| Mastodon | `mastodon` | SNS |
| Bluesky | `bluesky` | SNS |
| 独自 REST API | `custom-rest` | 汎用 |

| 項目 | 命名形式 | 例 |
|---|---|---|
| アダプター ID | 小文字英数字・ハイフン（先頭は英字） | `github-issues` |
| ディレクトリ | ID と同一 | `adapters/github-issues/` |
| エントリーポイント | 固定 | `index.js` |
| クラス名 | PascalCase（推奨） | `GitHubIssuesAdapter` |
| 外部リポジトリ名 | `pt-done-adapter-<id>`（推奨） | `pt-done-adapter-github-issues` |
| 画面表示名 | サービスの正式名称 | GitHub Issues |
