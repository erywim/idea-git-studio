import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface PopoverProps {
  anchorEl: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  align?: 'left' | 'right';
  children: React.ReactNode;
}

export const Popover: React.FC<PopoverProps> = ({
  anchorEl,
  open,
  onClose,
  align = 'left',
  children,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!open || !anchorEl || !ref.current) {
      return;
    }
    const anchor = anchorEl.getBoundingClientRect();
    const pop = ref.current.getBoundingClientRect();
    let left = align === 'right' ? anchor.right - pop.width : anchor.left;
    left = Math.max(6, Math.min(left, window.innerWidth - pop.width - 8));
    let top = anchor.bottom + 4;
    if (top + pop.height > window.innerHeight - 8) {
      top = Math.max(6, anchor.top - pop.height - 4);
    }
    setPos({ left, top });
  }, [open, anchorEl, align]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target) || anchorEl?.contains(target)) {
        return;
      }
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, anchorEl, onClose]);

  if (!open || !anchorEl) {
    return null;
  }

  return createPortal(
    <div ref={ref} className="ig-popover" style={{ left: pos.left, top: pos.top }}>
      {children}
    </div>,
    document.body
  );
};
