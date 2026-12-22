import './ui/style.css';
import { App } from './app';

const app = new App(document.querySelector<HTMLCanvasElement>('#board')!, document.querySelector<HTMLElement>('#ui')!);
if (new URLSearchParams(location.search).has('debug')) (window as unknown as { pawnch: App }).pawnch = app;
app.start();
