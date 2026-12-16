import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import '@fontsource/barlow-semi-condensed/latin-800.css';
import '@howieszn/tokens/web.css';
import './system.css';
import './foundation.css';
import './styles.css';
import './draft-room.css';
import { App } from './App.tsx';

const root = createRoot(document.getElementById('root')!);
if (import.meta.env.DEV && window.location.pathname === '/design-system') {
  void import('./DesignSystem.tsx').then(({ DesignSystem }) => root.render(<StrictMode><DesignSystem /></StrictMode>));
} else {
  root.render(<StrictMode><App /></StrictMode>);
}
