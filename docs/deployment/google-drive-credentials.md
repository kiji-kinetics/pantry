# Google Drive deployment credentials

Status: Active deployment procedure

Pantry owns the Google Drive provider application. Google Drive is the only file
provider. An organisation never creates an API key or an OAuth client. Organisation
operators only select **Connect Google Drive**, sign in to Google, and approve
access.

Create separate provider applications for staging and production. Separate
applications keep test users, callback allowlists, consent branding, secrets,
provider review status, and incident response isolated.

## Environment origins

Provider callback URLs are derived from `PANTRY_OAUTH_CALLBACK_ORIGIN`. Google
Picker's browser origin is `PANTRY_PUBLIC_ORIGIN`. Deployed environments normally
use the same HTTPS origin for both values.

| Environment | Public and callback origin |
| ----------- | -------------------------- |
| Production  | `https://pantry.kiji.sh`   |

Pantry has no staging Worker. Use a new origin only after its DNS, TLS
certificate, Worker route, and Portal are live.

For each active origin, the provider URLs are:

| Provider                    | Production                                                          |
| --------------------------- | ------------------------------------------------------------------- |
| Google Drive OAuth callback | `https://pantry.kiji.sh/v1/control/providers/google_drive/callback` |
| Google JavaScript origin    | `https://pantry.kiji.sh`                                            |

See [Provider callback origins](../runbooks/provider-callback-origins.md) before
adding an environment or changing a hostname.

## Credential placement

The four deployment values identify Pantry's Google Drive application. OAuth access
and refresh tokens issued for individual organisations are stored by Pantry's Vault
after consent. They do not belong in Worker configuration.

| Name                         | Source                            | Placement       | Browser-visible                     |
| ---------------------------- | --------------------------------- | --------------- | ----------------------------------- |
| `GDRIVE_OAUTH_CLIENT_ID`     | Google OAuth web client ID        | Wrangler `vars` | Yes; Google Picker uses it          |
| `GDRIVE_OAUTH_CLIENT_SECRET` | Google OAuth web client secret    | Wrangler secret | No                                  |
| `GDRIVE_PICKER_API_KEY`      | Restricted Google browser API key | Wrangler secret | Yes; restrict it by website and API |
| `GDRIVE_PICKER_APP_ID`       | Google Cloud project number       | Wrangler `vars` | Yes                                 |

The client ID and the project number are public application configuration. The
Worker gives the restricted Picker API key to the browser, but `wrangler.jsonc` keeps
it as a secret. The client secret is a confidential server credential. Never put a
client secret in `vars`, Portal code, D1, documentation, command arguments,
screenshots, or Git.

## Google Drive project and application

Google recommends separate Cloud projects for staging and production. Use the
same project for an environment's OAuth client, Picker API key, and Picker App
ID.

Official links:

