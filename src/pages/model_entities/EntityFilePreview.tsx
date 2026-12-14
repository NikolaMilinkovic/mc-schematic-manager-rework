import { useEffect, useState } from "react";
import { Alert, Button, Stack, Text } from "@mantine/core";

function previewKind(name: string, media?: string) {
  if (media === "image/png" || /\.png$/i.test(name)) return "image";
  if (media === "text/plain" || /\.(json|bbmodel|txt|lang|mcfunction)$/i.test(name)) return "text";
  if (media === "audio/ogg" || /\.ogg$/i.test(name)) return "audio";
  return "unsupported";
}
export default function EntityFilePreview({ name, load, size, media }: { name: string; size: number; media?: string; load: (signal: AbortSignal) => Promise<Blob> }) {
  const [result, setResult] = useState<{ url?: string; text?: string; error?: string } | null>(null);
  const kind = previewKind(name, media);
  const limit = kind === "text" ? 1024 * 1024 : kind === "image" ? 8 * 1024 * 1024 : 10 * 1024 * 1024;
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    if (kind === "unsupported" || size > limit) return;
    void load(controller.signal).then(async blob => {
      if (blob.size > limit) throw new Error("File is too large for an inline preview.");
      if (kind === "text") {
        const text = await blob.text();
        if (!controller.signal.aborted) setResult({ text });
      } else {
        if (kind === "image") {
          const bytes = new DataView(await blob.slice(0, 24).arrayBuffer());
          if (bytes.byteLength < 24 || bytes.getUint32(0) !== 0x89504e47 || bytes.getUint32(4) !== 0x0d0a1a0a || bytes.getUint32(16) * bytes.getUint32(20) > 16000000) throw new Error("PNG preview exceeds image limits or is invalid.");
        }
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(new Blob([blob], { type: kind === "image" ? "image/png" : "audio/ogg" }));
        setResult({ url });
      }
    }).catch(error => { if (!controller.signal.aborted) setResult({ error: error.message }); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [kind, limit, load, size]);
  const [zoom, setZoom] = useState(false);
  if (kind === "unsupported" || size > limit) return <Text c="dimmed">No inline preview for this file. Original bytes are preserved.</Text>;
  if (!result) return <div className="entity-files__content" aria-busy="true" />;
  if (result.error) return <Alert color="red">{result.error}</Alert>;
  return <Stack gap="xs" className="entity-files__content">
    {kind === "text" && <pre className="entity-files__text">{result.text}</pre>}
    {kind === "image" && <><Button size="xs" variant="subtle" className="ui-button-template ui-button-template--surface" onClick={() => setZoom(!zoom)}>{zoom ? "Fit image" : "Pixel view"}</Button><div className={`entity-files__image${zoom ? " entity-files__image--pixel" : ""}`}><img src={result.url} alt={name} /></div></>}
    {kind === "audio" && <audio controls src={result.url} aria-label={name} />}
  </Stack>;
}
