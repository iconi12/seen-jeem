import { Navigate, Route, Routes } from 'react-router-dom';
import { HubPage } from '@platform/pages/HubPage';
import { seenJeemRoutes } from '@games/seen-jeem/routes';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<HubPage />} />
      {seenJeemRoutes}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
