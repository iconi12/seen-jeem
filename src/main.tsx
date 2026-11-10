import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import './platform/styles/global.css';

const container = document.getElementById('root');
if (!container) throw new Error('#root not found');

createRoot(container).render(
  <StrictMode>
    {/* v7_startTransition: when the next page is still downloading (see
        platform/lib/lazyPage.ts), keep the current one on screen instead of
        flashing an empty one. */}
    <BrowserRouter basename={import.meta.env.BASE_URL} future={{ v7_startTransition: true }}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
