import { AuthForm } from './components/AuthForm';
import { WorkspaceDashboard } from './components/WorkspaceDashboard';
import { AuthProvider, useAuth } from './context/AuthContext';

function AppContent() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-400 flex items-center justify-center text-sm">
        Loading your workspace session...
      </div>
    );
  }

  return user ? <WorkspaceDashboard /> : <AuthForm />;
}

function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

export default App;
