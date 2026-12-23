// Runs only in the extension's isolated world. No account or Gmail IDs are
// written to the message, or sent to the Quietpost Worker.
globalThis.QuietpostGmail = (() => {
  const composeViews = new WeakMap();
  const rows = new WeakMap(),
    messages = new WeakMap();
  let sdkIdentity = "",
    usingSDK = false;
  const normalize = (s) =>
    String(s || "")
      .trim()
      .toLowerCase();
  function headerAccount() {
    const accounts = new Set();
    for (const el of document.querySelectorAll(
      'header a[href*="accounts.google.com/SignOutOptions"],[role=banner] [aria-label*="Google Account"],header [aria-label^="Google Account"]',
    )) {
      const addresses = el
        .getAttribute("aria-label")
        ?.match(/[^\s()<>:,]+@[^\s()<>:,]+\.[^\s()<>:,]+/g);
      if (addresses?.length === 1) accounts.add(normalize(addresses[0]));
    }
    if (accounts.size > 1) return "";
    const fromHeader = [...accounts][0];
    if (fromHeader && sdkIdentity && fromHeader !== sdkIdentity) return "";
    return fromHeader || sdkIdentity;
  }
  function messageRefs(img) {
    const node = img.closest("[data-legacy-message-id],[data-message-id],.adn");
    const sdkMessage = node && messages.get(node);
    return {
      messageId:
        sdkMessage?.messageId ||
        node?.getAttribute("data-legacy-message-id") ||
        node?.getAttribute("data-message-id") ||
        "",
      thread: sdkMessage?.thread,
      sender: normalize(
        sdkMessage?.sender ||
          node?.querySelector(".gD[email]")?.getAttribute("email"),
      ),
    };
  }
  const attempt = async (fn) => {
    try {
      return await fn();
    } catch {
      return undefined;
    }
  };
  async function connect(hooks) {
    const sdk = await attempt(() =>
      globalThis.InboxSDK.load(2, "sdk_Quietpost_7fe0063f27", {
        appName: "Quietpost",
        eventTracking: false,
        globalErrorLogging: false,
        primaryColor: "#1963d2",
      }),
    );
    if (!sdk || !chrome.runtime?.id) return;
    sdkIdentity = normalize(sdk.User.getEmailAddress());
    usingSDK = true;
    hooks.schedule();
    sdk.Compose.registerComposeViewHandler((view) => {
      const body = view.getBodyElement();
      composeViews.set(body, view);
      let current;
      view.on("presending", () => {
        current = hooks.prepare(body, view);
      });
      view.on("sendCanceled", () => {
        const a = current || hooks.forBody(body);
        if (!a?.confirmed) hooks.cancel(a);
        current = null;
      });
      view.on("discard", () => {
        const a = current || hooks.forBody(body);
        if (!a?.confirmed) hooks.cancel(a);
        current = null;
      });
      view.on("sent", (event) => {
        const outgoing = current || hooks.forBody(body);
        current = null;
        if (!outgoing) return;
        // Don't postpone registration if ID resolution needs a round trip.
        hooks.confirm(outgoing, "sdk");
        attempt(() => event.getThreadID()).then((id) => {
          if (id) hooks.identify(outgoing, id, null);
        });
        attempt(() => event.getMessageID()).then((id) => {
          if (id) hooks.identify(outgoing, null, id);
        });
      });
      attempt(() => hooks.reply(body, view.getThreadID()));
    });
    sdk.Lists.registerThreadRowViewHandler((view) => {
      const row = view.getElement();
      const marker = {};
      rows.set(row, marker);
      view.on("destroy", () => {
        if (rows.get(row) === marker) {
          rows.delete(row);
          hooks.schedule();
        }
      });
      attempt(() => view.getThreadIDIfStableAsync()).then((id) => {
        if (id && !view.destroyed && rows.get(row) === marker) {
          marker.id = id;
          hooks.schedule();
        }
      });
    });
    sdk.Conversations.registerMessageViewHandlerAll((view) => {
      const expanded = async () => {
        if (
          view.destroyed ||
          !view.isLoaded() ||
          view.getViewState() !== "EXPANDED"
        )
          return;
        const el = view.getElement();
        const [messageId, thread] = await Promise.all([
          attempt(() => view.getMessageIDAsync()),
          attempt(() => view.getThreadView().getThreadIDAsync()),
        ]);
        if (view.destroyed || view.getViewState() !== "EXPANDED") return;
        const sender = normalize(view.getSender()?.emailAddress);
        messages.set(el, { messageId, thread, sender });
        if (sender === sdkIdentity)
          hooks.expanded(el, { messageId, thread, sender });
        else if (sender && thread && messageId) {
          const date = await attempt(() => view.getDateString());
          if (!/\b20\d{2}\b/.test(date) || !/[0-9]:[0-9]{2}/.test(date)) return;
          const stamp = Date.parse(
            date.replace(/\s+at\s+/i, " ").replace(/[\u202f\u00a0]/g, " "),
          );
          if (
            !Number.isFinite(stamp) ||
            view.destroyed ||
            !el.isConnected ||
            view.getViewState() !== "EXPANDED"
          )
            return;
          const bounceSender = /^(mailer-daemon|postmaster)@/.test(sender);
          const match = await hooks.matchResponse({
            messageId,
            thread,
            sender,
            stamp,
            bounce: bounceSender,
          });
          if (
            !match?.ok ||
            !el.isConnected ||
            view.destroyed ||
            view.getViewState() !== "EXPANDED"
          )
            return;
          // Read only a short prefix of matched replies. Cloning message
          // nodes could trigger fresh image requests, including quoted pixels.
          const body = view.getBodyElement();
          const walker = document.createTreeWalker(
            body,
            NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
            {
              acceptNode: (node) =>
                node.nodeType === 1 &&
                node.matches(
                  "blockquote,.gmail_quote,.gmail_quote_container,.gmail_signature,[hidden],style,script",
                )
                  ? NodeFilter.FILTER_REJECT
                  : NodeFilter.FILTER_ACCEPT,
            },
          );
          let text = "",
            node;
          while (text.length < 1500 && (node = walker.nextNode())) {
            if (node.nodeType === 3)
              text += node.nodeValue.slice(0, 1500 - text.length);
            else if (node.matches("br,div,p")) text += "\n";
          }
          text = text.trim();
          const optOut =
            /^(?:please\s+)?stop tracking[.!]?[ \t]*(?:\r?\n|$)/i.test(text);
          const bounce =
            bounceSender &&
            /delivery (?:status notification \(failure\)|failed|has failed)|undeliverable|address not found|couldn.t be delivered|wasn.t delivered|permanent (?:error|failure)|message blocked|recipient address rejected/i.test(
              text,
            );
          if (!bounce && bounceSender) return;
          hooks.response({ messageId, thread, sender, stamp, optOut, bounce });
        }
      };
      view.on("load", () => attempt(expanded));
      view.on("viewStateChange", () => {
        hooks.schedule();
        attempt(expanded);
      });
      attempt(expanded);
    });
  }
  return {
    connect,
    recipients(body) {
      const v = composeViews.get(body);
      if (!v || v.destroyed) return [];
      try {
        return [
          ...v.getToRecipients(),
          ...v.getCcRecipients(),
          ...v.getBccRecipients(),
        ]
          .map((c) => normalize(c.emailAddress))
          .filter(Boolean);
      } catch {
        return [];
      }
    },
    headerAccount,
    messageRefs,
    rowId: (row) => rows.get(row)?.id,
    active: () => usingSDK,
  };
})();
