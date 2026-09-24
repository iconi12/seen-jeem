import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ar } from '../lib/arabic';
import { BRAND_NAME } from '../brand';
import './ui.css';

export function Logo({ to }: { to?: string }) {
  const inner = (
    <span className="plogo">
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
    </header>
  );
}

export function Footer() {
  return (
    <footer className="pfooter">
      <span>
        {/* Not a · — next to Arabic-Indic digits it reads as ٠, turning
            ٢٠٢٦ into ٢٠٢٦٠. See ppill__sep in ui.css. */}
        {BRAND_NAME} — {ar(new Date().getFullYear())}
      </span>
      <span className="pfooter__spacer" />
      <Link className="pfooter__link" to="/terms">
        الشروط
      </Link>
      <Link className="pfooter__link" to="/privacy">
        الخصوصية
      </Link>
    </footer>
  );
}
