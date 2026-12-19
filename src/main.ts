import './ui/styles.css';
import { App } from './app';
import { registerSW } from 'virtual:pwa-register';

const fill = document.getElementById('splash-fill');
const text = document.getElementById('splash-text');
if (fill) fill.style.width = '40%';
if (text) text.textContent = 'Weltkarte wird vorbereitet …';

const app = new App(document.getElementById('app')!);
(window as any).__wd = app;
app.showMenu();
if (fill) fill.style.width = '85%';

// Service Worker: offline spielbar nach dem ersten Laden
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  registerSW({
    immediate: true,
    onOfflineReady() { console.info('WORLD DOMINION ist jetzt offline spielbar.'); },
  });
}
