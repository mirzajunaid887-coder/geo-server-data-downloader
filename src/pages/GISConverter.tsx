import React, { useState, useRef } from 'react';
import { UploadCloud, FileType, CheckCircle, AlertCircle, Loader2, Download, ShieldCheck, Zap, Info } from 'lucide-react';
import JSZip from 'jszip';
import { Link } from 'react-router-dom';
import { AdSlot } from '../components/ads/AdSlot';
import { ADSENSE_SLOT_ID } from '../config/ads';
import { SEO, buildFaqSchema, buildBreadcrumbSchema, buildSoftwareApplicationSchema } from '../components/SEO';
import { CONVERTER_PAIRS, type ConverterPair } from '../data/converterPairs';
import { articleStyle, h1Style, sectionStyle, h2Style, ulStyle, linkStyle } from './Privacy';

/* ============================================================
   17 SUPPORTED OUTPUT FORMATS
   ============================================================ */
const FORMAT_CONFIG: Record<
  string,
  { driver: string; ext: string; mime: string; isZip: boolean; options?: string[]; forceWGS84?: boolean }
> = {
  // --- Standard Web Formats ---
  geojson: { driver: 'GeoJSON', ext: 'geojson', mime: 'application/geo+json', isZip: false, forceWGS84: true },
  geojsonl: { driver: 'GeoJSONSeq', ext: 'geojsonl', mime: 'application/geo+json-seq', isZip: false, forceWGS84: true },
  fgb: { driver: 'FlatGeobuf', ext: 'fgb', mime: 'application/octet-stream', isZip: false },
  kml: { driver: 'KML', ext: 'kml', mime: 'application/vnd.google-earth.kml+xml', isZip: false, forceWGS84: true },
  gml: { driver: 'GML', ext: 'gml', mime: 'application/gml+xml', isZip: false },
  rss: { driver: 'GeoRSS', ext: 'rss', mime: 'application/rss+xml', isZip: false, forceWGS84: true, options: ['-dsco', 'USE_EXTENSIONS=YES'] },

  // --- Desktop GIS & Database Formats ---
  shp: { driver: 'ESRI Shapefile', ext: 'zip', mime: 'application/zip', isZip: true },
  gpkg: { driver: 'GPKG', ext: 'gpkg', mime: 'application/geopackage+sqlite3', isZip: false },
  sqlite: { driver: 'SQLite', ext: 'sqlite', mime: 'application/x-sqlite3', isZip: false },
  tab: { driver: 'MapInfo File', ext: 'zip', mime: 'application/zip', isZip: true },
  mif: { driver: 'MapInfo File', ext: 'mif', mime: 'application/octet-stream', isZip: false, options: ['-lco', 'FORMAT=MIF'] },
  dgn: { driver: 'DGN', ext: 'dgn', mime: 'application/octet-stream', isZip: false },

  // --- Engineering & Mapping Formats ---
  gpx: { driver: 'GPX', ext: 'gpx', mime: 'application/gpx+xml', isZip: false, forceWGS84: true },
  dxf: { driver: 'DXF', ext: 'dxf', mime: 'image/vnd.dxf', isZip: false },
  jml: { driver: 'JML', ext: 'jml', mime: 'application/vnd.google-earth.kml+xml', isZip: false },
  gmt: { driver: 'GMT', ext: 'gmt', mime: 'text/plain', isZip: false },

  // --- Tabular Format ---
  csv: { driver: 'CSV', ext: 'csv', mime: 'text/csv', isZip: false, options: ['-lco', 'GEOMETRY=AS_WKT'] },
};

const LARGE_STREAM_BYTES = 200 * 1024 * 1024; // GeoJSON above this goes through the streaming converter
const MEMORY_LIMIT_BYTES = 1024 * 1024 * 1024; // GDAL in the browser cannot hold files much beyond this

