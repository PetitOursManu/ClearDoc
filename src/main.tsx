import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import './index.css';
import App from './App.tsx';
import { AdminLogin } from './pages/AdminLogin.tsx';
import { PayslipMap } from './pages/PayslipMap.tsx';
import { InteractivePayslip } from './pages/InteractivePayslip.tsx';
import { CompanyDocuments } from './pages/CompanyDocuments.tsx';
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
              <Route path="/" element={<App />} />
              <Route path="/explications" element={<App />} />
              <Route path="/fiche-de-paie" element={<InteractivePayslip />} />
              <Route path="/documents" element={<CompanyDocuments />} />
              <Route path="/admin/login" element={<AdminLogin />} />
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<AdminDashboard />} />
                <Route path="explications" element={<AdminExplanations />} />
                <Route path="payslip-map" element={<PayslipMap />} />
                <Route path="pdf-manager" element={<AdminPdfManager />} />
                <Route path="comptes" element={<AccountsAdmin />} />
                <Route path="site" element={<SiteSettingsPage />} />
                <Route path="journal" element={<LoginJournal />} />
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
