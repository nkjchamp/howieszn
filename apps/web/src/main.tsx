import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@howieszn/tokens/web.css';
import './styles.css';
import './draft-room.css';
import { App } from './App.tsx';
import { SeasonApp } from './season/SeasonApp.tsx';
import './season/season.css';

createRoot(document.getElementById('root')!).render(<StrictMode>{/^\/season\/?$/.test(location.pathname) ? <SeasonApp /> : <App />}</StrictMode>);
