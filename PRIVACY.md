# Quietpost privacy policy

Version 1.7.0 · December 23, 2026

Vibeformance publishes Quietpost for Gmail, a Chrome extension that shows senders likely opens and follow-up activity. Each operator runs a separate tracking service in their own Cloudflare account. Vibeformance does not operate a central database of users’ email activity.

## If you receive a tracked email

A sender can include a small remote image in a message. Its URL contains the sender’s Worker hostname and a random identifier for that message. Your email app, a proxy or a security scanner may request the image. The sender can see when requests occurred and how Quietpost classified them. Multiple recipients or forwarded copies can share one identifier. A request cannot prove who read a message.

You can block remote images in your mail app. To request an exclusion or deletion, contact the sender who operates the tracker. The sender controls the records in their Cloudflare account.

## What happens in Gmail

Quietpost and its bundled InboxSDK integration run on mail.google.com. They use the active account, compose fields, recipients, subject, thread and message identifiers, draft status, visible messages and send confirmations to match activity and show it in Gmail. For a matched reply, Quietpost examines up to 1,500 characters of unquoted text locally to detect an opt-out or possible delivery failure. It does not save that excerpt.

The extension stores account identifiers, subject and recipient labels, local message identifiers, times, tracking preferences, exclusions and activity in the current Chrome profile. Anyone with access to an unlocked profile may be able to see these records.

Connecting the Worker turns tracking on by default for supported rich-text sends. Senders can switch it off beside Send, exclude recipients in Privacy and enable a visible opt-out note. Senders are responsible for appropriate notice and any required consent. Quietpost leaves hyperlinks alone, does not use IP addresses for tracking and does not infer location.

## What reaches Cloudflare

The sender’s Worker processes request headers in memory. Its D1 database stores random message IDs, request categories, sequence numbers and timestamps for registration, sending, image requests and expiry. It retains up to 500 events per message. The Worker does not record raw user-agent strings or IP addresses in the database.

The extension sends an owner key over HTTPS to the selected Worker to manage records. Live updates use short-lived tickets and a refresh signal. Chrome keeps the key in local extension storage restricted to trusted extension contexts. Private installer files on the operator’s computer contain the same key. Quietpost does not encrypt these files. Anyone with a copy can read or delete the tracking history.

Cloudflare processes network connections, which can include IP addresses, under its own [privacy policy](https://www.cloudflare.com/privacypolicy/). The supplied deployment disables Worker logs and tracing. Operators can modify their deployments.

## Optional Gmail API access

Gmail sync starts off. The shared edition uses Vibeformance’s Quietpost OAuth application. Independent source users can supply their own Google client. The tracking-only build does not use Google OAuth.

If you connect, Google grants read-only access to metadata across your mailbox, including headers and labels. Quietpost requests the profile email address to verify the account. For eligible tracked conversations from the past 30 days, it checks message and thread IDs, labels, dates and selected headers to recognize sent copies, replies and possible delivery failures. Those headers are From, Subject, Message-ID, In-Reply-To, Auto-Submitted and Content-Type. Sync does not request message bodies or attachments through the API. It does not send or modify mail.

Chrome manages the OAuth token. The extension contacts Google directly and keeps message associations, status, check times and outcomes locally. It never sends Gmail API data or Google credentials to the tracking Worker or Vibeformance. Google processes these requests and may show the application operator aggregate usage and error metrics. Checks run about every five minutes while Chrome is running and eligible records exist.

Choose **Disconnect** in Gmail sync to stop checks and remove local API observations and cached authorization. You can also [revoke access in your Google Account](https://myaccount.google.com/connections). This is separate from deleting tracking history.

## Limited use

Quietpost uses and transfers information received from Google APIs in accordance with the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including its Limited Use requirements.

Quietpost uses and transfers user data in accordance with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies#user-data), including its Limited Use requirements. Quietpost does not sell user data or use it for advertising, profiling or training AI models.

## Retention and deletion

Use **Stop and delete** on a tracked message to delete its record and prevent future event recording once deletion succeeds. The image remains in existing email copies. Confirmed records expire after 30 days. Unconfirmed reservations expire after five minutes. A daily cleanup removes expired server records. Local records are pruned during synchronization, so inactive profiles may retain cached copies longer.

Settings, account lists, the connection and exclusions can persist until removed. Uninstalling the extension clears local extension storage. The Cloudflare deployment, server history and private installer files remain. To retire an installation, remove its Worker and D1 database from your Cloudflare account and securely remove local setup files and backups. Providers may retain backups under their own policies.

## Website and contact

These Quietpost pages use locally hosted assets. The example messages are fictional. The example runs in your browser without account access or tracking requests. Hosting providers process ordinary web requests when you visit.

For privacy questions, contact [Vibeformance](https://vibeformance.com/). For software issues, use the [public issue tracker](https://github.com/stevenmaese-svg/quietpost/issues). Never post correspondence, account details, credentials, pairing files or tracking URLs in a public issue.