const loadScript = (src: string): Promise<void> =>
  new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-src="${src}"]`)) return resolve();
    const el = document.createElement('script');
    el.src = src;
    el.async = true;
    el.dataset.src = src;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error('Could not load a required component. Check your internet connection and try again.'));
    document.head.appendChild(el);
  });

export const GISConverter: React.FC<{ pair?: ConverterPair }> = ({ pair }) => {
  const [file, setFile] = useState<File | null>(null);
  const [targetFormat, setTargetFormat] = useState<string>(pair?.toKey ?? 'shp');
  const [status, setStatus] = useState<'idle' | 'loading' | 'converting' | 'done' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [outputFileName, setOutputFileName] = useState<string>('');
  const [progressPct, setProgressPct] = useState<number>(0);
  const [progressText, setProgressText] = useState<string>('');
  const [progressLog, setProgressLog] = useState<string[]>([]);
  
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setFile(e.target.files[0]);
      setStatus('idle');
      setDownloadUrl(null);
      setErrorMessage('');
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      setFile(e.dataTransfer.files[0]);
      setStatus('idle');
      setDownloadUrl(null);
      setErrorMessage('');
    }
  };

  const handleConvert = async () => {
    if (!file) return;

    setStatus('loading');
    setProgressText('');
    setProgressLog([]);
    setErrorMessage('');
    setDownloadUrl(null);

    try {
      const isGeoJsonLike = /\.(geojson|json|geojsonl|ndjson|jsonl)$/i.test(file.name);
      if (isGeoJsonLike && file.size > LARGE_STREAM_BYTES && (targetFormat === 'shp' || targetFormat === 'csv')) {
        // Big GeoJSON: read in slices and write straight to disk, so file size is not limited by memory.
        setProgressPct(0);
        setProgressText('Starting...');
        setProgressLog([]);
        setStatus('converting');
        await loadScript('https://cdn.jsdelivr.net/npm/@terraformer/arcgis@2.1.2/dist/t-arcgis.umd.js');
        await loadScript('/stream-export.js');
        const w = window as any;
        const res = await w.GddStream.convertGeoJSONFile({
          file,
          format: targetFormat,
          fileBase: file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_'),
          ui: {
            status: (t: string) => setProgressText(t),
            progress: (f: number, t?: string) => { setProgressPct(Math.min(100, Math.round(f * 100))); if (t) setProgressText(t); },
            log: (m: string) => setProgressLog((l) => [...l, m]),
          },
          deps: { Terraformer: w.Terraformer },
        });
        setProgressLog((l) => [
          ...l,
          `Checked: ${Number(res.features).toLocaleString()} of ${Number(res.listed).toLocaleString()} features are in the output.` +
            (res.nullGeometry ? ` ${Number(res.nullGeometry).toLocaleString()} have no usable geometry and were kept with an empty geometry.` : ''),
        ]);
        setDownloadUrl(URL.createObjectURL(res.file));
        setOutputFileName(res.filename);
        setStatus('done');
        return;
      }
      if (file.size > MEMORY_LIMIT_BYTES) {
        throw new Error(
          isGeoJsonLike
            ? 'This GeoJSON is larger than 1 GB. For files this big, choose Shapefile or CSV as the output: those are written straight to disk and have no size limit.'
            : 'This file is larger than 1 GB. Only GeoJSON (to Shapefile or CSV) can be converted at this size in the browser, because other formats must be loaded into memory. For other big files use QGIS or ogr2ogr on your computer.'
        );
      }

      let filesToProcess: File[] = [];

      const lowerName = file.name.toLowerCase();
      const isKmz = lowerName.endsWith('.kmz');
      if (lowerName.endsWith('.zip') || isKmz) {
        const zip = await JSZip.loadAsync(file);
        const extractedFiles: File[] = [];

        for (const [relativePath, zipEntry] of Object.entries(zip.files)) {
          if (!zipEntry.dir && !relativePath.includes('__MACOSX') && !relativePath.endsWith('.DS_Store')) {
            const fileName = relativePath.split('/').pop() || relativePath;
            const blob = await zipEntry.async('blob');
            extractedFiles.push(
              new File([blob], fileName, { type: 'application/octet-stream' })
            );
          }
        }
        // A KMZ is a zipped KML: hand GDAL only the KML document, not the bundled icons.
        filesToProcess = isKmz
          ? extractedFiles.filter((f) => f.name.toLowerCase().endsWith('.kml'))
          : extractedFiles;
      } else {
        filesToProcess = [file];
      }

      if (filesToProcess.length === 0) {
        throw new Error(isKmz ? 'This KMZ does not contain a KML document.' : 'The uploaded zip file appears to be empty.');
      }

      const gdalModule = await import('gdal3.js');
      const initGdal = gdalModule.default || gdalModule;
      const gdal = await (initGdal as any)({
        path: 'https://cdn.jsdelivr.net/npm/gdal3.js@2.8.1/dist/package',
        useWorker: false,
      });

      setStatus('converting');

      const isCsvInput = filesToProcess.length === 1 && filesToProcess[0].name.toLowerCase().endsWith('.csv');
      // CSV input: detect common longitude/latitude or WKT column names so point tables become real geometries.
      const openOptions = isCsvInput
        ? [
            'X_POSSIBLE_NAMES=lon,lng,long,longitude,x,Lon,Lng,Longitude,X',
            'Y_POSSIBLE_NAMES=lat,latitude,y,Lat,Latitude,Y',
            'GEOM_POSSIBLE_NAMES=wkt,WKT,geometry,geom,the_geom,Geometry',
            'KEEP_GEOM_COLUMNS=NO',
          ]
        : [];
      const openResult = await gdal.open(filesToProcess, openOptions);
      if (!openResult || !openResult.datasets || openResult.datasets.length === 0) {
        throw new Error('GDAL could not read this file. Please ensure it is a valid GIS format.');
      }
      const dataset = openResult.datasets[0];

      // Every feature must make it to the output. Count what is in the file now, and compare after converting.
      const countFeatures = async (ds: any): Promise<number | null> => {
        try {
          const info = await gdal.ogrinfo(ds, ['-so', '-al', '-json']);
          let total = 0;
          for (const l of info.layers || []) {
            if (typeof l.featureCount !== 'number' || l.featureCount < 0) return null;
            total += l.featureCount;
          }
          return total;
        } catch {
          return null;
        }
      };
      const inputCount = await countFeatures(dataset);

      const safeName = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
      const config = FORMAT_CONFIG[targetFormat] || FORMAT_CONFIG['geojson'];

      // Build base options
      const options = ['-f', config.driver];
      
      // Single-file formats merge every source layer into one named layer (GeoJSON can only hold one).
      // Zip formats (Shapefile, MapInfo TAB) write one file per source layer, so each keeps its own name
      // and its own geometry type. Forcing one name onto several layers breaks mixed point/line/polygon files.
      if (!config.isZip) {
        options.push('-nln', safeName);
      }

      // Add format-specific options
      if (config.options) {
        options.push(...config.options);
      }
      
      // Force WGS84 for formats that strictly require it (KML, GPX, GeoRSS)
      if (config.forceWGS84) {
        options.push('-t_srs', 'EPSG:4326');
      }

      if (isCsvInput) {
        // Plain CSV carries no CRS; assume WGS84 (the usual case for lon/lat columns).
        options.push('-s_srs', 'EPSG:4326');
      }

      const outFileName = config.isZip ? safeName : `${safeName}.${config.ext}`;

      // Run the conversion
      await gdal.ogr2ogr(dataset, options, outFileName);

      // Retrieve generated files
      const outputFiles = await gdal.getOutputFiles();

      let blob: Blob;
      let outputCount: number | null = null;

      if (config.isZip) {
        const zip = new JSZip();
        let foundFiles = false;
        
        for (const fileInfo of outputFiles) {
          const fileName = fileInfo.path.split('/').pop();
          if (fileName) {
            const fileExt = fileName.substring(fileName.lastIndexOf('.')).toLowerCase();
            // Check for Shapefile components (.shp, .shx, .dbf, .prj, .cpg)
            // OR MapInfo TAB components (.tab, .dat, .map, .id)
            if (['.shp', '.shx', '.dbf', '.prj', '.cpg', '.tab', '.dat', '.map', '.id'].includes(fileExt)) {
              const fileBytes = await gdal.getFileBytes(fileInfo.path);
              zip.file(fileName, fileBytes);
              foundFiles = true;
            }
          }
        }
        
        if (!foundFiles) {
          throw new Error(`Conversion failed. GDAL could not produce the required components for ${config.driver}.`);
        }
        blob = await zip.generateAsync({ type: 'blob' });
        // re-open what was written and count it
        try {
          const written: File[] = [];
          for (const fileInfo of outputFiles) {
            const fileName = fileInfo.path.split('/').pop();
            if (fileName && /\.(shp|shx|dbf|prj|cpg|tab|dat|map|id)$/i.test(fileName)) {
              written.push(new File([await gdal.getFileBytes(fileInfo.path)], fileName));
            }
          }
          const reopened = await gdal.open(written);
          outputCount = await countFeatures(reopened.datasets[0]);
          try { await gdal.close(reopened.datasets[0]); } catch { /* ignore */ }
        } catch { outputCount = null; }

      } else {
        // GDAL's GeoRSS driver leaves a trailing dot on the output name ("file.rss."), so accept both.
        const targetFile = outputFiles.find((f: any) => f.path.endsWith(`.${config.ext}`) || f.path.endsWith(`.${config.ext}.`));
        
        if (!targetFile) {
          throw new Error(`Conversion failed. GDAL could not produce the ${config.ext.toUpperCase()} file.`);
        }
        
        const fileBytes = await gdal.getFileBytes(targetFile.path);
        blob = new Blob([fileBytes], { type: config.mime });
        try {
          if (config.ext === 'kml') {
            // reading KML back skips placemarks that have no geometry, so count the placemarks in the text
            outputCount = (new TextDecoder().decode(fileBytes).match(/<Placemark[\s>]/g) || []).length;
          } else {
            const reopened = await gdal.open(new File([fileBytes], `check.${config.ext}`));
            outputCount = await countFeatures(reopened.datasets[0]);
            try { await gdal.close(reopened.datasets[0]); } catch { /* ignore */ }
          }
        } catch { outputCount = null; }
      }

      if (inputCount !== null && outputCount !== null && outputCount !== inputCount) {
        throw new Error(
          `${config.driver} can only hold ${outputCount.toLocaleString()} of the ${inputCount.toLocaleString()} features in your file (it cannot store every record, for example records without geometry). ` +
            'Nothing is left out silently, so no file was created. Choose GeoPackage, GeoJSON or CSV, which keep every record.'
        );
      }
      setProgressLog((l) => [
        ...l,
        inputCount !== null && outputCount !== null
          ? `Checked: ${outputCount.toLocaleString()} of ${inputCount.toLocaleString()} features are in the output.`
          : 'The output could not be re-read to count its features, so the count was not checked.',
      ]);

      try { await gdal.close(dataset); } catch (e) {}

      const url = URL.createObjectURL(blob);
      setDownloadUrl(url);
      setOutputFileName(`${safeName}.${config.ext}`);
      setStatus('done');

    } catch (err: any) {
      console.error('Conversion error details:', err);
      
      let errorText = '';
      if (Array.isArray(err) && err.length > 0) {
        errorText = err.map((e: any) => String(e)).join('\n');
      } else if (err instanceof Error) {
        errorText = err.message;
      } else if (typeof err === 'string') {
        errorText = err;
      } else if (err && typeof err === 'object') {
        errorText = err.message || JSON.stringify(err);
      }

      if (/source layer has no\s*coordinate system/i.test(errorText)) {
        setErrorMessage('This file has no coordinate system (projection) defined, so it cannot be reprojected. Add a .prj file to your zip, or choose a format that keeps the original coordinates (GeoPackage, Shapefile, GML, DXF).');
      } else if (/hDS' is NULL/i.test(errorText)) {
        setErrorMessage(
          targetFormat === 'gpx'
            ? 'GPX can only store points and lines, so polygon data cannot be converted to it. Choose GeoJSON, KML, Shapefile or GeoPackage instead.'
            : 'GDAL could not write this data as ' + (FORMAT_CONFIG[targetFormat]?.driver || targetFormat) + '. The file may contain geometry types this format cannot store. Try GeoPackage or GeoJSON instead.'
        );
      } else if (errorText.includes('.shx') || errorText.includes('.tab')) {
        setErrorMessage('The uploaded file is missing its required index or companion files. Please ensure your .zip contains all necessary components.');
      } else if (/no layer|0 layers|datasets\[0\]/i.test(errorText)) {
        setErrorMessage('No spatial layer was found in this file. For CSV input, include longitude/latitude columns (lon, lat, x, y) or a WKT geometry column.');
      } else if (errorText.includes('Unable to open datasource')) {
        setErrorMessage('Could not open the uploaded file. Please ensure it is a valid, uncorrupted GIS file.');
      } else {
        setErrorMessage(errorText || 'An unknown error occurred during conversion.');
      }
      
      setStatus('error');
    }
  };

  return (
    <>
      {pair ? (
        <SEO
          title={pair.title}
          description={pair.description}
          keywords={`${pair.from} to ${pair.to}, convert ${pair.from} to ${pair.to}, ${pair.from} to ${pair.to} online, free ${pair.from} converter`}
          path={`/convert/${pair.slug}`}
          structuredData={[
            buildBreadcrumbSchema([
              { name: 'Home', path: '/' },
              { name: 'GIS Converter', path: '/converter' },
              { name: `${pair.from} to ${pair.to}`, path: `/convert/${pair.slug}` },
            ]),
            buildFaqSchema(pair.faqs.map((f) => ({ question: f.q, answer: f.a }))),
          ]}
        />
      ) : (
        <SEO
          title="Free GIS Format Converter — 17 Formats Supported"
          description="Instantly convert GIS files online. 100% free, client-side converter supporting Shapefile, GeoJSON, KML, GeoPackage, CSV, GPX, FlatGeobuf, DXF, GML, and more."
          keywords="GIS converter, convert Shapefile to GeoJSON, GeoJSON to KML, KML to Shapefile, GIS file converter online, convert to GPX, convert to FlatGeobuf"
          path="/converter"
          structuredData={buildSoftwareApplicationSchema({ name: 'GIS Format Converter', path: '/converter', description: 'Convert Shapefile, GeoJSON, KML, GeoPackage, CSV, GPX and more in your browser. Handles very large files.' })}
        />
      )}

      <div className="conv-page">
        {/* Tool Card */}
        <div className="md-hero-card conv-card">
          <div className="conv-head">
            <div>
              <h1 className="md-page-title" style={{ fontSize: 'clamp(1.6rem, 4vw, 2rem)' }}>{pair ? `${pair.from} to ${pair.to} Converter` : 'GIS File Converter'}</h1>
              <p className="md-lede">
                {pair ? pair.intro + ' ' : 'Upload your spatial data and convert between 17 vector formats instantly in your browser. '}
                Your files are never uploaded to a server.
              </p>
            </div>
            <span className="md-badge teal"><span className="md-dot" aria-hidden="true" /> 17 formats · runs in your browser</span>
          </div>

          <div
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className="conv-drop"
            style={{
              backgroundColor: file ? 'var(--accent-soft)' : undefined,
            }}
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              style={{ display: 'none' }}
              accept=".geojson,.json,.kml,.kmz,.zip,.gpkg,.csv,.gpx,.fgb,.gml,.dxf,.geojsonl,.topojson,.sqlite,.tab,.mif,.dgn,.jml,.gmt,.rss"
            />
            
            {file ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                <FileType style={{ width: '2.5rem', height: '2.5rem', color: 'var(--accent-color)' }} />
                <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{file.name}</span>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{(file.size / 1024 / 1024).toFixed(2)} MB</span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                <UploadCloud style={{ width: '2.5rem', height: '2.5rem', color: 'var(--text-muted)' }} />
                <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>Click or drag file to upload</span>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Supports .zip Shapefiles, GeoJSON, KML/KMZ, GeoPackage, CSV and more (.zip, .geojson, .kml, .gpkg, etc.)</span>
              </div>
            )}
          </div>

          <div className="conv-grid">
          <div>
            <label className="conv-label">
              Convert To
            </label>
            <select
              value={targetFormat}
              onChange={(e) => setTargetFormat(e.target.value)}
              className="form-input"
            >
              <optgroup label="Standard Web Formats">
                <option value="geojson">GeoJSON (.geojson)</option>
                <option value="geojsonl">GeoJSON Sequence (.geojsonl)</option>
                <option value="fgb">FlatGeobuf (.fgb)</option>
                <option value="kml">Google Earth KML (.kml)</option>
                <option value="gml">Geography Markup Language (.gml)</option>
                <option value="rss">GeoRSS (.rss)</option>
              </optgroup>
              <optgroup label="Desktop GIS & Databases">
                <option value="shp">ESRI Shapefile (.zip)</option>
                <option value="gpkg">GeoPackage (.gpkg)</option>
                <option value="sqlite">SQLite / SpatiaLite (.sqlite)</option>
                <option value="tab">MapInfo TAB (.zip)</option>
                <option value="mif">MapInfo MIF (.mif)</option>
                <option value="dgn">MicroStation DGN (.dgn)</option>
              </optgroup>
              <optgroup label="Engineering & Specialized">
                <option value="gpx">GPS Exchange Format (.gpx)</option>
                <option value="dxf">AutoCAD DXF (.dxf)</option>
                <option value="jml">OpenJUMP JML (.jml)</option>
                <option value="gmt">Generic Mapping Tools (.gmt)</option>
              </optgroup>
              <optgroup label="Tabular Data">
                <option value="csv">CSV with WKT (.csv)</option>
              </optgroup>
            </select>
            
          </div>

          <button
            onClick={handleConvert}
            disabled={!file || status === 'loading' || status === 'converting'}
            className="btn-primary"
            style={{ width: '100%', padding: '0.75rem 1.25rem' }}
          >
            {status === 'loading' || status === 'converting' ? (
              <>
                <Loader2 style={{ width: '1rem', height: '1rem', animation: 'spin 1s linear infinite' }} />
                {status === 'loading' ? 'Loading converter engine...' : 'Converting data...'}
              </>
            ) : (
              'Convert File'
            )}
          </button>
          </div>

            <div className="conv-note">
              <Info style={{ width: '0.9rem', height: '0.9rem', flexShrink: 0, marginTop: '0.1rem' }} />
              <span>
                <strong>Projection Note:</strong> Desktop and database formats (Shapefile, GeoPackage, GML, DXF and others) keep your original coordinate system. GeoJSON, Google Earth (KML), GPX, and GeoRSS are always reprojected to WGS84 (lon/lat), as those formats require.
              </span>
            </div>

          {status === 'converting' && progressText && (
            <div style={{ marginTop: '1rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              <div style={{ width: '100%', backgroundColor: 'var(--bg-hover)', height: '8px', borderRadius: '4px', overflow: 'hidden' }}>
                <div style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent-color)', height: '100%', transition: 'width 0.3s ease' }} />
              </div>
              <p style={{ margin: '0.5rem 0 0 0' }}>{progressText}</p>
              <p style={{ margin: '0.25rem 0 0 0' }}>Large file mode: keep this tab open until the download appears.</p>
            </div>
          )}
          {status === 'done' && progressLog.length > 0 && (
            <ul style={{ marginTop: '0.75rem', fontSize: '0.8rem', color: 'var(--text-muted)', paddingLeft: '1.1rem' }}>
              {progressLog.map((m, i) => <li key={i}>{m}</li>)}
            </ul>
          )}

          {status === 'error' && (
            <div style={{ marginTop: '1rem', padding: '0.75rem', backgroundColor: 'var(--danger-soft)', color: 'var(--danger-color)', borderRadius: '0.375rem', display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: '0.85rem', lineHeight: 1.5 }}>
              <AlertCircle style={{ width: '1rem', height: '1rem', flexShrink: 0, marginTop: '0.1rem' }} />
              <div>{errorMessage}</div>
            </div>
          )}

          {status === 'done' && downloadUrl && (
            <div style={{ marginTop: '1rem', padding: '1rem', backgroundColor: 'var(--success-soft)', border: '1px solid var(--success-color)', borderRadius: '0.375rem', textAlign: 'center' }}>
              <CheckCircle style={{ width: '2rem', height: '2rem', color: 'var(--success-color)', margin: '0 auto 0.5rem auto' }} />
              <p style={{ fontWeight: 600, color: 'var(--success-color)', marginBottom: '1rem' }}>Conversion Complete!</p>
              <a
                href={downloadUrl}
                download={outputFileName}
                className="btn-primary"
                style={{ display: 'inline-flex', backgroundColor: 'var(--success-color)' }}
              >
                <Download style={{ width: '1rem', height: '1rem' }} />
                Download {outputFileName}
              </a>
            </div>
          )}
        </div>

        <AdSlot slotId={ADSENSE_SLOT_ID} minHeight={90} />

        {/* SEO Content */}
        <div className="conv-editorial">
          {pair && (
            <>
              <section style={sectionStyle}>
                <h2 style={h2Style}>How to convert {pair.from} to {pair.to}</h2>
                <p style={{ fontSize: '0.95rem', lineHeight: 1.75, color: 'var(--text-main)' }}>{pair.whenToUse}</p>
                <ol style={{ ...ulStyle, paddingLeft: '1.5rem', fontSize: '0.95rem' }}>
                  {pair.steps.map((t) => <li key={t}>{t}</li>)}
                </ol>
                {pair.guide && (
                  <p style={{ fontSize: '0.95rem' }}>Read more: <Link to={pair.guide.path} style={linkStyle}>{pair.guide.label}</Link></p>
                )}
              </section>
              <section style={sectionStyle}>
                <h2 style={h2Style}>Things to watch out for</h2>
                <ul style={ulStyle}>{pair.watchOut.map((t) => <li key={t}>{t}</li>)}</ul>
              </section>
              <section style={sectionStyle}>
                <h2 style={h2Style}>Frequently asked questions</h2>
                {pair.faqs.map((f) => (
                  <div key={f.q} style={{ marginBottom: '1rem' }}>
                    <strong style={{ display: 'block', fontSize: '0.95rem' }}>{f.q}</strong>
                    <span style={{ fontSize: '0.92rem', color: 'var(--text-muted)', lineHeight: 1.7 }}>{f.a}</span>
                  </div>
                ))}
              </section>
            </>
          )}
          <section style={sectionStyle}>
            <h2 style={h2Style}>How to Convert GIS Files Online</h2>
            <p style={{ fontSize: '0.95rem', lineHeight: 1.75, color: 'var(--text-main)' }}>
              Our GIS converter makes it incredibly easy to transform spatial data between different formats. Whether you need to convert a Shapefile to GeoJSON for a web application, or a KML file to a Shapefile for desktop GIS software, this tool handles it all instantly.
            </p>
            <ol className="conv-steps">
              <li>Select your source file. If uploading a Shapefile or MapInfo TAB, make sure it is zipped (.zip) and contains all necessary companion files.</li>
              <li>Choose your desired output format from the dropdown menu.</li>
              <li>Click <strong>Convert File</strong>. Our engine will parse the geometry and attributes and build your new file in seconds.</li>
            </ol>
          </section>

          <section style={sectionStyle}>
            <h2 style={h2Style}>Supported Formats</h2>
            <p style={{ fontSize: '0.95rem', lineHeight: 1.75, color: 'var(--text-main)' }}>
              You can convert to 17 vector output formats, using the trusted open-source GDAL library:
            </p>
            <ul className="conv-fmt-list">
              <li><strong>ESRI Shapefile</strong> — The universal standard for desktop GIS.</li>
              <li><strong>GeoJSON</strong> — The modern format for web mapping and APIs.</li>
              <li><strong>Google Earth KML</strong> — Perfect for viewing data in Google Earth.</li>
              <li><strong>GeoPackage (GPKG)</strong> — The modern SQLite-based container for QGIS and ArcGIS Pro.</li>
              <li><strong>CSV</strong> — Spreadsheet-ready data with a WKT geometry column.</li>
              <li><strong>GPX</strong> — The standard format for GPS devices and fitness trackers.</li>
              <li><strong>FlatGeobuf (FGB)</strong> — An extremely fast, binary format optimized for web streaming.</li>
              <li><strong>GML</strong> — The XML-based OGC standard for government data exchange.</li>
              <li><strong>DXF</strong> — A CAD format compatible with AutoCAD and drafting software.</li>
              <li><strong>GeoJSON Sequence</strong> — Newline-delimited GeoJSON for processing massive datasets.</li>
              <li><strong>MapInfo TAB &amp; MIF</strong> — Legacy formats widely used in local government and utilities.</li>
              <li><strong>SQLite / SpatiaLite</strong> — Lightweight, file-based spatial databases.</li>
              <li><strong>MicroStation DGN</strong> — A CAD format common in engineering and infrastructure.</li>
              <li><strong>OpenJUMP JML</strong> — An open XML-based GIS format.</li>
              <li><strong>GMT</strong> — A format used for generating maps in Generic Mapping Tools.</li>
              <li><strong>GeoRSS</strong> — A simple XML format for geospatial feeds.</li>
            </ul>
          </section>

          <section style={sectionStyle}>
            <h2 style={h2Style}>Why Use a Client-Side Converter?</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
                <ShieldCheck style={{ width: '1.5rem', height: '1.5rem', color: 'var(--success-color)', flexShrink: 0 }} />
                <div>
                  <strong style={{ display: 'block', fontSize: '0.95rem', color: 'var(--text-main)' }}>100% Private and Secure</strong>
                  <span style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>Unlike other converters, your data is never uploaded to a server. Everything is processed locally, inside your browser.</span>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
                <Zap style={{ width: '1.5rem', height: '1.5rem', color: 'var(--accent-color)', flexShrink: 0 }} />
                <div>
                  <strong style={{ display: 'block', fontSize: '0.95rem', color: 'var(--text-main)' }}>Blazing Fast</strong>
                  <span style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>No waiting for uploads or downloads to a server. Conversions happen instantly on your device.</span>
                </div>
              </div>
            </div>
          </section>

          <section style={sectionStyle}>
            <h2 style={h2Style}>Popular conversions</h2>
            <ul style={ulStyle}>
              {CONVERTER_PAIRS.filter((p) => p.slug !== pair?.slug).map((p) => (
                <li key={p.slug}><Link to={`/convert/${p.slug}`} style={linkStyle}>{p.from} to {p.to}</Link></li>
              ))}
            </ul>
          </section>

          <section style={sectionStyle}>
            <h2 style={h2Style}>Related Tools &amp; Guides</h2>
            <p style={{ fontSize: '0.95rem', lineHeight: 1.75, color: 'var(--text-main)' }}>
              Need to download data directly from an ArcGIS REST service? Use our <Link to="/download" style={linkStyle}>GIS Data Downloader</Link> to query and export FeatureServers directly. 
              <br /><br />
              Want to learn more about these formats? Read our guide on <Link to="/blog/geojson-vs-shapefile-vs-geopackage" style={linkStyle}>GeoJSON vs Shapefile vs GeoPackage</Link> to understand which format is best for your project.
            </p>
          </section>
        </div>
      </div>
    </>
  );
};

export default GISConverter;