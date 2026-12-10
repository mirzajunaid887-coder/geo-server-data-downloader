import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Link2, Search, Map as MapIcon, Download, ArrowRight, ShieldCheck, Layers, Globe2, FileImage, MapPinned, RefreshCw, Plus, Minus } from 'lucide-react';
import { SEO, buildFaqSchema, buildSoftwareApplicationSchema } from '../components/SEO';
import { AdSlot } from '../components/ads/AdSlot';
import { ADSENSE_SLOT_ID } from '../config/ads';

const FAQS: { q: string; a: string }[] = [
  {
    q: 'Is Geo Server Data Downloader free?',
    a: 'Yes. There is no account, no sign-up and no export fee. Some blog articles may show ads, which help cover hosting.',
  },
  {
    q: 'Which formats can I export?',
    a: 'GeoPackage, Shapefile (zipped), GeoJSON, CSV, KML and GPX. Conversion runs in your browser using GDAL compiled to WebAssembly.',
  },
  {
    q: 'Is there a limit on how many features I can download?',
    a: 'The tool does not impose a feature cap and ignores the 1,000-record limit that many ArcGIS services apply to a single request. It downloads every object ID the layer reports, so very large layers are limited only by your browser’s memory.',
  },
  {
    q: 'Does it support WFS?',
    a: 'Yes, for WFS 1.0.0 to 2.0.0 servers that can return GeoJSON and allow cross-origin browser requests. WMS is not supported because it serves map images, not feature data.',
  },
  {
    q: 'Why do some ArcGIS downloads fail with "Failed to execute query"?',
    a: 'Servers differ in what they accept. Many reject requests for server-built GeoJSON or very long ID lists. This tool asks for plain JSON in small pages of 200 object IDs and converts it to GeoJSON in your browser, which works on a wider range of servers.',
  },
  {
    q: 'Is my data uploaded to your servers?',
    a: 'No. The site has no backend. Your browser requests features directly from the data provider and converts them locally.',
  },
];

const GUIDES: { slug: string; title: string }[] = [
  { slug: 'how-to-download-arcgis-rest-featureserver-data', title: 'How to download data from an ArcGIS REST FeatureServer' },
  { slug: 'complete-guide-wfs-web-feature-service', title: 'The complete guide to WFS (Web Feature Service)' },
  { slug: 'how-to-find-free-parcel-data-us-counties', title: 'How to find free parcel data for US counties' },
  { slug: 'geojson-vs-shapefile-vs-geopackage', title: 'GeoJSON vs Shapefile vs GeoPackage: which to use' },
  { slug: 'how-to-use-arcgis-rest-api-query-parameters', title: 'ArcGIS REST API query parameters explained' },
  { slug: 'understanding-coordinate-systems-and-projections', title: 'Coordinate systems and projections explained' },
];

const SAMPLE_URL =
  'https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/USA_Counties_Generalized_Boundaries/FeatureServer/0';

const STEPS = [
  {
    icon: Link2,
    title: 'Add a layer',
    meta: '.../FeatureServer/0 or .../wfs',
    text: 'Paste the service URL, or search public ArcGIS Online layers. For a WFS service you choose which feature types to load.',
  },
  {
    icon: MapIcon,
    title: 'Check metadata & map',
    meta: 'Geometry · CRS · Fields',
    text: 'The layer appears on the map with its geometry type, coordinate system and attribute table available before you export.',
  },
  {
    icon: Download,
    title: 'Export locally',
    meta: 'GPKG · SHP · GeoJSON · CSV',
    text: 'The tool requests the layer’s object IDs, downloads features in pages of 200, and converts them in your browser with GDAL compiled to WebAssembly.',
  },
];

