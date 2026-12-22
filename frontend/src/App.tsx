import { Layout } from "./components/Layout";
import { ToastProvider } from "./context/ToastContext";
import { WorkstationProvider, useWorkstation } from "./context/WorkstationContext";
import { DiagnosePage } from "./pages/DiagnosePage";
import { Icd10CatalogPage } from "./pages/Icd10CatalogPage";
import { ReportHistoryPage } from "./pages/ReportHistoryPage";

function AppContent() {
  const { activeTab } = useWorkstation();

  return (
    <Layout>
      {activeTab === "history" ? (
        <ReportHistoryPage />
      ) : activeTab === "icd10" ? (
        <Icd10CatalogPage />
      ) : (
        <DiagnosePage />
      )}
    </Layout>
  );
}

export function App() {
  return (
    <ToastProvider>
      <WorkstationProvider>
        <AppContent />
      </WorkstationProvider>
    </ToastProvider>
  );
}

export default App;
