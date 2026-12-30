import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './index.css';

const isDesktopApp = Boolean((window as unknown as { mx13Desktop?: { isDesktop?: boolean } }).mx13Desktop?.isDesktop);
if ('serviceWorker' in navigator && window.location.protocol !== 'file:' && !isDesktopApp) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
