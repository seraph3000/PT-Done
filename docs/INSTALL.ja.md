# PT-Done インストールガイド

[English](INSTALL.md) | [アダプター開発仕様](ADAPTER.ja.md)

PT-Done (Photo, Tap, Done) は Node.js で稼働する写真投稿アプリケーションです。本書では Linux サーバーへの新規導入を説明します。Redmine、Apache、Tailscale はそれぞれ投稿先・公開方式の選択肢であり、PT-Done の起動そのものに Apache や Tailscale は必須ではありません。同梱の投稿先アダプターは Redmine と WordPress です。

## 1. 動作環境と権限の選択

- Node.js 24 LTS 系を推奨。既存の配備では Node.js 24.22.1 / npm 11.19.1 で稼働を確認しています。最低対応バージョンは未確定です。
- npm、ソース一式（`package.json` と `package-lock.json` を含む）、書き込み可能なデータ・一時領域が必要です。Git は Git から取得する場合のみ必要です。
- Redmineを利用する場合はREST APIと必要な権限のAPIキー、WordPressを利用する場合はHTTPS対応サイトとApplication Passwordを用意します。両方の導入は不要です。
- 初期設定の待受は `127.0.0.1:14780`。外部アクセスには認証・アクセス制限付き HTTPS リバースプロキシ等を用意してください。

| 作業 | root（直接または su） | sudo が使えるユーザー | 一般ユーザー（管理権限なし） |
|---|---|---|---|
| Node.js 本体 | OS パッケージ管理等 | sudo で OS パッケージ管理等 | 既存 Node.js / nvm / 公式バイナリ |
| 配備先の例 | `/opt/pt-done` | `/opt/pt-done` | `~/apps/pt-done` |
| npm 依存関係 | 一般ユーザーでローカル導入 | sudo なしでローカル導入 | 自分の領域でローカル導入 |
| 実行ユーザー | 非 root のサービス用ユーザー | 同左 | 自分自身 |
| 常駐方式 | systemd システムサービス | 同左 | systemd ユーザーサービス等 |
| HTTPS 公開設定 | 管理者が設定 | 許可された sudo 権限で設定 | 既存の公開機構または管理者への依頼 |

sudo の権限範囲は環境により異なります。パッケージ管理やサービス管理が許可されていない場合は一般ユーザー向け手順を利用してください。以下の各ルートは代替手順です。すべてを実行する必要はありません。

## 2. Node.js と npm の導入

まず現在の環境を確認します。

```sh
node --version
npm --version
command -v node
```

対応する Node.js が既にある場合は導入不要です。既存システムが利用する Node.js を安易に置き換えないでください。PT-Done のライブラリは Node.js 本体のインストール先ではなく、PT-Done 配下の `node_modules/` にインストールします。

### 2.1 root 権限（sudo 不使用）

一般ユーザーから管理作業を行う場合は `su -` で root に切り替えます。root でログイン済みの場合は不要です。

AlmaLinux / RHEL 9 系の例（利用可能なストリームを確認）：

```sh
dnf module list nodejs
# nodejs:24 が利用可能で、既存のモジュール構成と競合しない場合
# dnf module install nodejs:24
```

Debian / Ubuntu 系の例：

```sh
apt update
apt-cache policy nodejs npm
# リポジトリのバージョンが要件を満たす場合
# apt install nodejs npm
```

コメント行のインストールコマンドは条件を確認してから実行してください。OS のリポジトリに適切な版がなければ、OS の公式手順を参照するか、2.3 / 2.4 のユーザー領域への導入を選択します。管理作業終了後は一般ユーザーに戻ります（`su -` で切り替えた場合は `exit`）。

### 2.2 sudo 権限

一般ユーザーのシェルから管理コマンドだけに `sudo` を付けます。

