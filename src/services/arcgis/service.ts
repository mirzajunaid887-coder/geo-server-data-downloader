import { ArcGISLayerMetadata } from '../../types/arcgis';
import { cleanLayerUrl, describeArcGISError, isRetryableServerError } from './query';

async function requestMetadata(targetUrl: string): Promise<{ data: any | null; nonJson: boolean }> {
  let response: Response;
  try {
    response = await fetch(targetUrl);
  } catch {
    // A TypeError from fetch means the browser blocked the request (CORS or a bot-protection page),
    // the server is offline, or the connection was lost.
    throw new Error(
      'This server blocks requests from other websites (CORS or bot protection), or it is offline. ' +
        'The link may still open in your own browser tab.'
    );
  }
  const text = await response.text();
  try {
    return { data: JSON.parse(text), nonJson: false };
  } catch {
    if (!response.ok) throw new Error(`Failed to fetch ArcGIS metadata: ${response.status} ${response.statusText}`.trim());
    return { data: null, nonJson: true };
  }
}

export async function fetchArcGISMetadata(url: string): Promise<ArcGISLayerMetadata> {
  const cleanUrl = cleanLayerUrl(url);

  // Try pretty-printed JSON first, then plain JSON, and retry a few times. Some servers reject one format,
  // and some have an unhealthy back-end node that answers every other request with a generic error.
  const formats = ['pjson', 'json', 'pjson', 'json', 'pjson', 'json'];
  let last: { data: any | null; nonJson: boolean } = { data: null, nonJson: true };
  for (let i = 0; i < formats.length; i++) {
    last = await requestMetadata(`${cleanUrl}?f=${formats[i]}`);
    if (last.data && !last.data.error) return last.data;
    if (last.data && last.data.error && !isRetryableServerError(last.data.error) && i >= 1) break;
    if (last.nonJson && i >= 1) break;
    if (i < formats.length - 1) await new Promise((r) => setTimeout(r, 300 * (i + 1)));
  }

  if (!last.data) {
    throw new Error(
      'This link did not return ArcGIS data (it returned a web page or XML). Paste an ArcGIS FeatureServer / MapServer layer URL, ' +
        'or a WFS link (ending in /wfs or /ows). WMS links only draw pictures and cannot be downloaded.'
    );
  }
  throw new Error(`ArcGIS Error: ${describeArcGISError(last.data.error)}`);
}
