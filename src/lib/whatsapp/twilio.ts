// WhatsApp delivery via Twilio's WhatsApp Sandbox
// (https://www.twilio.com/docs/whatsapp/sandbox). Swapped in for CallMeBot,
// which doesn't reliably deliver its WhatsApp opt-in message.
//
// One-time setup per recipient: from their WhatsApp, send
// "join <sandbox-code>" (shown in the Twilio console) to the sandbox number.
// That opt-in expires after ~72h of inactivity and must be resent — Twilio
// WhatsApp messages to a number that hasn't (re)joined are silently rejected.

function getRecipients(): string[] {
  const raw = process.env.WHATSAPP_RECIPIENTS;
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function sendWhatsApp(message: string): Promise<{ sent: boolean }> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM || "whatsapp:+14155238886";
  const recipients = getRecipients();

  if (!accountSid || !authToken) {
    console.warn("TWILIO_ACCOUNT_SID/TWILIO_AUTH_TOKEN not set — WhatsApp message skipped.");
    return { sent: false };
  }
  if (recipients.length === 0) {
    console.warn("WHATSAPP_RECIPIENTS not set — WhatsApp message skipped.");
    return { sent: false };
  }

  const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
  const auth = Buffer.from(`${accountSid}:${authToken}`).toString("base64");

  let anySent = false;
  for (const to of recipients) {
    const body = new URLSearchParams({ From: from, To: `whatsapp:${to}`, Body: message });
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      if (res.ok) {
        anySent = true;
      } else {
        console.error(`Twilio WhatsApp send failed for ${to}: ${res.status} ${await res.text()}`);
      }
    } catch (err) {
      console.error(`Twilio WhatsApp send failed for ${to}:`, err);
    }
  }
  return { sent: anySent };
}
