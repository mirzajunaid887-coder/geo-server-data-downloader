import React, { useState, useEffect, useRef } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Menu, X, ChevronDown, Lock, Coffee, RefreshCw, FileImage, MapPinned } from 'lucide-react';
import { APP_CONFIG } from '../../config/app';
import { Logo } from './Logo';

const MAIN_NAV = [
  { to: '/download', label: 'Downloader' },
  { to: '/discover', label: 'Discovery' },
];

/* "More tools" menu. Nothing from the old site is removed: these pages just live under one menu. */
const TOOL_ITEMS = [
  { to: '/converter', label: 'GIS Converter', hint: 'Shapefile, GeoJSON, KML and 14 more', icon: RefreshCw },
  { to: '/geopdf-to-geotiff', label: 'GeoPDF to GeoTIFF', hint: 'Georeferenced PDF maps to rasters', icon: FileImage },
  { to: '/data', label: 'Parcel Data by City', hint: 'Checked public parcel endpoints', icon: MapPinned },
];

const TAIL_NAV = [
  { to: '/documentation', label: 'Docs & Guides' },
  { to: '/blog', label: 'Blog' },
];

/* External paid tool (login required). Opens in a new tab. */
const DATA_FETCHER = {
  href: 'https://geo-data-fetcher.vercel.app/',
  label: 'Pro Data Fetcher',
};

const TOOL_PREFIXES = ['/converter', '/convert/', '/geopdf-to-geotiff', '/data'];

export const Header: React.FC = () => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const toolsActive = TOOL_PREFIXES.some((p) => location.pathname === p.replace(/\/$/, '') || location.pathname.startsWith(p));

  useEffect(() => {
    setDrawerOpen(false);
    setToolsOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = drawerOpen ? 'hidden' : prev;
    return () => {
      document.body.style.overflow = prev;
    };
  }, [drawerOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
        setToolsOpen(false);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setToolsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, []);

  return (
    <>
      <header className="app-header">
        <div className="app-header-content">
          <Link to="/" className="app-logo" onClick={() => setDrawerOpen(false)}>
            <Logo size={36} />
            <span>{APP_CONFIG.APP_NAME}</span>
          </Link>

          {/* Desktop navigation */}
          <nav className="app-nav" aria-label="Main">
            {MAIN_NAV.map(({ to, label }) => (
              <NavLink key={to} to={to}>
                {label}
              </NavLink>
            ))}

            <div className="nav-menu" ref={menuRef}>
              <button
                type="button"
                className={`nav-menu-button ${toolsActive ? 'active' : ''}`}
                aria-expanded={toolsOpen}
                aria-haspopup="true"
                onClick={() => setToolsOpen((v) => !v)}
              >
                More tools
                <ChevronDown style={{ width: '0.95rem', height: '0.95rem' }} />
              </button>
              {toolsOpen && (
                <div className="nav-menu-panel" role="menu">
                  {TOOL_ITEMS.map(({ to, label, hint, icon: Icon }) => (
                    <Link key={to} to={to} role="menuitem" className="nav-menu-item">
                      <Icon />
                      <span>
                        <strong>{label}</strong>
                        <small>{hint}</small>
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {TAIL_NAV.map(({ to, label }) => (
              <NavLink key={to} to={to}>
                {label}
              </NavLink>
            ))}
          </nav>

          <div className="app-header-actions">
            {APP_CONFIG.SUPPORT_URL && (
              <a
                href={APP_CONFIG.SUPPORT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="coffee-button"
                title="Buy me a coffee"
                aria-label="Buy me a coffee"
              >
                <Coffee />
                <span className="coffee-label">Buy me a coffee</span>
              </a>
            )}
            <a
              href={DATA_FETCHER.href}
              target="_blank"
              rel="noopener noreferrer"
              className="fetcher-button"
              title="Pro Data Fetcher: separate paid service (login required)"
            >
              <Lock />
              <span className="fetcher-label">{DATA_FETCHER.label}</span>
            </a>
            <button
              type="button"
              className="icon-button hamburger-button"
              onClick={() => setDrawerOpen((v) => !v)}
              aria-label={drawerOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={drawerOpen}
            >
              {drawerOpen ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile / tablet drawer */}
      <div
        className={`drawer-overlay ${drawerOpen ? 'open' : ''}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />
      <aside className={`drawer ${drawerOpen ? 'open' : ''}`} aria-hidden={!drawerOpen}>
        <div className="drawer-header">
          <span className="drawer-title">Menu</span>
          <button type="button" className="icon-button" onClick={() => setDrawerOpen(false)} aria-label="Close menu">
            <X />
          </button>
        </div>
        <nav className="drawer-nav" aria-label="Mobile">
          {MAIN_NAV.map(({ to, label }) => (
            <NavLink key={to} to={to}>
              {label}
            </NavLink>
          ))}
          <p className="drawer-group">More tools</p>
          {TOOL_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to}>
              <Icon />
              {label}
            </NavLink>
          ))}
          <p className="drawer-group">Learn</p>
          {TAIL_NAV.map(({ to, label }) => (
            <NavLink key={to} to={to}>
              {label}
            </NavLink>
          ))}
          <NavLink to="/about">About & Contact</NavLink>
          <a href={DATA_FETCHER.href} target="_blank" rel="noopener noreferrer">
            <Lock />
            {DATA_FETCHER.label}
          </a>
          {APP_CONFIG.SUPPORT_URL && (
            <a href={APP_CONFIG.SUPPORT_URL} target="_blank" rel="noopener noreferrer">
              <Coffee />
              Buy me a coffee
            </a>
          )}
        </nav>
      </aside>
    </>
  );
};

export default Header;
