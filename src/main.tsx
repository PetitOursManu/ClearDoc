import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import '@fontsource/nunito/400.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/700.css';
import '@fontsource/fredoka/500.css';
import '@fontsource/fredoka/600.css';
import '@fontsource/merriweather/400.css';
import '@fontsource/playfair-display/600.css';
import '@fontsource/caveat/500.css';
import '@fontsource/lexend/400.css';
import './index.css';
import App from './App.tsx';
import { AdminLogin } from './pages/AdminLogin.tsx';
import { PayslipMap } from './pages/PayslipMap.tsx';
import { InteractivePayslip } from './pages/InteractivePayslip.tsx';
import { Home } from './pages/Home.tsx';
import { InfoPage } from './pages/InfoPage.tsx';
import { AdminInfoBlocks } from './pages/admin/AdminInfoBlocks.tsx';
import { BackupPage } from './pages/admin/BackupPage.tsx';
import { AgentSettingsPage } from './pages/admin/AgentSettingsPage.tsx';
import { AdminPdfManager } from './pages/AdminPdfManager.tsx';
import { VideoGenerator } from './pages/admin/VideoGenerator.tsx';
import { KosmyBoardSettings } from './pages/admin/KosmyBoardSettings.tsx';
import { AccountSettings } from './pages/admin/AccountSettings.tsx';
import { AccountsAdmin } from './pages/admin/AccountsAdmin.tsx';
import { AdminDashboard } from './pages/admin/AdminDashboard.tsx';
import { AdminExplanations } from './pages/admin/AdminExplanations.tsx';
import { SiteSettingsPage } from './pages/admin/SiteSettingsPage.tsx';
import { LoginJournal } from './pages/admin/LoginJournal.tsx';
import { AdminLayout } from './components/admin/AdminLayout.tsx';
import { AgentWidget } from './components/AgentWidget.tsx';
import { LanguageProvider } from './contexts/LanguageContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { AuthProvider } from './contexts/AuthContext';
import { StructureProvider } from './contexts/StructureContext';
import { SiteSettingsProvider } from './contexts/SiteSettingsContext';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <SiteSettingsProvider>
        <LanguageProvider>
          <AuthProvider>
            <StructureProvider>
            <Routes>
              {/* Cleary est posée une seule fois : la discussion continue d'une page à l'autre. */}
              <Route element={<><Outlet /><AgentWidget /></>}>
                <Route path="/" element={<Home />} />
                <Route path="/explications" element={<App />} />
                <Route path="/fiche-de-paie" element={<InteractivePayslip />} />
                <Route path="/informations" element={<InfoPage />} />
              </Route>
              <Route path="/documents" element={<Navigate to="/informations" replace />} />
              <Route path="/admin/login" element={<AdminLogin />} />
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<AdminDashboard />} />
                <Route path="explications" element={<AdminExplanations />} />
                <Route path="payslip-map" element={<PayslipMap />} />
                <Route path="pdf-manager" element={<AdminPdfManager />} />
                <Route path="informations" element={<AdminInfoBlocks />} />
                <Route path="comptes" element={<AccountsAdmin />} />
                <Route path="site" element={<SiteSettingsPage />} />
                <Route path="agent" element={<AgentSettingsPage />} />
                <Route path="journal" element={<LoginJournal />} />
                <Route path="sauvegarde" element={<BackupPage />} />
                <Route path="video-generator" element={<VideoGenerator />} />
                <Route path="kosmy-board" element={<KosmyBoardSettings />} />
                <Route path="compte" element={<AccountSettings />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </StructureProvider>
          </AuthProvider>
        </LanguageProvider>
        </SiteSettingsProvider>
      </ThemeProvider>
    </BrowserRouter>
  </StrictMode>
);
