import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { EmbedView } from './components/EmbedView';
import { loadBrand } from './lib/theme';
import './index.css';
import './i18n';

const embedMatch = /^\/embed\/(emb_[A-Za-z0-9_-]{10,64})\/?$/.exec(window.location.pathname);

if (!embedMatch) loadBrand();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{embedMatch ? <EmbedView embedId={embedMatch[1]} /> : <App />}</React.StrictMode>,
);
