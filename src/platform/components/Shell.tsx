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
