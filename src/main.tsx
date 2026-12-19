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
import { LanguageProvider } from './contexts/LanguageContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { AuthProvider } from './contexts/AuthContext';
import { StructureProvider } from './contexts/StructureContext';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <LanguageProvider>
          <AuthProvider>
            <StructureProvider>
            <Routes>
              <Route path="/" element={<App />} />
              <Route path="/admin/login" element={<AdminLogin />} />
              <Route path="/admin/payslip-map" element={<PayslipMap />} />
              <Route path="/fiche-de-paie" element={<InteractivePayslip />} />
              <Route path="/documents" element={<CompanyDocuments />} />
              <Route path="/admin/pdf-manager" element={<AdminPdfManager />} />
              <Route path="/admin/video-generator" element={<VideoGenerator />} />
              <Route path="/admin/kosmy-board" element={<KosmyBoardSettings />} />
              <Route path="/admin/compte" element={<AccountSettings />} />
              <Route path="/admin/comptes" element={<AccountsAdmin />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </StructureProvider>
          </AuthProvider>
        </LanguageProvider>
      </ThemeProvider>
    </BrowserRouter>
  </StrictMode>
);
