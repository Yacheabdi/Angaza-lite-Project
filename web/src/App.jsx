import { useAuth } from "./context/AuthContext.jsx";
import Login from "./components/Login.jsx";
import SetupWizard from "./components/SetupWizard.jsx";
import Dashboard from "./components/Dashboard.jsx";
export default function App() {
const { loading, setup, startupError, retryStartup, token } = useAuth();
if (startupError) {
return (
<div className="auth-page">
<div className="auth-card">
<h1>Angaza Lite</h1>
<p className="error">{startupError}</p>
<button className="btn" onClick={retryStartup}>Retry connection</button>
</div>
</div>
);
}
if (loading) {
return (
<div className="auth-page">
<div className="auth-card"><h1>Angaza</h1><p className="subtitle">Starting...</p></div>
</div>
);
}
if (!setup) return <SetupWizard />;
if (!token) return <Login />;
return <Dashboard />;
}