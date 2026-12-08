import { Text } from "@mantine/core";
import { useState } from "react";
import AppModal from "../../../../components/appModal/AppModal";
import {
  useCollectionsStore,
  type Collection,
} from "../../../../store/collections_store";
import AddCollection from "./AddCollection";

export default function AddCollectionModal({
  opened,
  onClose,
  onSuccess,
  parentId,
  parentName,
}: {
  opened: boolean;
  onClose: () => void;
  onSuccess?: (collection?: Collection) => void;
  parentId?: string | null;
  parentName?: string;
}) {
  const [busy, setBusy] = useState(false);
  const submitting = useCollectionsStore((state) => state.isSubmitting);

  return (
    <AppModal
      opened={opened}
      onClose={onClose}
      title="New Collection"
      busy={busy || submitting}
    >
      {parentName && (
        <Text c="var(--text-secondary)" mb="md">
          Inside {parentName}
        </Text>
      )}
      {opened && (
        <AddCollection
          parentId={parentId}
          onSuccess={onSuccess}
          onSubmittingChange={setBusy}
        />
      )}
    </AppModal>
  );
}
