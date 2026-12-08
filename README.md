<p align="center">
  <img src="docs/images/pt-done.svg" alt="PT-Done" width="240">
</p>

# PT-Done

**Photo. Tap. Done.**

English | [日本語](README.ja.md)

[GitHub](https://github.com/seraph3000/PT-Done) | [Issues](https://github.com/seraph3000/PT-Done/issues) | [Releases](https://github.com/seraph3000/PT-Done/releases)

PT-Done is a lightweight, self-hosted web application for submitting photos to Redmine from a smartphone, tablet, or PC. Select a category, take or choose a photo, and submit it. PT-Done creates a Redmine issue with the original photo attached, without requiring you to open the standard issue creation form or type a subject and description.

Use it for field notes, site inspections, equipment records, travel logs, or anything you want to organize as photo-based issues.

PT-Done is a standalone Node.js application, not a Redmine plugin. It communicates with Redmine through its REST API.

## Features

- Take a photo with a mobile device or select an existing image.
- Create one issue per submission, with one photo attached.
- Select a category from the configured Redmine project, if categories are available.
- Generate the issue subject automatically from an optional prefix and the capture date/time (for example, `Photo_20261205_143205`). If the capture date is unavailable, use the server-side temporary file's modification time, labeled as the submission time in the description.
- Extract available Exif data into the description. GPS text is off by default and can be enabled per adapter; when enabled, report the coordinates or that no GPS information is available. No manual metadata entry or browser geolocation is required.
- Preserve the original image without compression, resizing, or format conversion.
- Configure the Redmine URL, API key, project, tracker, optional subject prefix, and maximum file size through the settings page.
- Automatically select the interface language from browser preferences. The initial resources cover English, Japanese, Simplified Chinese, Traditional Chinese, and Korean, with English as the fallback.

Supported upload formats: JPEG (`.jpg`, `.jpeg`), PNG, WebP, HEIC, HEIF, and AVIF. The default size limit is 50 MB per photo (1 MB = 1,048,576 bytes). Adjust it to your server and Redmine attachment limits. Image previews, metadata extraction, and attachment acceptance may vary by format, browser, and destination configuration.

PT-Done is for submission, not photo storage or issue management. Edit, organize, or delete submitted issues and attachments in Redmine.

## Requirements

- Node.js 24 LTS recommended; npm.
- A Redmine instance with the REST API enabled, an accessible project, and an API key authorized to create issues and upload attachments. Redmine 7.0 was used for the initial live deployment tests.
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

1. Expand **Connection settings** and enter the Redmine base URL and API key.
2. Test the connection and load projects.
3. Select the project and tracker. Set the optional subject prefix and attachment size limit.
4. Save and return to the submission page.
5. Select a category if available, take or choose a photo, and submit.

The default listener is `127.0.0.1:14780`; an optional `.env` file can override `HOST` and `PORT`. For server deployment, reverse proxy configuration, and persistent operation, see the [installation guide](docs/INSTALL.md).

The `/post/` path used in the reverse proxy examples is a public proxy path, not a native Express route. Use `/` when connecting directly to the Node.js process.

## Deployment and access control

PT-Done has no built-in user authentication. Restrict access to the submission page, settings page, and all API endpoints using your web server or private network. Use HTTPS for remote access, including mobile camera use where required by the browser. Do not expose the Node.js listener directly to the Internet.

The API key is stored on the server in `data/data.json`; saved keys are not returned to the browser. Keep `.env`, `data/`, and `tmp/` out of source control and outside the static document root. Exif metadata is included in the submitted description; GPS text follows the adapter setting (off by default, including older saved configurations). The original image is retained, including any embedded GPS data.

Example configuration files are provided in [`conf/`](conf/): Apache, Nginx, systemd system service, and systemd user service. Adapt them to your environment. Installing and managing Node.js, npm, the operating system, web server, and network is the operator's responsibility.

HTTP Host validation, the `X-PT-Done: 1` header requirement for mutating APIs, and security response headers are built in. They do not replace authentication. Anyone who can access the settings interface and settings mutation APIs must be trusted as an administrator. Operators may restrict destinations with `REDMINE_ALLOWED_URLS` in `.env`. See the [security deployment guide](docs/SECURITY.md).

## Documentation

| Document | English | Japanese |
|---|---|---|
| Installation | [INSTALL.md](docs/INSTALL.md) | [INSTALL.ja.md](docs/INSTALL.ja.md) |
| Adapter development | [ADAPTER.md](docs/ADAPTER.md) | [ADAPTER.ja.md](docs/ADAPTER.ja.md) |
| Security deployment | [SECURITY.md](docs/SECURITY.md) | [SECURITY.ja.md](docs/SECURITY.ja.md) |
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

The test suite contains 69 cases (32 unit and 37 integration). It uses Node.js's built-in test runner, synthetic image fixtures, and a local mock Redmine server. No real Redmine instance, personal photos, API key, or additional test library is needed. Expected error messages in the failure-path tests are normal.

During v1.0.0 pre-release verification, all 47 tests passed on Windows (including a clean checkout) and AlmaLinux 9. Live JPEG submissions from both a PC and a smartphone were also verified against Redmine 7.0. Mock tests cover the other supported upload formats, but do not establish compatibility with every browser or Redmine installation.

## Contributing

Bug reports, translation improvements, and pull requests are welcome. Keep the submission workflow simple and run the automated tests before submitting changes.

- **Translations:** use `public/locales/en.json` as the reference. Preserve keys and placeholders when adding or updating translation files.
- **Adapters:** Redmine is currently the only implemented destination. The shared UI and API use adapter definitions. New destinations can be added in their own adapter directory and registered without service-specific page or locale changes. The second service in the test suite is a fixture, not an additional supported destination. See the [adapter development specification](docs/ADAPTER.md).

Additional features, including multiple photos per submission, will be considered based on actual use and feedback.

## License

Copyright © seraph3000

[MIT License](LICENSE).
