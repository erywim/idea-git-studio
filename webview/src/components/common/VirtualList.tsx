import React, { useEffect, useRef, useState } from 'react';

interface VirtualListProps<T> {
  items: T[];
  rowHeight: number;
  overscan?: number;
  renderRow: (item: T, index: number) => React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  scrollToIndex?: number;
  scrollToken?: number;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
}

export function VirtualList<T>({
  items,
  rowHeight,
  overscan = 12,
  renderRow,
  footer,
  className,
  scrollToIndex,
  scrollToken,
  onKeyDown,
}: VirtualListProps<T>): React.ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(400);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }
    const update = () => setViewportHeight(el.clientHeight || 400);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (scrollToIndex === undefined || scrollToIndex < 0 || !containerRef.current) {
      return;
    }
    const el = containerRef.current;
    const top = scrollToIndex * rowHeight;
    const bottom = top + rowHeight;
    if (top < el.scrollTop || bottom > el.scrollTop + el.clientHeight) {
      const nextTop = Math.max(0, top - Math.floor(el.clientHeight / 3));
      el.scrollTop = nextTop;
      setScrollTop(el.scrollTop);
    }
  }, [scrollToIndex, scrollToken, rowHeight]);

  const totalHeight = items.length * rowHeight;
  const startIndex = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const visibleCount = Math.ceil(viewportHeight / rowHeight) + overscan * 2;
  const endIndex = Math.min(items.length, startIndex + visibleCount);

  const visibleItems: React.ReactNode[] = [];
  for (let i = startIndex; i < endIndex; i++) {
    visibleItems.push(renderRow(items[i], i));
  }

  return (
    <div
      ref={containerRef}
      className={className}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      style={{ overflowY: 'auto', overflowX: 'hidden', flex: 1, outline: 'none' }}
    >
      <div style={{ height: totalHeight, position: 'relative', width: '100%' }}>
        <div
          style={{
            position: 'absolute',
            top: startIndex * rowHeight,
            left: 0,
            right: 0,
          }}
        >
          {visibleItems}
        </div>
      </div>
      {footer}
    </div>
  );
}
