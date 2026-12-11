# Security deployment guide

[日本語](SECURITY.ja.md)

PT-Done is a single-trust-domain, self-hosted submission tool. It does not implement its own accounts, sessions, or roles. Restrict every page and API behind an authenticated HTTPS reverse proxy or equivalent trusted access control. In particular, access to the settings page and the settings connection/mutation APIs grants administrative capabilities. Do not expose the Node.js listener to the public Internet. IP-based access alone does not distinguish trusted operators from other clients on the same network.

## HTTP controls

- The raw `Host` header is compared against the loopback names with the configured port and optional comma-separated `ALLOWED_HOSTS` values. Unknown Hosts receive HTTP 421. Forwarded Host headers do not grant access. Use exact values, not wildcards. The proxy examples pass the backend Host rather than the public hostname.
- Mutating `/api` requests must include `X-PT-Done: 1`. If `Sec-Fetch-Site` is present, it must be `same-origin`. Non-browser clients must also send the custom header; it is not a secret or an authentication credential. Do not enable cross-origin CORS permissions or inject this header at the proxy.
- Response headers disable Express identification, framing, MIME sniffing and referrer disclosure; CSP restricts scripts, styles, images and connections. HTTPS/HSTS policy belongs to the deployment proxy. Check actual browser preview and Exif parsing after updating.

## Restricting Redmine destinations

The Redmine connection must support local/private-network installations, so the application does not prohibit private IP addresses. Set an optional server-side allowlist in `.env` to restrict connection checks, settings changes and submissions to exact normalized Redmine base URLs:

```dotenv
# Example only; replace with your actual authorized destination.
REDMINE_ALLOWED_URLS=https://redmine.example.net/redmine
```

Separate multiple URLs with commas. If unset, destinations remain operator-configurable as before. An explicitly empty list denies all destinations. Use trusted DNS and egress firewall rules where stronger SSRF protection is required; URL comparison does not pin DNS resolutions or restrict all outbound network traffic. Existing credential re-entry on a URL change and refusal of redirects are retained. The allowlist does not prevent a trusted settings administrator from changing the key, project, tracker, or other settings at an allowed destination.

## WordPress destination policy and visibility

`WORDPRESS_ALLOWED_URLS` pins WordPress destinations (normalized exact URL matches, comma-separated, explicitly empty denies all). HTTPS is required except literal loopback HTTP for testing. Redirects are rejected. Changing URL or username requires re-entering the Application Password.

```dotenv
WORDPRESS_ALLOWED_URLS=https://example.net/blog
```

Draft status prevents article publication, but media may still be accessible at a direct URL. Disabling GPS in the description does not remove embedded metadata. Media may remain if post creation fails after upload. Automatic deletion and retries are not performed. See the [WordPress adapter guide](../adapters/wordpress/README.md).

## Input and storage controls

- Title prefix: at most 239 UTF-16 code units; no control or format characters. Attachment configuration: positive byte limit, at most 1024 MiB, default unchanged (50 MiB). Proxy and destination limits may be lower. Correct invalid legacy settings instead of silently truncating them.
- Multipart: one photo, only `category_id`, `locale` and `adapter` text fields, no nested/indexed fields or repeated text fields. Signature checking remains format recognition, not a malware scan.
- Camera make/model: at most 256 UTF-16 code units each, retaining letters, marks, numbers, spaces and hyphens; other characters become spaces. Numeric metadata must have valid types and ranges (GPS latitude/longitude in range). GPS text is disabled by default, including for older settings. Enabling it reports valid coordinates or the absence of GPS data; it never changes embedded metadata. Only generated descriptions are normalized; original attachments remain unchanged. Actual Redmine formatting behavior must be checked for the installed version and formatting mode.
- Project pagination: a maximum of 100 pages, 100 projects per page, and a total timeout of 60 seconds. Invalid or repeated project data, changes to the total count between pages, results exceeding the total count, and empty pages before reaching the total count are rejected rather than looping or returning an incomplete list. A valid empty collection with a total count of zero is accepted.
- New data and upload directories use mode 0700 on POSIX systems; the existing atomic settings file mode 0600 is retained. Existing permissions are not silently changed. On Windows, configure filesystem ACLs.
- At startup, only directories matching the application's `upload-` temporary naming convention in its dedicated `tmp/` directory are removed. Symbolic links and unrelated entries are not selected. Use a separate installation and `tmp/` for each instance; do not store other data there. Normal completion still removes temporary uploads. This is not secure erasure of disk blocks or backups.

WordPress taxonomy retrieval is bounded per collection at 100 pages, 100 records per page and 60 seconds total.

## Upgrade verification

Run `npm test` and verify local and proxy access, settings load/save, mobile camera/preview, actual destination submissions and description rendering (Redmine Textile/CommonMark and WordPress post rendering), and temporary directory cleanup. Do not disable CSP or Host validation simply to make a misconfigured proxy work. Review dependency advisories regularly, in particular for untrusted image parsing. The controls reduce risk but do not guarantee complete protection against denial of service or future parser vulnerabilities.
