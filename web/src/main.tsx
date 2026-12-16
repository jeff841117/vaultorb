import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {App} from './App.tsx';
import './styles.css';
import './scene/scene.css';
import './extra.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
