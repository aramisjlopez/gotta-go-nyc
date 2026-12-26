import '@fontsource-variable/atkinson-hyperlegible-next';
import './styles/tokens.css';
import { render } from 'preact';

const root = document.getElementById('app');
if (root) render(<p>Gotta Go NYC</p>, root);
