import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import Studio from './Studio.tsx';
import SagaPlay from './SagaPlay.tsx';
import './index.css';

// حالت حماسی: ?saga
const q = new URLSearchParams(location.search);
createRoot(document.getElementById('root')!).render(q.has('saga') ? <SagaPlay /> : q.has('classic') ? <App /> : <Studio />);
