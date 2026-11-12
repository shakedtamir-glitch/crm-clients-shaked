// WhatsApp delivery via CallMeBot (https://www.callmebot.com/blog/free-api-whatsapp-messages/).
// Each recipient registers their own phone with CallMeBot's bot and gets an
// apikey back; there's no shared account/app to set up. Configure recipients
// via WHATSAPP_RECIPIENTS="<phone>:<apikey>,<phone>:<apikey>" (phone in
// international format, no "+", e.g. 15551234567).

type Recipient = { phone: string; apiKey: string };

function getRecipients(): Recipient[] {
  const raw = process.env.WHATSAPP_RECIPIENTS;
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [phone, apiKey] = entry.split(":").map((s) => s.trim());
      return { phone, apiKey };
    })
    .filter((r): r is Recipient => Boolean(r.phone && r.apiKey));
}

export async function sendWhatsApp(message: string): Promise<{ sent: boolean }> {
  const recipients = getRecipients();
  if (recipients.length === 0) {
    console.warn("WHATSAPP_RECIPIENTS not set — WhatsApp message skipped.");
    return { sent: false };
  }

  let anySent = false;
  for (const { phone, apiKey } of recipients) {
    const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(message)}&apikey=${encodeURIComponent(apiKey)}`;
    try {
      const res = await fetch(url);
      if (res.ok) {
        anySent = true;
      } else {
        console.error(`CallMeBot send failed for ${phone}: ${res.status} ${await res.text()}`);
      }
    } catch (err) {
      console.error(`CallMeBot send failed for ${phone}:`, err);
    }
  }
  return { sent: anySent };
}