```sh
# AlmaLinux / RHEL 9 系
sudo dnf module list nodejs
# 適合する場合のみ: sudo dnf module install nodejs:24

# Debian / Ubuntu 系（上記とは別の OS の場合）
sudo apt update
apt-cache policy nodejs npm
# 適合する場合のみ: sudo apt install nodejs npm
```

`sudo npm ci` や `sudo node app.js` は使用しません。

### 2.3 一般ユーザー：nvm（推奨）

[公式 nvm の導入手順](https://github.com/nvm-sh/nvm#installing-and-updating) に従い、ログインユーザーのホームに nvm を導入します。POSIX 系シェルを前提とします。インストーラーは内容と配布元を確認してから実行してください。nvm が導入されたら以下を実行します。

```sh
export NVM_DIR="$HOME/.nvm"
. "$NVM_DIR/nvm.sh"
nvm install 24
nvm use 24
nvm alias default 24
node --version
npm --version
command -v node
```

シェル初期化ファイルに nvm の読み込み設定がなければ、利用するシェルの公式導入手順に従って設定します。nvm はユーザー単位・シェル単位で機能します。systemd では nvm コマンドを直接実行せず、実際の Node.js の絶対パスを使います（5.2）。

### 2.4 一般ユーザー：Node.js 公式バイナリ（nvm 不使用）

[Node.js 公式ダウンロード](https://nodejs.org/en/download) から OS・CPU に合う Linux バイナリ（`.tar.xz`）と同じリリースの `SHASUMS256.txt` を取得します。`uname -m` で CPU を確認し、配布バイナリの OS・libc 要件も確認してください。以下は両ファイルを同じディレクトリにダウンロード済みの場合の例です。`NODE_ARCHIVE` は実際のファイル名に置き換えます。

```sh
cd "$HOME/Downloads"
NODE_ARCHIVE=node-v24.X.Y-linux-x64.tar.xz
# ファイル名に一致するチェックサムを検証（成功した場合のみ展開）
grep -F "  $NODE_ARCHIVE" SHASUMS256.txt | sha256sum --check
mkdir -p "$HOME/.local/opt/node24"
tar -xJf "$NODE_ARCHIVE" -C "$HOME/.local/opt/node24" --strip-components=1
export PATH="$HOME/.local/opt/node24/bin:$PATH"
node --version
npm --version
```

新規の空ディレクトリに展開します。公式の署名付きチェックサムを検証する方法は Node.js のダウンロードページを参照してください。PATH の設定は使用中のシェルの初期化ファイルにも追加できます。更新時は別のディレクトリへ展開し、動作確認後に PATH とサービス定義を変更します。

## 3. PT-Done の配置と依存ライブラリ

公開リポジトリまたはリリースアーカイブからソース一式を取得してください。以下では一般ユーザーが取得済みの Git チェックアウトを `~/PT-Done` に置いているものとします（実際のパスに変更）。リリースアーカイブを使う場合は同じ配備先へ展開し、`git archive` の操作を省略します。新規の空ディレクトリを使用してください。

### 3.1 root 権限で配備先を用意する場合

root シェルで実行します。`deployuser` はソースを取得する実在の一般ユーザー名に置き換えてください。

```sh
DEPLOY_USER=deployuser
install -d -o "$DEPLOY_USER" -g "$(id -gn "$DEPLOY_USER")" -m 755 /opt/pt-done
```

一般ユーザーに戻り、以下を実行します（`git archive` はコミット済みソースのみを取り出します）。

```sh
umask 022
git -C "$HOME/PT-Done" archive HEAD | tar -x -C /opt/pt-done
cd /opt/pt-done
npm ci --omit=dev --engine-strict
```

### 3.2 sudo 権限で配備先を用意する場合

一般ユーザーのシェルで実行します。

```sh
sudo install -d -o "$(id -un)" -g "$(id -gn)" -m 755 /opt/pt-done
umask 022
git -C "$HOME/PT-Done" archive HEAD | tar -x -C /opt/pt-done
cd /opt/pt-done
npm ci --omit=dev --engine-strict
```

### 3.3 一般ユーザーのみで配備する場合

```sh
umask 077
mkdir -p "$HOME/apps/pt-done"
git -C "$HOME/PT-Done" archive HEAD | tar -x -C "$HOME/apps/pt-done"
cd "$HOME/apps/pt-done"
npm ci --omit=dev --engine-strict
mkdir -p data tmp
chmod 700 data tmp
```

### 3.4 共通事項

`npm ci` はロックファイルに基づいて依存関係を導入します。`--engine-strict` で宣言済みの Node.js バージョン要件との不整合を検出しますが、すべての実行時互換性を保証するものではありません。エラーの場合は Node.js の版やロックファイルを確認し、強制オプションで回避しないでください。実装で使用する主なライブラリは express、dotenv、multer、exifr、file-type です。グローバル npm インストールは不要です。

## 4. 起動設定と初期確認

配備先で `.env` を必要に応じて作成します（省略時も以下の待受設定が既定）。同じサーバーに複数配置する場合は、異なる配備ディレクトリ（特に tmp/）とポートを使用してください。

```dotenv
HOST=127.0.0.1
PORT=14780
# ALLOWED_HOSTS=photos.example.net
# REDMINE_ALLOWED_URLS=https://redmine.example.net/redmine
# WORDPRESS_ALLOWED_URLS=https://example.net/blog
```

許可 Host の既定値はループバックアドレスとポートの組み合わせです。プロキシが公開 Host を転送する場合は `ALLOWED_HOSTS` に実際に届く Host（必要ならポートを含む）を追加します。接続先を固定する場合は `REDMINE_ALLOWED_URLS` または `WORDPRESS_ALLOWED_URLS` に対応するベースURLを指定します。詳細は [SECURITY.ja.md](SECURITY.ja.md) を参照してください。

認証情報は `.env` ではなくブラウザの設定画面から登録し、`data/data.json` に保存されます。既存の設定を移行する場合は `data.json` を安全にコピーして所有者・モードを設定します。`data/`、`tmp/`、`.env`、`node_modules/` は公開・Git 登録しないでください。

起動ユーザーに `data/` と `tmp/` の書き込み権限が必要です。一般ユーザー方式ではそのユーザーのまま、システム方式では 5.1 の権限設定後にサービスを起動します。一般ユーザー方式の試験起動：

```sh
node app.js
```

別のシェルから確認：

```sh
curl -fsS http://127.0.0.1:14780/api/health
curl -fsS http://127.0.0.1:14780/api/locales
```

ヘルスチェックの期待値：`{"application":"PT-Done","status":"ok"}`。これは起動確認であり、投稿先への接続成功を保証しません。試験起動は Ctrl+C で終了してから常駐化してください。

## 5. 常駐化

### 5.1 システムサービス（root / sudo）

以下は `/opt/pt-done`、システム導入済みの `/usr/bin/node`、専用ユーザー `ptdone` を使う例です。既存の `apache` 等の非 root アカウントを使う場合は新規作成不要で、所有者およびユニットの User/Group を一致させてください。アカウントの共有には権限分離上の違いがあります。

root シェルの場合：

```sh
# ptdone が未作成の場合のみ
useradd --system --user-group --no-create-home --shell /sbin/nologin ptdone
chown -R root:root /opt/pt-done
install -d -o ptdone -g ptdone -m 700 /opt/pt-done/data /opt/pt-done/tmp
# 既存 data.json を移行した場合のみ
# chown ptdone:ptdone /opt/pt-done/data/data.json
# chmod 600 /opt/pt-done/data/data.json
```

sudo ユーザーの場合：

```sh
# ptdone が未作成の場合のみ
sudo useradd --system --user-group --no-create-home --shell /sbin/nologin ptdone
sudo chown -R root:root /opt/pt-done
sudo install -d -o ptdone -g ptdone -m 700 /opt/pt-done/data /opt/pt-done/tmp
# 移行済み data.json がある場合は上記と同じ chown/chmod を sudo で実行
```

ディストリビューションによって nologin のパス・ユーザー作成コマンドが異なる場合があります。配備先の親ディレクトリを実行ユーザーが通過でき、ソースと Node.js を読み取り・実行できることも確認してください。`.env` を使用する場合は実行ユーザーから読み取り可能にします。

`/etc/systemd/system/pt-done.service` の内容：

```ini
[Unit]
Description=PT-Done Photo Submission Service
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=ptdone
Group=ptdone
WorkingDirectory=/opt/pt-done
Environment=NODE_ENV=production
ExecStart=/usr/bin/node /opt/pt-done/app.js
Restart=on-failure
RestartSec=5
UMask=0077
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

root は上記ファイルを直接作成し、sudo ユーザーは `sudoedit /etc/systemd/system/pt-done.service` 等で作成します。Node.js の絶対パスは実環境に合わせます。必要なら `Environment=TZ=Asia/Tokyo` 等を追加します。環境変数をユニットに指定すると `.env` より優先されます。

```sh
# root
systemctl daemon-reload
systemctl enable --now pt-done
systemctl status pt-done
journalctl -u pt-done -n 50 --no-pager
```

```sh
# sudo ユーザー
sudo systemctl daemon-reload
sudo systemctl enable --now pt-done
sudo systemctl status pt-done
sudo journalctl -u pt-done -n 50 --no-pager
```

### 5.2 ユーザーサービス（管理権限なし）

systemd のユーザーマネージャーが利用可能な場合に選択します。一般ユーザーで Node.js を選択した状態からユニットを作成します。`NODE_BIN` は `command -v node` が示す絶対パスです。以下の heredoc はシェルで変数を展開してファイルを作成します。

```sh
NODE_BIN="$(command -v node)"
mkdir -p "$HOME/.config/systemd/user"
cat > "$HOME/.config/systemd/user/pt-done.service" <<UNIT
[Unit]
Description=PT-Done Photo Submission Service

[Service]
Type=simple
WorkingDirectory=%h/apps/pt-done
Environment=NODE_ENV=production
ExecStart="$NODE_BIN" %h/apps/pt-done/app.js
Restart=on-failure
RestartSec=5
UMask=0077
NoNewPrivileges=true

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now pt-done
systemctl --user status pt-done
journalctl --user -u pt-done -n 50 --no-pager
```

`User=` / `Group=` は指定しません。自分のユーザーで稼働します。nvm で Node.js の版を変更した場合は ExecStart の絶対パスも見直します。ホームや実行パスに空白等の特殊文字を含む環境では適切に引用・エスケープしてください。

ログアウト後や OS 起動時にも動作させるには、一般に lingering の有効化が必要です。

```sh
loginctl show-user "$(id -un)" -p Linger
loginctl enable-linger "$(id -un)"
```

後者が権限不足で拒否された場合は管理者に依頼します。ユーザーサービスの `enable` だけでは OS 起動時の自動起動を保証しません。ホスティング側でユーザーマネージャーや常駐プロセスが禁止されている場合は、提供元の Node.js アプリ実行機構を利用してください。`nohup node app.js` は再起動・自動復旧・ログアウト後の継続が保証されない簡易試験向けの手段です。

## 6. Web サーバーとの連携（任意・管理者向け）

設定画面と設定変更・接続確認 API の利用者は信頼できる管理者に限定してください。IP 制限だけでは同じ LAN/VPN 内の利用者を区別できないため、HTTPS 上の認証を推奨します。

Node.js の待受を localhost に維持し、ブラウザからのアクセスを HTTPS リバースプロキシで受けます。PT-Done 独自のログイン認証はありません。投稿画面・設定画面・全 API を同じアクセス制御で保護してください。一般ユーザーは管理者に以下の設定を依頼するか、提供元の既存 HTTPS 公開機構を利用します。

### Apache 2.4

既存 HTTPS VirtualHost 内の例。`mod_proxy` と `mod_proxy_http` が必要です。Basic 認証ファイルは管理者が `htpasswd` 等で別途準備します。既存の VPN / LAN ACL を使用する場合は環境に合った認証・許可設定へ置き換えます。

```apache
RedirectMatch 302 ^/post$ /post/
ProxyPass /post/ http://127.0.0.1:14780/ connectiontimeout=5 timeout=180
ProxyPassReverse /post/ http://127.0.0.1:14780/
<Location "/post/">
    ProxyPreserveHost Off
    AuthType Basic
    AuthName "PT-Done"
    AuthUserFile /etc/httpd/pt-done.htpasswd
    Require valid-user
    LimitRequestBody 62914560
</Location>
```

例は 50 MiB の写真に対して multipart の余裕を含む 60 MiB のリクエスト上限。実際の設定値に合わせます。Apache の既存設定と競合しないことを確認します。AlmaLinux の root は `httpd -t && systemctl reload httpd`、sudo ユーザーは `sudo httpd -t && sudo systemctl reload httpd` を使用します。Debian 系ではサービス名等が異なります。SELinux 拒否があればログを確認し、管理者が必要なポリシーを設定します。SELinux を無効にする必要はありません。

### Nginx（参考例・実環境未検証）

既存 HTTPS server ブロック内の例。認証ファイルは事前に作成します。

```nginx
location = /post { return 302 /post/; }
location /post/ {
    auth_basic "PT-Done";
    auth_basic_user_file /etc/nginx/pt-done.htpasswd;
    client_max_body_size 60m;
    proxy_pass http://127.0.0.1:14780/;
    proxy_set_header Host $proxy_host;
    proxy_http_version 1.1;
    proxy_read_timeout 180s;
    proxy_send_timeout 180s;
}
```

`nginx -t` が成功したら管理権限で `systemctl reload nginx`。両例とも `/post/` の末尾のスラッシュを維持します。アプリの相対 URL と整合するよう、バックエンドへは `/post/` を除いたパスを渡します。

## 7. 投稿先の設定と動作確認

ローカル試験は `http://127.0.0.1:14780/`、HTTPS 配備時は `https://<your-host>/post/` を開きます。別端末から localhost に直接アクセスはできません。SSH ログインが許可された環境では試験用に `ssh -L 14780:127.0.0.1:14780 user@server` で手元の端末に転送する方法もあります。

### 7.1 Redmine

1. 設定画面でRedmineを選択し、接続設定を開き、Redmine 本体 URL（例 `https://example.org/redmine`）と API キーを入力。
2. 接続確認・一覧取得を実行し、プロジェクト、トラッカー、任意のプレフィックスを選択。最大添付容量は Redmine とプロキシの制限に合わせて保存。
3. 投稿画面でカテゴリ（存在する場合）を選び、写真を撮影または選択。Exif を確認して投稿。
4. 作成されたチケット、説明欄、カテゴリ、添付を確認。再起動後も設定が維持されることを確認。

プレフィックスは UTF-16 コード単位で最大239、制御文字・書式制御文字は禁止。添付容量の設定上限は1024 MiBで、旧設定が範囲外の場合は設定画面から変更します。

PT-Done の容量設定は MB 表記ですが実装上は 1 MB = 1,048,576 バイトです。プロキシはファイル以外の multipart データも受信するため余裕を設けます。Redmine 側の添付制限も別途満たす必要があります。

### 7.2 WordPress

1. WordPressのユーザープロフィールでApplication Passwordを発行します。通常のログインパスワードとは別です。
2. 設定画面でWordPressを選択し、HTTPSのサイトURL（`/wp-json/` の手前まで）、ユーザー名、Application Passwordを入力して接続確認・一覧取得を行います。
3. 必要に応じて既存タグを選び、記事状態（既定は下書き）を指定して保存します。
4. 投稿画面のブログ名を確認し、カテゴリを任意選択して写真を投稿します。管理画面で記事・メディアを確認します。

下書き記事でもメディアが直接URLで閲覧できる場合があります。詳細は[WordPress アダプター説明](../adapters/wordpress/README.ja.md)を参照してください。

### 7.3 切り替え

設定画面でアダプターを選択し、保存が成功すると投稿先が切り替わります。各アダプター固有の保存設定は維持されます。プレフィックスと最大添付容量は共通です。別端末・別タブの投稿画面は再読み込みしてください。容量上限は切り替え先の制限にも合わせてください。

## 8. 更新・トラブルシューティング

更新時はサービスを停止し、`data/data.json` と `.env`（存在する場合）をアクセス制限された場所にバックアップします。新しいソースを別の空ディレクトリに展開し、一般ユーザーで `npm ci --omit=dev --engine-strict` を実行して確認します。旧版のコード・設定を保全した上で配備先を切り替え、システム方式では 5.1 の所有者・権限を再設定し、設定を復元します。`tmp/` と `node_modules/` は旧版から引き継ぐ必要はありません。新旧の設定互換性をリリース情報で確認してください。

| 症状 | 確認点 |
|---|---|
| `EBADENGINE` | Node.js の版、依存関係の engines 要件 |
| `EACCES` | 配備先の所有者、data/tmp の書き込み権限 |
| `EADDRINUSE` | 14780 番ポートの競合、二重起動 |
| systemd `203/EXEC` | Node.js の絶対パスと実行権限 |
| `Failed to connect to bus` | ユーザー systemd セッションの有無 |
| 403 | プロキシの認証・IP 制限、`X-PT-Done` ヘッダー、Fetch Metadata、投稿先の権限 |
| 421 | 転送された Host と `ALLOWED_HOSTS` の不一致 |
| 413 | PT-Done、プロキシ、投稿先の容量上限 |
| 502 / 503 | サービス稼働、プロキシ接続、投稿先URL・認証情報・権限、ログ |
| 再起動後に設定が消える | data.json の保存先・所有者、更新時の上書き |

再起動・停止には方式に応じて `systemctl restart pt-done` / `systemctl stop pt-done`（root）、各コマンドに `sudo` を付ける方法（sudo）、`systemctl --user restart pt-done` / `systemctl --user stop pt-done`（一般ユーザー）を使用します。

## 9. 参考資料と検証範囲

- [Node.js 公式ダウンロード](https://nodejs.org/en/download)
- [nvm](https://github.com/nvm-sh/nvm)
- [npm ci](https://docs.npmjs.com/cli/commands/npm-ci/)
- [RHEL 9 DNF モジュール管理](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/9/html/managing_software_with_the_dnf_tool/)
- [systemd loginctl](https://www.freedesktop.org/software/systemd/man/latest/loginctl.html)
- [Apache reverse proxy](https://httpd.apache.org/docs/current/en/howto/reverse_proxy.html) / [LimitRequestBody](https://httpd.apache.org/docs/current/mod/core.html#limitrequestbody)
- [Nginx proxy module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) / [client_max_body_size](https://nginx.org/en/docs/http/ngx_http_core_module.html#client_max_body_size)

実環境では AlmaLinux 9、root（sudo 不使用）、既存 apache ユーザー、`/app/pt-done`、systemd、Apache HTTPS プロキシによる配備とスマートフォン投稿を確認済みです。本書の `/opt/pt-done`、専用アカウント、sudo、nvm、公式バイナリ、ユーザー systemd、Nginx は一般化した手順例で、すべての組み合わせを実機検証したものではありません。最新の package-lock.json に基づく最低対応 Node.js バージョンは公開前に確定する必要があります。
