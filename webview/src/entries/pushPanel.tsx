import { createRoot } from 'react-dom/client';
import { PushPanelApp } from '../components/push/PushPanelApp';
import '../styles/tokens.css';
import '../styles/common.css';
import '../styles/pushPanel.css';

createRoot(document.getElementById('root')!).render(<PushPanelApp />);
