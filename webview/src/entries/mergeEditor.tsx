import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type {
  ExtToMergeEditorMessage,
  MergeEditorToExtMessage,
  MergeFilePayload,
} from '@protocol/messages';
import { GlobalTooltip } from '../components/common/GlobalTooltip';
import { ThreePaneMergeView } from '../components/merge/ThreePaneMergeView';
import { applyEditorThemeCss } from '../utils/editorTheme';
import { getVsCodeApi } from '../vscodeApi';
import '../styles/tokens.css';
import '../styles/common.css';
import '../styles/diff.css';
import '../styles/merge.css';

const vscode = getVsCodeApi();
const post = (msg: MergeEditorToExtMessage) => vscode.postMessage(msg);

const MergeEditorApp: React.FC = () => {
  const [payload, setPayload] = useState<MergeFilePayload | null>(null);

  useEffect(() => {
    const onMessage = (event: MessageEvent<ExtToMergeEditorMessage>) => {
      const msg = event.data;
      if (msg.type === 'loadMerge') {
        setPayload(msg.payload);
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
      <ThreePaneMergeView
        payload={payload}
        onSelectFile={(index) => post({ type: 'selectFile', index })}
        onSaveAndMarkResolved={(content, nextAfter) =>
          post({ type: 'saveAndMarkResolved', content, nextAfter })
        }
        onAcceptSide={(side) => post({ type: 'acceptSide', side })}
        onOpenVscodeMergeEditor={() => post({ type: 'openVscodeMergeEditor' })}
      />
      <GlobalTooltip />
    </>
  );
};

createRoot(document.getElementById('root')!).render(<MergeEditorApp />);
