# PT-Done アダプター開発仕様書

[English](ADAPTER.md) | 日本語

- 対象: 2026-12-05 のアダプター共通化実装（初版公開準備段階）
- 対応済み投稿先: Redmine
- 実装形式: Node.js / CommonJS

本書は新しい投稿先を実装する開発者向けのインターフェース仕様である。インストール手順や一般利用者向けの操作説明は対象外とする。リリース番号は未確定のため、実装日を基準に記載する。

## 1. 設計方針

PT-Done は写真投稿専用アプリケーションである。写真の受付・検証、Exif/GPS 抽出、タイトル・説明の生成、設定ファイル管理は共通処理が担当し、投稿先固有の認証・データ変換・API 呼び出しはアダプターが担当する。

- 初期実装は1投稿1件・写真1枚。内部の `files` は将来の複数枚対応に備えて配列とする。
- 写真を加工・圧縮・リサイズせず、原本を送信する。
- ブラウザから投稿先 API を直接呼び出さない。アダプターはサーバー側で実行する。
- 写真の保管・管理・編集・削除は投稿先に委ねる。

## 2. ファイル構成と責務

```text
PT-Done/
├── adapters/
│   ├── index.js               # 明示的な登録表・生成・公開設定の組み立て
│   ├── redmine-submission.js  # 共通契約の Redmine 実装
│   └── redmine.js             # 既存の Redmine REST クライアント
├── core/
│   ├── settings.js            # 設定ファイルの読み書き
│   ├── exif.js                # メタデータ・題名・説明生成
│   └── i18n.js                # サーバー側翻訳
├── routes/
│   ├── settings.js            # 設定 API
│   └── upload.js              # 投稿受付、検証、アダプター呼び出し
├── public/                    # 投稿・設定 UI、翻訳ファイル
├── data/data.json             # サーバー側設定（Git対象外）
├── tmp/                       # 投稿一時ファイル
├── test-adapters.js
├── test-i18n.js
└── test-redmine-errors.js
```

```text
ブラウザ → Express routes → adapters/index.js
                           → RedmineSubmissionAdapter
                             → RedmineAdapter → Redmine REST API
```

`redmine-submission.js` が共通契約を実装する。`redmine.js` は REST 通信層であり、別サービスの実装がこのクライアントを継承する必要はない。

## 3. 登録とインスタンス生成

`adapters/index.js` は `Map` に実装クラスを登録する。登録名は設定の `adapter` および `adapters` 内のキーと一致させる。ファイルの自動発見や動的プラグイン読み込みは行わない。

```javascript
const registry = new Map([
    ['redmine', require('./redmine-submission')]
    // 新規実装の登録はここに追加する
]);
```

`createAdapter(settings, name = settings.adapter)` は登録済みクラスを `new Adapter(settings.adapters?.[name] || {})` で生成する。未登録名の場合は `status = 400`、`code = 'settings_incomplete'` の Error を送出する。設定値を `require()` のパスに用いない。

各クラスは CommonJS の `module.exports` で公開する。抽象基底クラスはなく、以下のメソッド契約によって連携する。インスタンスはルート処理ごとに生成されるため、リクエスト間でインスタンス状態が保持される前提にはしない。

## 4. 設定データ

現行の Redmine 用保存形式（値はすべて例）。

```json
{
  "adapter": "redmine",
  "common": { "prefix": "Travel" },
  "upload": { "max_files": 1, "max_file_size_mb": 50 },
  "adapters": {
    "redmine": {
      "url": "https://example.test/redmine7",
      "api_key": "example-key",
      "project_id": 19,
      "project_name": "Travel",
      "tracker_id": 4,
      "categories": [{ "id": 8, "name": "Sightseeing" }]
    }
  }
}
```

| 項目 | 担当 |
|---|---|
| `adapter` | 有効なアダプター登録名 |
| `common.prefix` | 共通処理がタイトルに付加する接頭辞（空文字可） |
| `upload.max_files` | 初版は1固定 |
| `upload.max_file_size_mb` | 1枚当たりの容量上限。1 MB = 1024 × 1024 bytes |
| `adapters.<name>` | アダプター固有の保存設定 |

アダプターに渡されるのは自身の設定オブジェクトのみ。共通設定の保存は `routes/settings.js` と `core/settings.js` の担当とする。`prepareSettings()` は検証済みオブジェクトを返し、ファイルに直接書き込まない。

`publicSettings(settings)` は設定を複製し、登録済みかつ保存設定が存在するアダプターの `publicConfig()` の結果を `adapters` に格納する。未登録アダプターの設定は公開しない。機密情報は共通フィールドに置かず、各アダプターの `publicConfig()` で除去する。

