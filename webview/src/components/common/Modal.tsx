import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { IconClose } from '../icons/IdeaIcons';

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({ open, title, onClose, footer, children }) => {
  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return createPortal(
    <div className="ig-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ig-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="ig-modal-header">
          <span>{title}</span>
          <button type="button" className="ig-icon-btn" onClick={onClose} title="关闭">
            <IconClose />
          </button>
        </div>
        <div className="ig-modal-body">{children}</div>
        {footer && <div className="ig-modal-footer">{footer}</div>}
      </div>
    </div>,
    document.body
  );
};
