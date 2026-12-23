# Quietpost privacy policy

Version 1.7.0 · December 2026

Quietpost shows possible email opens and follow-up activity to the sender. It runs in desktop Chrome and connects to a Cloudflare deployment that the person installing it controls. The project maintainers operate no central account, tracking endpoint or analytics service for this edition.

## What happens in Gmail

Quietpost and the bundled InboxSDK run on mail.google.com. They use the active account, compose fields, recipients, subject, thread and message identifiers, draft status, visible messages and send confirmations to associate activity with the right message and display it. For a matched reply Quietpost checks up to 1,500 characters of unquoted text locally for a tracking opt-out. It does not save that text. The extension keeps account identifiers, subject and recipient labels, local message identifiers, times, tracking preferences, exclusions and activity in this Chrome profile. Treat access to an unlocked profile as access to its records.

Connecting the Worker turns tracking on by default for supported rich-text sends. The sender can switch it off beside Send, exclude recipients in Privacy, and enable a visible opt-out note. The sender is responsible for appropriate use, notices and obtaining any required consent. Quietpost leaves hyperlinks alone. It does not infer location or collect IP addresses in application code.

## What reaches Cloudflare

A tracked email includes a small remote image with a random per-message identifier and the sender’s Worker hostname. Mail clients, proxies or scanners may request it. The Worker classifies request headers in memory and stores only random IDs, request categories, sequence numbers and times, including registration and expiry, in the sender’s D1 database. It stores no raw user-agent strings. Up to 500 events are retained per message. Anyone with a copy of the image URL can trigger requests. An image request cannot prove a person read a message.

The extension sends the owner key over HTTPS to the selected Worker to authorize registration, retrieval and deletion. Live notifications use short-lived tickets and a refresh signal. The extension keeps the key in local Chrome extension storage restricted to trusted extension contexts. Setup files on the operator’s computer contain the same key. They are sensitive and are not encrypted by Quietpost. Cloudflare processes network connections, which can include IP addresses, under its own [privacy policy](https://www.cloudflare.com/privacypolicy/). The supplied deployment disables Worker logs and tracing. Operators can modify their own deployments.

## Optional Google access

Gmail sync is off by default. The shared edition offers Vibeformance’s Quietpost OAuth application. Independent source users may supply their own Google client. The tracking-only edition has no Google sign-in. Connecting grants read-only access to Gmail metadata, including headers and labels across the mailbox. Quietpost limits its requests to the profile email address and eligible tracked messages and threads from the past 30 days. The extension verifies the mailbox and reads IDs, labels, dates and selected headers for eligible tracked conversations to match sent copies, replies and possible delivery failures. The requested headers include From, Subject, Message-ID, In-Reply-To, Auto-Submitted and Content-Type. Chrome manages the OAuth token. Google processes requests and may show aggregate API usage and errors to the application operator. The extension calls Google directly and retains only local associations, outcomes and timestamps. It does not request message bodies through the API or send Gmail API data or credentials to the tracking Worker. Sync runs approximately every five minutes while Chrome is running and eligible records exist. Disconnect in Gmail sync to remove local API observations and cached authorization. You can also [revoke Google access](https://myaccount.google.com/connections).

Quietpost's use and transfer of information received from Google APIs will adhere to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including its Limited Use requirements. Quietpost does not sell data or use it for ads, profiling or model training.

## Controls, retention and deletion

Use **Stop and delete** on a tracked message to remove its record and stop recording future requests once deletion succeeds. The image in existing email copies remains. Confirmed server records expire after 30 days and are purged by a daily job. Unconfirmed reservations expire after five minutes. Local records are pruned during synchronization. Inactive profiles may retain cached copies longer. Settings, account lists, the connection and exclusions can persist until removed. Removing the extension clears local extension storage. It does not remove the deployment, installer files or server history. To retire an installation, remove the Worker and D1 database in your Cloudflare account and securely remove your local setup files and backups. Hosting providers may retain backups under their own policies.

Recipients should contact the sender to request deletion or exclusion. For project questions, use the [project issue tracker](https://github.com/stevenmaese-svg/quietpost/issues). Never post correspondence, account details, credentials, pairing files or tracking URLs in a public issue.
