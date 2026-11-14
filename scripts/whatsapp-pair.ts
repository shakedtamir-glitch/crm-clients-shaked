// One-time setup: links this app to your personal WhatsApp account, the
// same way "Linked Devices" works for WhatsApp Web/Desktop. Run it locally:
//
//   npx tsx scripts/whatsapp-pair.ts
//
// It prints a QR code — scan it from your phone (WhatsApp → Settings →
// Linked Devices → Link a Device). Once paired, the session is saved to the
// whatsapp_session table in Supabase and the daily cron can send from it
// without needing this script again (unless you get logged out).
import { config } from "dotenv";
config({ path: ".env.local" });

import { makeWASocket, DisconnectReason } from "@whiskeysockets/baileys";
import pino from "pino";
import qrcodeTerminal from "qrcode-terminal";
import { getSupabaseAuthState } from "../src/lib/whatsapp/auth-state";

async function main() {
  const { state, saveCreds } = await getSupabaseAuthState();
  const sock = makeWASocket({ auth: state, logger: pino({ level: "silent" }) });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", (update) => {
    if (update.qr) {
      console.log("\nScan this with WhatsApp → Settings → Linked Devices → Link a Device:\n");
      qrcodeTerminal.generate(update.qr, { small: true });
    }

    if (update.connection === "open") {
      console.log("\n✅ Paired. Session saved to Supabase — you can close this (Ctrl+C) and run the cron normally.");
      process.exit(0);
    }

    if (update.connection === "close") {
      const statusCode = (update.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output
        ?.statusCode;
      if (statusCode === DisconnectReason.loggedOut) {
        console.error("\nLogged out. Delete the whatsapp_session row in Supabase and re-run this script.");
      } else {
        console.error("\nConnection closed before pairing finished:", update.lastDisconnect?.error);
      }
      process.exit(1);
    }
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
