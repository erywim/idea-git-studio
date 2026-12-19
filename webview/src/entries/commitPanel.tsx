import { createRoot } from 'react-dom/client';
import { CommitPanelApp } from '../components/commit/CommitPanelApp';
import '../styles/tokens.css';
import '../styles/common.css';
import '../styles/commitPanel.css';

createRoot(document.getElementById('root')!).render(<CommitPanelApp />);
