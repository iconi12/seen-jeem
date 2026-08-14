import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ar } from '../lib/arabic';
import './ui.css';

export function Logo({ to }: { to?: string }) {
  const inner = (
    <span className="plogo">
      <span className="plogo__mark" aria-hidden="true">
        س
      </span>
      <span className="plogo__text">سين جيم</span>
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

export function TopBar({ children }: { children?: ReactNode }) {
  return (
    <header className="ptopbar">
      <Logo to="/" />
      <span className="ptopbar__spacer" />
      {children}
    </header>
  );
}

export function Footer() {
  return (
    <footer className="pfooter">
      <span>سين جيم · {ar(new Date().getFullYear())}</span>
      <span className="pfooter__spacer" />
      <span>الشروط</span>
      <span>الخصوصية</span>
    </footer>
  );
}
