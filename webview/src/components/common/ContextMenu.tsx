import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type ContextMenuEntry =
  | { type: 'separator' }
  | {
      type?: 'item';
      id: string;
      label: string;
      shortcut?: string;
      icon?: React.ReactNode;
      disabled?: boolean;
      danger?: boolean;
      onClick: () => void;
    };

export interface ContextMenuState {
  x: number;
  y: number;
  items: ContextMenuEntry[];
}

interface ContextMenuProps {
  menu: ContextMenuState | null;
  onClose: () => void;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({ menu, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!menu || !ref.current) {
      return;
    }
    const rect = ref.current.getBoundingClientRect();
    const left = Math.max(6, Math.min(menu.x, window.innerWidth - rect.width - 8));
    const top = Math.max(6, Math.min(menu.y, window.innerHeight - rect.height - 8));
    setPos({ left, top });
  }, [menu]);

  useEffect(() => {
    if (!menu) {
      return;
    }
    const handlePointer = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('mousedown', handlePointer, true);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('mousedown', handlePointer, true);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('blur', onClose);
    };
  }, [menu, onClose]);

  if (!menu) {
    return null;
  }

  return createPortal(
    <div
      ref={ref}
      className="ig-ctx-menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {menu.items.map((item, idx) => {
        if (item.type === 'separator') {
          return <div key={`sep-${idx}`} className="ig-ctx-sep" />;
        }
        return (
          <button
            key={item.id}
            type="button"
            disabled={item.disabled}
            className={`ig-ctx-item${item.danger ? ' danger' : ''}`}
            onClick={() => {
              onClose();
              item.onClick();
            }}
          >
            {item.icon && <span style={{ display: 'inline-flex', width: 15 }}>{item.icon}</span>}
            <span className="ig-ctx-item-label">{item.label}</span>
            {item.shortcut && <span className="ig-ctx-item-shortcut">{item.shortcut}</span>}
          </button>
        );
      })}
    </div>,
    document.body
  );
};
