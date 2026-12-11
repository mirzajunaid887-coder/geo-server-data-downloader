/**
 * Feature download engine.
 *
 * This mirrors how geodatadownloader.com pulls data (app/arcgis.ts + app/downloader.ts):
 *
 *   1. Ask the layer for ALL object IDs                      (returnIdsOnly=true)
 *   2. Split the IDs into small pages (200)
 *   3. For each page query   where=<OIDFIELD> IN (id,id,...)
 *        outFields=*, returnGeometry=true, outSR=4326, f=json   <-- plain Esri JSON
 *   4. Keep features with missing/invalid geometry (empty geometry, all attributes kept)
 *   5. Convert Esri JSON -> GeoJSON on the CLIENT with @terraformer/arcgis
 *
 * The important differences from the old implementation:
 *   - We NEVER ask the server for f=geojson. Many ArcGIS Server MapServer layers
 *     (older versions, or layers with certain data sources) reject it with
 *     "Failed to execute query."  Esri JSON is supported everywhere.
 *   - The OID field name is read from the layer's fields (type esriFieldTypeOID),
 *     because MapServer sublayers often don't expose a top-level `objectIdField`.
 *   - outSR=4326 is requested explicitly so coordinates are always lon/lat.
 *   - Pages are 200 IDs (not 1000) so we never exceed a server's maxRecordCount
 *     or URL / POST size limits.
 */
import { arcgisToGeoJSON } from '@terraformer/arcgis';

export const PAGE_SIZE = 200;
export const DEFAULT_CONCURRENCY = 6; // geodatadownloader defaults to 2 and allows up to 20
const MAX_RETRIES = 6; // flaky back-end nodes can fail several requests in a row

type Params = Record<string, string>;

export function cleanLayerUrl(rawUrl: string): string {
  let cleaned = (rawUrl ?? '').trim();
  try {
    const u = new URL(cleaned);
    cleaned = u.origin + u.pathname;
  } catch {
    cleaned = cleaned.split('?')[0].split('#')[0];
  }
  // An https page cannot call an http server (the browser blocks it as mixed content), and many servers
  // redirect http to https anyway, so use https directly.
  if (typeof location !== 'undefined' && location.protocol === 'https:' && /^http:\/\//i.test(cleaned)) {
    cleaned = cleaned.replace(/^http:/i, 'https:');
  }
  return cleaned.replace(/\/query\/?$/i, '').replace(/\/+$/, '');
}

/**
 * Some servers sit behind several back-end nodes and one of them is unhealthy, so identical requests
 * alternate between success and a generic error (for example code 500 with the message "json", or
 * "Unable to complete operation"). Those are worth retrying. Auth, permission and bad-query errors are not.
 */
export function isRetryableServerError(err: any): boolean {
  if (!err) return false;
  const code = Number(err.code);
  if (code === 498 || code === 499 || code === 401 || code === 403) return false;
  if (code >= 500) return true;
  const msg = String(err.message || '');
  return /unable to complete operation|timed? ?out|temporarily|service busy|too many requests|^json$/i.test(msg.trim());
}

export function describeArcGISError(err: any): string {
  if (!err) return 'Unknown ArcGIS error';
  if (typeof err === 'string') return err;
  const details = Array.isArray(err.details) && err.details.length ? ` (${err.details.join('; ')})` : '';
  return `${err.message || 'ArcGIS server error'}${err.code ? ` [code ${err.code}]` : ''}${details}`;
}

/**
 * Same transport rule the ArcGIS JS SDK uses: GET for short requests,
 * POST (form-encoded, no preflight) when the URL would get long.
 */
async function arcgisRequest(url: string, params: Params, signal?: AbortSignal): Promise<any> {
  try {
    return await arcgisRequestOnce(url, params, signal);
  } catch (e: any) {
    // Network hiccups / throttling: retry with backoff instead of failing the whole download.
    const transient = e?.transient || e instanceof TypeError;
    if (!transient) throw e;
    let lastErr = e;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      await new Promise((r) => setTimeout(r, 400 * 2 ** (attempt - 1) + Math.random() * 200));
      try {
        return await arcgisRequestOnce(url, params, signal);
      } catch (err: any) {
        lastErr = err;
        if (!(err?.transient || err instanceof TypeError)) throw err;
      }
    }
    throw lastErr;
  }
}

