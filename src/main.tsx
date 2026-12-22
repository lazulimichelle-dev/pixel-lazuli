import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        void registration.update().catch(() => {});
      })
      .catch((error) => {
        console.error('Não foi possível ativar o modo instalável:', error);
      });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
