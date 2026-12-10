import React from 'react';
import { Helmet } from 'react-helmet-async';
import { APP_CONFIG } from '../config/app';

/* ============================================================
   SITE CONSTANTS
   ============================================================ */

const SITE_NAME = APP_CONFIG.APP_NAME || 'Geo Server Data Downloader';

/** Normalised site URL — accepts either "example.com" or "https://example.com/" */
const SITE_URL = (() => {
  const raw = APP_CONFIG.APP_DOMAIN || 'https://www.geo-server-data-downloader.com';
  const clean = raw.replace(/\/+$/, '');
  return clean.startsWith('http') ? clean : `https://${clean}`;
})();

const DEFAULT_IMAGE = `${SITE_URL}/og-image.png`; // 1200x630 social preview
const LOGO_URL = `${SITE_URL}/android-chrome-512x512.png`; // square logo for schema.org

/** Fallback title for the home page (keyword-rich, under 60 chars) */
const DEFAULT_HOME_TITLE =
  'Geo Server Data Downloader | Free GIS Data Export Tool';

const DEFAULT_DESCRIPTION =
  'Free online GIS data downloader. Export ArcGIS REST, WFS and other spatial services as Shapefile, GeoJSON, KML or GeoPackage — in your browser.';

const DEFAULT_KEYWORDS =
  'GIS data downloader, ArcGIS REST feature service, WFS downloader, GeoJSON to Shapefile, GIS layer exporter, spatial data tool, Download GIS Data, Free GIS Data, Esri Data Downloader';

/** Appended to page titles only when the result still fits in a SERP snippet. */
const TITLE_SUFFIX = ` | ${SITE_NAME}`;
const MAX_TITLE = 60;
const MAX_DESCRIPTION = 160;

/* ============================================================
   COMPONENT
   ============================================================ */

interface SEOProps {
  /** Page-specific title. Suffixed with "| Site Name" when it fits. */
  title?: string;
  /** Meta description — 150–160 chars is ideal. */
  description?: string;
  /** Comma-separated keywords (optional, mainly for Bing). */
  keywords?: string;
  /** Route path starting with "/" — e.g. "/about". Used to build the canonical URL. */
  path?: string;
  /** Relative or absolute image URL for social previews. */
  image?: string;
  /** Open Graph type. */
  type?: 'website' | 'article' | 'product';
  /** Set to true to tell search engines not to index this page. */
  noindex?: boolean;
  /** ISO dates for article pages (og article:* tags). */
  publishedTime?: string;
  modifiedTime?: string;
  /** JSON-LD structured data (object or array of objects). */
  structuredData?: object | object[];
  /** Optional extra <meta> / <link> tags. */
  children?: React.ReactNode;
}