async function arcgisRequestOnce(url: string, params: Params, signal?: AbortSignal): Promise<any> {
  const body = new URLSearchParams({ ...params, f: 'json' });
  const getUrl = `${url}?${body.toString()}`;

  const res =
    getUrl.length < 2000
      ? await fetch(getUrl, { signal })
      : await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
          signal,
        });

  if (!res.ok) {
    const err: any = new Error(`HTTP ${res.status} ${res.statusText} from ${url}`);
    err.transient = res.status === 429 || res.status >= 500;
    throw err;
  }
  const json = await res.json();
  // ArcGIS often returns HTTP 200 with an { error: {...} } body
  if (json?.error) {
    const e: any = new Error(describeArcGISError(json.error));
    e.transient = isRetryableServerError(json.error);
    throw e;
  }
  return json;
}

interface LayerInfo {
  oidField: string;
}

const layerInfoCache = new Map<string, Promise<LayerInfo>>();

async function getLayerInfo(layerUrl: string): Promise<LayerInfo> {
  const base = cleanLayerUrl(layerUrl);
  let cached = layerInfoCache.get(base);
  if (!cached) {
    cached = (async () => {
      const meta = await arcgisRequest(base, {});
      const oidField =
        meta.fields?.find((f: any) => f.type === 'esriFieldTypeOID')?.name ??
        meta.objectIdField ??
        'OBJECTID';
      return { oidField };
    })();
    layerInfoCache.set(base, cached);
    cached.catch(() => layerInfoCache.delete(base));
  }
  return cached;
}

/** Step 1: every object id in the layer (optionally filtered). */
export async function fetchAllObjectIds(layerUrl: string, where = '1=1'): Promise<number[]> {
  const base = cleanLayerUrl(layerUrl);
  const data = await arcgisRequest(`${base}/query`, { where, returnIdsOnly: 'true' });
  return data.objectIds || [];
}

/** The server's own total for the layer (returnCountOnly), or null when the server does not report one. */
export async function fetchFeatureCount(layerUrl: string, where = '1=1'): Promise<number | null> {
  const base = cleanLayerUrl(layerUrl);
  const data = await arcgisRequest(`${base}/query`, { where, returnCountOnly: 'true' });
  return typeof data.count === 'number' ? data.count : null;
}

function paginate<T>(items: T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) pages.push(items.slice(i, i + size));
  return pages;
}

export const hasValidGeometry = (f: any): boolean => {
  const g = f?.geometry;
  if (!g) return false;
  if (g.rings) return g.rings.every((r: any[]) => r?.length > 1);
  if (g.paths) return g.paths.every((p: any[]) => p?.length > 0);
  if (g.points) return g.points.length > 0;
  return g.x !== undefined && g.x !== null && g.y !== undefined && g.y !== null;
};

/** Thrown when the saved features do not match the object IDs the server listed. Nothing is dropped silently. */
export class IncompleteDownloadError extends Error {
  missingIds: number[];
  expected: number;
  received: number;
  /** Everything that WAS downloaded, so the caller can still offer it (clearly marked incomplete). */
  features: any[];
  constructor(missingIds: number[], expected: number, received: number, features: any[]) {
    super(
      `Download incomplete: the server listed ${expected.toLocaleString()} features but only ${received.toLocaleString()} could be saved. ` +
        `${missingIds.length.toLocaleString()} feature(s) are missing (IDs: ${missingIds.slice(0, 50).join(', ')}${missingIds.length > 50 ? ', ...' : ''}).`
    );
    this.name = 'IncompleteDownloadError';
    this.missingIds = missingIds;
    this.expected = expected;
    this.received = received;
    this.features = features;
  }
}

export interface FetchFeaturesOptions {
  /** Ask the server for coordinates in the layer's own coordinate system (pass its outSR) instead of WGS84. */
  outSR?: string;
  signal?: AbortSignal;
}

const oidOf = (f: any, oidField: string): number | undefined => {
  const a = f?.attributes ?? {};
  let v = a[oidField];
  if (v === undefined) {
    const k = Object.keys(a).find((x) => x.toLowerCase() === oidField.toLowerCase());
    if (k) v = a[k];
  }
  return typeof v === 'number' ? v : v === undefined || v === null ? undefined : Number(v);
};

