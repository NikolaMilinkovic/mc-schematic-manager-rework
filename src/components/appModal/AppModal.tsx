import Modal from "../animatedModal/AnimatedModal";
import { Title, type ModalProps } from "@mantine/core";
import type { ReactNode } from "react";
import "./app-modal.scss";

type AppModalProps = {
  opened: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  busy?: boolean;
  closeLabel?: string;
  size?: ModalProps["size"];
  className?: string;
  transitionProps?: ModalProps["transitionProps"];
};

export default function AppModal({
  opened,
  onClose,
  title,
  children,
  busy = false,
  closeLabel,
  size,
  className,
  transitionProps,
}: AppModalProps) {
  return (
    <Modal
      opened={opened}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={
        <Title order={3} component="span" className="app-modal__title">
          {title}
        </Title>
      }
      centered
      radius="sm"
      size={size}
      transitionProps={transitionProps}
      closeOnClickOutside={!busy}
      closeOnEscape={!busy}
      closeButtonProps={{
        disabled: busy,
        "aria-label": closeLabel ?? `Close ${title.toLowerCase()}`,
      }}
      classNames={{
        root: ["app-modal", className].filter(Boolean).join(" "),
        content: "app-modal__content",
        header: "app-modal__header",
        title: "app-modal__title-slot",
        body: "app-modal__body",
      }}
    >
      {children}
    </Modal>
  );
}
