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

import { makeWASocket, DisconnectReason, fetchLatestBaileysVersion } from "@whiskeysockets/baileys";
import pino from "pino";
import qrcodeTerminal from "qrcode-terminal";
import QRCode from "qrcode";
import { getSupabaseAuthState } from "../src/lib/whatsapp/auth-state";

// After a QR scan succeeds, WhatsApp deliberately closes the connection
// once with "restart required" (515) before the session is fully usable —
// that's expected, not a failure, and the fix is just to reconnect with the
// (now-registered) creds. Only a real 401 logged-out means re-pairing.
async function connect(): Promise<void> {
  const { state, saveCreds } = await getSupabaseAuthState();
  const { version } = await fetchLatestBaileysVersion();
  const sock = makeWASocket({ auth: state, version, logger: pino({ level: "silent" }) });

  sock.ev.on("creds.update", saveCreds);

  return new Promise((resolve, reject) => {
    sock.ev.on("connection.update", async (update) => {
      if (update.qr) {
        console.log("\nScan this with WhatsApp → Settings → Linked Devices → Link a Device:\n");
        qrcodeTerminal.generate(update.qr, { small: true });

        const outputPath = process.env.QR_OUTPUT_PATH;
        if (outputPath) {
          QRCode.toFile(outputPath, update.qr, { width: 512 })
            .then(() => console.log(`\nAlso saved as an image: ${outputPath}`))
            .catch((err) => console.error("Failed to write QR image:", err));
        }
      }

      if (update.connection === "open") {
        // The "open" event can beat the last creds.update's async Supabase
        // write to disk — flush explicitly so we never exit with a stale
        // (unregistered) row.
        await saveCreds();
        console.log("\n✅ Paired. Session saved to Supabase — you can close this (Ctrl+C) and run the cron normally.");
        resolve();
      }

      if (update.connection === "close") {
        const statusCode = (update.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output
          ?.statusCode;
        if (statusCode === DisconnectReason.loggedOut) {
          reject(new Error("Logged out. Delete the whatsapp_session row in Supabase and re-run this script."));
        } else if (statusCode === DisconnectReason.restartRequired) {
          console.log("\nQR accepted — reconnecting to finish pairing...");
          connect().then(resolve, reject);
        } else {
          reject(update.lastDisconnect?.error ?? new Error("Connection closed before pairing finished"));
        }
      }
    });
  });
}

connect()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("\n" + (err instanceof Error ? err.message : err));
    process.exit(1);
  });
