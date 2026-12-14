import { useCallback } from "react";
import { useLocation, useNavigate, type Location } from "react-router-dom";
import { popupMessage } from "./popupMessage";

export const schematicPath = (id: string) =>
  `/library/schematics/${encodeURIComponent(id)}`;

export function schematicBackground(location: Location): Location | undefined {
  if (!/^\/library\/schematics\/[^/]+$/.test(location.pathname)) return;
  const background = location.state?.schematicBackground as Location | undefined;
  if (
    background &&
    (/^\/library(?:\/(?:collections\/[^/]+|favorites|frequently-used))?$/.test(background.pathname) ||
      /^\/projects\/[a-f\d]{24}\/schematics$/i.test(background.pathname))
  ) return background;
}

export function useOpenSchematicPreview() {
  const location = useLocation();
  const navigate = useNavigate();
  return useCallback(
    (id: string) => {
      navigate(schematicPath(id), { state: { schematicBackground: location } });
    },
    [location, navigate],
  );
}

export async function copySchematicLink(id: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(
      new URL(schematicPath(id), window.location.origin).href,
    );
  } catch {
    popupMessage("Failed to copy schematic link.", "error");
  }
}

export function loginReturnPath(state: unknown, search = ""): string {
  const path = (state as { returnTo?: unknown } | null)?.returnTo
    ?? new URLSearchParams(search).get("returnTo");
  return typeof path === "string" && (
    /^\/library\/schematics\/[^/?#]+$/.test(path) ||
    /^\/library\/models-entities(?:\/[a-f\d]{24})?$/i.test(path) ||
    /^\/projects\/[a-f\d]{24}\/models-entities$/i.test(path)
  )
    ? path
    : "/";
}