- [Google Cloud project selector](https://console.cloud.google.com/projectselector2/home/dashboard)
- [Google Auth Platform](https://console.cloud.google.com/auth/overview)
- [OAuth clients](https://console.cloud.google.com/auth/clients)
- [OAuth audience](https://console.cloud.google.com/auth/audience)
- [OAuth data access](https://console.cloud.google.com/auth/scopes)
- [API credentials](https://console.cloud.google.com/apis/credentials)
- [Enable Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com)
- [Enable Google Picker API](https://console.cloud.google.com/apis/library/picker.googleapis.com)
- [Google Picker web guide](https://developers.google.com/workspace/drive/picker/guides/web-picker)
- [Google Drive scope guide](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)

Repeat this procedure in the staging project and production project.

### 1. Create and identify the project

1. Create or select the environment's Google Cloud project.
2. Record the numeric **Project number** from the project dashboard. This is
   `GDRIVE_PICKER_APP_ID`.

   The Picker App ID is the project number. It is not the project ID, OAuth
   client ID, or API key.

3. Enable both the **Google Drive API** and **Google Picker API**.

### 2. Configure Google Auth Platform

1. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview)
   and complete **Branding** with the Pantry application name, support email,
   home page, privacy policy, terms, and authorized domains.
2. Under **Audience**:

   - staging: choose **External** with publishing status **Testing**, then add
     the engineers and test accounts that may connect;
   - production: choose the intended production audience and publish the app
     **In production** when it is ready for external organisations.

   Google testing authorizations for scopes beyond basic identity normally
   expire after seven days, including refresh tokens. Expect periodic staging
   reconnection while the project remains in Testing.

3. Under **Data Access**, add only:

   ```text
   https://www.googleapis.com/auth/drive.file
   ```

   Pantry validates this exact scope. It lets the app access files the user
   selects through Google Picker without granting blanket Drive access.

4. Use **Verification Center** to complete the production checks required by
   Google before broad external rollout. Submit only the production project for
   verification; keep development and staging isolated.

### 3. Create the OAuth web client

1. Open [OAuth clients](https://console.cloud.google.com/auth/clients), select
   **Create client**, and choose **Web application**.
2. Give it an environment-specific name.
3. Add the environment's `PANTRY_PUBLIC_ORIGIN` under **Authorized JavaScript
   origins**. Enter only the origin, with no path.
4. Add the exact Google Drive callback under **Authorized redirect URIs**:

   ```text
   ${PANTRY_OAUTH_CALLBACK_ORIGIN}/v1/control/providers/google_drive/callback
   ```

5. Copy the client ID to `GDRIVE_OAUTH_CLIENT_ID`.
6. Copy the client secret once and enter it into Wrangler as
   `GDRIVE_OAUTH_CLIENT_SECRET`.

The same web client ID supports the server OAuth flow and the browser Picker.
Do not reuse `GOOGLE_OIDC_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_ID`, or another Google
application's secret.

### 4. Create and restrict the Picker API key

1. Open [API credentials](https://console.cloud.google.com/apis/credentials).
2. Select **Create credentials → API key**.
3. Edit the key and set **Application restrictions** to **Websites**.
4. Add the matching Portal origin and its path wildcard. For production:

   ```text
   https://pantry.kiji.sh
   https://pantry.kiji.sh/*
   ```

5. Set **API restrictions** to **Restrict key** and allow the **Google Picker
   API**.
6. Enter the key into Wrangler as the secret `GDRIVE_PICKER_API_KEY` of the
   matching profile.

The Picker key is sent to the organisation's browser. Its website and API
restrictions are the security boundary. Never reuse an unrestricted server key.

## Configure the Worker

### Public application values

`workers/platform/wrangler.jsonc` has two profiles, `local` and `production`. Each
profile has its own `vars`, because Wrangler environment variables are not
inherited. Add the two public values to the `vars` of the matching profile:

```jsonc
{
  "GDRIVE_OAUTH_CLIENT_ID": "<google-web-client-id>",
  "GDRIVE_PICKER_APP_ID": "<google-cloud-project-number>",
}
```

Pantry has no staging profile. A staging deployment needs its own profile first,
with its own name, D1 databases, Durable Objects, queues, buckets, service
bindings, origins and `vars`. Do not point a staging deployment at production
bindings.

### Server secrets

The `secrets.required` list of the production profile names
`GDRIVE_OAUTH_CLIENT_SECRET` and `GDRIVE_PICKER_API_KEY`, so a deployment fails if
one is absent. Enter each secret interactively, so that it does not appear in the
shell history:

```bash
pnpm --filter @kiji-kinetics/platform exec wrangler secret put GDRIVE_OAUTH_CLIENT_SECRET --env production
pnpm --filter @kiji-kinetics/platform exec wrangler secret put GDRIVE_PICKER_API_KEY --env production
```

List the secret names without their values:

```bash
pnpm --filter @kiji-kinetics/platform exec wrangler secret list --env production
```

## Deployment preflight

1. Confirm the active Worker origins exactly match the provider-console
   allowlists.
2. Confirm the current D1 schema is installed. Existing databases created from
   an older baseline must be upgraded through an approved schema change before
   enabling these providers.
3. Run the migration and integration checks:

   ```bash
   pnpm --filter @kiji-kinetics/platform test:migrations
   pnpm --filter @kiji-kinetics/platform d1:schema:remote:check
   pnpm --filter @kiji-kinetics/platform exec vitest run \
     tests/google-drive-provider-adapter.test.ts \
     tests/google-drive-picker.test.ts
   pnpm --filter @kiji-kinetics/platform check:types
   pnpm portal:build
   ```

4. The remote schema check probes the current Plan 31 responsibility scopes,
   Plan 33 payment observations, and Plan 34 file-context tables and columns.
   It also rejects stale required-column and provider constraints, missing
   projection triggers or indexes, and foreign-key violations. The production
   deploy command runs this check before publishing the Worker.
5. For an existing remote D1 database, this provider-specific read-only check
   must return no rows:

   ```sql
   SELECT name
   FROM sqlite_master
   WHERE type = 'table'
     AND name IN (
       'onboarding_support_reference',
       'provider_connection_attempt',
       'provider_authorization_state',
       'provider_provisioning_attempt',
       'provider_manifest'
     )
     AND sql NOT LIKE '%google_drive%';
   ```

6. Deploy staging first. Complete its browser acceptance before promoting the
   same code revision to production.

## Post-deployment acceptance

1. In a disposable organisation workspace, select **Connect Google Drive**.
2. Confirm Google displays the matching environment's branding and only
   `drive.file` access.
3. Approve the connection and confirm the Portal returns to **Connected**.
4. Open Google Picker. Confirm it loads without `redirect_uri_mismatch`, origin,
   API-key, or app-ID errors.
5. Select a test file and prove search, bounded read, and citation behavior.
6. Remove the grant or provider access and confirm stale projections are
   superseded.

No acceptance step should expose access tokens, refresh tokens, client secrets,
authorization codes, or Vault payloads. Verify Vault persistence through
credential references and lifecycle state only.

## Rotation and removal

- Rotate staging and production independently.
- For a client-secret rotation, install the replacement Worker secret in the
  matching environment immediately after creating it at the provider. Verify a
  new OAuth connection and token refresh before revoking the old secret.
- For a Picker API-key rotation, create and restrict the replacement key, update
  `GDRIVE_PICKER_API_KEY`, deploy, verify Picker, then delete the old key.
- Remove obsolete callback URLs and website referrers after an origin cutover
  and after in-flight OAuth attempts have expired.
- If a secret appears in chat, logs, a screenshot, shell history, or Git, treat
  it as compromised and rotate it.

Official references:

- [Google OAuth for web server applications](https://developers.google.com/identity/protocols/oauth2/web-server)
- [Google Picker for web apps](https://developers.google.com/workspace/drive/picker/guides/web-picker)
- [Google Drive OAuth scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
- [Google API-key restrictions](https://docs.cloud.google.com/api-keys/docs/add-restrictions-api-keys)
- [Google OAuth audience and publishing status](https://support.google.com/cloud/answer/15549945)
