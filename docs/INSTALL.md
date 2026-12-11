# PT-Done Installation Guide

[日本語](INSTALL.ja.md) | [Adapter development specification](ADAPTER.md)

PT-Done (Photo, Tap, Done) is a Node.js application for submitting photos. This guide describes a fresh installation on a Linux server. Redmine and WordPress are included destination adapters. Apache and Tailscale are optional deployment components, not runtime dependencies of PT-Done itself.

## 1. Requirements and privilege levels

- Node.js 24 LTS is recommended. The existing deployment was verified with Node.js 24.22.1 and npm 11.19.1. The minimum supported Node.js version has not yet been established.
- npm, a complete source tree including `package.json` and `package-lock.json`, and writable data and temporary directories are required. Git is necessary only when obtaining the source through Git.
- For Redmine, enable the REST API and obtain an authorized API key. For WordPress, prepare an HTTPS site and authorized Application Password. Both destinations are not required.
- The default listening address is `127.0.0.1:14780`. For remote access, use an authenticated or access-controlled HTTPS reverse proxy or an equivalent mechanism.

| Task | Root (direct login or su) | User with sudo | Unprivileged user |
|---|---|---|---|
| Node.js runtime | OS package manager, etc. | OS package manager via sudo | Existing Node.js, nvm, or official binary |
| Example application directory | `/opt/pt-done` | `/opt/pt-done` | `~/apps/pt-done` |
| npm dependencies | Local installation as a non-root user | Local installation without sudo | Local installation in own directory |
| Runtime account | Non-root service account | Same | Current user |
| Persistent process | systemd system service | Same | systemd user service or equivalent |
| HTTPS configuration | Administrator | Authorized sudo operations | Existing hosting facility or administrator assistance |

The permissions granted through sudo vary by host. If package or service management is not permitted, follow the unprivileged installation route. The routes below are alternatives, not sequential requirements.

## 2. Installing Node.js and npm

Check the existing environment first:

```sh
node --version
npm --version
command -v node
```

Skip runtime installation if a compatible version is already available. Do not replace a runtime used by other applications without checking their requirements. PT-Done's npm dependencies are installed in its own `node_modules/`, not into the system-wide Node.js installation.

### 2.1 Root access (without sudo)

If logged in as a regular user, switch to root with `su -` for administrative tasks. Skip this step if already logged in as root.

Example for AlmaLinux / RHEL 9 (check available streams first):

```sh
dnf module list nodejs
# Only if nodejs:24 is available and compatible with existing module configuration:
# dnf module install nodejs:24
```

Example for Debian / Ubuntu:

```sh
apt update
apt-cache policy nodejs npm
# Only if the repository versions meet the requirements:
# apt install nodejs npm
```

Run the commented installation commands only after checking the conditions. If the OS repositories do not provide a suitable version, consult the official instructions for that OS or use a user-local installation as described in 2.3 / 2.4. Return to your regular account after administrative tasks (`exit` if you entered a root shell with `su -`).

### 2.2 Sudo access

Run administrative commands with sudo from your regular user's shell:

```sh
# AlmaLinux / RHEL 9
sudo dnf module list nodejs
# If suitable: sudo dnf module install nodejs:24

# Debian / Ubuntu (an alternative OS)
sudo apt update
apt-cache policy nodejs npm
# If suitable: sudo apt install nodejs npm
```

Do not use `sudo npm ci` or `sudo node app.js`.

### 2.3 Unprivileged installation: nvm (recommended)

