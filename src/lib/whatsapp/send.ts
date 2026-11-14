// Sends a WhatsApp message to the coach's own number, using their own
// personal WhatsApp account (via Baileys, an unofficial WhatsApp Web
// client) rather than a business API — see scripts/whatsapp-pair.ts for the
// one-time pairing step this depends on.
import { makeWASocket, DisconnectReason } from "@whiskeysockets/baileys";
import pino from "pino";
import { getSupabaseAuthState } from "./auth-state";

const CONNECT_TIMEOUT_MS = 20_000;
const logger = pino({ level: "silent" });

export async function sendWhatsApp(message: string): Promise<{ sent: boolean }> {
  const selfNumber = process.env.WHATSAPP_SELF_NUMBER;
  if (!selfNumber) {
    console.warn("WHATSAPP_SELF_NUMBER not set — WhatsApp message skipped.");
    return { sent: false };
  }

  const { state, saveCreds } = await getSupabaseAuthState();
  if (!state.creds.registered) {
    console.warn("WhatsApp session not paired yet — run scripts/whatsapp-pair.ts first.");
    return { sent: false };
  }

  const sock = makeWASocket({ auth: state, logger });

  return new Promise((resolve) => {
    let settled = false;
    const finish = (sent: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sock.end(undefined);
      resolve({ sent });
    };

    const timer = setTimeout(() => {
      console.error("WhatsApp send timed out before the connection opened.");
      finish(false);
    }, CONNECT_TIMEOUT_MS);

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", async (update) => {
      if (update.connection === "open") {
        try {
          await sock.sendMessage(`${selfNumber}@s.whatsapp.net`, { text: message });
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
        } else {
          console.error("WhatsApp connection closed before sending:", update.lastDisconnect?.error);
        }
        finish(false);
      }
    });
  });
}
