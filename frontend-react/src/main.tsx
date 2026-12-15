import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { EmbedView } from './components/EmbedView';
import { ShareView } from './components/ShareView';
import { loadBrand } from './lib/theme';
import './index.css';
import './i18n';

const embedMatch = /^\/embed\/(emb_[A-Za-z0-9_-]{10,64})\/?$/.exec(window.location.pathname);
const shareMatch = /^\/share\/([A-Za-z0-9_-]{20,128})\/?$/.exec(window.location.pathname);

if (!embedMatch && !shareMatch) loadBrand();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {embedMatch ? <EmbedView embedId={embedMatch[1]} /> : shareMatch ? <ShareView token={shareMatch[1]} /> : <App />}
  </React.StrictMode>,
);