Follow the [official nvm installation instructions](https://github.com/nvm-sh/nvm#installing-and-updating) to install nvm in your home directory. A POSIX-compatible shell is assumed. Review the installer and its source before running it. Once installed:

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

If your shell startup file does not load nvm, follow the official setup instructions for your shell. nvm is per-user and per-shell. A systemd service should use the actual absolute Node.js executable path rather than invoking nvm directly (section 5.2).

### 2.4 Unprivileged installation: official Node.js binary (without nvm)

Download the Linux binary archive (`.tar.xz`) appropriate for your OS and CPU, and `SHASUMS256.txt` from the same release, using the [official Node.js download page](https://nodejs.org/en/download). Check the CPU with `uname -m` and verify the binary's OS and libc requirements. The example assumes both files have been downloaded to the same directory. Replace `NODE_ARCHIVE` with the actual filename.

```sh
cd "$HOME/Downloads"
NODE_ARCHIVE=node-v24.X.Y-linux-x64.tar.xz
# Verify the matching checksum; proceed only if verification succeeds.
grep -F "  $NODE_ARCHIVE" SHASUMS256.txt | sha256sum --check
mkdir -p "$HOME/.local/opt/node24"
tar -xJf "$NODE_ARCHIVE" -C "$HOME/.local/opt/node24" --strip-components=1
export PATH="$HOME/.local/opt/node24/bin:$PATH"
node --version
npm --version
```

Extract into a new empty directory. Refer to the Node.js download page for instructions on verifying the official signed checksums. You can also add the PATH setting to your shell startup file. For upgrades, extract into a separate directory, verify operation, and then update PATH and your service definition.

## 3. Deploying PT-Done and installing dependencies

Obtain the complete source from the published repository or release archive. The examples assume an existing Git checkout owned by your regular user at `~/PT-Done` (adjust the path as needed). If using a release archive instead, extract it into the same destination and skip the `git archive` command. Use a fresh, empty destination directory.

### 3.1 Root: prepare the application directory

Run in a root shell. Replace `deployuser` with the actual non-root user who obtained the source.

```sh
DEPLOY_USER=deployuser
install -d -o "$DEPLOY_USER" -g "$(id -gn "$DEPLOY_USER")" -m 755 /opt/pt-done
```

Return to that regular user and run the following (`git archive` exports committed source only):

```sh
umask 022
git -C "$HOME/PT-Done" archive HEAD | tar -x -C /opt/pt-done
cd /opt/pt-done
npm ci --omit=dev --engine-strict
```

### 3.2 Sudo: prepare the application directory

Run from your regular user's shell:

```sh
sudo install -d -o "$(id -un)" -g "$(id -gn)" -m 755 /opt/pt-done
umask 022
git -C "$HOME/PT-Done" archive HEAD | tar -x -C /opt/pt-done
cd /opt/pt-done
npm ci --omit=dev --engine-strict
```

### 3.3 Unprivileged deployment

```sh
umask 077
mkdir -p "$HOME/apps/pt-done"
git -C "$HOME/PT-Done" archive HEAD | tar -x -C "$HOME/apps/pt-done"
cd "$HOME/apps/pt-done"
npm ci --omit=dev --engine-strict
mkdir -p data tmp
chmod 700 data tmp
```

### 3.4 Common notes

`npm ci` installs dependencies according to the lockfile. `--engine-strict` detects incompatibilities with declared Node.js engine requirements, but does not guarantee all runtime compatibility. If installation fails, check the Node.js version and lockfile rather than forcing installation. The primary dependencies used by PT-Done are express, dotenv, multer, exifr, and file-type. No global npm package installation is needed.

## 4. Startup configuration and initial checks

Create `.env` in the application directory if necessary (the following listening settings are also the defaults when omitted). Use separate installation directories (including tmp/) and ports for multiple instances on the same server.

```dotenv
HOST=127.0.0.1
PORT=14780
# ALLOWED_HOSTS=photos.example.net
# REDMINE_ALLOWED_URLS=https://redmine.example.net/redmine
# WORDPRESS_ALLOWED_URLS=https://example.net/blog
```

Allowed Host values default to the loopback addresses and the listening port. If your proxy preserves the public Host, add the exact forwarded Host (including the port when present) to `ALLOWED_HOSTS`. To pin the destination, set `REDMINE_ALLOWED_URLS` or `WORDPRESS_ALLOWED_URLS` to the corresponding base URL. See [SECURITY.md](SECURITY.md).

Register destination credentials through the browser settings page, not in `.env`. They are stored in `data/data.json`. When migrating existing settings, copy `data.json` securely and set the correct ownership and permissions. Do not publish or commit `data/`, `tmp/`, `.env`, or `node_modules/`.

The runtime account must be able to write to `data/` and `tmp/`. For an unprivileged deployment, use your own account. For a system-wide deployment, configure permissions in section 5.1 before starting the service. To test an unprivileged deployment in the foreground:

```sh
node app.js
```

In another shell:

```sh
curl -fsS http://127.0.0.1:14780/api/health
curl -fsS http://127.0.0.1:14780/api/locales
```

The expected health response is `{"application":"PT-Done","status":"ok"}`. This confirms application startup, not destination connectivity. Stop the foreground process with Ctrl+C before starting a persistent service.

## 5. Running as a service

### 5.1 System service (root or sudo)

The following example uses `/opt/pt-done`, the system-installed `/usr/bin/node`, and a dedicated non-root account `ptdone`. To reuse an existing non-root account such as `apache`, skip account creation and adjust ownership and the unit's User/Group consistently. Sharing accounts changes the degree of privilege isolation.

For a root shell:

```sh
# Only if ptdone does not already exist
useradd --system --user-group --no-create-home --shell /sbin/nologin ptdone
chown -R root:root /opt/pt-done
install -d -o ptdone -g ptdone -m 700 /opt/pt-done/data /opt/pt-done/tmp
# Only when migrating an existing data.json:
# chown ptdone:ptdone /opt/pt-done/data/data.json
# chmod 600 /opt/pt-done/data/data.json
```

For a sudo-enabled user:

```sh
# Only if ptdone does not already exist
sudo useradd --system --user-group --no-create-home --shell /sbin/nologin ptdone
sudo chown -R root:root /opt/pt-done
sudo install -d -o ptdone -g ptdone -m 700 /opt/pt-done/data /opt/pt-done/tmp
# If migrating data.json, run the same chown/chmod commands above with sudo.
```

The nologin path and account management commands may differ by distribution. Make sure the service account can traverse the parent directories and read or execute the application and Node.js files. If using `.env`, ensure that the service account can read it.

Contents of `/etc/systemd/system/pt-done.service`:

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

Root can create the file directly. A sudo-enabled user can use `sudoedit /etc/systemd/system/pt-done.service` or an equivalent authorized method. Adjust the absolute Node.js path to your environment. Optionally set a time zone, for example `Environment=TZ=Asia/Tokyo`. Variables defined in the unit take precedence over `.env`.

```sh
# Root
systemctl daemon-reload
systemctl enable --now pt-done
systemctl status pt-done
journalctl -u pt-done -n 50 --no-pager
```

```sh
# Sudo-enabled user
sudo systemctl daemon-reload
sudo systemctl enable --now pt-done
sudo systemctl status pt-done
sudo journalctl -u pt-done -n 50 --no-pager
```

### 5.2 User service (without administrative privileges)

Use this route if a systemd user manager is available. Select the intended Node.js runtime in your regular user's shell first. `NODE_BIN` is the absolute executable path returned by `command -v node`. The following shell heredoc expands the variable when creating the unit file.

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

Do not set `User=` or `Group=`; the service runs under your own account. When changing the Node.js version with nvm, review the absolute ExecStart path. Quote or escape paths appropriately if they contain spaces or other special characters.

Running after logout or automatically at OS startup generally requires lingering to be enabled:

```sh
loginctl show-user "$(id -un)" -p Linger
loginctl enable-linger "$(id -un)"
```

If the latter command is denied, ask the administrator. Enabling a user service alone does not guarantee startup at boot. If your hosting provider prohibits persistent processes or does not provide a user manager, use its supported Node.js application facility. `nohup node app.js` is only a simple testing option and does not guarantee persistence after logout, automatic recovery, or startup after a reboot.

## 6. Web server integration (optional; administrator tasks)

Only trusted administrators should have access to the settings page and configuration/connection APIs. IP restrictions alone cannot distinguish users on the same LAN/VPN; authentication over HTTPS is recommended.

Keep Node.js bound to localhost and accept browser traffic through an HTTPS reverse proxy. PT-Done does not implement its own login authentication. Protect the submission page, settings page, and every API with the same access control. Unprivileged users must request the following configuration from an administrator or use an existing HTTPS application facility supplied by their host.

### Apache 2.4

Example inside an existing HTTPS VirtualHost. Both `mod_proxy` and `mod_proxy_http` are required. The administrator must create the Basic authentication password file beforehand, for example with `htpasswd`. If using an existing VPN or LAN ACL, replace the authentication rules with appropriate access controls.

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

This example allows a 60 MiB request body, leaving space for multipart overhead around a 50 MiB photo. Adjust to actual limits and check for conflicts with existing configuration. On AlmaLinux, root can use `httpd -t && systemctl reload httpd`; a sudo-enabled user can use `sudo httpd -t && sudo systemctl reload httpd`. Debian-based systems may use different service names. If SELinux denies the connection, inspect the logs and have the administrator configure the required policy. Disabling SELinux is unnecessary.

### Nginx (reference example, not verified in the deployment environment)

Example inside an existing HTTPS server block. Create the authentication password file beforehand.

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

After `nginx -t` succeeds, reload using `systemctl reload nginx` with administrative privileges. Preserve the trailing slash in `/post/` in both examples. The proxy strips the `/post/` prefix before forwarding so that the application's relative URLs work correctly.

## 7. Destination configuration and verification

Open `http://127.0.0.1:14780/` for local testing, or `https://<your-host>/post/` for an HTTPS deployment. Localhost on one computer is not directly accessible from another device. If SSH login is permitted, you can also create a local test tunnel with `ssh -L 14780:127.0.0.1:14780 user@server`.

### 7.1 Redmine

1. Select Redmine in Settings, open Connection settings and enter the Redmine base URL (for example `https://example.org/redmine`) and API key.
2. Test the connection and retrieve the project list. Select a project, tracker, and optional title prefix. Set the maximum attachment size to match Redmine and proxy limits, then save.
3. On the submission page, select a category if available, capture or select a photo, review Exif information, and submit.
4. Verify the created issue, description, category, and attachment. Confirm that the settings remain after restarting PT-Done.

The title prefix is limited to 239 UTF-16 code units with no control or format characters. The attachment setting is capped at 1024 MiB; correct any out-of-range legacy values in the settings page.

The application's capacity setting is labeled MB, but the implementation uses 1 MB = 1,048,576 bytes. Leave extra room in proxy request limits for multipart overhead. Redmine's attachment limit must also be satisfied independently.

### 7.2 WordPress

1. Create an Application Password in the WordPress user profile. This is not the regular login password.
2. Select WordPress in Settings, enter the HTTPS site base URL (before `/wp-json/`), username and Application Password; check the connection and load options.
3. Select existing tags if needed, choose the post status (default: draft), and save.
4. Confirm the blog name on the submission page, optionally choose a category and submit a photo. Check the post and media in WordPress administration.

Draft posts do not guarantee private media. See the [WordPress adapter guide](../adapters/wordpress/README.md) for details.

### 7.3 Switching

Select an adapter in Settings and save successfully to activate it. Saved adapter-specific settings are retained. Title prefix and maximum upload size are shared. Reload submission pages in other tabs or devices, and ensure the size limit fits the new destination.

## 8. Updates and troubleshooting

Before updating, stop the service and back up `data/data.json` and `.env` (if present) in an access-controlled location. Extract the new source into a separate empty directory and run `npm ci --omit=dev --engine-strict` as a non-root user. Preserve the previous code and settings, switch the deployment directory, reapply ownership and permissions from section 5.1 for a system-wide deployment, and restore the settings. The old `tmp/` and `node_modules/` directories do not need to be migrated. Check the release information for configuration compatibility.

| Symptom | What to check |
|---|---|
| `EBADENGINE` | Node.js version and dependency engine requirements |
| `EACCES` | Ownership and write permissions for data/tmp |
| `EADDRINUSE` | Port 14780 conflict or duplicate process |
| systemd `203/EXEC` | Absolute Node.js path and executable permissions |
| `Failed to connect to bus` | Availability of a systemd user session |
| 403 | Proxy authentication, IP restrictions, `X-PT-Done` header, Fetch Metadata, destination permissions |
| 421 | Forwarded Host does not match `ALLOWED_HOSTS` |
| 413 | PT-Done, proxy, and destination upload limits |
| 502 / 503 | Service status, proxy connection, destination URL/credentials, permissions, logs |
| Settings lost after restart | data.json location, ownership, accidental overwrite during update |

To restart or stop, use `systemctl restart pt-done` / `systemctl stop pt-done` (root), the same commands prefixed with `sudo` (sudo-enabled user), or `systemctl --user restart pt-done` / `systemctl --user stop pt-done` (unprivileged user).

## 9. References and verification scope

- [Official Node.js downloads](https://nodejs.org/en/download)
- [nvm](https://github.com/nvm-sh/nvm)
- [npm ci](https://docs.npmjs.com/cli/commands/npm-ci/)
- [RHEL 9 DNF module management](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/9/html/managing_software_with_the_dnf_tool/)
- [systemd loginctl](https://www.freedesktop.org/software/systemd/man/latest/loginctl.html)
- [Apache reverse proxy](https://httpd.apache.org/docs/current/en/howto/reverse_proxy.html) / [LimitRequestBody](https://httpd.apache.org/docs/current/mod/core.html#limitrequestbody)
- [Nginx proxy module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) / [client_max_body_size](https://nginx.org/en/docs/http/ngx_http_core_module.html#client_max_body_size)

The existing deployment was verified on AlmaLinux 9, using root without sudo, the existing apache account, `/app/pt-done`, systemd, and an Apache HTTPS reverse proxy, including smartphone submission. The `/opt/pt-done` path, dedicated service account, sudo, nvm, official binary, user systemd service, and Nginx instructions in this guide are generalized examples; not every combination has been tested on a real server. The minimum supported Node.js version must be established from the final package-lock.json before release.
