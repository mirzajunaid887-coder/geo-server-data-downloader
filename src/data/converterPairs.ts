/**
 * One landing page per popular conversion, served at /convert/<slug>.
 * `to` must be a key of FORMAT_CONFIG in GISConverter.tsx.
 * Every entry carries its own text so the pages are not thin copies of each other.
 */
export interface ConverterPair {
  slug: string;
  from: string;
  to: string;
  toKey: string;
  fromExt: string;
  toExt: string;
  title: string;
  description: string;
  intro: string;
  whenToUse: string;
  steps: string[];
  watchOut: string[];
  faqs: { q: string; a: string }[];
  guide?: { label: string; path: string };
}

export const CONVERTER_PAIRS: ConverterPair[] = [
  {
    slug: 'shapefile-to-geojson', from: 'Shapefile', to: 'GeoJSON', toKey: 'geojson', fromExt: '.zip', toExt: '.geojson',
    title: 'Convert Shapefile to GeoJSON Online (Free)',
    description: 'Convert a zipped Shapefile to GeoJSON in your browser. Free, no upload, no sign-up. Output is reprojected to WGS84 so it works in Leaflet and Mapbox.',
    intro: 'A Shapefile is really several files that must travel together. GeoJSON is a single text file that web maps, APIs and databases read directly. This page turns the first into the second without installing GIS software.',
    whenToUse: 'Use it when you need data for a web map (Leaflet, Mapbox, OpenLayers), an API, or a code repository, where one readable file is easier to handle than a bundle of .shp, .shx, .dbf and .prj files.',
    steps: ['Zip the .shp, .shx, .dbf and .prj files together into one .zip file.', 'Drop the .zip on the upload area above.', 'GeoJSON is already selected as the output. Click Convert File.', 'Download the .geojson file.'],
    watchOut: ['GeoJSON is always written in WGS84 longitude/latitude. If your Shapefile uses a State Plane or UTM system, it is reprojected for you, but only when the .prj file is included.', 'Large Shapefiles become much larger as GeoJSON because it is plain text. For very big layers use GeoPackage or FlatGeobuf instead.'],
    faqs: [
      { q: 'Why does my Shapefile need to be zipped?', a: 'A Shapefile is a set of files. Zipping them lets the browser receive them as one upload and keeps the .dbf attributes and .prj projection attached to the geometry.' },
      { q: 'Does the GeoJSON keep my attribute table?', a: 'Yes. Each column of the .dbf becomes a property on every feature.' },
    ],
    guide: { label: 'Step-by-step guide with screenshots', path: '/blog/mastering-shapefile-to-geojson-conversion' },
  },
  {
    slug: 'geojson-to-shapefile', from: 'GeoJSON', to: 'Shapefile', toKey: 'shp', fromExt: '.geojson', toExt: '.zip',
    title: 'Convert GeoJSON to Shapefile Online (Free)',
    description: 'Turn a GeoJSON file into a zipped ESRI Shapefile for ArcGIS or QGIS. Free, runs in your browser, nothing is uploaded to a server.',
    intro: 'GeoJSON is the format web tools produce. Many desktop workflows, county offices and older ArcGIS projects still expect a Shapefile. This page makes that jump in one step.',
    whenToUse: 'Use it when a client, agency or older GIS system asks for a Shapefile, or when you want to edit web-sourced data in desktop software.',
    steps: ['Upload your .geojson or .json file.', 'Check that the output is set to ESRI Shapefile.', 'Click Convert File.', 'Download the .zip. It holds the .shp, .shx, .dbf and .prj files.'],
    watchOut: ['Shapefile column names are limited to 10 characters, so long property names are shortened.', 'A Shapefile holds one geometry type per file. A GeoJSON that mixes points and polygons may lose some features, so split it first or use GeoPackage.'],
    faqs: [
      { q: 'Why were my field names shortened?', a: 'The Shapefile format stores attributes in a .dbf table that allows only 10 characters per field name. Rename long properties before converting if exact names matter.' },
      { q: 'Which coordinate system will the Shapefile use?', a: 'GeoJSON is defined in WGS84, so the output Shapefile is in WGS84 (EPSG:4326). Reproject it in QGIS or ArcGIS if you need a local system.' },
    ],
    guide: { label: 'GeoJSON vs Shapefile vs GeoPackage', path: '/blog/geojson-vs-shapefile-vs-geopackage' },
  },
  {
    slug: 'kml-to-shapefile', from: 'KML', to: 'Shapefile', toKey: 'shp', fromExt: '.kml / .kmz', toExt: '.zip',
    title: 'Convert KML or KMZ to Shapefile Online (Free)',
    description: 'Convert Google Earth KML or KMZ files to a zipped Shapefile for ArcGIS and QGIS. Free, private, done in your browser.',
    intro: 'KML is designed for viewing in Google Earth, with styles and folders. A Shapefile is designed for analysis and editing. This page extracts the geometry and attributes from a KML or KMZ and packs them as a Shapefile.',
    whenToUse: 'Use it when you have placemarks, routes or boundaries drawn in Google Earth or Google My Maps and need to bring them into ArcGIS or QGIS.',
    steps: ['Upload the .kml or .kmz file.', 'Select ESRI Shapefile as the output.', 'Click Convert File.', 'Download the zip and open the .shp in your GIS software.'],
    watchOut: ['Icon styles, colors and folder structure from Google Earth are not stored in a Shapefile. Only geometry and attributes carry over.', 'If the KML has points, lines and polygons together, check that each geometry type came through. Mixed content may need to be split by type.'],
    faqs: [
      { q: 'Can I upload a KMZ?', a: 'Yes. A KMZ is a zipped KML and is read directly.' },
      { q: 'Will the description text from my placemarks be kept?', a: 'Names and descriptions become attribute columns, subject to the 10-character field name limit of Shapefiles.' },
    ],
  },
  {
    slug: 'shapefile-to-kml', from: 'Shapefile', to: 'KML', toKey: 'kml', fromExt: '.zip', toExt: '.kml',
    title: 'Convert Shapefile to KML for Google Earth (Free)',
    description: 'Convert a zipped Shapefile to KML to view it in Google Earth. Free online converter, reprojects to WGS84 automatically.',
    intro: 'Google Earth reads KML, not Shapefiles. This page converts your layer so you can open it in Google Earth, Google My Maps or any KML viewer.',
    whenToUse: 'Use it to share a boundary or parcel layer with someone who has no GIS software, or to look at your data over satellite imagery.',
    steps: ['Zip the .shp, .shx, .dbf and .prj files together.', 'Upload the zip.', 'Choose Google Earth KML as the output and click Convert File.', 'Download the .kml and open it in Google Earth.'],
    watchOut: ['KML always uses WGS84. The page reprojects for you when the .prj is present; without it, coordinates may land in the wrong place.', 'Very large layers can make Google Earth slow. Consider filtering or splitting the data first.'],
    faqs: [
      { q: 'My data appears in the ocean near Africa. Why?', a: 'This usually means the Shapefile had no .prj file, so projected coordinates were read as degrees. Include the .prj in your zip.' },
      { q: 'Can I get a KMZ?', a: 'This tool writes KML. Zip the file yourself and rename it to .kmz if you need a KMZ.' },
    ],
  },
  {
    slug: 'geojson-to-kml', from: 'GeoJSON', to: 'KML', toKey: 'kml', fromExt: '.geojson', toExt: '.kml',
    title: 'Convert GeoJSON to KML Online (Free)',
    description: 'Convert GeoJSON to KML for Google Earth in seconds. Free, no upload to a server, keeps feature properties.',
    intro: 'GeoJSON is common in web mapping and APIs. KML is what Google Earth and Google My Maps open. This page converts one to the other directly in your browser.',
    whenToUse: 'Use it to view API or web-map output in Google Earth, or to hand data to a non-technical colleague.',
    steps: ['Upload the .geojson file.', 'Select Google Earth KML as the output.', 'Click Convert File.', 'Download and open the .kml in Google Earth.'],
    watchOut: ['Both formats use WGS84, so coordinates stay the same.', 'GeoJSON properties become KML extended data. Google Earth shows them in the feature balloon but does not style by them.'],
    faqs: [
      { q: 'Will my polygons keep their holes?', a: 'Yes. Inner rings are written as KML inner boundaries.' },
      { q: 'Can I add colors?', a: 'This converter does not add styling. Style the features in Google Earth after opening the file.' },
    ],
  },
  {
    slug: 'kml-to-geojson', from: 'KML', to: 'GeoJSON', toKey: 'geojson', fromExt: '.kml / .kmz', toExt: '.geojson',
    title: 'Convert KML or KMZ to GeoJSON Online (Free)',
    description: 'Convert KML or KMZ files from Google Earth into clean GeoJSON for web maps. Free and private, runs in your browser.',
    intro: 'KML carries styling and folder structure meant for Google Earth. GeoJSON is a lean format that developers use in web maps and code. This page extracts the geometry and attributes into GeoJSON.',
    whenToUse: 'Use it when you drew or downloaded something in Google Earth and want to use it in Leaflet, Mapbox or a script.',
    steps: ['Upload your .kml or .kmz file.', 'GeoJSON is a good output choice here; select it if needed.', 'Click Convert File.', 'Download the .geojson file.'],
    watchOut: ['Styles and icons are dropped. Only geometry and data fields remain.', 'KML coordinates can include an altitude value. Check the output if your tool expects only longitude and latitude.'],
    faqs: [
      { q: 'What happens to KML folders?', a: 'Folder structure is not kept. Each placemark becomes a feature with its own attributes.' },
      { q: 'Does it support KMZ with images?', a: 'The geometry is read. Embedded images and icons are not carried into GeoJSON.' },
    ],
  },
  {
    slug: 'csv-to-geojson', from: 'CSV', to: 'GeoJSON', toKey: 'geojson', fromExt: '.csv', toExt: '.geojson',
    title: 'Convert CSV with Coordinates to GeoJSON (Free)',
    description: 'Turn a CSV with latitude/longitude or WKT columns into GeoJSON. Free online converter, nothing leaves your browser.',
    intro: 'Spreadsheets are where a lot of location data starts: addresses geocoded to coordinates, survey points, sensor exports. This page turns a CSV with coordinate columns into a GeoJSON point layer.',
    whenToUse: 'Use it when you have a table of points from Excel or a database export and want to show it on a web map or load it into GIS.',
    steps: ['Save your spreadsheet as CSV with a header row.', 'Make sure it has longitude and latitude columns (names like lon/lng/longitude and lat/latitude work) or a WKT geometry column.', 'Upload the CSV and click Convert File.', 'Download the .geojson file.'],
    watchOut: ['Coordinates must be in decimal degrees (WGS84). Easting and northing in meters will not land in the right place.', 'Longitude comes first in GeoJSON, but many people write latitude first in spreadsheets. If points appear mirrored, check the column order.'],
    faqs: [
      { q: 'Which column names are recognized?', a: 'Common names such as lon, lng, longitude, lat and latitude, or a WKT column. Rename your headers if none is found.' },
      { q: 'Can I convert addresses?', a: 'No. Addresses must be geocoded to coordinates first. This tool does not geocode.' },
    ],
  },
  {
    slug: 'geojson-to-csv', from: 'GeoJSON', to: 'CSV', toKey: 'csv', fromExt: '.geojson', toExt: '.csv',
    title: 'Convert GeoJSON to CSV Online (Free)',
    description: 'Export GeoJSON properties to a CSV spreadsheet, with geometry as WKT. Free, private, runs in your browser.',
    intro: 'GeoJSON properties are a table in disguise. This page flattens them into rows and columns you can open in Excel or Google Sheets, and writes the geometry as a WKT text column.',
    whenToUse: 'Use it to inspect, filter or share the attribute data of a layer in a spreadsheet, or to feed it into a database import.',
    steps: ['Upload the .geojson file.', 'Select CSV as the output.', 'Click Convert File.', 'Open the downloaded .csv in Excel or Sheets.'],
    watchOut: ['Geometry is written as WKT text in its own column. Polygon geometry can be very long, and some spreadsheet cells cap at 32,767 characters.', 'The CSV has no separate lat/lon columns for polygons or lines, since they have many vertices.'],
    faqs: [
      { q: 'Can I get plain latitude and longitude columns?', a: 'For points, you can extract them from the WKT column in a spreadsheet. This converter writes geometry as WKT.' },
      { q: 'Why does Excel show long text in one column?', a: 'That is the WKT geometry. Delete the column if you only need attributes.' },
    ],
  },
  {
    slug: 'shapefile-to-geopackage', from: 'Shapefile', to: 'GeoPackage', toKey: 'gpkg', fromExt: '.zip', toExt: '.gpkg',
    title: 'Convert Shapefile to GeoPackage Online (Free)',
    description: 'Convert a zipped Shapefile to a single GeoPackage (.gpkg) file. Free, private, keeps full field names and coordinate system.',
    intro: 'GeoPackage fixes most of the limits of Shapefiles: long field names, one file instead of several, and larger size limits. This page upgrades a Shapefile to a GeoPackage.',
    whenToUse: 'Use it when you want a cleaner, modern file for QGIS or ArcGIS Pro, or when field names were getting truncated.',
    steps: ['Zip the Shapefile components together.', 'Upload the zip.', 'Select GeoPackage as the output.', 'Click Convert File and download the .gpkg.'],
    watchOut: ['Field names already shortened in the Shapefile stay shortened. The conversion cannot restore original names.', 'The original coordinate system is kept, unlike GeoJSON, which always uses WGS84.'],
    faqs: [
      { q: 'Is GeoPackage supported by ArcGIS?', a: 'Yes. ArcGIS Pro and QGIS both open .gpkg files directly.' },
      { q: 'Is it smaller than the Shapefile?', a: 'Often similar in size. The main benefits are a single file and fewer limits.' },
    ],
    guide: { label: 'GeoJSON vs Shapefile vs GeoPackage', path: '/blog/geojson-vs-shapefile-vs-geopackage' },
  },
  {
    slug: 'geojson-to-geopackage', from: 'GeoJSON', to: 'GeoPackage', toKey: 'gpkg', fromExt: '.geojson', toExt: '.gpkg',
    title: 'Convert GeoJSON to GeoPackage Online (Free)',
    description: 'Convert GeoJSON into a GeoPackage (.gpkg) for QGIS and ArcGIS Pro. Free, runs privately in your browser.',
    intro: 'GeoJSON is great for the web but slow and bulky for big layers. GeoPackage stores the same features in a compact database file with a spatial index.',
    whenToUse: 'Use it when a large GeoJSON loads slowly in QGIS, or when you want one portable file for desktop work.',
    steps: ['Upload the .geojson file.', 'Select GeoPackage as the output.', 'Click Convert File.', 'Download the .gpkg and open it in QGIS or ArcGIS Pro.'],
    watchOut: ['The output keeps WGS84 coordinates from the GeoJSON. Reproject in your GIS if you need a local system.', 'A GeoJSON with mixed geometry types may be stored as one layer with a general geometry type.'],
    faqs: [
      { q: 'Will property types be kept?', a: 'Numbers, text and booleans are stored as typed columns where GDAL can detect them.' },
      { q: 'Can I open a .gpkg in a web map?', a: 'Not directly. Convert back to GeoJSON or FlatGeobuf for web use.' },
    ],
  },
  {
    slug: 'geopackage-to-shapefile', from: 'GeoPackage', to: 'Shapefile', toKey: 'shp', fromExt: '.gpkg', toExt: '.zip',
    title: 'Convert GeoPackage to Shapefile Online (Free)',
    description: 'Convert a GeoPackage (.gpkg) to a zipped Shapefile for software that does not support GeoPackage. Free and private.',
    intro: 'Some tools, vendors and agencies still ask for Shapefiles. This page extracts a GeoPackage layer to that older format.',
    whenToUse: 'Use it when you work in GeoPackage but must deliver a Shapefile.',
    steps: ['Upload the .gpkg file.', 'Select ESRI Shapefile as the output.', 'Click Convert File.', 'Download the zip.'],
    watchOut: ['Field names longer than 10 characters are shortened, and text fields are limited to 254 characters.', 'A GeoPackage can hold several layers. Check the output contains the layer you need.'],
    faqs: [
      { q: 'Why is my text cut off?', a: 'Shapefile text fields hold up to 254 characters. Longer values are truncated.' },
      { q: 'Does it keep the projection?', a: 'The coordinate system is written to the .prj file in the zip.' },
    ],
  },
  {
    slug: 'gpx-to-geojson', from: 'GPX', to: 'GeoJSON', toKey: 'geojson', fromExt: '.gpx', toExt: '.geojson',
    title: 'Convert GPX to GeoJSON Online (Free)',
    description: 'Convert GPS tracks, routes and waypoints from GPX to GeoJSON for web maps. Free, private, no upload.',
    intro: 'GPX files from hiking apps, bike computers and GPS units hold waypoints, routes and tracks. GeoJSON lets you show them on web maps or analyze them in code.',
    whenToUse: 'Use it to put a recorded trail on a website map, or to process GPS tracks with scripts.',
    steps: ['Upload the .gpx file.', 'Select GeoJSON as the output.', 'Click Convert File.', 'Download the .geojson file.'],
    watchOut: ['A GPX file can hold waypoints, routes and tracks together. After converting, open the result and check that the track you need is there.', 'Timestamps and elevation may not carry over in every case. Check the properties if you need them.'],
    faqs: [
      { q: 'Are tracks lines or points?', a: 'Tracks become lines. Waypoints become points.' },
      { q: 'Can I go back to GPX?', a: 'Yes, GPX is one of the output formats of this converter.' },
    ],
  },
];

export const getConverterPair = (slug: string | undefined) =>
  CONVERTER_PAIRS.find((p) => p.slug === slug);
