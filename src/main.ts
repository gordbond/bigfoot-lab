import './style.css';
import { renderCapabilityApp } from './capability/ui';
import { registerServiceWorker } from './capability/swState';

const root = document.getElementById('app');
if (root) renderCapabilityApp(root);
registerServiceWorker();
document.getElementById('diag')?.remove();
