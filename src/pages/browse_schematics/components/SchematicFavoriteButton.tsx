import { IconStar, IconStarFilled } from "@tabler/icons-react";
import { useSchematicPersonalStore, syncPersonalScope, personalSessionCurrent } from "../../../store/schematic_personal_store";
import type { Schematic } from "../../../store/schematic_store";
import { popupMessage } from "../../../lib/popupMessage";

export default function SchematicFavoriteButton({ schematic, disabled, className, hasPreview = false }: {
  schematic: Schematic; disabled: boolean; className: string; hasPreview?: boolean;
}) {
  const supported = useSchematicPersonalStore((state) => state.capability === "supported");
  const metadata = useSchematicPersonalStore((state) => state.metadata[schematic._id]);
  const pending = useSchematicPersonalStore((state) => state.pending.has(schematic._id));
  const uncertain = useSchematicPersonalStore((state) => state.uncertain.has(schematic._id));
  const blocked = useSchematicPersonalStore((state) => state.workspaceBlocked);
  if (!supported) return null;
  const label = `${metadata?.is_favorite ? "Remove" : "Add"} ${schematic.name} ${metadata?.is_favorite ? "from" : "to"} favorites`;
  return <button type="button" className={className} draggable={false}
    data-schematic-favorite={schematic._id} data-has-preview={hasPreview}
    aria-label={label} aria-pressed={metadata?.is_favorite ?? false}
    aria-busy={pending} disabled={disabled || blocked || pending || uncertain || !metadata}
    title={uncertain ? "Reload personal state to check this favorite" : !metadata ? "Reload schematics to check favorite state" : label}
    onPointerDown={(event) => event.stopPropagation()}
    onDoubleClick={(event) => event.stopPropagation()}
    onDragStart={(event) => { event.preventDefault(); event.stopPropagation(); }}
    onClick={async (event) => {
      event.preventDefault(); event.stopPropagation();
      if (disabled || blocked || pending || uncertain || !metadata || document.querySelector('[role="dialog"]')) return;
      const session = syncPersonalScope();
      const button = event.currentTarget;
      const list = button.closest<HTMLElement>("[data-schematic-list]");
      const path = window.location.pathname;
      const buttons = list ? [...list.querySelectorAll<HTMLButtonElement>("[data-schematic-favorite]")] : [];
      const index = buttons.indexOf(button);
      const nextId = buttons[index + 1]?.dataset.schematicFavorite;
      const previousId = buttons[index - 1]?.dataset.schematicFavorite;
      const result = await useSchematicPersonalStore.getState().setFavorite(schematic._id, !metadata.is_favorite);
      if (!personalSessionCurrent(session)) return;
      if (result.message) popupMessage(result.message, "warning");
      if (!result.success || !list || button.isConnected || path !== window.location.pathname) return;
      const finish = () => { observer.disconnect(); clearTimeout(timer); };
      const focus = () => {
        if (!list.isConnected || path !== window.location.pathname || !personalSessionCurrent(session)) { finish(); return; }
        if (list.getAttribute("aria-busy") === "true") return;
        const candidates = [...list.querySelectorAll<HTMLElement>("[data-schematic-id]")];
        (candidates.find((item) => item.dataset.schematicId === nextId) ??
          candidates.find((item) => item.dataset.schematicId === previousId) ?? candidates[0] ?? list).focus({ preventScroll: true });
        finish();
      };
      const observer = new MutationObserver(focus);
      observer.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-busy"] });
      const timer = setTimeout(finish, 20000);
      focus();
    }}>
    {metadata?.is_favorite ? <IconStarFilled size={18} /> : <IconStar size={18} />}
  </button>;
}
