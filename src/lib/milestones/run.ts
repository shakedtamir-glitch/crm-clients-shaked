import { parseISO, intervalToDuration, formatDuration, format } from "date-fns";
import { createAdminClient } from "@/lib/supabase/admin";
import { getValidGoogleAccess, createCalendarEvent } from "@/lib/google/calendar";
import { sendEmail } from "@/lib/email/resend";
import { milestoneEmailHtml } from "@/lib/email/milestone-email";
import { notifyAdmins, getAdminEmails } from "@/lib/notifications/create";
import { sendWhatsApp } from "@/lib/whatsapp/send";
import { clientProfileUrl } from "@/lib/utils";
import type { ClientOverview } from "@/lib/supabase/types";

function totalTimeSince(startDate: string) {
  const duration = intervalToDuration({ start: parseISO(startDate), end: new Date() });
  const formatted = formatDuration(duration, { format: ["years", "months", "days"] });
  return formatted || "Less than a day";
}

export async function runMilestoneCheck() {
  const supabase = createAdminClient();

  const { data: overviewRaw } = await supabase.from("client_overview").select("*");
  const clients = (overviewRaw ?? []) as ClientOverview[];

  const dueClients = clients.filter(
    (c) =>
      c.status === "active" &&
      c.current_month != null &&
      (c.last_milestone_month == null || c.current_month > c.last_milestone_month)
  );

  if (dueClients.length === 0) {
    return { processed: 0, notified: [] as string[] };
  }

  const adminEmails = await getAdminEmails(supabase);

  const googleAccess = await getValidGoogleAccess(supabase).catch((err) => {
    console.error("Google Calendar access unavailable:", err);
    return null;
  });

  const today = format(new Date(), "yyyy-MM-dd");
  const notified: string[] = [];

  for (const client of dueClients) {
    const month = client.current_month!;
    const totalMonths = client.total_months ?? null;
    const monthLabel = totalMonths ? `Month ${month} of ${totalMonths}` : `Month ${month}`;
    const profileUrl = clientProfileUrl(client.id);
    // A gap of more than one month means the cron missed one or more runs
    // (an interim month was never flagged as due) — only the latest month
    // gets a notification, so say so explicitly rather than looking like
    // nothing was missed.
    const skippedMonths = client.last_milestone_month != null ? month - client.last_milestone_month - 1 : 0;
    const gapNote = skippedMonths > 0 ? ` (jumped from Month ${client.last_milestone_month} — the cron may have missed ${skippedMonths} month${skippedMonths > 1 ? "s" : ""} in between)` : "";

    let emailSent = false;
    if (adminEmails.length > 0) {
      const result = await sendEmail({
        to: adminEmails,
        subject: `${client.full_name} – ${monthLabel}`,
        fromName: `${client.full_name} – ${monthLabel}`,
        html: milestoneEmailHtml({
          clientName: client.full_name,
          month,
          totalMonths,
          totalTime: client.start_date ? totalTimeSince(client.start_date) : "—",
          startDate: client.start_date ?? "—",
          program: client.program_type ?? "—",
          status: client.status,
          profileUrl,
        }),
      });
      emailSent = result.sent;
    }

    const whatsapp = await sendWhatsApp(
      `📅 ${client.full_name} just entered ${monthLabel} of coaching (${client.program_type ?? "—"}).${gapNote}\n${profileUrl}`
    );
    if (!whatsapp.sent) {
      await notifyAdmins(supabase, {
        type: "whatsapp_failed",
        title: `WhatsApp notification failed for ${client.full_name}`,
        body: "The milestone email still went out — check the WhatsApp pairing (npm run whatsapp:pair).",
        entityType: "client",
        entityId: client.id,
      });
    }

    let calendarEventId: string | null = null;
    if (googleAccess) {
      calendarEventId = await createCalendarEvent(googleAccess.accessToken, googleAccess.calendarId, {
        summary: `${client.full_name} – Month ${month}`,
        description: [
          `Start Date: ${client.start_date ?? "—"}`,
          `Current Month: Month ${month}`,
          `Program: ${client.program_type ?? "—"}`,
          client.notes ? `Notes: ${client.notes}` : null,
          `CRM profile: ${profileUrl}`,
        ]
          .filter(Boolean)
          .join("\n"),
        date: today,
      });
    }

    const { error: notifError } = await supabase.from("milestone_notifications").upsert(
      {
        client_id: client.id,
        month,
        email_sent: emailSent,
        calendar_event_id: calendarEventId,
      },
      { onConflict: "client_id,month" }
    );
    if (notifError) console.error(`Failed to record milestone_notifications for ${client.full_name}:`, notifError);

    const { error: monthError } = await supabase
      .from("clients")
      .update({ last_milestone_month: month })
      .eq("id", client.id);
    if (monthError) {
      // If this write fails, the next run will see the same client as still
      // due and re-send this same month's notification — log loudly since
      // that's exactly the duplicate-send this column exists to prevent.
      console.error(`Failed to advance last_milestone_month for ${client.full_name} — will re-notify next run:`, monthError);
    }

    await notifyAdmins(supabase, {
      type: "milestone",
      title: `${client.full_name} entered Month ${month}`,
      body: client.program_type ?? undefined,
      entityType: "client",
      entityId: client.id,
    });

    notified.push(`${client.full_name} → Month ${month}`);
  }

  return { processed: dueClients.length, notified };
}
