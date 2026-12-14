import { useEffect, useState } from "react";
import { Modal, type ModalProps } from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";

/** A closed first frame lets conditionally mounted dialogs enter like Upload. */
export default function AnimatedModal({ opened, transitionProps, ...props }: ModalProps) {
  const [visible, setVisible] = useState(false);
  const reduced = useReducedMotion();
  useEffect(() => {
    const frame = requestAnimationFrame(() => setVisible(opened));
    return () => cancelAnimationFrame(frame);
  }, [opened]);
  return <Modal {...props} opened={opened && visible} transitionProps={{
    transition: "fade-down", duration: 200, ...transitionProps,
    ...(reduced ? { duration: 0 } : {}),
  }} />;
}
