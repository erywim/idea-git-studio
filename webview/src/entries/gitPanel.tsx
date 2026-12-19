import { createRoot } from 'react-dom/client';
import { GitPanelApp } from '../components/git/GitPanelApp';
import '../styles/tokens.css';
import '../styles/common.css';
import '../styles/diff.css';
import '../styles/gitPanel.css';

createRoot(document.getElementById('root')!).render(<GitPanelApp />);
