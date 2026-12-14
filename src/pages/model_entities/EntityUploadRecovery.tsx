import { useEffect, useState } from "react";
import { Alert, Button, FileButton, Group, Stack, Text } from "@mantine/core";
import { digest, selectFiles, type SelectedFile } from "./entityFiles";
import { modelRequest, getModelEntity } from "./modelEntityApi";
import { platformIdentity } from "../../store/platform_store";

type Pending = { upload_id: string; filename: string; size: number; sha256: string; role: string; path: string; state: string };
export default function EntityUploadRecovery({ assetId, onChanged, onResume }: {
  assetId: string; onChanged: () => void; onResume: (job: SelectedFile) => void;
}) {
  const [uploads, setUploads] = useState<Pending[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [identity] = useState(platformIdentity);
  useEffect(() => {
    let canceled = false;
    void modelRequest(`/model-entities/${assetId}/uploads`).then(data => {
      const rows = (data as { uploads: Pending[] }).uploads;
      if (!Array.isArray(rows)) throw new Error("Invalid unfinished-upload response.");
      if (!canceled) setUploads(rows);
    }).catch(error => { if (!canceled) setError(error.message); });
    return () => { canceled = true; };
  }, [assetId]);
  async function act(upload: Pending, mode: "attach" | "cancel" | "resume", file?: File | null) {
    setBusy(true); setError(null);
    try {
      if (mode === "resume" && file) {
        if (file.size !== upload.size || await digest(file) !== upload.sha256) throw new Error("Reselect the original file with matching bytes.");
        if (identity !== platformIdentity()) return;
        const [job] = selectFiles([file]);
        onResume({ ...job, uploadId: upload.upload_id, sha256: upload.sha256, role: upload.role, path: upload.path, intent: {} });
      } else if (mode === "attach") {
        const current = await getModelEntity(assetId);
        await modelRequest(`/asset-uploads/${upload.upload_id}/attach`, "POST", { expected_revision: current.revision }, { "Idempotency-Key": crypto.randomUUID() });
        if (identity === platformIdentity()) onChanged();
      } else {
        await modelRequest(`/asset-uploads/${upload.upload_id}`, "DELETE");
        if (identity === platformIdentity()) onChanged();
      }
    } catch (error) { if (identity === platformIdentity()) setError(error instanceof Error ? error.message : "Could not recover upload."); }
    finally { if (identity === platformIdentity()) setBusy(false); }
  }
  return <>{error && <Alert color="red" role="alert">{error}</Alert>}{uploads.length > 0 && <Alert title="Unfinished uploads"><Stack gap="xs">{uploads.map(upload => <Group key={upload.upload_id} justify="space-between"><Text size="sm">{upload.filename} · {upload.state}</Text><Group gap="xs">
    {upload.state === "stored" ? <Button size="xs" variant="subtle" className="ui-button-template ui-button-template--surface" disabled={busy} onClick={() => void act(upload, "attach")}>Attach stored file</Button> : <FileButton onChange={file => { if (file) void act(upload, "resume", file); }}>{props => <Button {...props} size="xs" variant="subtle" className="ui-button-template ui-button-template--surface" disabled={busy}>Reselect original file</Button>}</FileButton>}
    <Button size="xs" variant="subtle" className="ui-button-template ui-button-template--surface" disabled={busy} onClick={() => void act(upload, "cancel")}>Cancel upload</Button>
  </Group></Group>)}</Stack></Alert>}</>;
}
