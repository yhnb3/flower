import React, { createContext, useContext } from "react";
import { Dialog as Modal } from "@base-ui/react/dialog";
import "./controls.css";

// Keep portals inside the themed shell, outside the filtered folder board.
export const OverlayContainer = createContext(null);

export function Dialog({
  open,
  onClose,
  container,
  title,
  children,
  className,
  ...popup
}) {
  const shell = useContext(OverlayContainer);
  return (
    <Modal.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      disablePointerDismissal
    >
      <Modal.Portal container={container ?? shell}>
        <Modal.Backdrop className="ui-backdrop" />
        <Modal.Popup className={`ui-dialog ${className}`} {...popup}>
          {title && <Modal.Title render={<h3 />}>{title}</Modal.Title>}
          {children}
        </Modal.Popup>
      </Modal.Portal>
    </Modal.Root>
  );
}