export const SEO: React.FC<SEOProps> = ({
  title,
  description = DEFAULT_DESCRIPTION,
  keywords = DEFAULT_KEYWORDS,
  path = '',
  image = DEFAULT_IMAGE,
  type = 'website',
  noindex = false,
  publishedTime,
  modifiedTime,
  structuredData,
  children,
}) => {
  // Only append the brand suffix when the whole title stays snippet-sized.
  const fullTitle = title
    ? title.length + TITLE_SUFFIX.length > MAX_TITLE
      ? title
      : `${title}${TITLE_SUFFIX}`
    : DEFAULT_HOME_TITLE;

  // Cut at a sentence end when possible, otherwise at a word boundary - never mid-word,
  // never with a dangling "..." or connector word.
  const clampDescription = (raw: string): string => {
    const text = raw.replace(/\s+/g, ' ').trim();
    if (text.length <= MAX_DESCRIPTION) return text;
    const cut = text.slice(0, MAX_DESCRIPTION);
    const sentenceEnd = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    if (sentenceEnd >= 90) return cut.slice(0, sentenceEnd + 1);
    const lastSpace = cut.lastIndexOf(' ');
    let out = cut.slice(0, lastSpace > 0 ? lastSpace : MAX_DESCRIPTION);
    out = out.replace(/[\s,;:\u2014\u2013-]+$/, '');
    out = out.replace(/\s+(a|an|the|and|or|for|to|of|in|on|with|as|by|from|into)$/i, '');
    return out;
  };

  const metaDescription = clampDescription(description);

  const normalisedPath =
    path === '' || path.startsWith('/') ? path : `/${path}`;
  const canonicalUrl = `${SITE_URL}${normalisedPath}`;

  const imageUrl = image.startsWith('http') ? image : `${SITE_URL}${image}`;

  const ldArray = structuredData
    ? Array.isArray(structuredData)
      ? structuredData
      : [structuredData]
    : [];

  return (
    <Helmet>
      {/* Primary */}
      <title>{fullTitle}</title>
      <meta name="description" content={metaDescription} />
      {/* meta keywords intentionally omitted: ignored by Google and Bing */}
      <link rel="canonical" href={canonicalUrl} />

      {/* Robots */}
      <meta
        name="robots"
        content={noindex ? 'noindex,nofollow' : 'index,follow'}
      />

      {/* Open Graph */}
      <meta property="og:type" content={type} />
      <meta property="og:url" content={canonicalUrl} />
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={metaDescription} />
      <meta property="og:image" content={imageUrl} />
      <meta property="og:image:alt" content={`${SITE_NAME} preview`} />
      {imageUrl === DEFAULT_IMAGE && <meta property="og:image:width" content="1200" />}
      {imageUrl === DEFAULT_IMAGE && <meta property="og:image:height" content="630" />}
      {publishedTime && <meta property="article:published_time" content={publishedTime} />}
      {modifiedTime && <meta property="article:modified_time" content={modifiedTime} />}
      <meta property="og:site_name" content={SITE_NAME} />

      {/* Twitter / X */}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={fullTitle} />
      <meta name="twitter:description" content={metaDescription} />
      <meta name="twitter:image" content={imageUrl} />
      <meta name="twitter:image:alt" content={`${SITE_NAME} preview`} />

      {/* JSON-LD structured data */}
      {ldArray.map((data, i) => (
        <script key={i} type="application/ld+json">
          {JSON.stringify(data)}
        </script>
      ))}

      {children}
    </Helmet>
  );
};

export default SEO;

/* ============================================================
   REUSABLE JSON-LD SCHEMA BUILDERS
   ============================================================ */

/**
 * WebApplication schema — use on the Home page only.
 * If you keep the one in index.html, you can skip this.
 */
export const buildWebApplicationSchema = () => ({
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: SITE_NAME,
  url: SITE_URL,
  description: DEFAULT_DESCRIPTION,
  applicationCategory: 'GISApplication',
  operatingSystem: 'Web Browser',
  browserRequirements: 'Requires JavaScript',
  offers: {
    '@type': 'Offer',
    price: '0',
    priceCurrency: 'USD',
  },
  image: DEFAULT_IMAGE,
  publisher: {
    '@type': 'Organization',
    name: SITE_NAME,
    url: SITE_URL,
    logo: {
      '@type': 'ImageObject',
      url: LOGO_URL,
    },
  },
});

/** BreadcrumbList schema — great for any sub-page. */
/** SoftwareApplication JSON-LD for tool pages (free browser tools). */
export const buildSoftwareApplicationSchema = (opts?: { name?: string; path?: string; description?: string }) => ({
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: opts?.name || SITE_NAME,
  url: `${SITE_URL}${opts?.path || ''}`,
  description: opts?.description || DEFAULT_DESCRIPTION,
  applicationCategory: 'UtilitiesApplication',
  applicationSubCategory: 'GIS data download and conversion',
  operatingSystem: 'Any (runs in a web browser)',
  browserRequirements: 'Requires JavaScript and a modern browser',
  isAccessibleForFree: true,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  image: DEFAULT_IMAGE,
  author: { '@type': 'Person', name: 'Muhammad Junaid Baig' },
  publisher: {
    '@type': 'Organization',
    name: SITE_NAME,
    url: SITE_URL,
    logo: { '@type': 'ImageObject', url: LOGO_URL },
  },
});

export const buildBreadcrumbSchema = (
  items: { name: string; path: string }[]
) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map((item, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: item.name,
    item: `${SITE_URL}${item.path.startsWith('/') ? item.path : `/${item.path}`}`,
  })),
});

/** FAQPage schema — powerful for ranking on question-style searches. */
export const buildFaqSchema = (
  faqs: { question: string; answer: string }[]
) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: faqs.map((f) => ({
    '@type': 'Question',
    name: f.question,
    acceptedAnswer: {
      '@type': 'Answer',
      text: f.answer,
    },
  })),
});