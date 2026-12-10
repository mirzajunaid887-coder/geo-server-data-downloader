import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { SEO, buildBreadcrumbSchema } from '../components/SEO';
import { DATA_TOPICS } from '../data/dataTopics';
import { PARCEL_CITIES, cityLabel, cityPath, citiesByState } from '../data/parcelCities';
import { DownloadNow } from '../components/data/DownloadNow';
import { AdSlot } from '../components/ads/AdSlot';
import { ADSENSE_SLOT_ID } from '../config/ads';

const serviceType = (u: string) => (/FeatureServer/i.test(u) ? 'FeatureServer' : /MapServer/i.test(u) ? 'MapServer' : /wfs/i.test(u) ? 'WFS' : 'ArcGIS REST');
const snippet = (t: string) => (t.length > 150 ? t.slice(0, 150).replace(/\s+\S*$/, '') + '…' : t);

export const DataIndex: React.FC = () => {
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = s
      ? PARCEL_CITIES.filter((c) => `${c.city} ${c.county} ${c.state} ${c.stateCode}`.toLowerCase().includes(s))
      : PARCEL_CITIES;
    return citiesByState(list);
  }, [q]);
  const total = groups.reduce((n, g) => n + g.cities.length, 0);

  return (
    <>
      <SEO
        title="US Parcel Data by City: Official Sources & Downloads"
        description="Official parcel data for big US cities and counties: coverage notes, key fields and a one-click load into the downloader. Export as Shapefile, GeoJSON or GeoPackage."
        keywords="parcel data by city, US parcel data download, free parcel data, county parcel shapefile, city parcel GIS data, tax parcel data download"
        path="/data"
        structuredData={[buildBreadcrumbSchema([{ name: 'Home', path: '/' }, { name: 'Parcel Data', path: '/data' }])]}
      />
      <div className="dir">
        <header className="md-hero-card">
          <h1 className="md-page-title">US Parcel Data by City</h1>
          <p className="md-lede">
            Official parcel layers from city, county and state servers, with notes on what each one covers and a one-click load into the downloader. Parcels are kept by counties in most places, so a city often leads to a county layer.
          </p>
          <div className="dir-search">
            <label htmlFor="city-filter" className="sr-only">Find a city, county or state</label>
            <span className="home-input">
              <Search aria-hidden="true" />
              <input
                id="city-filter"
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Filter by city, county or state (e.g. Phoenix, Maricopa County)"
                autoComplete="off"
              />
            </span>
          </div>
          <nav className="dir-chips" aria-label="Other data topics">
            <span className="md-pill active" aria-current="page">Parcels</span>
            {DATA_TOPICS.filter((t) => t.slug !== 'parcel-data').map((t) => (
              <Link key={t.slug} to={`/data/${t.slug}`} className="md-pill" style={{ textDecoration: 'none' }}>
                {t.h1.split(':')[0].replace(/^(Free |Download |How to (find|download) )/i, '').replace(/ data$/i, '')}
              </Link>
            ))}
          </nav>
        </header>

        <section className="dir-table-card" aria-labelledby="dir-title">
          <div className="dir-table-head">
            <h2 id="dir-title">Featured county &amp; city endpoints</h2>
            <span className="mono">{total} checked {total === 1 ? 'endpoint' : 'endpoints'}</span>
          </div>

          {groups.length === 0 ? (
            <p className="dir-empty">
              No city matches &quot;{q}&quot;. Try <Link to={`/discover?q=${encodeURIComponent(q.trim() + ' parcels')}&sort=views`} className="md-link">searching all public ArcGIS services</Link>.
            </p>
          ) : (
            <div role="table" aria-label="Parcel data endpoints" className="dir-table">
              <div role="row" className="dir-row dir-row-head">
                <span role="columnheader">City / County</span>
                <span role="columnheader">Publisher</span>
                <span role="columnheader">Service</span>
                <span role="columnheader">Download</span>
              </div>
              {groups.flatMap((g) => g.cities).map((c) => (
                <div role="row" className="dir-row" key={c.slug}>
                  <span role="cell" className="dir-city">
                    <Link to={cityPath(c)}><strong>{cityLabel(c)}</strong></Link>
                    {c.county && <small>{c.county}</small>}
                    <small className="dir-snippet">{snippet(c.about[0] ?? '')}</small>
                  </span>
                  <span role="cell" className="dir-pub">{c.publisher}</span>
                  <span role="cell" className="mono dir-svc">
                    {serviceType(c.url)}
                    {c.checked ? <small>checked {c.checked}</small> : null}
                  </span>
                  <span role="cell" className="dir-action"><DownloadNow city={c} /></span>
                </div>
              ))}
            </div>
          )}
        </section>

        <AdSlot slotId={ADSENSE_SLOT_ID} minHeight={90} />

        <div className="dir-prose">
          <section>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800 }}>More US data guides</h2>
            <p style={{ fontSize: '0.92rem', color: 'var(--text-muted)', lineHeight: 1.7 }}>
              Looking for a place that is not listed? Read the guides below, or search every public ArcGIS service in <Link to="/discover">Discover</Link>.
            </p>
            <ul style={{ paddingLeft: '1.2rem', lineHeight: 1.8, fontSize: '0.95rem' }}>
              {DATA_TOPICS.map((t) => <li key={t.slug}><Link to={`/data/${t.slug}`}>{t.h1.split(':')[0]}</Link></li>)}
            </ul>
          </section>

          <section>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 800 }}>Before you use any parcel data</h2>
            <ul style={{ paddingLeft: '1.2rem', lineHeight: 1.8, fontSize: '0.92rem' }}>
              <li>Parcel lines are an index map, not a legal survey.</li>
              <li>Read each publisher&apos;s terms of use, especially if you plan to resell or republish the data.</li>
              <li>Owner names and mailing addresses are personal data. Use them only as the law and the publisher allow.</li>
              <li>Download now runs in its own tab and keeps the layer's original coordinate system. It downloads the entire layer, even millions of parcels, with no filter needed (Shapefile, GeoJSON or CSV; GeoPackage and KML are limited to 100,000 features).</li>
              <li>Services change. If a layer stops loading, search for the new link in <Link to="/discover">Discover</Link>.</li>
            </ul>
          </section>
        </div>
      </div>
    </>
  );
};
