import React, { lazy, useState } from 'react';
import { useApp } from './context/AppContext';
import Sidebar from './components/layout/Sidebar';
import Navbar from './components/layout/Navbar';
import LandingPage from './pages/LandingPage';
import FloatingChatbot from './components/common/FloatingChatbot';
import DeferredContent from './components/common/DeferredContent';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const BatteryHealth = lazy(() => import('./pages/BatteryHealth'));
const BatteryAnomalies = lazy(() => import('./pages/BatteryAnomalies'));
const DataIngestion = lazy(() => import('./pages/DataIngestion'));
const Vehicle = lazy(() => import('./pages/Vehicle'));
const Insights = lazy(() => import('./pages/Insights'));
const Charging = lazy(() => import('./pages/Charging'));
const Settings = lazy(() => import('./pages/Settings'));
const Help = lazy(() => import('./pages/Help'));
const SignIn = lazy(() => import('./pages/SignIn'));
const AddVehicleModal = lazy(() => import('./components/common/AddVehicleModal'));

export default function App() {
  const { currentTab, setCurrentTab, isAuthenticated, authChecked, isAddVehicleModalOpen } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [hasOpenedVehicleModal, setHasOpenedVehicleModal] = useState(false);
  if (isAddVehicleModalOpen && !hasOpenedVehicleModal) setHasOpenedVehicleModal(true);

  if (!authChecked) {
    return <main className="p-6" role="status">Checking your session&hellip;</main>;
  }
  if (currentTab === 'signin' || currentTab === 'register') {
    return <DeferredContent label="sign-in form"><SignIn initialMode={currentTab} /></DeferredContent>;
  }
  if (!isAuthenticated || currentTab === 'landing') return <LandingPage />;

  const renderActivePage = () => {
    switch (currentTab) {
      case 'dashboard':
        return <Dashboard />;
      case 'anomalies':
        return <BatteryAnomalies />;
      case 'analysis':
        return <BatteryHealth />;
      case 'upload':
      case 'ingestion':
        return <DataIngestion />;
      case 'charging':
        return <Charging />;
      case 'vehicle':
        return <Vehicle />;
      case 'history':
      case 'predictions':
      case 'insights':
        return <Insights initialTab={currentTab === 'history' || currentTab === 'predictions' ? 'analyses' : 'overview'} />;
      case 'settings':
        return <Settings />;
      case 'help':
        return <Help />;
      default:
        return <Dashboard />;
    }
  };

  return (
    <div className="min-h-screen bg-background font-body-md text-on-surface flex">
      {/* Sidebar navigation */}
      <Sidebar mobileOpen={mobileMenuOpen} setMobileOpen={setMobileMenuOpen} />

      {/* Main content wrapper */}
      <div className="md:pl-64 flex flex-col flex-1 min-h-screen">
        <Navbar onOpenMobileMenu={() => setMobileMenuOpen(true)} />

        <main className="w-full pt-20 px-space-md md:px-margin-desktop py-space-xl pb-24 md:pb-space-xl max-w-[1600px] mx-auto flex-1">
          <DeferredContent key={currentTab} label="page">{renderActivePage()}</DeferredContent>
        </main>
      </div>

      <nav aria-label="Quick navigation" className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-surface-container-lowest border-t border-surface-container-highest/60 flex">
        {[
          ['dashboard', 'Dashboard', 'speed'],
          ['anomalies', 'Anomalies', 'warning'],
          ['analysis', 'SOH & RUL', 'battery_charging_full'],
          ['ingestion', 'Ingestion', 'upload_file'],
          ['charging', 'Charging', 'ev_station'],
          ['insights', 'Insight', 'insights']
        ].map(([id, label, icon]) => (
          <button key={id} onClick={() => setCurrentTab(id)} aria-current={currentTab === id ? 'page' : undefined}
            className={`flex-1 flex flex-col items-center py-2 text-[11px] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${currentTab === id ? 'text-primary font-semibold' : 'text-on-surface-variant'}`}>
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">{icon}</span>{label}</button>))}
      </nav>

      {/* Global Modals & Floating Tools */}
      {(isAddVehicleModalOpen || hasOpenedVehicleModal) && (
        <DeferredContent label="vehicle form"><AddVehicleModal /></DeferredContent>
      )}
      <FloatingChatbot />
    </div>
  );
}