## 5. 共通アダプターインターフェース

| メソッド | 戻り値 | 実行方式 |
|---|---|---|
| `publicConfig()` | 公開可能な設定オブジェクト | 同期 |
| `isConfigured()` | boolean | 同期 |
| `getCategories()` | カテゴリ配列 | 同期 |
| `getDestinations(input = {})` | 投稿先配列 | async |
| `getOptions(input = {})` | 投稿先の詳細情報 | async |
| `prepareSettings(input = {})` | 検証済みの保存設定 | async |
| `submit({ files, subject, description, categoryId })` | 正規化された投稿結果 | async |

### 5.1 `publicConfig()`

ブラウザへ返せる設定のコピーを返す。秘密情報そのものを返してはならない。Redmine 実装では `api_key` を削除し、登録有無を `api_key_set: boolean` として返す。その他の機密項目を持つアダプターでは同様に除去する。保存設定を変更しないこと。

### 5.2 `isConfigured()`

投稿に必要な設定が揃っているかを同期的に返す。ネットワーク疎通の確認ではない。Redmine 実装は `url`、`api_key`、`project_id`、`tracker_id` がすべて truthy かを確認する。`false` の場合は投稿 API が HTTP 400 を返す。

### 5.3 `getCategories()`

保存済みのカテゴリを返す。通常の投稿時にリモート API へ再問い合わせしない。

```javascript
[{ id: 8, name: 'Sightseeing' }]
```

カテゴリを持たない投稿先は `[]` を返す。現行ルートは ID を文字列化して照合する。カテゴリが存在するときは選択必須、存在しないときは省略する。不明な ID は HTTP 400。カテゴリの ID と表示名は翻訳しない。

### 5.4 `getDestinations(input = {})`

入力中または保存済みの接続設定から投稿先一覧を取得する。Redmine では認証確認後にプロジェクトを取得し、次の配列へ整形する。

```javascript
[
    { id: 1, name: 'Travel', identifier: 'travel', parent: null },
    { id: 19, name: '2026', identifier: 'travel-2026', parent: { id: 1 } }
]
```

現行設定 API は `{ projects: [...] }` で包んで返す。親子関係は `parent.id` からフロント側で構築する。参照可能な親がない場合はルートとして表示する。

### 5.5 `getOptions(input = {})`

選択した投稿先の詳細を取得する。Redmine では `input.project_id` を正の安全な整数へ変換して検証し、トラッカーとカテゴリを取得する。

```javascript
{
    id: 19,
    name: '2026',
    identifier: 'travel-2026',
    trackers: [{ id: 4, name: 'TODO' }],
    categories: [{ id: 8, name: 'Sightseeing' }]
}
```

この詳細形式は Redmine および現行 UI の契約であり、全サービス共通の汎用スキーマではない。

### 5.6 `prepareSettings(input = {})`

入力と保存済み設定を使い、接続・権限・投稿先固有の選択項目を検証して、新しい保存設定を返す。Redmine では認証、プロジェクト詳細取得、トラッカー所属確認、プロジェクト名・カテゴリ更新を行う。失敗時には Error を送出し、既存設定を上書きしない。

Redmine の接続処理 (`connection()`, 内部補助メソッド): URL は HTTP/HTTPS のみ、ユーザー情報・クエリ・フラグメントなし、末尾スラッシュを除去。APIキー未入力かつ正規化済み URL が同一なら保存済みキーを使用し、URL 変更時には新たなキー入力を要求する。`connection()` は7メソッドの共通契約には含まれない。

### 5.7 `submit({ files, subject, description, categoryId = null })`

検証済み写真を投稿先へ送信し、1件の登録結果を返す。Exif の抽出やタイトル生成を再実行する必要はない。

入力例:

```javascript
{
    files: [
        { path: '/tmp/upload-example/photo', filename: 'photo.jpg', contentType: 'image/jpeg' }
    ],
    subject: 'Travel_20261205_123456',
    description: 'Date taken: 2026-12-05 12:34:56\nFile size: 3.12 MB',
    categoryId: 8
}
```

| フィールド | 内容 |
|---|---|
| `files` | 写真の配列。現行 API は1枚まで |
| `files[].path` | 共通処理が作成した一時ファイルへのパス（拡張子なしの場合あり） |
| `files[].filename` | 元のファイル名 |
| `files[].contentType` | バイナリ検証済み MIME タイプ |
| `subject` | 共通処理で生成済みの題名 |
| `description` | 選択言語で生成済みの説明（取得できた Exif/GPS 情報等） |
| `categoryId` | 検証済みカテゴリ ID。カテゴリなしは `null` |

