import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from './App';
import './CSS/main.css';
import { captureVerificationLink } from './lib/verification-link';

captureVerificationLink();

const root = document.getElementById('root');
if (!root) { throw new Error('Application root is missing'); }
createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
