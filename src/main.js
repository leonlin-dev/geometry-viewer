import './styles/viewer.css';
import './styles/drag-drop.css';
import './styles/frames-inspector.css';
import { createGeometryViewerApp } from './app/createGeometryViewerApp.js';

createGeometryViewerApp({
    title: 'Geometry Viewer',
    variantLabel: 'Dataset:',
    tagStyles: {
        mesh: '#1976d2',
        nurbs: '#0288d1',
        frames: '#00897b',
        audit: '#7b1fa2',
        surface: '#e65100'
    }
});
