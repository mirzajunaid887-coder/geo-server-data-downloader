import React from 'react';
import { Link } from 'react-router-dom';
import { SEO, buildFaqSchema, buildSoftwareApplicationSchema, buildBreadcrumbSchema } from '../components/SEO';
import { AdSlot } from '../components/ads/AdSlot';
import { ADSENSE_SLOT_ID } from '../config/ads';
import {
  articleStyle,
  h1Style,
  h2Style,
  sectionStyle,
  ulStyle,
  linkStyle,
} from './Privacy';

export const Documentation: React.FC = () => {
  return (
    <>
      <SEO
        title="Documentation and User Guide"
        description="Step-by-step guide to loading ArcGIS REST and WFS services, discovering ArcGIS Online datasets, exporting layers, and converting GIS files between formats, with troubleshooting tips."
        keywords="ArcGIS download guide, WFS tutorial, GIS export documentation, convert FeatureServer to Shapefile, download ArcGIS layer, gisblogs, Blogs For GIS, Geo-Informatics"
        path="/documentation"
        structuredData={[
          buildBreadcrumbSchema([{ name: 'Home', path: '/' }, { name: 'Documentation & Guides', path: '/documentation' }]),
          buildFaqSchema([
          {
            question: 'How do I download an ArcGIS REST service as a Shapefile?',
            answer:
              'Paste your FeatureServer URL into the Downloader, click Add to load the layer, then use the Bulk Export button and choose the ESRI Shapefile option. The result downloads as a .zip archive.',
          },
          {
            question: 'Can I convert GeoJSON to KML with this tool?',
            answer:
              'Yes. Load any ArcGIS layer or service and select KML as your export format in the Bulk Export dialog. The tool converts the data to KML entirely in your browser.',
          },
          {
            question: 'Does the tool work with WFS services?',
            answer:
              'Yes. Paste a WFS endpoint (a URL containing SERVICE=WFS or ending in /wfs, /ows or /WFSServer) into the loader, pick the feature types you want, and export them like any other layer. The server must be able to output GeoJSON and allow browser (CORS) requests. WMS is not supported because it serves map images rather than feature data.',
          },
          {
            question: 'Is there a limit on how many features I can download?',
            answer:
              'Shapefile, GeoJSON and CSV exports are written straight to your disk and have no feature limit. GeoPackage and KML are built in memory and stop at 100,000 features. Every download is checked against the server total, and records without geometry are kept with an empty geometry.',
          },
          {
            question: 'Is my data uploaded to a server?',
            answer:
              'No. All processing happens inside your browser. Nothing is uploaded to any server we control.',
          },
        ]),
        ]}
      />

      <div className="docs-layout">
      <article style={{ ...articleStyle, margin: 0, padding: 0, maxWidth: 'none' }}>
        <h1 className="md-page-title">Documentation &amp; User Guide</h1>
        <p
          style={{
            color: 'var(--text-muted)',
            fontSize: '0.9rem',
            marginBottom: '1.5rem',
          }}
        >
          Everything you need to know to load, inspect, and export spatial
          data with Geo Server Data Downloader.
        </p>

        <section style={sectionStyle}>
          <h2 style={h2Style}>Getting Started</h2>
          <p>
            Geo Server Data Downloader is a free, browser-based tool for
            extracting vector features from ArcGIS REST services, ArcGIS
            Online items, and other spatial web services. There's no install
            and no signup — just open the{' '}
            <Link to="/download" style={linkStyle}>
              Downloader
            </Link>{' '}
            and paste a URL.
          </p>
        </section>

        <section style={sectionStyle}>
          <h2 style={h2Style}>Workflow 1: Loading a Service by URL</h2>
          <p>
            This is the fastest way to get started if you already know the
            URL of an ArcGIS REST service.
          </p>
          <ol style={{ ...ulStyle, paddingLeft: '1.4rem' }}>
            <li>
              Open the{' '}
              <Link to="/download" style={linkStyle}>
                Downloader
              </Link>{' '}
              page.
            </li>
            <li>
              Make sure the <strong>URL / Endpoint</strong> tab is selected.
            </li>
            <li>
              Paste a service URL. This can be:
              <ul style={{ ...ulStyle, marginTop: '0.4rem' }}>
                <li>
                  A FeatureServer root (e.g.,{' '}
                  <code>https://services.arcgis.com/.../FeatureServer</code>)
                </li>
                <li>
                  A specific layer (e.g., <code>.../FeatureServer/0</code>)
                </li>
                <li>A MapServer root or layer</li>
                <li>
                  An ArcGIS Online item URL (e.g.,{' '}
                  <code>https://www.arcgis.com/home/item.html?id=...</code>)
                </li>
              </ul>
            </li>
            <li>
              Click <strong>Add Layer</strong>.
            </li>
            <li>
              If the service contains multiple sublayers, you'll see a
              selection dialog. Choose the ones you want and click{' '}
              <strong>Add Selected</strong>.
            </li>
            <li>
              Each layer is added to the map and to the{' '}
              <strong>Layers</strong> panel.
            </li>
          </ol>
        </section>

        <section style={sectionStyle}>
          <h2 style={h2Style}>Workflow 2: Discovering ArcGIS Online Data</h2>
          <p>
            If you don't have a URL, use the{' '}
            <Link to="/discover" style={linkStyle}>
              Discover AGOL
            </Link>{' '}
            page to search thousands of public datasets hosted on ArcGIS
            Online.
          </p>
          <ol style={{ ...ulStyle, paddingLeft: '1.4rem' }}>
            <li>
              Enter a keyword like <em>parcels</em>, <em>zoning</em>,{' '}
              <em>roads</em>, or a place name.
            </li>
            <li>
              Click <strong>Search</strong>.
            </li>
            <li>
              Browse the results. Each card shows the dataset title, type,
              description, and available actions.
            </li>
            <li>
              Click <strong>Add to Map</strong> to automatically load the
              dataset in the Downloader.
            </li>
          </ol>
        </section>

        <section style={sectionStyle}>
          <h2 style={h2Style}>Using the Interactive Map</h2>
          <p>Every layer you load appears on the map. You can:</p>
          <ul style={ulStyle}>
            <li>
              <strong>Pan and zoom</strong> with mouse drag or touch gestures.
            </li>
            <li>
              <strong>Search addresses</strong> or paste coordinates in{' '}
              <code>lat, lon</code> format using the search box in the
              top-right corner.
            </li>
            <li>
              <strong>Click any feature</strong> to view its attributes in a
              popup and highlight it on the map.
            </li>
            <li>
              <strong>Toggle layer visibility</strong> using the checkbox in
              the Layers panel.
            </li>
            <li>
              <strong>Zoom to a layer's extent</strong> via the ⋮ menu →{' '}
              <em>Zoom to Layer</em>.
            </li>
          </ul>
        </section>

        <section style={sectionStyle}>
          <h2 style={h2Style}>Attribute Tables</h2>
          <p>
            Click on the layers ⋮ menu and select{' '}
            <strong>📊 Attribute Table</strong> to open the Esri FeatureTable
            widget. It displays every field, correctly formatted — including
            dates, numeric types, and coded value domains.
          </p>
          <p>
            The table supports multi-column sorting, row selection, zooming
            to a selected feature, and refreshing data directly from the
            service.
          </p>
        </section>

        <section style={sectionStyle}>
          <h2 style={h2Style}>Loading WFS Services</h2>
          <p>
            Besides ArcGIS REST FeatureServer and MapServer layers, the
            Downloader accepts OGC WFS endpoints. Paste a WFS GetCapabilities
            URL (it usually ends with <code>?service=WFS&amp;request=GetCapabilities</code>)
            into the URL box, choose a feature type, and export it the same
            way as any other layer. Many government open-data portals publish
            the same dataset as both ArcGIS REST and WFS, so try the other one
            if a server blocks or throttles requests.
          </p>
        </section>

        <section style={sectionStyle}>
          <h2 style={h2Style}>Converting Files with the GIS Converter</h2>
          <p>
            Already have a file? The{' '}
            <Link to="/converter" style={linkStyle}>
              GIS Format Converter
            </Link>{' '}
            converts it in your browser with no upload. Choose your file, pick
            an output format, and click <strong>Convert File</strong>.
          </p>
          <ul style={ulStyle}>
            <li>
              <strong>Input:</strong> zipped Shapefiles and MapInfo TAB sets,
              GeoJSON, KML and KMZ, GeoPackage, GML, GPX, FlatGeobuf, DXF, and
              CSV files that contain lon/lat columns or a WKT column.
            </li>
            <li>
              <strong>Output:</strong> 17 formats. GeoJSON, KML, GPX and
              GeoRSS are always written in WGS84; other formats keep the
              original coordinate system.
            </li>
            <li>
              <strong>Limits:</strong> GPX stores only points and lines, so
              polygon layers cannot be converted to GPX. A Shapefile cannot mix
              geometry types, so a file with points and lines becomes one
              Shapefile per type inside the downloaded zip.
            </li>
          </ul>
        </section>

        <section style={sectionStyle}>
          <h2 style={h2Style}>Exporting Data</h2>
          <p>
            You can export a single layer or several layers at once. All
            exports happen in your browser.
          </p>

          <h3
            style={{
              fontSize: '1rem',
              fontWeight: 700,
              marginTop: '1rem',
              marginBottom: '0.4rem',
            }}
          >
            Single Layer Export
          </h3>
          <p>
            Click the green <strong>Export</strong> button next to any layer.
            This downloads a GeoJSON file containing every feature in the
            layer.
          </p>

          <h3
            style={{
              fontSize: '1rem',
              fontWeight: 700,
              marginTop: '1rem',
              marginBottom: '0.4rem',
            }}
          >
            Bulk Export
          </h3>
          <p>
            Click <strong>Bulk Export</strong> at the top of the Layers
            panel. Select the layers and choose a format:
          </p>
          <ul style={ulStyle}>
            <li>
              <strong>GeoPackage (.gpkg)</strong> — multi-layer SQLite
              container, best for QGIS and ArcGIS Pro. Built in memory, so it
              stops at 100,000 features in total.
            </li>
            <li>
              <strong>Shapefile (.zip)</strong> — one Shapefile per layer,
              all zipped together. No feature limit for a single layer; field
              names are cut to 10 characters and text to 254 characters.
            </li>
            <li>
              <strong>GeoJSON (.geojson)</strong> — one file per layer. No
              feature limit for a single layer.
            </li>
            <li>
              <strong>KML (.kml)</strong> — for Google Earth and compatible
              viewers. Always WGS84, and stops at 100,000 features.
            </li>
            <li>
              <strong>CSV (.csv)</strong> — attribute data, with a WKT
              geometry column. No feature limit for a single layer.
            </li>
            <li>
              <strong>GPX (.gpx)</strong> — for GPS devices and outdoor apps.
              Cannot store records without geometry, so you are asked to pick
              another format if the layer has any.
            </li>
          </ul>
          <p>
            Bulk exports run inside a popup window so you can keep using the
            map while your files are being generated.
          </p>

          <h3 style={{ fontSize: '1.05rem', fontWeight: 700, marginTop: '1rem', marginBottom: '0.4rem' }}>
            Every feature is kept and checked
          </h3>
          <ul style={ulStyle}>
            <li>
              Records with a missing or unusable geometry are saved with an
              empty geometry and all their attributes. They are never left out.
            </li>
            <li>
              Each download is compared with the server&apos;s own total. The
              result shows the server total, the number of IDs listed and the
              number saved. If they differ, the download is not reported as
              successful, the missing IDs are listed, and you can retry.
            </li>
            <li>
              Choose <strong>Original coordinate system</strong> to keep the
              layer&apos;s own projection instead of WGS84, and{' '}
              <strong>Raw server values</strong> to keep dates as the
              milliseconds the server stores.
            </li>
            <li>
              Before a download starts, the export window lists what a format
              forces to change (for example Shapefile&apos;s 10-character field
              names) so you can pick a different format.
            </li>
            <li>
              Large Shapefile, GeoJSON and CSV downloads can be cancelled and
              resumed. Their progress is stored in your browser for 7 days;
              start the same download again to continue.
            </li>
          </ul>
        </section>

        <section style={sectionStyle}>
          <h2 style={h2Style}>Understanding ArcGIS REST URLs</h2>
          <p>An ArcGIS REST FeatureServer URL typically looks like:</p>
          <pre
            style={{
              backgroundColor: 'var(--bg-hover)',
              padding: '0.75rem 1rem',
              borderRadius: '0.4rem',
              fontSize: '0.8rem',
              overflowX: 'auto',
              border: '1px solid var(--border-color)',
            }}
          >
            {'https://services.arcgis.com/{orgId}/arcgis/rest/services/{serviceName}/FeatureServer/{layerId}'}
          </pre>
          <p>
            The <code>/FeatureServer</code> part indicates the service type.
            The <code>{'/{layerId}'}</code> at the end identifies a specific
            layer within the service. If you omit the layer ID, the tool will
            show you a list of sublayers to choose from.
          </p>
        </section>

        <section style={sectionStyle}>
          <h2 style={h2Style}>Troubleshooting</h2>

          <h3
            style={{
              fontSize: '1rem',
              fontWeight: 700,
              marginTop: '1rem',
              marginBottom: '0.4rem',
            }}
          >
            "Token Required" Error
          </h3>
          <p>
            The service you're trying to load is secured. You need a valid
            ArcGIS token from the service owner. Public services work without
            a token.
          </p>

          <h3
            style={{
              fontSize: '1rem',
              fontWeight: 700,
              marginTop: '1rem',
              marginBottom: '0.4rem',
            }}
          >
            Blank Map or No Features
          </h3>
          <p>
            Check that the layer has features in its extent, and that
            visibility is enabled. Some services only return features when
            zoomed in past a certain scale.
          </p>

          <h3
            style={{
              fontSize: '1rem',
              fontWeight: 700,
              marginTop: '1rem',
              marginBottom: '0.4rem',
            }}
          >
            Export Fails or Times Out
          </h3>
          <p>
            Very large layers (over ~50,000 features) may take a while to
            process. Keep the browser tab open until the download finishes. If it
            stops, start the same download again and choose Resume: it continues
            from the last saved point. GeoPackage and KML stop at 100,000
            features; choose Shapefile, GeoJSON or CSV for bigger layers. All processing is done locally, so
            performance depends on your device and on how quickly the
            server answers.
          </p>
        </section>

        <section style={sectionStyle}>
          <h2 style={h2Style}>Tips and Best Practices</h2>
          <ul style={ulStyle}>
            <li>
              Always verify that you have permission to download a dataset
              before doing so.
            </li>
            <li>
              Check the license attached to any ArcGIS Online item before
              redistributing.
            </li>
            <li>
              Use GeoPackage for multi-layer exports — it preserves field
              types better than Shapefile.
            </li>
            <li>For Google Earth, use KML. For web apps, use GeoJSON.</li>
            <li>
              If a service feels slow, try exporting fewer layers at a time.
            </li>
          </ul>
        </section>

        <section style={sectionStyle}>
          <h2 style={h2Style}>Need More Help?</h2>
          <p>
            Check the{' '}
            <Link to="/contact" style={linkStyle}>
              Contact page
            </Link>{' '}
            to reach the developer directly.
          </p>
        </section>
      </article>
      <aside className="docs-aside" aria-label="Quick reference">
        <div className="card docs-ref">
          <h2 className="md-section-title" style={{ fontSize: '1rem', margin: '0 0 0.75rem' }}>Quick reference</h2>
          <ul>
            <li><Link to="/download">Downloader</Link><span className="mono">/download</span></li>
            <li><Link to="/discover">ArcGIS Online Discovery</Link><span className="mono">/discover</span></li>
            <li><Link to="/converter">GIS Converter</Link><span className="mono">/converter</span></li>
            <li><Link to="/geopdf-to-geotiff">GeoPDF to GeoTIFF</Link><span className="mono">/geopdf-to-geotiff</span></li>
            <li><Link to="/data">Parcel Data by City</Link><span className="mono">/data</span></li>
            <li><Link to="/blog">Guides and articles</Link><span className="mono">/blog</span></li>
          </ul>
        </div>
        <AdSlot slotId={ADSENSE_SLOT_ID} minHeight={250} label="Advertisement" />
      </aside>
      </div>
    </>
  );
};

export default Documentation;