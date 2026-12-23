# Quietpost for Gmail

**1.7.0 · Self-hosted Chrome extension · MIT**

See likely opens beside Gmail subjects and in conversations. Check the timeline to see which requests were filtered. Tracking uses a remote image, so it cannot establish who read a message. No link rewriting, application IP logging, location tracking or central Quietpost service.

[Website](https://vibeformance.com/quietpost/) · [Setup guide](https://vibeformance.com/quietpost/setup/) · [Published releases](https://github.com/stevenmaese-svg/quietpost/releases) · [Privacy and retention](PRIVACY.md) · [License](LICENSE)

The public downloads support independent self-hosting. Shared Gmail sign-in is in testing for approved accounts. The Chrome Web Store listing is unpublished.

## Optional shared Gmail sync

In a shared build, choose **Quietpost → Gmail sync → Connect Gmail** in Gmail after pairing your Worker. Approve the Gmail API host and read-only metadata permission if you want reply and delivery checks. You do not need your own Google Cloud project for that edition. Use the Chrome profile signed in to the same Google account as Gmail. **Sync now** checks eligible tracked messages and reports progress. **Disconnect** clears local API results and stops checks. You can also [revoke the grant at Google](https://myaccount.google.com/connections).

While the Vibeformance Google app is in External testing, only designated test users can authorize and Gmail grants normally expire after seven days. A user may need Workspace administrator approval. No store publication or OAuth verification is implied by this version. If you decline, open tracking works independently.

## Install from source

Use desktop Chrome, [Node.js 24 or newer](https://nodejs.org/) and your own [Cloudflare account](https://dash.cloudflare.com/). Each installation needs a public workers.dev image endpoint. Cloudflare limits and charges may apply. A single deployment is for one trusted operator. Give each person their own deployment.

1. Download and extract the **self-host ZIP** for your release to a permanent private folder outside shared or synced storage. Keep older installations in separate folders. Never copy the new build over an existing configured extension.
2. On macOS open **Install Quietpost.command**. Alternatively run the following in a terminal in the extracted folder on any supported system.

```sh
npm ci
npm run self-host
```

3. Sign in to Cloudflare if prompted. Confirm the account name before typing **yes**. The installer builds the extension and provisions a randomly named Worker, D1 database and Durable Object for live updates. Use the original folder and account to resume an interrupted deployment. If needed, enable workers.dev in the Cloudflare dashboard.
4. In Chrome open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose the extracted project's **extension** subfolder. Pin Quietpost. For an existing shared build, skip Load unpacked and open its Options instead. Use only one copy of Quietpost per profile.
5. In the setup tab choose **I have my pairing file**. Select **quietpost-pairing.json** from the project root. Verify your own Worker address, choose **Connect Worker** and approve access to that host. Quietpost checks the owner key and database, then sets a rule to block your own direct Gmail image loads.
6. Open Gmail or refresh existing tabs. To test, send a message to a second mailbox you control, wait at least 15 seconds and load images there. See the limitations below. Use tracking only with any required notice and consent.

**Keep the installer folder private.** The pairing file and `.secrets.json` grant access to read and delete your server activity. Never send your configured folder or share your pairing file. Distribute the original release link. Chrome profiles keep separate local histories but importing the same pairing file grants access to the same server. For another operator, start again with clean source and a different deployment.

## Installation choices

- **Self-host ZIP** includes the complete source and installer. It supports optional Gmail API sync through your own Google project.
- **Chrome ZIP** is an independent tracking-only build for users who do not want the Google integration.
- **Store build** is for the registered Chrome Web Store item only. A different extension ID disables shared sync. **Beta** packages, when supplied, are for invited testers using Load unpacked in a separate Chrome profile. Both use the same self-hosted installer. Keep the pairing file private and run only one edition per profile.
- **Existing 1.5.0 users** can keep using their existing setup. This release does not read legacy bundled credentials or migrate local history. Use a separate Chrome profile to try the new build. Do not run both in the same Gmail tab.
- **Updating a 1.6 installation** requires keeping the unpacked extension path, original deployment configuration and pairing file. Rebuild in place with `npm ci` and `npm run build`, reload the extension and refresh Gmail. The Options page can update a key for the same Worker. Another Worker requires another Chrome profile.

## Using Quietpost

1. Reload Gmail. In rich-text compose windows and replies, **✓ Tracking** starts on. Click it to switch to **Tracking off** for that message. Check the button before sending a reopened draft. Quietpost remembers opt-outs for 30 days when Gmail supplies a stable draft ID. Other compose windows keep their own setting.
2. Press Send or Cmd/Ctrl+Enter. The extension adds a pixel at send time and removes recognizable Quietpost copies from quoted content. Turning tracking off leaves no Quietpost pixel in a supported send.
3. Click **Quietpost** in the right-hand toolbar next to Snov.io (or in the lower left if the header is unavailable) to search the current Gmail account’s tracked messages. Select a message to expand its timeline. Click **Refresh** for new results or press Escape to close the panel. The toolbar icon in Gmail also toggles this panel.
4. Inside a conversation, expand a sent message and click its **Quietpost** status just below the body. The timeline, timestamps, and filter explanations expand in the thread. If Gmail hides the original tracking image URL, use the in-Gmail panel to find the record.
5. From a non-Gmail tab, click the extension icon to open the full dashboard for **Privacy**, **Alerts** and **Stop and delete**. Desktop alerts default to off. Chrome receives live refresh signals while connected and also checks about every 30 seconds in the background and every 15 seconds with Gmail visible. Actual timing depends on Chrome and connectivity. Alerts wait at least 15 seconds to allow filtering. Deletion removes the record locally and at the server and stops future tracking for the pixel. Uninstalling alone leaves server data until expiry.

## Optional Gmail sync for source installations

The Chrome OAuth client ID must be in the manifest of the extension that will use it. Start with the unpacked **extension** directory produced by this installer. An installed store package cannot be reconfigured by running a command against another directory. In a Google project with an Internal audience, only members of that organization can connect. External testing has a [seven-day authorization lifetime](https://support.google.com/cloud/answer/15549945?hl=en) for the requested scope.

Quietpost works without a Google Cloud project. Sync is off by default. Each Chrome profile can connect one Google account. The connected Chrome identity must match the selected Gmail account. Use a separate Chrome profile for another account.

1. In Gmail open **Quietpost → Gmail sync**. You can also open **Gmail sync** from the activity dashboard. If setup is needed, copy the extension ID shown there. Keep the extension in place because moving an unpacked installation can change its ID.
2. In your own [Google Cloud project](https://console.cloud.google.com/projectcreate), enable the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com). Configure [Google Auth Platform](https://console.cloud.google.com/auth/overview) and choose an audience. Internal clients are limited to the organization. For a personal external test, add only intended test users. Google classifies [gmail.metadata](https://developers.google.com/workspace/gmail/api/auth/scopes) as restricted. Follow [Google's verification guidance](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification) before distributing a shared client.
3. Create a **Chrome Extension** OAuth client for the extension ID. Supply only the public client ID to **Configure Gmail Sync.command** on macOS or run `npm run gmail-client` in the project folder. The local configuration is excluded from Git. No client secret, redirect server or Cloudflare change is needed.
4. Reload Quietpost and refresh Gmail. Select **Gmail sync → Connect Gmail**, allow access to the Gmail API host and confirm the Google account and read-only metadata permission. Sync never starts automatically on first install. If Chrome cannot connect, check the Chrome sign-in, client ID, extension ID, test users and Workspace admin policy.
5. Use **Sync now** to check the next batch. **Disconnect** stops scheduled checks, clears local API observations and asks Chrome to remove the extension’s cached authorization and optional host permission. Existing opens, exclusions and observations from the Gmail tab remain. You can [revoke the grant at Google](https://myaccount.google.com/connections) separately. To remove the client configuration, disconnect in each profile first, run `npm run gmail-client -- off` and reload the extension.

### How the checks work

While Chrome runs, an alarm checks up to 16 eligible conversations approximately every five minutes, starting with the least recently checked. Every batch verifies the mailbox address with Google first. Only tracked records from the last 30 days with a usable Gmail message ID qualify. The extension resolves a missing thread ID from the exact sent message when possible. It requests a limited set of headers, labels, IDs and Gmail timestamps from those threads. It does not search the entire mailbox, request bodies, mark mail as read, or send messages.

The extension checks for a matching sent copy and a later response from a known recipient. It skips drafts, spam, trash, self-sends, recognized auto-replies and ambiguous matches. A recognized failure subject from a mail system can indicate a bounce. Replies in other threads, aliases, non-English notices and unrecognized automatic messages can produce missed or incorrect matches. The optional API cannot detect opt-out text. Open that reply in Gmail or add the address in **Privacy**. Reply and delivery indicators never add opens.

Chrome handles OAuth token caching. Google receives authenticated requests directly from the extension. The local record stores the source and resolved thread IDs, check time and matched response timestamps. The connection state and batch totals also stay local. No raw headers, OAuth tokens or message bodies are saved by the sync code. Gmail metadata and credentials never go to the tracking Worker or D1. No IP collection or link tracking is added.

### What changed in 1.4.0

* Open **Quietpost → Privacy** in Gmail or select **Privacy** on the dashboard. Add an exact address to skip future tracking for the entire message whenever that address appears in To, Cc or Bcc. If exclusions exist and no address can be resolved, tracking pauses. Aliases, forwarding addresses and distribution lists may need separate exclusions. Check the button before sending. Remove individual entries in the same dialog.
* The optional plain-text note asks recipients to reply with “stop tracking”. It starts off. Expand the matching reply in Gmail for automatic exclusion. The command must be on the first nonempty line outside quotes. A matching command is honored even if the note is off. Exclusions affect future messages in this account and profile. Use **Stop and delete** to revoke existing pixels.
* On expanded Gmail messages, InboxSDK checks for a later reply from a known recipient in a verified thread, or a recognizable delivery failure from a mail system in a single tracked conversation. The script examines at most 1,500 characters of unquoted text locally for matched replies. It saves only local outcomes, timestamps and identifiers. Replies and possible failures appear separately from opens. These indicators can miss collapsed messages, unrecognized dates, replies in the same minute, aliases, separate bounce threads or non-English text. Use manual exclusions when a match is missed.
* The extension reserves a random ID on Send. An authenticated reservation can buffer up to 20 early requests for five minutes. Confirmation activates the record and recovers them, including when a different message advanced the sync cursor. Earlier requests, failed reservations and unconfirmed sends may be missed. Cancellation requests deletion. Abandoned reservations expire and the daily job clears them.
* A Cloudflare Durable Object signals connected browsers over an authenticated WebSocket using short-lived tickets. Only a refresh signal and heartbeats travel on it. Event history stays in D1. Polling handles missed signals. Desktop alerts remain optional and wait for filtering. Corrections recalculate badges and clear matching active notifications when possible. An alert you have already seen cannot be recalled.
* The filters check for possible quoted copies and delayed Gmail proxy requests as described below. Confirmed IDs are used for quote detection. Older messages may lack the metadata needed for these features.

### What changed in 1.3.0

* Quietpost uses the active Gmail address to separate new records and draft preferences in the local Chrome profile. If the header and SDK disagree, tracking pauses until the identity is clear. The dashboard provides an account selector. Anyone using the same unlocked Chrome profile can still select another account there.
* **Earlier messages** holds records saved before 1.3.0. A matching sent copy with the original pixel, sender address and Gmail message ID can reconnect an older record. To restore one manually, open the dashboard from a non-Gmail tab, choose **Earlier messages**, select the original sending account for that message and click **Assign message**. No server migration is required.
* [InboxSDK](https://github.com/InboxSDK/InboxSDK) ties a compose window to Gmail's sent event and resolves the actual thread and message IDs locally. If the SDK is unavailable, Quietpost can use the English Gmail send confirmation for an unambiguous closed editor or recognize the sent copy. Hover over the Quietpost toolbar button to check the connection.
* A click on Send prepares a pixel. The visible history starts after evidence that Gmail sent the message. A canceled attempt does not start tracking. Quietpost revokes a recent registration if it recognizes Gmail's Undo Send confirmation. Closing the page too early, ambiguous simultaneous sends without SDK IDs, localized Gmail notices, and delayed confirmations can still cause missing records or a missed undo.
* Reopening a tracked message, expanding it, or opening a reply can explain a nearby image request. The activity history identifies these as possible self-views. A coincident recipient open can still be filtered.

For a first check use a second mailbox you control, allow images and open the message after at least 15 seconds. Refresh Quietpost. A Google image proxy request may show as **Uncertain**. A blocked or cached image may produce no event at all. Test a separate recipient device if you want to avoid this profile’s self-view suppression.

## Reading counts in Gmail

In Sent and Inbox, look for a small number to the left of the subject and its labels. Red **0** means no likely opens, green **1** means one likely open, and blue **2** or higher means multiple likely opens. The number totals likely opens across the tracked messages in that conversation. An amber dot on a zero marks uncertain activity and a gray **…** means registration is still syncing. Quietpost leaves unmatched conversations blank. If you also use Snov.io, hover to identify each tracker by name. Hover for the last likely open time. Click the badge to expand that conversation in the side panel without opening the email. Choose **All tracked mail** to clear the conversation filter.

Rows are matched locally by Gmail thread IDs. For messages without a known thread, Quietpost looks for a unique match by subject and send minute, checking recipient addresses when available and requiring them outside Sent. Some Gmail views omit this metadata or show a later reply time. A row can therefore remain unmarked. Open the tracked sent copy to let Quietpost associate its pixel with the Gmail thread ID if available. Similar messages sent close together can be ambiguous. Other trackers' counts stay separate.

## Reading the history

Quietpost measures fetches of a small transparent GIF. A fetch cannot establish who read an email, how often they read it or whether it was forwarded. The same pixel is shared by everyone on a message. A reply or forward containing the original quoted pixel may also produce activity. Use tracking only when appropriate and with any required notice or consent.

| Category | How to interpret it |
| --- | --- |
| Likely open | A delayed request with a recognized mail or browser signature and no detected automation. An isolated Google proxy fetch at least 30 seconds after a distinct near-send Gmail preload can also qualify. Both are estimates. |
| Possible quoted copy | An older tracked message loaded within five seconds of a newer one in the same verified thread, through the same client category. It stays in the timeline and contributes no likely open. |
| Uncertain | An ordinary Google image proxy request, other relay, sparse or unfamiliar client information, an Apple Mail indicator, a request within 15 seconds of Send, or three distinct messages loading in five seconds. |
| Automated | HEAD checks, explicit prefetch requests and recognized scanner, preview, script or preload signatures. These signatures are incomplete and can change. |
| Repeat request | Another likely open within 30 seconds of a counted open, or a repeat of the same uncertain signal within 30 seconds. An uncertain fetch cannot mask the first likely open. |
| Possible self-view | The extension saw a message, expansion or reply in this account within 12 seconds of a request. |

### Why the count is conservative

[Apple documents background image downloads](https://support.apple.com/en-ie/guide/mail/mlhlae4a4fe6/mac/1000). [Bird distinguishes Gmail prefetch traffic from its regular image proxy](https://bird.com/blog/gmail-prefetching-images). [Mailchimp describes how automated security checks inflate engagement counts](https://mailchimp.com/help/about-bot-activity/). Quietpost filters recognized prefetch signatures and leaves generic proxies and unidentified clients uncertain. A single delayed request from an unknown client is insufficient evidence of a human read. The 12, 15 and 30 second windows and the burst threshold are Quietpost heuristics. They have regression tests but no measured accuracy guarantee.

Direct pixel downloads on Gmail pages in this Chrome profile are blocked by a narrowly scoped network rule. Proxied requests can evade that rule. Mobile apps, other browsers, and other profiles cannot be reliably excluded. Sent-message badges depend on Gmail preserving the URL in the message HTML. The in-Gmail panel can still display activity if a badge is missing.

**Limits.** The Gmail integration uses the web interface and may need adjustment when Gmail changes. A send confirmation does not establish delivery. Undo Send, canceled sends, plain text, offline mode, scheduled sends, drafts reopened in a different window, and other extensions that change compose markup can produce missing or extra records. Check the tracking choice on a reopened draft. The server ignores requests until reservation or registration succeeds. Keep an eye on **Sync pending** if the connection drops.

## Data and permissions

* Quietpost uses Chrome's `scripting` permission to run the bundled InboxSDK helper in the main Gmail document. The service worker restricts injection to a top-level `https://mail.google.com/` sender. Only OAuth-configured installations can request optional access to gmail.googleapis.com. The build uses a pinned npm release with its error reporting and event uploads disabled by `scripts/sdk.js`. The [license notice](extension/InboxSDK-LICENSE.txt) ships with the extension. For a separate project [register an app ID](https://register.inboxsdk.com/) and update `extension/integration.js`.
* The Gmail content script reads compose metadata and adds a 1×1 image on supported sends unless you turn tracking off for that message. Account names, subjects, recipient labels, Gmail thread and message IDs, local view timestamps, and cached results stay in this Chrome profile. The content script does not read cookies or rewrite links. The separate optional sync feature uses Chrome Identity in the background worker.
* Each random 128-bit message ID has a server-side registration, expiry, and up to 500 requests. Stored events contain only the ID, sequence, timestamp and a coarse category. Raw user-agent and purpose headers are reduced to categories in memory. There are no IP-based filters, domain lookups or click endpoints.
* The host necessarily processes network connections and can have its own infrastructure records. Application logging, Workers Logs, invocation logs, traces, Logpush and preview URLs are disabled in the supplied configuration. Cloudflare's own service policies and backups still apply.
* Server records expire after 30 days and the daily cleanup removes expired rows. The extension purges its local records on sync. A sleeping computer may retain the cache longer. No activity is backed up to GitHub. A new install cannot reconstruct old local labels.
* The only public endpoint is the GIF path. Other operations require the private bearer key or, for live updates, a short-lived ticket issued with that key. Never email the configured folder, put it in a shared drive, or force-add ignored files to git. If compromised, regenerate the secret, deploy again, regenerate the extension config and reload the extension. The configured copy is for a single trusted operator.

## Build, test and release

Run from a clean source tree with Node.js 24+. Packaging and integration tests use the system zip and unzip tools.

```sh
npm ci
npm run build
npm test
npx playwright install chromium
npm run browser
npm run test:shared
npm run integration
npm run package
```

The browser tests use disposable Chrome profiles with sample data and simulated Gmail and permission prompts. Integration runs the packaged code with a temporary permission grant and local test routing through Miniflare, D1 and a Durable Object. No email or deployment is required. For a separate remote diagnostic, `TEST_LIVE=1 node tests/live.js` registers a synthetic ID against your paired deployment, checks the relay and requests deletion afterward.

The default package command uses an explicit file list and generates a clean manifest even if a developer has configured a local Google client. Only publish the generated Chrome ZIP and a clean source archive. The bundled InboxSDK has its [own license](extension/InboxSDK-LICENSE.txt). If you create a different application, register your own InboxSDK app ID.

For installation problems, check that Node.js is current, the selected Cloudflare account matches the original deployment, and the pairing file came from that installation. The setup wizard only accepts HTTPS production addresses of the form `https://worker.subdomain.workers.dev`. Use Options to reauthorize after removing a host permission. If a key leaks, rotate the Worker owner key, replace the local secret and pairing file, and update the key in every trusted profile.

## Building a shared release

The release maintainer can enter public IDs using `npm run configure:shared -- store` or `npm run configure:shared -- beta`. Packaging uses `npm run package:store` for the store ZIP and `npm run package:beta` for unpacked testing. Each reads only `scripts/store-oauth.json` or `scripts/beta-oauth.json`, respectively. These files have exactly three public fields. Use the Chrome Extension OAuth client ID for `clientId`, its matching 32-letter Chrome item ID for `extensionId`, and the base64 DER public key for `publicKey`. The store may use null for the public key. Never supply a private key or Google client secret. Shared packaging fails if configuration is absent. It never substitutes a local source client. Run `node tests/shared-browser.js beta` and `node tests/shared-browser.js store` on the built packages. Store checks intentionally load an unpacked copy at a different ID and assert it cannot initiate Google authorization. Use the actual registered item for live authorization.

Forks should create a separate Google project, update the public project number guard in `scripts/shared.js`, and use their own Chrome item and branding. Keep authorization and all Gmail API data local to each browser.
