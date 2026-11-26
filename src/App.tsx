import { Suspense, useEffect } from 'react';
import { Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@platform/auth/AuthProvider';
import { AuthPage } from '@platform/auth/AuthPage';
import { ForgotPasswordPage, ResetPasswordPage } from '@platform/auth/PasswordResetPages';
import { RequireAuth } from '@platform/auth/RequireAuth';
import { HubPage } from '@platform/pages/HubPage';
import { GamesPage } from '@platform/pages/GamesPage';
import { LegalPage } from '@platform/pages/LegalPage';
import { CookiesPage } from '@platform/pages/CookiesPage';
import { NotFoundPage } from '@platform/pages/NotFoundPage';
import { AboutPage } from '@platform/pages/AboutPage';
import { lazyPage, warmPages } from '@platform/lib/lazyPage';
import { ContactPage } from '@platform/pages/ContactPage';
import { CartProvider } from '@platform/cart/CartContext';
import { ScrollToTop } from '@platform/components/ScrollToTop';
import { RouteMeta } from '@platform/components/RouteMeta';
import { CookieNotice } from '@platform/components/CookieNotice';
import { SiteWarmup } from '@platform/components/SiteWarmup';
import { seenJeemRoutes } from '@games/seen-jeem/routes';
import { huroofRoutes } from '@games/huroof/routes';
import { mafiaRoutes } from '@games/mafia/routes';

// Not part of the first download (see lib/lazyPage.ts). The public pages
// above stay in it: they are what a first visit and a search engine see.
const AccountPage = lazyPage(() => import('@platform/pages/AccountPage').then((m) => m.AccountPage));
const CheckoutPage = lazyPage(() => import('@platform/pages/CheckoutPage').then((m) => m.CheckoutPage));
const CheckoutReturnPage = lazyPage(() =>
  import('@platform/pages/CheckoutReturnPage').then((m) => m.CheckoutReturnPage),
);
// Only the admin opens this, so nobody else downloads it at all.
const AdminPage = lazyPage(() => import('@platform/pages/AdminPage').then((m) => m.AdminPage), {
  warm: false,
});

/** Fetches the game screens and checkout once the page has settled. */
function PageWarmup() {
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 2000));
    const handle = idle(() => warmPages());
    return () => {
      if (window.cancelIdleCallback) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
  }, []);
  return null;
}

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
      {/* What is kept on the device — once, never over a game screen. */}
      <CookieNotice />
      {/* Loads the category picker and its pictures in the background. */}
      <SiteWarmup />
      <PageWarmup />
      {/* Shown only on a first visit straight to a page that is not in the
          first download (a game room link, the basket): nothing, on the
          page colour, for the moment it takes. Moving between pages keeps
          the current one up instead (v7_startTransition in main.tsx). */}
      <Suspense fallback={null}>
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
        {/* Public: where the answer to the notice is seen and changed. */}
        <Route path="/cookies" element={<CookiesPage />} />
        {/* Public: anyone can write to us, signed in or not. */}
        <Route path="/contact" element={<ContactPage />} />
        {/* Public: who runs the site, before anyone is asked to pay. */}
        <Route path="/about" element={<AboutPage />} />
        <Route path="/signin" element={<AuthPage mode="signin" />} />
        <Route path="/signup" element={<AuthPage mode="signup" />} />
        {/* «نسيت كلمة المرور»: ask for the link, then where the link lands. */}
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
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
        {/* An address the site does not have. The Worker answers it with a
            real 404 (src/worker/index.ts); this is what the visitor sees. */}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      </Suspense>
      </CartProvider>
    </AuthProvider>
  );
}

export { RequireAuth };