成功時の戻り値:

```javascript
{ id: 101, subject: 'Travel_20261205_123456', url: 'https://example.test/redmine7/issues/101' }
```

`id` は作成した投稿先レコードの識別子、`subject` は登録後の題名、`url` は登録先の参照用 URL。現行の外部 API は互換性のため `id` を `issue_id` として返す。

投稿が確定するまで Promise を完了させない。一時ファイルは共通ルートの `finally` で削除されるため、後から読むためにパスだけを保存する実装は不可。アダプターが一時ファイルを削除する必要はない。共通処理は元のファイルを加工しない。

## 6. Redmine の実装例

`RedmineSubmissionAdapter.submit()` は次の順序で処理する。

1. `redmine.js` の REST クライアントを保存済み設定で生成。
2. `files` を順番に `uploadFile(path, filename, contentType)` に渡し、アップロードトークンを収集（Redmine `POST /uploads.json`）。
3. `project_id`、`tracker_id`、`subject`、`description`、`uploads` を組み立てる。カテゴリがある場合のみ `category_id` を加える。
4. `createIssue(issueData)` を呼ぶ（Redmine `POST /issues.json`）。
5. チケットの `id`、`subject`、参照 URL を共通結果として返す。

アップロードに失敗すればチケットを作成しない。チケット作成に失敗すれば例外を伝播する。Redmine 側で発行済みの未使用アップロードトークンの削除・取り消しや再送の重複排除は共通契約に含まれていない。

既存 REST クライアントは `testConnection()`、`getProjects()`、`getProjectOptions(projectId)`、`uploadFile(filePath, filename, contentType)`、`createIssue(issue)` を利用される。Redmine 実装のコンストラクターは第2引数に代替クライアントクラスを受け取れるため、単体テストで通信層を置換できる。

## 7. Express API との接続

以下は内部パス。リバースプロキシの `/post/` 等の公開パスとは区別する。

| HTTP | パス | アダプター呼び出し |
|---|---|---|
| GET | `/api/settings` | `publicSettings()` → `publicConfig()` |
| POST | `/api/settings/projects` | `getDestinations(req.body)` |
| POST | `/api/settings/project-options` | `getOptions(req.body)` |
| PUT | `/api/settings` | `prepareSettings(input.adapters[name])` → 保存 → 公開設定 |
| POST | `/api/upload` | `isConfigured()` → `getCategories()` → `submit()` |

設定取得系 POST は現在保存されている `settings.adapter` を使用する。PUT のみ入力の `adapter` 名を優先できる。設定 API では `Cache-Control: no-store` を付与する。

投稿は `multipart/form-data`（`photos`、任意の `category_id`、任意の `locale`）。共通ルートが1枚制限、容量、拡張子・MIME の一致、カテゴリを検証し、メタデータ生成後にアダプターへ渡す。成功は HTTP 201。

```json
{"success":true,"issue_id":101,"subject":"Travel_20261205_123456","url":"https://example.test/redmine7/issues/101"}
```

## 8. エラー処理と多言語対応

設定の入力エラーは `Error` に `status = 400` と翻訳キーである `code` を設定して送出する。

```javascript
const error = new Error('Invalid destination URL');
error.status = 400;
error.code = 'invalid_url';
throw error;
```

設定ルートは `status === 400` の場合に `{ error: error.message, error_code: error.code }` を HTTP 400 で返す。それ以外は HTTP 502、`error_code: 'settings_failed'` を返す。投稿ルートは未登録・未設定を HTTP 400、一般的なアダプター例外を HTTP 502 (`upload_failed`) に変換する。アダプター側で任意の HTTP ステータスを指定しても、投稿ルートがそのまま返す契約ではない。

| HTTP | 主な投稿エラーコード |
|---|---|
| 400 | `settings_incomplete`, `no_photo`, `invalid_category`, `category_required`, `too_many_files`, `invalid_upload` |
| 413 | `size_limit` |
| 415 | `unsupported_format` |
| 500 | `invalid_size_config` |
| 502 | `upload_failed` |

API の既存 `error` 文言は互換性のため維持し、UI は `error_code` で翻訳する。設定のエラーキーには `invalid_url`、`key_required`、`key_for_new_url`、`select_project`、`select_project_tracker`、`invalid_tracker` 等がある。

