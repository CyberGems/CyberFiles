import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { TrayPinTip } from './TrayPinTip';
import './tray-pin.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TrayPinTip />
  </StrictMode>,
);
