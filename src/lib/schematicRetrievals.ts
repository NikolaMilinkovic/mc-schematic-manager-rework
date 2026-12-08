import { popupMessage } from "./popupMessage";
import {
  parsePersonalMetadata,
  personalRequest,
  personalSessionCurrent,
  useSchematicPersonalStore,
  type PersonalSession,
} from "../store/schematic_personal_store";

// Start the budget before retrieval; server issuance happens later. Nothing persists.
export const RETRIEVAL_RECEIPT_LIFETIME_MS = 10 * 60 * 1000;
let warnedSession: PersonalSession | null = null;

function warn(session: PersonalSession, uncertain: boolean) {
  if (!personalSessionCurrent(session) || warnedSession?.scope === session.scope &&
      warnedSession.key === session.key && warnedSession.credential === session.credential) return;
  warnedSession = session;
  popupMessage(uncertain ? "Copied. Usage recording could not be confirmed." : "Copied. Usage could not be recorded.", "warning");
}

/** Independent of the card/row's mount, selection and retrieval cancellation. */
export async function recordSchematicRetrieval(session: PersonalSession, schematicId: string,
  receipt: string | null, expiresAt: number): Promise<void> {
  let uncertain = false;
  try {
    if (!personalSessionCurrent(session) || useSchematicPersonalStore.getState().capability !== "supported") return;
    if (!receipt || !/^[A-Za-z0-9_-]{43}$/.test(receipt)) { warn(session, false); return; }
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!personalSessionCurrent(session)) return;
      const remaining = expiresAt - Date.now();
      if (remaining <= 0) break;
      let retry = false;
      try {
        const response = await personalRequest<string>(session, `/schematics/${schematicId}/retrievals`, "POST", { receipt },
          { timeoutMs: Math.min(5000, remaining), responseType: "text" });
        if (!personalSessionCurrent(session)) return;
        if (response.status >= 200 && response.status < 300) {
          let data: unknown;
          try { data = JSON.parse(response.data ?? ""); } catch { /* Unreadable success may already have committed. */ }
          if (!parsePersonalMetadata(data) || (data as { schematic_id?: string }).schematic_id !== schematicId) {
            warn(session, true); return;
          }
          useSchematicPersonalStore.getState().merge([data]);
          return;
        }
        retry = response.status === 429 || response.status >= 500;
        uncertain ||= response.status >= 500;
      } catch {
        if (!personalSessionCurrent(session)) return;
        uncertain = true;
        retry = true;
      }
      if (!retry || attempt === 1 || Date.now() + 500 >= expiresAt) break;
      await new Promise<void>((resolve) => setTimeout(resolve, 500));
    }
    warn(session, uncertain);
  } catch {
    // Optional tracking must never become a clipboard failure or unhandled rejection.
    warn(session, true);
  }
}