翻訳は `public/locales/*.json` の共通キーを使用する。初期対応は `ja`, `en`, `zh-Hans`, `zh-Hant`, `ko`。ブラウザ優先言語で選択し、未対応・翻訳漏れは英語へフォールバックする。API の `locale` 省略時の説明欄は旧クライアント互換のため日本語。新規 UI 文言やエラーキーを追加する場合は英語を基準に各言語ファイルを更新する。プロジェクト名、カテゴリ名、ファイル名、プレフィックス、元の Exif 値は翻訳しない。

機密値をエラー文言やログに含めない。アダプターはタイムアウトや通信失敗を検出して例外を返す。成功と失敗の区別を曖昧にしない。

## 9. 新規アダプターの追加手順

以下は開発手順であり、新規サービスの完成済み実装ではない。

1. 投稿先の認証方式、投稿単位、画像転送、タイトル・説明・カテゴリの対応関係を決定する。
2. `adapters/<name>-submission.js` を追加し、CommonJS クラスで第5章の7メソッドを実装する。必要なら REST クライアントを別ファイルへ分離する。
3. `adapters/index.js` の登録表に追加する。登録名と保存設定のキーを統一する。
4. `core/settings.js` の既定設定、設定 API の選択・応答形式、`public/settings.html` / `public/settings.js`、`public/index.html` / `public/app.js` を新しい投稿先に対応させる。必要な翻訳キーも追加する。
5. `publicConfig()` の機密除去、設定検証、正常投稿、カテゴリなし、通信失敗、一時ファイル削除をテストする。
6. 実際の投稿先で設定保存・ブラウザ投稿を確認し、既存 Redmine の回帰テストを実施する。

最小のクラス骨格（**説明用・実装未完了**）:

```javascript
'use strict';

class ExampleSubmissionAdapter {
    constructor(config = {}) { this.config = config; }
    publicConfig() { throw new Error('Not implemented'); }
    isConfigured() { return false; }
    getCategories() { return []; }
    async getDestinations(input = {}) { throw new Error('Not implemented'); }
    async getOptions(input = {}) { throw new Error('Not implemented'); }
    async prepareSettings(input = {}) { throw new Error('Not implemented'); }
    async submit({ files, subject, description, categoryId = null }) {
        throw new Error('Not implemented');
    }
}

module.exports = ExampleSubmissionAdapter;
```

実装完了後に登録する例:

```javascript
const registry = new Map([
    ['redmine', require('./redmine-submission')],
    ['example', require('./example-submission')]
]);
```

## 10. テスト

```bash
node --test test-adapters.js test-i18n.js
node test-redmine-errors.js /path/to/test-photo.jpg
```

テスト画像には共有して差し支えない画像を使う。後者は模擬 Redmine を使用し、実運用設定を変更せずに異常系を検証する。

| テスト | 検証内容 | 報告済み結果 |
|---|---|---|
| `test-adapters.js` | 明示登録、機密除去、設定・カテゴリ、投稿先一覧、設定検証、投稿データ、複数トークン順序、失敗伝播（7テスト） | 7/7 PASS |
| `test-i18n.js` | 言語判定、翻訳キー・変数の整合、HTML/JS キー、バックエンド翻訳、模擬 DOM、説明欄生成 | 6/6 PASS |
| `test-redmine-errors.js` | 401、403、503、通信切断、起票422、各一時ファイル削除 | 5/5 PASS |

上記18件は共通化後の利用者のローカル実行ログによる。模擬複数ファイルテストはアダプター内部の配列処理を確認するもので、複数枚の公開 API 対応を意味しない。共通化後の実 Redmine での設定保存・投稿確認結果は本書作成時には未提示。

## 11. 現行の制約と将来拡張

- バックエンドの7メソッドは実装済みだが、アダプター登録だけで新しい投稿先の UI まで自動生成される仕組みではない。
- 投稿画面・設定画面は Redmine 専用の設定構造を参照している。`projects`、`project-options`、`issue_id` 等の API 名も互換性のため残る。
- 投稿先の能力・容量制限を自動取得する `getCapabilities()` は未実装。容量は共通設定、枚数は1枚固定。
- アダプターの動的発見、複数サービスへの同時投稿、汎用設定フォーム、独立したプラグイン配布規約、再送時の重複排除は未実装。
- アダプター固有の UI や汎用 API の設計は、実際に新しい投稿先が追加される際に検討する。将来案を既存の契約として扱わない。

## 12. 参照する実装

現行契約は `adapters/index.js`、`adapters/redmine-submission.js`、`routes/settings.js`、`routes/upload.js`、`test-adapters.js` を正とする。UI・翻訳の説明は多言語対応版の `public/app.js`、`public/settings.js`、`core/i18n.js`、`core/exif.js` および `public/locales/` に基づく。本書のコード例は説明用であり、ローカルの独自変更は未確認。
