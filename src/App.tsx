import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@platform/auth/AuthProvider';
import { AuthPage } from '@platform/auth/AuthPage';
import { RequireAuth } from '@platform/auth/RequireAuth';
import { HubPage } from '@platform/pages/HubPage';
import { GamesPage } from '@platform/pages/GamesPage';
import { AccountPage } from '@platform/pages/AccountPage';
import { AdminPage } from '@platform/pages/AdminPage';
import { CheckoutPage } from '@platform/pages/CheckoutPage';
import { CheckoutReturnPage } from '@platform/pages/CheckoutReturnPage';
import { LegalPage } from '@platform/pages/LegalPage';
import { ContactPage } from '@platform/pages/ContactPage';
import { CartProvider } from '@platform/cart/CartContext';
import { ScrollToTop } from '@platform/components/ScrollToTop';
import { RouteMeta } from '@platform/components/RouteMeta';
import { SiteWarmup } from '@platform/components/SiteWarmup';
import { seenJeemRoutes } from '@games/seen-jeem/routes';
import { huroofRoutes } from '@games/huroof/routes';
import { mafiaRoutes } from '@games/mafia/routes';

/**
 * Playing requires an account, so every route except the hub and the auth
 * pages sits behind RequireAuth. The hub stays public so a visitor can see
 * what the site is before signing up.
 */
export function App() {
  return (
    <AuthProvider>
      {/* Outside the routes: the basket badge is in the top bar of every
          screen, and a basket that reset on navigation would be useless. */}
      <CartProvider>
      <ScrollToTop />
      {/* The tab title and canonical link, per page. */}
      <RouteMeta />
      {/* Loads the category picker and its pictures in the background. */}
      <SiteWarmup />
      <Routes>
        <Route path="/" element={<HubPage />} />
        {/* Public. Somebody has to be able to fill a basket and SEE the
            total before they are asked to make an account; the order
            itself still requires one. */}
        <Route path="/checkout" element={<CheckoutPage />} />
        {/* Moyasar sends the customer here. Behind RequireAuth because
            confirming a payment means asking about somebody's order, and
            an order belongs to an account. */}
        <Route
          path="/checkout/return"
          element={
            <RequireAuth>
              <CheckoutReturnPage />
            </RequireAuth>
          }
        />
        {/* Public: the terms have to be readable before an account exists. */}
        <Route path="/terms" element={<LegalPage kind="terms" />} />
        <Route path="/privacy" element={<LegalPage kind="privacy" />} />
        {/* Public: anyone can write to us, signed in or not. */}
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/signin" element={<AuthPage mode="signin" />} />
        <Route path="/signup" element={<AuthPage mode="signup" />} />
        {/* Public: anyone can look through the games and set one up.
            Signing in is asked for when they press start. */}
        <Route path="/games" element={<GamesPage />} />
        <Route
          path="/account"
          element={
            <RequireAuth>
              <AccountPage />
            </RequireAuth>
          }
        />
        <Route
          path="/admin"
          element={
            <RequireAuth>
              <AdminPage />
            </RequireAuth>
          }
        />
        {seenJeemRoutes}
        {huroofRoutes}
        {mafiaRoutes}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </CartProvider>
    </AuthProvider>
  );
}

export { RequireAuth };
