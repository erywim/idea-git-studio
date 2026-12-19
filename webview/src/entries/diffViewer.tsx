import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type {
  DiffLayoutMode,
  DiffNavigationPayload,
  DiffViewerToExtMessage,
  DiffWhitespaceMode,
  ExtToDiffViewerMessage,
} from '@protocol/messages';
import { GlobalTooltip } from '../components/common/GlobalTooltip';
import { IdeaDiffView } from '../components/diff/IdeaDiffView';
import { applyEditorThemeCss } from '../utils/editorTheme';
import { getVsCodeApi } from '../vscodeApi';
import '../styles/tokens.css';
import '../styles/common.css';
import '../styles/diff.css';

const vscode = getVsCodeApi();

const post = (msg: DiffViewerToExtMessage) => vscode.postMessage(msg);

const DiffViewerApp: React.FC = () => {
  const [nav, setNav] = useState<DiffNavigationPayload | null>(null);
  const [layout, setLayout] = useState<DiffLayoutMode>('side-by-side');

  useEffect(() => {
    const onMessage = (event: MessageEvent<ExtToDiffViewerMessage>) => {
      const msg = event.data;
      if (msg.type === 'loadDiff') {
        setNav(msg.payload);
        setLayout(msg.payload.layout);
      } else if (msg.type === 'editorThemeUpdated') {
        applyEditorThemeCss(msg.css);
      }
    };
    window.addEventListener('message', onMessage);
    post({ type: 'ready' });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  return (
    <>
      <IdeaDiffView
        diff={nav?.diff ?? null}
        layout={layout}
        files={nav?.files}
        activeFileIndex={nav?.activeIndex ?? 0}
        onChangeLayout={(next) => {
          setLayout(next);
          post({ type: 'changeLayout', layout: next });
        }}
        onChangeWhitespace={(mode: DiffWhitespaceMode) => post({ type: 'changeWhitespace', whitespaceMode: mode })}
        onSelectFile={(index) =>
          post({ type: 'selectFile', index, whitespaceMode: nav?.diff.whitespaceMode ?? 'none' })
        }
        onOpenSource={(filePath, line) => post({ type: 'openFile', path: filePath, line })}
        onOpenNativeDiff={() => post({ type: 'openNativeDiff' })}
        onHunkAction={(action, hunk) => post({ type: 'hunkAction', action, hunk })}
      />
      <GlobalTooltip />
    </>
  );
};

createRoot(document.getElementById('root')!).render(<DiffViewerApp />);
