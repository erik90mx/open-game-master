import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/motor.css';
import './styles/menus.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/materiales.css';
import './styles/apariencia.css';
import { App } from './App.tsx';
import { vigilarImagenes } from './imagenes.ts';
import { vigilarVersion } from './recarga.ts';
import { Red } from './kit/Red.tsx';
import { aplicaTema } from '../puertos/tema.ts';

aplicaTema();
vigilarImagenes();
vigilarVersion();

const root = document.getElementById('root');
if (!root) throw new Error('Falta el contenedor root');

createRoot(root).render(
  <StrictMode>
    <Red>
      <App />
    </Red>
  </StrictMode>,
);
