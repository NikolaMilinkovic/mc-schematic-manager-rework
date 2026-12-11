import { Button } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import { IconArrowsExchange } from "@tabler/icons-react";
import { usePlatformStore } from "../../store/platform_store";
import { useWorkspaceView } from "../../store/workspace_view_store";

export default function WorkspaceViewToggle() {
  const enabled = usePlatformStore((state) => state.projectsEnabled);
  const { legacy, toggle } = useWorkspaceView();
  const navigate = useNavigate();
  if (!enabled) return null;
  return (
    <Button
      variant="subtle"
      size="xs"
      className="ui-button-template ui-button-template--surface"
      leftSection={<IconArrowsExchange size={16} />}
      onClick={() => {
        toggle();
        navigate("/library");
      }}
    >
      {legacy ? "Show experimental workspace" : "Show previous schematic view"}
    </Button>
  );
}