/** Step 3: one page of features as Esri JSON, with fallbacks if the server objects. */
async function queryPage(base: string, oidField: string, ids: number[], opts: FetchFeaturesOptions = {}): Promise<any[]> {
  const common: Params = {
    outFields: '*',
    returnGeometry: 'true',
    outSR: opts.outSR || '4326', // GeoJSON is always 4326 unless the caller asks for the layer's own system
  };

  const attempts: Params[] = [
    { ...common, where: `${oidField} IN (${ids.join(',')})` }, // exactly what geodatadownloader does
    { ...common, objectIds: ids.join(',') }, // alternate way to ask for the same ids
  ];

  let lastError: Error | null = null;
  for (const params of attempts) {
    try {
      const data = await arcgisRequest(`${base}/query`, params, opts.signal);
      return data.features || [];
    } catch (e: any) {
      if (e?.name === 'AbortError') throw e;
      lastError = e;
    }
  }

  // Both styles failed. If the page has more than one id, split it and try again;
  // that isolates a single problematic feature (or a size limit) instead of failing everything.
  if (ids.length > 1) {
    const mid = Math.ceil(ids.length / 2);
    const left = await queryPage(base, oidField, ids.slice(0, mid), opts);
    const right = await queryPage(base, oidField, ids.slice(mid), opts);
    return [...left, ...right];
  }

  throw new Error(`Query failed for feature ${oidField}=${ids[0]}: ${lastError?.message ?? 'unknown error'}`);
}

/**
 * Fetches one page and makes sure every listed ID came back. IDs the server skipped (a size limit, a flaky
 * back-end node) are asked for again in smaller groups, down to one by one. Whatever is still missing after
 * that is returned so the caller can report it. A feature is never discarded for lacking geometry.
 */
async function fetchPageVerified(
  base: string,
  oidField: string,
  ids: number[],
  opts: FetchFeaturesOptions
): Promise<{ features: any[]; missing: number[] }> {
  const wanted = new Set(ids);
  const got = new Map<number, any>();
  const take = (feats: any[]) => {
    for (const f of feats) {
      const id = oidOf(f, oidField);
      if (id !== undefined && wanted.has(id) && !got.has(id)) got.set(id, f);
    }
  };
  take(await queryPage(base, oidField, ids, opts));

  for (const size of [25, 5, 1]) {
    const missing = ids.filter((id) => !got.has(id));
    if (!missing.length) break;
    for (let i = 0; i < missing.length; i += size) {
      const chunk = missing.slice(i, i + size);
      try {
        take(await queryPage(base, oidField, chunk, opts));
      } catch (e: any) {
        if (e?.name === 'AbortError') throw e;
        /* keep it in the missing list; reported at the end */
      }
    }
  }
  return { features: ids.filter((id) => got.has(id)).map((id) => got.get(id)), missing: ids.filter((id) => !got.has(id)) };
}

/** Esri JSON feature -> GeoJSON feature. Unusable geometry becomes null; attributes are always kept. */
function toGeoJsonFeatures(esriFeatures: any[]): any[] {
  const prepared = esriFeatures.map((f) => (hasValidGeometry(f) ? f : { ...f, geometry: undefined }));
  const fc = arcgisToGeoJSON({ features: prepared, spatialReference: { wkid: 4326 } } as any) as unknown as GeoJSON.FeatureCollection;
  return fc.features;
}

/**
 * Steps 2–5. Takes the ids from fetchAllObjectIds and returns GeoJSON features.
 * Every listed ID must come back: if some cannot be fetched after retrying, an IncompleteDownloadError
 * (with the list of missing IDs and the partial result) is thrown instead of returning a short list.
 */
export async function fetchFeaturesBatch(
  url: string,
  objectIds: number[],
  onProgress?: (done: number, total: number) => void,
  concurrency = DEFAULT_CONCURRENCY,
  opts: FetchFeaturesOptions = {}
): Promise<any[]> {
  const base = cleanLayerUrl(url);
  const { oidField } = await getLayerInfo(base);
  // Callers may omit the callback (or pass something that isn't a function) - never crash on it.
  const report = typeof onProgress === 'function' ? onProgress : () => {};
  const unique = Array.from(new Set(objectIds));
  const pages = paginate(unique, PAGE_SIZE);
  const results: any[][] = new Array(pages.length);
  const missingAll: number[] = [];
  let next = 0;
  let done = 0;

  const worker = async () => {
    while (true) {
      if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const i = next++;
      if (i >= pages.length) return;
      const { features, missing } = await fetchPageVerified(base, oidField, pages[i]!, opts);
      results[i] = toGeoJsonFeatures(features);
      missingAll.push(...missing);
      done++;
      report(done, pages.length);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, pages.length) }, worker));
  const all = results.flat();
  if (missingAll.length || all.length !== unique.length) {
    throw new IncompleteDownloadError(missingAll.sort((a, b) => a - b), unique.length, all.length, all);
  }
  return all;
}

/** Convenience: ids + features in one call. */
export async function downloadLayerFeatures(
  url: string,
  onProgress?: (done: number, total: number) => void,
  where = '1=1'
): Promise<any[]> {
  const ids = await fetchAllObjectIds(url, where);
  if (ids.length === 0) return [];
  return fetchFeaturesBatch(url, ids, onProgress);
}
