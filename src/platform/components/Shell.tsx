import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ar } from '../lib/arabic';
import { BRAND_NAME } from '../brand';
import logoIcon from '../assets/logo-icon.png';
import logoIconLight from '../assets/logo-icon-light.png';
import { ThemeToggle } from './ThemeToggle';
import { PaymentMarks } from './PaymentMarks';
import './ui.css';

/** The brain mark and the wordmark, as in every header and footer. */
export function Logo({ to }: { to?: string }) {
  const inner = (
    <span className="plogo">
      <img className="plogo__mark theme-dark-only" src={logoIcon} alt="" width={32} height={32} />
      <img className="plogo__mark theme-light-only" src={logoIconLight} alt="" width={32} height={32} />
      <span className="plogo__text">{BRAND_NAME}</span>
    </span>
  );
  return to ? (
    <Link to={to} aria-label="الصفحة الرئيسية">
      {inner}
    </Link>
  ) : (
    inner
  );
}

export function SoundIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      <path d="M16 9l5 6M21 9l-5 6" />
    </svg>
  );
}

export function TopBar({ lead, children }: { lead?: ReactNode; children?: ReactNode }) {
  return (
    <header className="ptopbar">
      <Logo to="/" />
      {lead}
      <span className="ptopbar__spacer" />
      {children}
      <ThemeToggle />
    </header>
  );
}

export function Footer() {
  return (
    <footer className="pfooter">
      <div className="pfooter__start">
        <Logo />
        {/* The one-colour mark, drawn in the site's own colour rather than
            TikTok's, so it follows the light and dark themes. */}
        <a
          className="pfooter__social"
          href="https://www.tiktok.com/@ftnah5"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="حساب فطنة في تيك توك"
          title="تيك توك"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
            <path
              fill="currentColor"
              d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"
            />
          </svg>
        </a>
      </div>
      {/* In the middle: the ways to pay. */}
      <PaymentMarks />
      <div className="pfooter__end">
        <nav className="pfooter__links" aria-label="روابط">
          <Link className="pfooter__link" to="/about">
            من نحن
          </Link>
          <Link className="pfooter__link" to="/terms">
            الشروط
          </Link>
          <Link className="pfooter__link" to="/privacy">
            الخصوصية
          </Link>
          <Link className="pfooter__link" to="/cookies">
            ملفات الارتباط
          </Link>
          <Link className="pfooter__link" to="/contact">
            تواصل معنا
          </Link>
        </nav>
        <span className="pfooter__copy">
          {/* The address, spelled out on every page: the home page had it
              nowhere, and a search for «ftnah.com» found the legal pages
              instead. */}
          © {ar(new Date().getFullYear())} {BRAND_NAME} — <bdi dir="ltr">ftnah.com</bdi>. جميع
          الحقوق محفوظة.
        </span>
      </div>
    </footer>
  );
}
