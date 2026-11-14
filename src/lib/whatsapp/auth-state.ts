// Supabase-backed replacement for Baileys' useMultiFileAuthState: Vercel's
// filesystem is ephemeral between invocations, so the WhatsApp Web session
// (creds + signal key store) has to live in Postgres instead of local files.
// This is the exact session that was established by the one-time QR pairing
// in scripts/whatsapp-pair.ts — losing this row means re-pairing from
// scratch.
import { proto, initAuthCreds, BufferJSON } from "@whiskeysockets/baileys";
import type { AuthenticationCreds, AuthenticationState, SignalDataTypeMap } from "@whiskeysockets/baileys";
import { createAdminClient } from "@/lib/supabase/admin";

type KeyData = Record<string, Record<string, unknown>>;

function serialize(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, BufferJSON.replacer));
}

function deserialize<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  return JSON.parse(JSON.stringify(value), BufferJSON.reviver) as T;
}

// Named without a "use" prefix on purpose — it's not a React hook, and
// eslint-plugin-react-hooks treats any "use*" function as one.
export async function getSupabaseAuthState(): Promise<{
  state: AuthenticationState;
  saveCreds: () => Promise<void>;
}> {
  const supabase = createAdminClient();

  const { data } = await supabase.from("whatsapp_session").select("creds, keys").eq("id", 1).maybeSingle();

  const creds: AuthenticationCreds = deserialize(data?.creds, initAuthCreds());
  const keys: KeyData = deserialize(data?.keys, {});

  const persist = async () => {
    await supabase.from("whatsapp_session").upsert({
      id: 1,
      creds: serialize(creds),
      keys: serialize(keys),
      updated_at: new Date().toISOString(),
    });
  };

  return {
    state: {
      creds,
      keys: {
        get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
          const result: Record<string, SignalDataTypeMap[T]> = {};
          for (const id of ids) {
            let value = keys[type]?.[id];
            if (type === "app-state-sync-key" && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value as object);
            }
            if (value !== undefined) result[id] = value as SignalDataTypeMap[T];
          }
          return result;
        },
        set: async (data: { [K in keyof SignalDataTypeMap]?: Record<string, SignalDataTypeMap[K] | null> }) => {
          for (const category of Object.keys(data) as (keyof SignalDataTypeMap)[]) {
            keys[category] = keys[category] ?? {};
            for (const [id, value] of Object.entries(data[category] ?? {})) {
              if (value == null) delete keys[category][id];
              else keys[category][id] = value;
            }
          }
          await persist();
        },
      },
    },
    saveCreds: persist,
  };
}
