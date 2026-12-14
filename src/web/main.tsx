import './ui/styles/global.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';

import { App } from './ui/app/App';
import { createOfficeStore } from './ui/app/AppBindings';
import i18n from './ui/i18n/i18n';
import { applyTheme, browserThemeEnvironment, storedTheme } from './ui/theme/Theme';

const theme = browserThemeEnvironment();
applyTheme(storedTheme(theme), theme);

const store = createOfficeStore();
store?.connect();
document.documentElement.lang = i18n.language;

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <App store={store} theme={theme} reload={() => window.location.reload()} />
      </I18nextProvider>
    </StrictMode>,
  );
}
