// Sends a WhatsApp message to the coach's own number, using their own
// personal WhatsApp account (via Baileys, an unofficial WhatsApp Web
// client) rather than a business API — see scripts/whatsapp-pair.ts for the
// one-time pairing step this depends on.
import { makeWASocket, DisconnectReason, fetchLatestBaileysVersion } from "@whiskeysockets/baileys";
import pino from "pino";
import { getSupabaseAuthState } from "./auth-state";

const CONNECT_TIMEOUT_MS = 20_000;
const MAX_RECONNECTS = 3;
const logger = pino({ level: "silent" });

// WhatsApp rejects connections from outdated Web protocol versions with a
// 405 "Connection Failure" — which is what silently broke every send once
// the version bundled in Baileys went stale. Always ask for the current one,
// falling back to the bundled default if that lookup itself fails.
async function getWaVersion() {
  try {
    return (await fetchLatestBaileysVersion()).version;
  } catch (err) {
    console.error("Could not fetch latest WhatsApp Web version, using bundled default:", err);
    return undefined;
  }
}

// A fresh connection on a previously-paired session can bounce through one
// or more "restart required" closes (same as during initial pairing) before
// it actually reaches "open" — so a single close isn't treated as fatal
// here, only repeated failures or an explicit logged-out are.
async function connectAndSend(selfNumber: string, message: string, attempt = 1): Promise<boolean> {
  const { state, saveCreds } = await getSupabaseAuthState();
  const sock = makeWASocket({ auth: state, logger, version: await getWaVersion() });

  return new Promise((resolve) => {
    let settled = false;
    const finish = (sent: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sock.end(undefined);
      resolve(sent);
    };

    const timer = setTimeout(() => {
      console.error("WhatsApp send timed out before the connection opened.");
      finish(false);
    }, CONNECT_TIMEOUT_MS);

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", async (update) => {
      if (update.connection === "open") {
        try {
          await sock.sendMessage(`${selfNumber.replace(/^\+/, "")}@s.whatsapp.net`, { text: message });
          finish(true);
        } catch (err) {
          console.error("WhatsApp send failed:", err);
          finish(false);
        }
      } else if (update.connection === "close") {
        const statusCode = (update.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output
          ?.statusCode;
        if (statusCode === DisconnectReason.loggedOut) {
          console.error("WhatsApp session logged out — re-run scripts/whatsapp-pair.ts to re-pair.");
          finish(false);
        } else if (attempt < MAX_RECONNECTS) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          connectAndSend(selfNumber, message, attempt + 1).then(resolve);
        } else {
          console.error("WhatsApp connection closed before sending:", update.lastDisconnect?.error);
          finish(false);
        }
      }
    });
  });
}

// Every other notification channel (sendEmail) catches its own failures and
// resolves to {sent:false} rather than throwing, so one bad send can't take
// down the rest of a cron loop over multiple clients. This must do the same
// — wrapping the whole body, including the Supabase round-trip, which is the
// one failure mode that previously escaped uncaught.
export async function sendWhatsApp(message: string): Promise<{ sent: boolean }> {
  try {
    const selfNumber = process.env.WHATSAPP_SELF_NUMBER;
    if (!selfNumber) {
      console.warn("WHATSAPP_SELF_NUMBER not set — WhatsApp message skipped.");
      return { sent: false };
    }

    const { state } = await getSupabaseAuthState();
    // `creds.registered` isn't reliably set by this Baileys version even once
    // paired — `creds.me` (populated right when pairing succeeds) is the
    // signal that actually indicates a usable session.
    if (!state.creds.me) {
      console.warn("WhatsApp session not paired yet — run scripts/whatsapp-pair.ts first.");
      return { sent: false };
    }

    const sent = await connectAndSend(selfNumber, message);
    return { sent };
  } catch (err) {
    console.error("sendWhatsApp failed unexpectedly:", err);
    return { sent: false };
  }
}
