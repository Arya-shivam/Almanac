# Configure sign-in for Almanac Desktop releases

Release maintainers register the provider apps once. People who install Almanac use **Settings → Connected accounts** to connect their accounts.

## Google

Create a **Desktop app** OAuth client in the Almanac Google Cloud project. Enable Gmail and Google Calendar for the project. Configure the app's public consent screen and complete the applicable verification for the permissions the release requests. Use a Google test account to verify the flow before shipping. Keep the existing **Web application** client for self-hosted installs.

The desktop flow opens Google in the default browser and receives the response at Almanac's local callback. It uses PKCE. Existing users can still use the Google client they set up themselves. Refresh tokens stay tied to the client that issued them.

Set `ALMANAC_GOOGLE_DESKTOP_CLIENT_ID` as a repository Actions variable. If Google's token endpoint requires the generated **Desktop** client secret, set `ALMANAC_GOOGLE_DESKTOP_CLIENT_SECRET` as a repository Actions secret. Its value is included in the installer, so treat it as public client material. Never use the confidential **Web application** secret here.

Review [Almanac's Gmail data handling](../PRIVACY.md) before enabling this integration for a public release. Include hosted AI, retention, and revocation in the verification review.

[Google Desktop OAuth](https://developers.google.com/identity/protocols/oauth2/native-app) · [Google restricted scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification)

## GitHub

Register a GitHub App, enable **Device Flow**, and allow installation on the accounts that will use Almanac. Grant read access to repository contents, issues, and pull requests. GitHub grants metadata access to the app. Leave write permissions and webhooks disabled.

Set two repository Actions variables.

| Variable | Value |
| --- | --- |
| `ALMANAC_GITHUB_APP_CLIENT_ID` | The App's client ID |
| `ALMANAC_GITHUB_APP_SLUG` | The slug in the App's public `github.com/apps/…` URL |

Almanac opens the GitHub pairing page. The user enters the displayed code, authorizes the app, and chooses which repositories it can access. The app uses short-lived access tokens and rotates refresh tokens locally. The installer's configuration does not require a GitHub client secret or App private key. Existing personal access tokens and custom OAuth connections remain supported.

[GitHub App device flow](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)

## X

Almanac Desktop's **Connect X** opens its existing X sign-in window. The bundled Field Theory importer starts syncing bookmarks after sign-in. A desktop release does not need X developer credentials for this flow. If X expires the session, use **Reconnect X**.

## Verify a fresh installer

1. Open **Settings → Connected accounts** without any pre-existing credentials.
2. Connect Google twice with two test accounts. Restart Almanac and confirm both accounts can still sync. Check denied consent and reconnect.
3. Connect GitHub with a test account. Select a repository and confirm **Sync GitHub** shows its activity. Check that an unselected repository stays out of the digest and that an expired access token refreshes.
4. Connect X in the app and confirm that the first bookmark import finishes. Disconnect, reconnect, and verify that the next sync succeeds.
5. Check the same flows on Windows and macOS. If the build has no provisioned Google or GitHub client, confirm the existing manual setup remains available.