export const Home: React.FC = () => {
  const navigate = useNavigate();
  const [tab, setTab] = useState<'url' | 'search'>('url');
  const [url, setUrl] = useState('');
  const [query, setQuery] = useState('');

  const loadLayer = (e: React.FormEvent) => {
    e.preventDefault();
    const v = url.trim();
    navigate(v ? `/download?url=${encodeURIComponent(v)}` : '/download');
  };
  const searchDatasets = (e: React.FormEvent) => {
    e.preventDefault();
    const v = query.trim();
    navigate(v ? `/discover?q=${encodeURIComponent(v)}` : '/discover');
  };

  return (
    <>
      <SEO
        path="/"
        title="Download ArcGIS REST & WFS Data — Free Online Tool"
        description="Free browser-based tool to download ArcGIS FeatureServer, MapServer and WFS layers as Shapefile, GeoJSON, KML, GeoPackage or CSV. No signup, no upload."
        structuredData={[
          buildSoftwareApplicationSchema({ path: '/' }),
          buildFaqSchema(FAQS.map((f) => ({ question: f.q, answer: f.a }))),
        ]}
      />

      <div className="home">
        {/* Hero */}
        <section className="home-hero" aria-labelledby="home-title">
          <div className="home-hero-copy">
            <div className="home-badges">
              <span className="md-badge teal"><span className="md-dot" />100% client-side GDAL Wasm</span>
              <span className="md-badge cyan">ArcGIS REST &amp; WFS</span>
            </div>
            <h1 id="home-title" className="md-page-title">
              Download ArcGIS REST and WFS data as Shapefile, GeoJSON or GeoPackage
            </h1>
            <p className="md-lede">
              Paste a FeatureServer, MapServer or WFS URL, preview the layer on a map, inspect its fields, and export every feature. It is free, needs no account, and the conversion happens in your browser.
            </p>

            <div className="md-hero-card home-tool">
              <div className="home-tabs" role="tablist" aria-label="Start with">
                <button type="button" role="tab" aria-selected={tab === 'url'} className={tab === 'url' ? 'on' : ''} onClick={() => setTab('url')}>
                  <Link2 /> Paste service URL
                </button>
                <button type="button" role="tab" aria-selected={tab === 'search'} className={tab === 'search' ? 'on' : ''} onClick={() => setTab('search')}>
                  <Search /> Search ArcGIS Online
                </button>
              </div>

              {tab === 'url' ? (
                <form onSubmit={loadLayer} className="home-form">
                  <label className="home-input">
                    <Link2 aria-hidden="true" />
                    <span className="sr-only">ArcGIS REST or WFS service URL</span>
                    <input
                      type="url"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      placeholder="https://services.arcgis.com/.../FeatureServer/0"
                      autoComplete="off"
                    />
                  </label>
                  <button type="submit" className="btn-primary home-go">Load layer</button>
                </form>
              ) : (
                <form onSubmit={searchDatasets} className="home-form">
                  <label className="home-input">
                    <Search aria-hidden="true" />
                    <span className="sr-only">Search ArcGIS Online datasets</span>
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search parcels, zoning, flood zones, county boundaries..."
                      autoComplete="off"
                    />
                  </label>
                  <button type="submit" className="home-go home-go-cyan">Search datasets</button>
                </form>
              )}

              <div className="home-meta">
                <span>
                  Sample:{' '}
                  <Link to={`/download?url=${encodeURIComponent(SAMPLE_URL)}`} className="md-badge cyan">USA Counties</Link>
                </span>
                <span className="mono">GPKG · SHP · GeoJSON · CSV · KML · GPX</span>
              </div>
            </div>

            <ul className="home-trust">
              <li><ShieldCheck /> No backend upload</li>
              <li><Layers /> Bypasses the 1,000-record cap</li>
              <li><Globe2 /> WGS84 &amp; native WFS CRS</li>
            </ul>
          </div>

          <figure className="home-hero-art">
            <img
              src="/images/hero-layers.webp"
              width={1200}
              height={896}
              alt="Isometric illustration of stacked map layers: parcels and roads on a satellite basemap with highlighted features"
              fetchPriority="high"
            />
            <figcaption>
              <span>Multi-layer inspection</span>
              <span className="mono">200 IDs / page · Local GDAL</span>
            </figcaption>
          </figure>
        </section>

        {/* How it works */}
        <section className="home-section" aria-labelledby="how-it-works">
          <div className="home-section-head">
            <div>
              <h2 id="how-it-works" className="md-section-title">How it works</h2>
              <p className="md-lede" style={{ marginTop: '0.25rem' }}>From service endpoint to GIS-ready file in three direct steps.</p>
            </div>
            <span className="mono home-note">Zero server storage</span>
          </div>
          <ol className="home-steps">
            {STEPS.map(({ icon: Icon, title, meta, text }, i) => (
              <li key={title} className="md-tool-card home-step">
                <div className="home-step-head">
                  <span className={`home-icon ${i === 2 ? 'teal' : 'cyan'}`}><Icon /></span>
                  <div>
                    <h3>{title}</h3>
                    <span className="mono">{meta}</span>
                  </div>
                </div>
                <p>{text}</p>
              </li>
            ))}
          </ol>
          <p className="home-prose">
            Coordinates are exported in WGS84 (longitude/latitude) for ArcGIS layers, and WFS layers keep the coordinate system the server reports. Attribute values are exported as the server returns them. For a deeper explanation, read our guide to{' '}
            <Link to="/blog/understanding-coordinate-systems-and-projections" className="md-link">coordinate systems and projections</Link>.
          </p>
        </section>

        {/* Tools + guides */}
        <section className="home-split">
          <div aria-labelledby="tools-title">
            <h2 id="tools-title" className="md-section-title">Specialized GIS tools</h2>
            <div className="home-stack">
              <Link to="/geopdf-to-geotiff" className="md-tool-card">
                <h3><FileImage /> GeoPDF to GeoTIFF Converter</h3>
                <p>Convert USGS and municipal geospatial PDF maps into georeferenced raster GeoTIFFs in your browser.</p>
                <span className="md-link">Open GeoPDF converter <ArrowRight /></span>
              </Link>
              <Link to="/data" className="md-tool-card">
                <h3><MapPinned /> Parcel Data by City &amp; County</h3>
                <p>Browse checked public endpoints for US parcels, with the fields, coverage and caveats noted for each.</p>
                <span className="md-link">Browse parcel directory <ArrowRight /></span>
              </Link>
              <Link to="/converter" className="md-tool-card">
                <h3><RefreshCw /> GIS File Converter</h3>
                <p>Convert files you already have between Shapefile, GeoJSON, KML, GeoPackage, CSV, GPX and more.</p>
                <span className="md-link">Open converter <ArrowRight /></span>
              </Link>
            </div>
          </div>

          <div aria-labelledby="guides">
            <div className="home-guides-head">
              <h2 id="guides" className="md-section-title">Guides for working with GIS services</h2>
              <Link to="/blog" className="md-link">View all guides</Link>
            </div>
            <ul className="home-stack home-guides">
              {GUIDES.map((g) => (
                <li key={g.slug}>
                  <Link to={`/blog/${g.slug}`} className="md-tool-card">
                    <strong>{g.title}</strong>
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
            <p className="home-prose">
              Looking for a specific dataset? Browse <Link to="/data" className="md-link">parcel data by city</Link> and the guides for zoning, flood zones, building footprints, Census boundaries and roads. More in the <Link to="/blog" className="md-link">blog</Link> and the <Link to="/documentation" className="md-link">documentation</Link>.
            </p>
          </div>
        </section>

        {/* Advertisement: editorial zone only, below the tool and guides */}
        <AdSlot slotId={ADSENSE_SLOT_ID} minHeight={90} />

        {/* FAQ */}
        <section className="home-faq" aria-labelledby="faq">
          <h2 id="faq" className="md-section-title">Frequently asked questions</h2>
          <div className="home-stack">
            {FAQS.map((f) => (
              <details key={f.q} className="home-faq-item">
                <summary>
                  <span>{f.q}</span>
                  <Plus className="plus" aria-hidden="true" />
                  <Minus className="minus" aria-hidden="true" />
                </summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
          <p className="home-prose">
            Built and maintained by Muhammad Junaid Baig. Questions or corrections? See the <Link to="/about" className="md-link">about and contact page</Link>.
          </p>
        </section>
      </div>
    </>
  );
};

export default Home;
