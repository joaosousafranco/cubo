import './ui/styles/global.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './ui/app/App';
import { AppBindings } from './ui/app/AppBindings';
import { AppProviders } from './ui/app/AppProviders';
import { browserThemeEnvironment } from './ui/theme/Theme';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <AppProviders bindings={AppBindings} theme={browserThemeEnvironment()}>
        <App reload={() => window.location.reload()} />
      </AppProviders>
    </StrictMode>,
  );
}
