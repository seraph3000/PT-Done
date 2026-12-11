<p align="center">
  <img src="docs/images/pt-done.svg" alt="PT-Done" width="240">
</p>

# PT-Done

**Photo. Tap. Done.**

English | [日本語](README.ja.md)

[GitHub](https://github.com/seraph3000/PT-Done) | [Issues](https://github.com/seraph3000/PT-Done/issues) | [Releases](https://github.com/seraph3000/PT-Done/releases)

PT-Done is a lightweight, self-hosted web application for submitting photos from a smartphone, tablet, or PC. Select a category, take or choose a photo, and submit it. Create a photo issue in Redmine or a photo post in WordPress without typing a title or description.

Use it for field notes, site inspections, equipment records, travel logs, or photo blog drafts.

PT-Done is a standalone Node.js application, not a destination-specific plugin. Adapters handle destination-specific processing. Redmine and WordPress use the same shared UI and APIs.

## Included adapters

| Destination | Creates | Authentication | Specific settings |
|---|---|---|---|
| Redmine | Issue with attachment | API key | Project, tracker |
| [WordPress](adapters/wordpress/README.md) | Photo post | Application Password | Tags (multiple), draft/publish |

Use either destination independently, or configure both and switch in Settings. Each submission uses one saved active adapter; simultaneous submission is not supported.

## Features

- Take a photo with a mobile device or select an existing image.
- Create one destination record per submission, with one photo.
- Select a destination category if available.
- Generate the title automatically from an optional prefix and the capture date/time (for example, `Photo_20261205_143205`). If the capture date is unavailable, use the server-side temporary file's modification time, labeled as the submission time in the description.
- Extract available Exif data into the description. GPS text is off by default and can be enabled per adapter; when enabled, report the coordinates or that no GPS information is available. No manual metadata entry or browser geolocation is required.
- Preserve the original image without compression, resizing, or format conversion.
- Configure destination credentials and options, the shared title prefix, and maximum file size through Settings.
- Automatically select the interface language from browser preferences. The interface supports English, Japanese, Simplified Chinese, Traditional Chinese, and Korean, with English as the fallback.

Supported upload formats: JPEG (`.jpg`, `.jpeg`), PNG, WebP, HEIC, HEIF, and AVIF. The default size limit is 50 MB per photo (1 MB = 1,048,576 bytes). Adjust it to your server and destination upload limits. Image previews, metadata extraction, and attachment acceptance may vary by format, browser, and destination configuration.

PT-Done is for submission, not photo storage or record management. Edit, organize, or delete submissions at the destination.

## Requirements

- Node.js 24 LTS recommended; npm.
- Your chosen destination: Redmine (enabled REST API and an authorized API key), or WordPress 5.6+ (HTTPS, `/wp-json/`, and an authorized Application Password). Both are not required.
- Writable application `data/` and `tmp/` directories for the runtime account.
- An access-controlled HTTPS endpoint for remote use, such as an Apache or Nginx reverse proxy.

Windows and AlmaLinux 9 were used for automated testing. The minimum supported Node.js version has not been established.

## Quick start

Obtain the source from this repository or a release archive. From the application directory, with Node.js and npm already installed:

```sh
npm ci --engine-strict
node app.js
```

Open the application on the same computer:

- Submission: <http://127.0.0.1:14780/>
- Settings: <http://127.0.0.1:14780/settings.html>

In Settings:

1. Select Redmine or WordPress on the Settings page.
2. Expand **Connection settings**, enter the destination URL and credentials, and test the connection/load options.
3. Select a project and tracker for Redmine, or optional tags and post status for WordPress (default: draft). Use an [Application Password](adapters/wordpress/README.md) generated in the WordPress user profile, not your regular login password.
4. Set the optional title prefix and maximum upload size, save, and return to the submission page.
5. Select a category if applicable, take or choose a photo, and submit.

### Switching destinations

Select another adapter in Settings, check the connection if needed, and save. Selection alone does not change the active destination. A successful save activates it; credentials and destination-specific settings are retained separately per adapter. Title prefix and maximum upload size are shared across adapters; GPS description inclusion is per adapter. A failed save preserves the previous configuration and active destination. Reload submission pages open in other tabs or devices.

The submit button is disabled when no photo is selected or a submission is in progress. A successful submission clears the photo, disabling the button until another photo is selected.

WordPress draft mode prevents unintended post publication, but uploaded media may still be accessible at its direct URL. See the [WordPress adapter guide](adapters/wordpress/README.md) for publication, image limits, GPS, and other details.

The default listener is `127.0.0.1:14780`; an optional `.env` file can override `HOST` and `PORT`. For server deployment, reverse proxy configuration, and persistent operation, see the [installation guide](docs/INSTALL.md).

The `/post/` path used in the reverse proxy examples is a public proxy path, not a native Express route. Use `/` when connecting directly to the Node.js process.

## Deployment and access control

PT-Done has no built-in user authentication. Restrict access to the submission page, settings page, and all API endpoints using your web server or private network. Use HTTPS for remote access, including mobile camera use where required by the browser. Do not expose the Node.js listener directly to the Internet.

API keys and Application Passwords are stored on the server in `data/data.json`; saved secrets are not returned to the browser. Keep `.env`, `data/`, and `tmp/` out of source control and outside the static document root. Exif metadata is included in the submitted description; GPS text follows the adapter setting (off by default, including older saved configurations). The original image is retained, including any embedded GPS data.

Example configuration files are provided in [`conf/`](conf/): Apache, Nginx, systemd system service, and systemd user service. Adapt them to your environment. Installing and managing Node.js, npm, the operating system, web server, and network is the operator's responsibility.

HTTP Host validation, the `X-PT-Done: 1` header requirement for mutating APIs, and security response headers are built in. They do not replace authentication. Anyone who can access the settings interface and settings mutation APIs must be trusted as an administrator. Operators may restrict destinations with `REDMINE_ALLOWED_URLS` or `WORDPRESS_ALLOWED_URLS` in `.env`. See the [security deployment guide](docs/SECURITY.md).

## Documentation

| Document | English | Japanese |
|---|---|---|
| Installation | [INSTALL.md](docs/INSTALL.md) | [INSTALL.ja.md](docs/INSTALL.ja.md) |
| Adapter development | [ADAPTER.md](docs/ADAPTER.md) | [ADAPTER.ja.md](docs/ADAPTER.ja.md) |
| Security deployment | [SECURITY.md](docs/SECURITY.md) | [SECURITY.ja.md](docs/SECURITY.ja.md) |
| WordPress adapter | [Setup and notes](adapters/wordpress/README.md) | [設定・注意事項](adapters/wordpress/README.ja.md) |
| Automated tests | [Test guide](test/README.md) | [テストガイド](test/README.ja.md) |

## Development and testing

```sh
npm ci --engine-strict
npm test
```

Run only one suite if needed:

```sh
npm run test:unit
npm run test:integration
```

The test suite contains 82 cases (78 existing cases and four additional regression cases). It uses Node.js's built-in test runner, synthetic image fixtures, and local mock Redmine and WordPress servers. No real destination, personal photos, credentials, or additional test library is needed. Expected error messages in the failure-path tests are normal.

During v1.0.0 pre-release verification, all 47 tests passed on Windows (including a clean checkout) and AlmaLinux 9. Live JPEG submissions from both a PC and a smartphone were also verified against Redmine 7.0. Mock tests cover the other supported upload formats, but do not establish compatibility with every browser or Redmine installation.

Immediately after adding WordPress in Edition 2 revision 3, all 78 tests passed on AlmaLinux 9. After fixes for failed remote option retrieval, retries, prerequisite changes, and Redmine pagination, the 25 relevant unit tests (including four new cases) passed on Node.js 22.16.0. A full rerun of all 82 cases remains unverified. Live photo submissions to Redmine and WordPress, WordPress draft creation, and adapter switching, saving and category retrieval on the deployed instance were verified. Live publication mode and every WordPress environment or image format have not been verified.

## Contributing

Bug reports, translation improvements, and pull requests are welcome. Keep the submission workflow simple and run the automated tests before submitting changes.

- **Translations:** use `public/locales/en.json` as the reference. Preserve keys and placeholders when adding or updating translation files.
- **Adapters:** Redmine and WordPress are included. Adding WordPress required only its adapter implementation and registration in `adapters/index.js`, with no changes to the shared UI, API, settings persistence, shared locales, or Redmine adapter (tests and documentation added separately). See the [adapter development specification](docs/ADAPTER.md) to add another destination.

Additional features, including multiple photos per submission, will be considered based on actual use and feedback.

## License

Copyright © seraph3000

[MIT License](LICENSE)
