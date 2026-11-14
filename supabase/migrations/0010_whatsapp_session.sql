-- Holds the Baileys (WhatsApp Web) auth session for the self-notification
-- bot: creds + signal key store, serialized as JSON. This is equivalent to
-- being logged into the coach's personal WhatsApp account, so only the
-- service role may touch it — no policies are granted to anon/authenticated,
-- and RLS with no policies denies everyone else by default.
create table if not exists whatsapp_session (
  id int primary key default 1,
  creds jsonb,
  keys jsonb,
  updated_at timestamptz not null default now(),
  constraint whatsapp_session_singleton check (id = 1)
);

alter table whatsapp_session enable row level security;
