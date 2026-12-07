/* =========================================================================
 * Dream Palaces web map — v2
 *
 * Refactor of script.js. Same features, same DOM contract (index.html),
 * same window events ("projectionchange", "projectionready").
 *
 * Lifecycle
 * ---------
 *   new WebMapApp()        -> managers constructed, nothing touches the DOM
 *   app.initialize()
 *     1. build     : Spilhaus map, tiles, country outlines (no API wait)
 *     2. bind      : every DOM listener is attached exactly ONCE, all with
 *                    the app-wide AbortSignal
 *     3. data      : API data loads in the background; a localStorage copy
 *                    from the last visit renders instantly, the network copy
 *                    replaces it (app.onDataUpdate) only if it changed
 *     4. route     : Spilhaus shown immediately; a deep link (?cinema=slug)
 *                    waits only for the palace data, then flies to WGS
 *   app.setProjection(mode)  (called by MapManager.activate)
 *     -> managers are notified in a fixed order, then window events fire
 *   app.destroy()          -> aborts all listeners, removes both maps
 *
 * WGS-only resources (map, basemap, zoom control, country outline layer,
 * zoom listener) are created lazily the first time WGS is shown and then
 * reused — they are never torn down / rebuilt on projection switches.
 * ========================================================================= */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const API_BASE = "https://dreampalacemapapp.onrender.com/api";
const SHARE_BASE = "https://dream-palaces.webflow.io/";
// Detail vector tiles. Once the Cloudflare Worker is deployed, switch to the
// z/x/y form (one cached request per tile instead of several in a row):
//   "https://tiles.dreampalaces.co/20260930/{z}/{x}/{y}.mvt"
const PMTILES_URL = "https://tiles.dreampalaces.co/20260930.pmtiles";
// Low-zoom base: Natural Earth 1:50m land + lakes + label points, one file
const BASEMAP_LOW_URL = "static/basemap_low.geojson";
const DETAIL_MIN_ZOOM = 6; // below this only the base package is drawn
const BASEMAP_LAND = "#000"; // keep in sync with style.js "earth"
const BASEMAP_WATER = "#1a1f28"; // keep in sync with style.js "water"
const YEAR_ALL = 2026; // slider value meaning "all years"

// Spilhaus country keys -> [lat, lon - 20] centroid used when jumping to WGS
const COUNTRY_CENTROID = {
  Benin: [9.167515, -18.149943],
  Brazil: [-7.535994, -87.340427],
  Burkina_Faso: [11.726473, -25.308822],
  Cameroon: [5.810411, 0.63166],
  Gabon: [-0.65928, -9.265509],
  Ghana: [7.678434, -22.749734],
  Ivory_Coast: [7.448314, -25.57044],
  Mali: [18.191814, -15.811439],
  Mauritania: [19.845131, -30.86385],
  Mozambique: [-18.877222, 0.659506],
  Niger: [16.988293, -11.573399],
  Nigeria: [9.039145, 2.763425],
  Democratic_Republic_of_the_Congo: [-1.328403, -5.385447],
  Senegal: [14.781868, -17.375992],
  South_Africa: [-28.898819, -7.063372],
  Sudan: [16.210732, 8.558508],
  Chad: [15.828363, -2.61267],
  Togo: [8.481892, 1.057643],
  United_Kingdom: [54.091472, -23.224016],
  US: [41.59938, -125.308336],
  Zimbabwe: [-19.214896, 9.839996],
};
const SPILHAUS_COUNTRY_FILES = Object.keys(COUNTRY_CENTROID);

// Country dropdown value -> WGS bounds to fly to
const COUNTRY_BOUNDS = {
  "United States": [
    [18.906117083243295, -178.1895646025816],
    [71.30634184200325, 173.3225204004568],
  ],
  "United Kingdom": [
    [49.9096133314958, -8.62100175499142],
    [60.84788642822225, 1.771169466553837],
  ],
  Brazil: [
    [-33.74228050026018, -74.01847468748502],
    [5.26722483595082, -29.31688391775911],
  ],
  Sudan: [
    [8.681641793007996, 21.809448692164857],
    [22.22696487947311, 38.60157311584468],
  ],
  Nigeria: [
    [4.278143617801291, 2.671694504906813],
    [13.880290710589037, 14.668282512267288],
  ],
  Benin: [
    [6.213893935008467, 0.760707641992591],
    [12.399244342089293, 3.837245715051969],
  ],
  Gabon: [
    [-3.936856146340286, 8.695567254008084],
    [2.322495002366744, 14.498990518979234],
  ],
  Ghana: [
    [4.737128100805412, -3.261114054113827],
    [11.162937309248472, 1.185394726987521],
  ],
  Senegal: [
    [12.305606598319374, -17.536040818202192],
    [16.691385387346358, -11.377776244483858],
  ],
  Togo: [
    [6.100490607497333, -0.166109171000463],
    [11.134980370216294, 1.782350708068246],
  ],
  "Burkina Faso": [
    [9.39188248875952, -5.52257808504587],
    [15.079721115192859, 2.390168903967196],
  ],
  Mozambique: [
    [-26.860271483717945, 30.214420891608146],
    [-10.472588808985629, 40.843516472590245],
  ],
  "South Africa": [
    [-46.96575287742341, 16.471853065625904],
    [-22.126451931142256, 37.97779379881331],
  ],
  Mali: [
    [10.14005401392276, -12.264130411555783],
    [24.995064546548846, 4.235637655100812],
  ],
  Niger: [
    [11.695773031089407, 0.152941121016115],
    [23.517351305173506, 15.9703218988023],
  ],
  "Republic of the Congo": [
    [-13.459035, 12.2009869],
    [5.3919312, 31.277423072584575],
  ],
  "Ivory Coast": [
    [4.34406159100007, -8.618719847999955],
    [10.726478170000064, -2.506328083999961],
  ],
  Mauritanie: [
    [14.719699999000056, -17.10160000099995],
    [27.3632, -4.8333],
  ],
  Tchad: [
    [7.44107, 13.47348],
    [23.4975, 24.0],
  ],
  Zimbabwe: [
    [-22.397339766412152, 25.21936975617326],
    [-15.614808045093373, 33.04276819154414],
  ],
  Cameroun: [
    [1.655927102853582, 8.501220260606601],
    [13.079035233789057, 16.187787950453583],
  ],
  Whole: [
    [-64.49139289593924, -126.23897198947571],
    [53.035050923925084, 52.83128783700525],
  ],
};

const EMPIRE_COLOR = {
  FR: "#82d9ebff",
  UK: "#db8feaff",
  BE: "#f980aaff",
  PO: "#7be6c1ff",
  FRUK: "#e2dc63ff",
  NA: "#fdfdfdff",
};

const EMPTY_FC = Object.freeze({ type: "FeatureCollection", features: [] });

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function parseCinemaSlugFromUrl() {
  return new URLSearchParams(window.location.search).get("cinema");
}

function buildCinemaShareUrl(slug) {
  const url = new URL("/map", SHARE_BASE);
  url.search = new URLSearchParams({ view: "map", cinema: slug }).toString();
  url.hash = "";
  return url.toString();
}

function toArray(v) {
  if (Array.isArray(v)) return v;
  return v == null ? [] : [v];
}

/** Escape a value for use inside an HTML attribute. */
function escapeAttr(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function fetchJson(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

// localStorage cache for API responses (stale-while-revalidate).
// Bump the version to invalidate every visitor's cache.
const CACHE_PREFIX = "dreampalaces:v2:";

function readCache(key) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    return raw ? { raw, data: JSON.parse(raw) } : null;
  } catch {
    return null; // private mode, blocked storage, corrupt entry
  }
}

function writeCache(key, raw) {
  try {
    localStorage.setItem(CACHE_PREFIX + key, raw);
  } catch {
    // quota exceeded / storage blocked: caching is best-effort
  }
}

const whenIdle = (fn) =>
  "requestIdleCallback" in window
    ? requestIdleCallback(fn, { timeout: 3000 })
    : setTimeout(fn, 1500);

const $ = (selector) => document.querySelector(selector);

/** Label look matches the style.js country labels. Injected once. */
function injectBasemapLabelCss() {
  if (document.getElementById("basemap-label-css")) return;
  const style = document.createElement("style");
  style.id = "basemap-label-css";
  style.textContent = `
    .basemap-label { background: none; border: none; }
    .basemap-label span {
      position: absolute;
      transform: translate(-50%, -50%);
      white-space: nowrap;
      font: 400 15px Epilogue, sans-serif;
      color: #c8ccd4;
      text-shadow: 0 0 2px #0a0e14, 0 0 2px #0a0e14, 0 0 3px #0a0e14;
    }`;
  document.head.appendChild(style);
}

// ---------------------------------------------------------------------------
// App (orchestrator)
// ---------------------------------------------------------------------------
class WebMapApp {
  constructor() {
    // One signal for every DOM/window listener the app attaches.
    this._abort = new AbortController();
    this.signal = this._abort.signal;

    this.dataManager = new DataManager(this);
    this.mapManager = new MapManager(this);
    this.layerManager = new LayerManager(this);
    this.uiManager = new UIManager(this);
    this.eventManager = new EventManager(this);
    this.timelineManager = new TimelineManager(this);
    this.wgsStateManager = new WgsStateManager(this);
  }

  async initialize() {
    // 1. build Spilhaus right away — it needs no API data
    this.mapManager.buildSpilhaus();

    // 2. bind DOM once
    this.uiManager.init();
    this.timelineManager.init();
    this.layerManager.init();

    // 3. start data loading in the background (cached copy shows instantly)
    this.dataManager.start();
    this.mapManager.activate("spilhaus");

    // warm up the WGS country outlines while the user looks at Spilhaus
    whenIdle(() => {
      this.mapManager.prefetchWgsBase().catch(() => {});
      this.layerManager.prefetchCountryData().catch(() => {});
    });

    // 4. deep link: the only path that has to wait for palace data
    const slug = parseCinemaSlugFromUrl();
    if (!slug) return;
    await this.dataManager.ready.wgs;
    const feature = this.dataManager.findFeatureBySlug(slug);
    if (feature) this.focusCinema(feature);
    else console.warn(`[DeepLink] No cinema for slug "${slug}"`);
  }

  /** Called whenever a dataset arrives (from cache or network). */
  onDataUpdate(key) {
    if (key === "wgs") {
      this.uiManager.populateDropdowns(this.dataManager.geojson_wgs);
      this.layerManager.loadPalacePoints();
    } else if (key === "spil") {
      this.mapManager.setSpilhausPalace(this.dataManager.geojson_spil);
    }
  }

  /**
   * Single entry point for projection changes. Managers are notified in a
   * fixed, explicit order instead of relying on listener registration order.
   */
  setProjection(projection, country) {
    this.layerManager.onProjectionChange(projection);
    this.eventManager.onProjectionChange(projection);
    this.uiManager.onProjectionChange(projection);

    // public events kept for compatibility with any external listener
    window.dispatchEvent(
      new CustomEvent("projectionchange", { detail: { projection, country } }),
    );
    if (projection === "wgs") {
      window.dispatchEvent(
        new CustomEvent("projectionready", { detail: { projection } }),
      );
    }
  }

  focusCinema(feature) {
    const props = feature.properties;
    const [lng, lat] = feature.geometry.coordinates;

    this.mapManager.activate("wgs", {
      center: [lat, lng],
      zoom: this.mapManager.wgsDefaultZoom,
    });

    // fly in closer to the exact point, leaving room for the sidebar
    // (on mobile the sidebar is full-screen when open, so no offset)
    const isMobile = window.matchMedia("(max-width: 767px)").matches;
    this.mapManager.mapWgs.flyToBounds(L.latLng(lat, lng).toBounds(1500), {
      paddingTopLeft: isMobile ? [0, 0] : [520, 0],
      paddingBottomRight: [0, 0],
      maxZoom: 30,
    });

    this.uiManager.openPalaceDetail(props);
  }

  destroy() {
    this._abort.abort();
    this.uiManager.destroy();
    this.mapManager.destroy();
  }
}

// ---------------------------------------------------------------------------
// MapManager — owns the two L.Map instances and projection switching
// ---------------------------------------------------------------------------
class MapManager {
  constructor(app) {
    this.app = app;

    this.containerSpilhaus = "mapSpilhaus";
    this.containerWgs = "mapWgs";

    this.spilhausCRS = null;
    this.mapBounds = null;

    this.mapSpilhaus = null;
    this.mapWgs = null;
    this.active = null; // 'spilhaus' | 'wgs'
    this.activeCountry = null;

    this.spilhausTiles = null;
    this.spilhausCountryLayers = [];
    this.palaceSpil = null;
    this._wgsBasePromise = null; // low-zoom base package (fetch once)

    this.spilhausStart = { center: [-1590000, -14000000], zoom: 2 };
    this.spilhausFocus = { center: [-100, -14000000], zoom: 2 };
    this.wgsDefaultZoom = 4;
    this.countryCentroid = COUNTRY_CENTROID;

    const { paintRules, labelRules } = dreamPalaceStyle(protomapsL);
    this.darkPaintRules = paintRules;
    this.labelRules = labelRules;
  }

  // ---- build -------------------------------------------------------------

  buildSpilhaus() {
    this._buildCRS();
    this._createSpilhaus();
    this._addSpilhausTiles();
    this._loadSpilhausCountries(); // async, fire-and-forget
    this._createSpilhausPalacePane(); // dots are added when data arrives
    this._bindSpilhausShift();
  }

  _buildCRS() {
    const xOffset = 0;
    const yOffset = 1300000;
    const minx = -16589673.7126 + xOffset;
    const miny = -16615682.2786 + yOffset;
    const maxx = 16881778.7724 + xOffset;
    const maxy = 16855770.2064 + yOffset;

    const resolutions = [
      191265.4427718493971, // z=0
      95632.72138592469855, // z=1
      47816.36069296234928, // z=2
      23908.18034648117464, // z=3
    ];
    const scales = resolutions.map((r) => 1 / r);

    const projection = {
      project: (latlng) => L.point(latlng.lng, latlng.lat),
      unproject: (point) => L.latLng(point.y, point.x),
      bounds: L.bounds(L.point(minx, miny), L.point(maxx, maxy)),
    };

    this.spilhausCRS = L.extend({}, L.CRS.Simple, {
      projection,
      transformation: new L.Transformation(1, -minx, -1, maxy),
      scale: (z) => scales[z],
      zoom: (s) => {
        let best = 0;
        let err = Infinity;
        scales.forEach((sc, i) => {
          const d = Math.abs(sc - s);
          if (d < err) {
            err = d;
            best = i;
          }
        });
        return best;
      },
      infinite: false,
    });
  }

  _createSpilhaus() {
    this._hide(this.containerWgs);
    this._show(this.containerSpilhaus);

    this.mapSpilhaus = L.map(this.containerSpilhaus, {
      crs: this.spilhausCRS,
      center: this.spilhausStart.center,
      zoom: this.spilhausStart.zoom,
      maxBounds: this.mapBounds,
      minZoom: 2,
      maxZoom: 3,
      zoomControl: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      touchZoom: false,
      boxZoom: false,
      keyboard: false,
      zoomSnap: 1,
      zoomDelta: 1,
      inertia: false,
    });
  }

  _addSpilhausTiles() {
    this.spilhausTiles = L.tileLayer("tileOcean10.29/{z}/{x}/{y}.png", {
      tms: true,
      tileSize: 256,
      minZoom: 2,
      maxZoom: 2,
      minNativeZoom: 2,
      maxNativeZoom: 2,
      noWrap: true,
      bounds: this.mapBounds,
      keepBuffer: 2,
    }).addTo(this.mapSpilhaus);
  }

  async _loadSpilhausCountries() {
    const polygonYOffset = 2000000;
    const style = {
      color: "#e4e5e7ff",
      weight: 0.7,
      fillColor: "#ffffffff",
      fillOpacity: 0,
      className: "glow-line",
    };

    const loadOne = async (key) => {
      try {
        // default HTTP caching (v1 forced "no-cache", re-validating ~5 MB
        // of outlines on every visit)
        const geojson = await fetchJson(`static/${key}.geojson`);
        if (geojson.crs) delete geojson.crs;

        const polyLayer = L.geoJSON(geojson, {
          coordsToLatLng: (c) => L.latLng(c[1] - polygonYOffset, c[0]),
          style,
          interactive: true,
          onEachFeature: (feature, layer) => {
            const label = feature.properties.NAME;
            layer.bindTooltip(label, {
              permanent: false,
              direction: "top",
              className: "country-label",
              offset: [0, -4],
            });
            layer.on({
              mouseover: (e) => {
                e.target.setStyle({ weight: 2, fillOpacity: 0 });
                e.target.bringToFront();
                e.target.openTooltip();
              },
              mouseout: (e) => {
                polyLayer.resetStyle(e.target);
                e.target.closeTooltip();
              },
              click: () => this.enterCountry(key),
            });
          },
        }).addTo(this.mapSpilhaus);

        this.spilhausCountryLayers.push(polyLayer);
      } catch (err) {
        console.error(`[Spilhaus] GeoJSON load failed: ${key}`, err);
      }
    };

    await Promise.all(SPILHAUS_COUNTRY_FILES.map(loadOne));
  }

  _createSpilhausPalacePane() {
    const pointPane = this.mapSpilhaus.createPane("pointPane");
    pointPane.style.zIndex = 700;
    pointPane.style.pointerEvents = "none";
  }

  /** (Re)draw the Spilhaus palace dots; safe to call on every data update. */
  setSpilhausPalace(data) {
    if (!this.mapSpilhaus) return;
    const polygonYOffset = 1990000;
    const pointStyle = {
      radius: 1,
      fillColor: "#f0ebe2",
      fillOpacity: 0.9,
      color: "#0044d8ff",
      weight: 0.5,
      opacity: 0.3,
      className: "palace-spilhaus-point dream-star fade-point",
    };
    try {
      if (this.palaceSpil) this.mapSpilhaus.removeLayer(this.palaceSpil);
      this.palaceSpil = L.geoJSON(data, {
        coordsToLatLng: (c) => L.latLng(c[1] - polygonYOffset, c[0]),
        pane: "pointPane",
        pointToLayer: (feature, latlng) => L.circleMarker(latlng, pointStyle),
      }).addTo(this.mapSpilhaus);
    } catch (err) {
      console.error("Failed to load palace point spilhaus data", err);
    }
  }

  // sidebar collapse/expand shifts the Spilhaus map
  _bindSpilhausShift() {
    const { signal } = this.app;
    const mapEl = this.mapSpilhaus.getContainer();
    $(".triangle-left")?.addEventListener(
      "click",
      () => mapEl.classList.add("map-shifted-to-left"),
      { signal },
    );
    $(".triangle-right")?.addEventListener(
      "click",
      () => this.spilhausToDefault(),
      { signal },
    );
  }

  spilhausToDefault() {
    this.mapSpilhaus?.getContainer().classList.remove("map-shifted-to-left");
  }

  // ---- WGS basemap: base (one file) + detail (vector tiles) --------------

  /** Download the low-zoom base package once; safe to call early. */
  prefetchWgsBase() {
    if (!this._wgsBasePromise) {
      this._wgsBasePromise = fetchJson(BASEMAP_LOW_URL).catch((err) => {
        this._wgsBasePromise = null; // allow a retry
        throw err;
      });
    }
    return this._wgsBasePromise;
  }

  _addWgsBasemap() {
    const map = this.mapWgs;
    // ocean = container background, so there is never a white flash
    map.getContainer().style.background = BASEMAP_WATER;

    // base sits under the tile pane (200), labels above the outlines (250)
    const basePane = map.createPane("basemapPane");
    basePane.style.zIndex = 150;
    basePane.style.pointerEvents = "none";
    map.createPane("basemapLabelPane").style.zIndex = 260;
    map.getPane("basemapLabelPane").style.pointerEvents = "none";

    // detail: roads, water, buildings, places… only from DETAIL_MIN_ZOOM
    const detail = protomapsL
      .leafletLayer({
        url: PMTILES_URL,
        paintRules: this.darkPaintRules,
        labelRules: this.labelRules,
        maxDataZoom: 15, // the archive stops at z15; higher levels overzoom
        minZoom: DETAIL_MIN_ZOOM,
        attribution: "© OpenStreetMap · Protomaps · Natural Earth",
      })
      .addTo(map);

    // Show the base while detail tiles load, hide it once they cover the
    // view (base coastlines are generalised and would show at high zoom).
    const isDetailZoom = () => map.getZoom() >= DETAIL_MIN_ZOOM;
    const showBase = (on) => (basePane.style.display = on ? "" : "none");
    detail.on("loading", () => showBase(true));
    detail.on("load", () => showBase(!isDetailZoom()));
    map.on("zoomend", () => {
      if (!isDetailZoom()) showBase(true);
    });

    this.prefetchWgsBase()
      .then((data) => this._renderWgsBase(data))
      .catch((err) => console.error("[WGS] base map failed to load", err));
  }

  _renderWgsBase(data) {
    const map = this.mapWgs;
    const renderer = L.canvas({ pane: "basemapPane", padding: 0.5 });

    L.geoJSON(data, {
      filter: (f) => f.properties.k !== "label",
      interactive: false,
      renderer,
      style: (f) =>
        f.properties.k === "lake"
          ? { stroke: false, fillColor: BASEMAP_WATER, fillOpacity: 1 }
          : {
              color: "#3a4250",
              weight: 0.8,
              fillColor: BASEMAP_LAND,
              fillOpacity: 1,
            },
    }).addTo(map);

    // labels: the 21 key countries always; the rest only at z5 (as style.js)
    const keyLabels = L.layerGroup();
    const otherLabels = L.layerGroup();
    for (const f of data.features) {
      if (f.properties.k !== "label") continue;
      const [lng, lat] = f.geometry.coordinates;
      const marker = L.marker([lat, lng], {
        pane: "basemapLabelPane",
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: "basemap-label",
          iconSize: [0, 0],
          html: `<span>${f.properties.n}</span>`,
        }),
      });
      marker.addTo(f.properties.key ? keyLabels : otherLabels);
    }

    const syncLabels = () => {
      const z = map.getZoom();
      const toggle = (group, on) =>
        on ? group.addTo(map) : map.removeLayer(group);
      toggle(keyLabels, z < DETAIL_MIN_ZOOM);
      toggle(otherLabels, z === DETAIL_MIN_ZOOM - 1);
    };
    map.on("zoomend", syncLabels);
    syncLabels();
    injectBasemapLabelCss();
  }

  // ---- WGS (lazy) --------------------------------------------------------

  _ensureWgsCreated({ center = [0, 0], zoom = this.wgsDefaultZoom } = {}) {
    if (this.mapWgs) return;

    // the container must be visible BEFORE L.map() so Leaflet measures a
    // real size (creating it hidden gives a 0x0 map until invalidateSize)
    this._show(this.containerWgs);

    this.mapWgs = L.map(this.containerWgs, {
      center,
      zoom: Math.max(zoom, 4),
      minZoom: 2,
      maxZoom: 30,
      scrollWheelZoom: true,
      doubleClickZoom: true,
      zoomSnap: 1,
      zoomControl: false,
      zoomAnimation: true,
      fadeAnimation: true,
    });

    this._addWgsBasemap();

    // one-time WGS wiring (previously re-attached on every switch)
    this.app.wgsStateManager.bind(this.mapWgs);
  }

  // ---- projection switching ---------------------------------------------

  activate(mode, opts = {}) {
    if (mode !== "spilhaus" && mode !== "wgs") {
      console.warn(`Unknown projection mode ${mode}`);
      return;
    }

    if (mode === "spilhaus") {
      this._hide(this.containerWgs);
      this._show(this.containerSpilhaus);
      this.activeCountry = null;
    } else {
      this._hide(this.containerSpilhaus);
      this._ensureWgsCreated({
        center: opts.center,
        zoom: opts.zoom ?? this.wgsDefaultZoom,
      });
      this._show(this.containerWgs);
    }
    this.active = mode;

    const map = this.getActiveMap();
    map.invalidateSize(); // container is visible now; sync is enough

    if (opts.center || typeof opts.zoom === "number") {
      const fallback =
        mode === "spilhaus"
          ? this.spilhausStart
          : { zoom: this.wgsDefaultZoom };
      this.setView(opts.center ?? fallback.center, opts.zoom ?? fallback.zoom);
    }

    this.app.setProjection(this.active, this.activeCountry);
  }

  /** Spilhaus country click -> WGS centred on that country. */
  enterCountry(countryKey) {
    const center = this.countryCentroid[countryKey];
    if (!center) {
      console.warn(
        `[WGS] Missing centroid for ${countryKey}, fallback to [0,0].`,
      );
    }
    this.activeCountry = countryKey;
    this.activate("wgs", {
      center: center ?? [0, 0],
      zoom: this.wgsDefaultZoom,
    });
    this.spilhausToDefault();
    this.app.uiManager.showAreaInfo(countryKey);
  }

  getActiveMap() {
    return this.active === "wgs" ? this.mapWgs : this.mapSpilhaus;
  }

  setView(latlng, zoom, options) {
    const m = this.getActiveMap();
    if (!m || !latlng) return;
    m.setView(latlng, typeof zoom === "number" ? zoom : m.getZoom(), options);
  }

  destroy() {
    this.mapWgs?.remove();
    this.mapSpilhaus?.remove();
    this.mapWgs = this.mapSpilhaus = null;
  }

  _show(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.style.display = "block";
    el.style.pointerEvents = "auto";
  }

  _hide(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.style.display = "none";
    el.style.pointerEvents = "none";
  }
}

// ---------------------------------------------------------------------------
// DataManager — fetched once, shared by everything
// ---------------------------------------------------------------------------
class DataManager {
  constructor(app) {
    this.app = app;
    this.geojson_wgs = EMPTY_FC;
    this.geojson_spil = EMPTY_FC;
    this.areaInfo = {};
    this.deepLinkFeature = null; // if set, filterData() returns only this
    // promises that resolve when each dataset is first available
    this.ready = { wgs: null, spil: null, areaInfo: null };
  }

  /** Kick off all requests in parallel; does not block rendering. */
  start() {
    const isFC = (d) => Array.isArray(d?.features);
    this.ready.wgs = this._loadCached(
      "wgs",
      `${API_BASE}/palaces_wgs.geojson`,
      isFC,
    );
    this.ready.spil = this._loadCached(
      "spil",
      `${API_BASE}/palaces_spil.geojson`,
      isFC,
    );
    this.ready.areaInfo = fetchJson("static/area_info.json")
      .then((d) => (this.areaInfo = d || {}))
      .catch((err) => console.error("Failed to load area info", err));
  }

  /**
   * Stale-while-revalidate: a cached copy (from a previous visit) is used
   * immediately; the network copy replaces it when it arrives, and only
   * triggers a re-render if it actually changed.
   */
  _loadCached(key, url, isValid) {
    const cached = readCache(key);
    const hasCache = cached && isValid(cached.data);

    const network = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
        return res.text();
      })
      .then((raw) => {
        const data = JSON.parse(raw);
        if (!isValid(data)) throw new Error(`Unexpected payload for ${key}`);
        writeCache(key, raw);
        if (!hasCache || cached.raw !== raw) this._set(key, data);
        return data;
      });

    if (hasCache) {
      this._set(key, cached.data);
      network.catch((err) =>
        console.warn(
          `[Data] refresh failed for ${key}, using cached copy`,
          err,
        ),
      );
      return Promise.resolve(cached.data);
    }
    return network.catch((err) => {
      console.error(`[Data] failed to fetch ${key}`, err);
      return null;
    });
  }

  _set(key, data) {
    if (key === "wgs") this.geojson_wgs = data;
    else this.geojson_spil = data;
    this.app.onDataUpdate(key);
  }

  get features() {
    return this.geojson_wgs.features || [];
  }

  findFeatureBySlug(slug) {
    const norm = (s) =>
      String(s ?? "")
        .trim()
        .toLowerCase();
    const target = norm(slug);
    return (
      this.features.find((f) => {
        const p = f.properties;
        if (norm(p.Slug) === target) return true;
        return toArray(p["Slug Aliases"]).some((a) => norm(a) === target);
      }) || null
    );
  }

  getCombinedFilters() {
    return {
      ...this.app.uiManager.getUIFilters(),
      ...this.app.timelineManager.getTimeFilters(),
    };
  }

  filterData() {
    if (this.deepLinkFeature) return [this.deepLinkFeature];

    const { yearChoose, country, city, condition, typology } =
      this.getCombinedFilters();
    const allYears = yearChoose === "all";

    return this.features.filter((f) => {
      const p = f.properties;
      return (
        (allYears || p.Creation <= yearChoose) &&
        (allYears || p.Closure >= yearChoose) &&
        (country === "all" || p.Country === country) &&
        (city === "all" || p.City === city) &&
        toArray(p.Condition).some((t) => condition.includes(t)) &&
        toArray(p.Typology).some((t) => typology.includes(t))
      );
    });
  }
}

// ---------------------------------------------------------------------------
// LayerManager — WGS overlay layers (palaces + country outlines)
// ---------------------------------------------------------------------------
class LayerManager {
  constructor(app) {
    this.app = app;
    this.palace = null;
    this.country = null;
    this._countryPromise = null; // build-once guard
    this._countryDataPromise = null; // fetch-once guard
    this._panesReady = false;
  }

  /** one-time DOM wiring */
  init() {
    document.querySelectorAll('input[name="choosestyle"]').forEach((radio) => {
      radio.addEventListener("change", () => this.loadPalacePoints(), {
        signal: this.app.signal,
      });
    });
  }

  onProjectionChange(mode) {
    if (mode !== "wgs") return; // WGS layers stay on the hidden WGS map
    this._initPanesWGS();
    this.loadPalacePoints();
    this.loadCountryPolygon();
  }

  get map() {
    return this.app.mapManager.mapWgs;
  }

  _initPanesWGS() {
    if (this._panesReady || !this.map) return;
    const palacePane = this.map.createPane("palacePane");
    palacePane.style.zIndex = 450;
    palacePane.style.pointerEvents = "none";
    this.map.createPane("countryPane").style.zIndex = 250;
    this._panesReady = true;
  }

  flyViewBasemapWGS(selectcountry) {
    const bounds = COUNTRY_BOUNDS[selectcountry];
    if (!this.map || !bounds) {
      if (!bounds) console.warn(`[WGS] No bounds for "${selectcountry}"`);
      return;
    }
    this.map.flyToBounds(bounds);
  }

  /** Re-render palace points from current filters (WGS only). */
  loadPalacePoints() {
    if (this.app.mapManager.active !== "wgs" || !this.map) return;
    this.renderPalaceLayer(this.app.dataManager.filterData());
  }

  renderPalaceLayer(features) {
    if (!this.map) return;
    if (this.palace) this.map.removeLayer(this.palace);
    this.palace = L.geoJSON(
      { type: "FeatureCollection", features },
      { pointToLayer: this.getPointStyleFunction() },
    ).addTo(this.map);
  }

  getPointStyleFunction() {
    const selected =
      $('input[name="choosestyle"]:checked')?.id || "pointStyle1";
    return selected === "pointStyle1"
      ? this.pointStyle1.bind(this)
      : this.pointStyle2.bind(this);
  }

  getRadiusByZoom(zoom) {
    if (zoom <= 2) return 1.7;
    if (zoom === 3) return 3;
    if (zoom === 4) return 4.5;
    if (zoom === 5) return 6;
    return 8;
  }

  updatePalaceMarkerSize(zoom) {
    if (!this.palace) return;
    const radius = this.getRadiusByZoom(zoom);
    this.palace.eachLayer((layer) => {
      if (layer instanceof L.CircleMarker) layer.setRadius(radius);
    });
  }

  _bindMarkerClick(marker, attr) {
    marker.on("click", () => this.app.uiManager.openPalaceDetail(attr));
    return marker;
  }

  pointStyle1(feature, latlng) {
    const marker = L.circleMarker(latlng, {
      className: "palace-marker",
      radius: this.getRadiusByZoom(this.map.getZoom()),
      fillOpacity: 0.9,
      opacity: 0.6,
      weight: 0.7,
      fillColor: "#4f9cfb",
      color:
        feature.properties.Condition === "Still Standing"
          ? "rgba(239, 235, 226, 0.45)"
          : "rgba(239, 235, 226, 0.45)",
      pane: "palacePane",
    });
    return this._bindMarkerClick(marker, feature.properties);
  }

  // alternative style (has exact address or not) — selectable via radio
  pointStyle2(feature, latlng) {
    const hasAddress = feature.properties.Address === 1;
    const marker = L.circleMarker(latlng, {
      className: "palace-marker",
      radius: 4.5,
      opacity: 0.6,
      weight: 2,
      fillColor: hasAddress ? "rgba(235, 65, 113, 1)" : "#12120fff",
      color: hasAddress ? "#b6adb9ff" : "hsla(195, 69%, 71%, 1.00)",
      fillOpacity: hasAddress ? 1 : 0.9,
      pane: "palacePane",
    });
    return this._bindMarkerClick(marker, feature.properties);
  }

  /** Download the (1.6 MB) outline file early, without building the layer. */
  prefetchCountryData() {
    if (!this._countryDataPromise) {
      this._countryDataPromise = fetchJson(
        "static/selectedcountryWGS_withbounds.geojson",
      ).catch((err) => {
        this._countryDataPromise = null; // allow a retry
        throw err;
      });
    }
    return this._countryDataPromise;
  }

  /** Built once on the WGS map, from the (possibly prefetched) data. */
  loadCountryPolygon() {
    if (!this.map) return Promise.resolve();
    if (this._countryPromise) return this._countryPromise;

    this._countryPromise = this.prefetchCountryData()
      .then((data) => {
        this.country = L.geoJSON(data, {
          pane: "countryPane",
          style: () => ({
            color: "rgba(239, 235, 226, 0.45)",
            weight: 0.6,
            opacity: 0.6,
            fillColor: "#f0ebe2",
            fillOpacity: 0,
          }),
          onEachFeature: (feature, layer) => {
            const empire = feature.properties.Empire;
            layer.on({
              mouseover: (e) => {
                e.target.setStyle({
                  color: EMPIRE_COLOR[empire],
                  weight: 3,
                  fillColor: "#062244ff",
                  fillOpacity: 0,
                });
                if (e.target._path) e.target._path.style.cursor = "default";
                e.target.bringToFront();
              },
              mouseout: (e) => {
                const to = e.originalEvent.relatedTarget;
                if (to && to.closest(".palace-marker")) return;
                this.country.resetStyle(e.target);
              },
            });
          },
        }).addTo(this.map);
      })
      .catch((err) => {
        console.error("Failed to load country boundary layer", err);
        this._countryPromise = null; // allow a retry next time
      });

    return this._countryPromise;
  }
}

// ---------------------------------------------------------------------------
// UIManager — sidebar, filters, palace detail, carousel, share
// ---------------------------------------------------------------------------
class UIManager {
  constructor(app) {
    this.app = app;
    this.sidebar = null;
    this.projection = null;
    this.countryCityMap = {};
  }

  /** one-time setup; every listener uses the app-wide signal */
  init() {
    // The sidebar control only binds tab/close-button clicks and never
    // moves its DOM, so a single instance serves both maps.
    this.sidebar = L.control.sidebar("sidebar", { position: "left" });
    this.app.mapManager.mapSpilhaus.addControl(this.sidebar);

    this._bindSidebarFooter();
    this._bindDetailPanel();
    this._bindDropdowns();
    this._bindFilterEvents();
    // options are filled by populateDropdowns() when palace data arrives
  }

  destroy() {
    try {
      this.sidebar?.remove();
    } catch {}
    this.sidebar = null;
  }

  onProjectionChange(projection) {
    this.projection = projection;
    this.sidebar?.open("home");
    this.handleProjectionUI();
    // default WGS tab is "About Area"
    this.showElement("#area_info");
    this.hideElement("#data_query_window");
  }

  getProj() {
    return this.app.mapManager.active;
  }

  getCountry() {
    return this.app.mapManager.activeCountry;
  }

  // ---- show / hide -------------------------------------------------------

  _setDisplay(selector, value) {
    const el = $(selector);
    if (el) el.style.display = value;
  }
  showElement(selector) {
    this._setDisplay(selector, "block");
  }
  showElementFlex(selector) {
    this._setDisplay(selector, "flex");
  }
  hideElement(selector) {
    this._setDisplay(selector, "none");
  }

  handleProjectionUI() {
    if (this.projection === "spilhaus") {
      this.showElement("#spilhaus_sidebar");
      this.hideElement("#wgs_sidebar");
    } else if (this.projection === "wgs") {
      this.hideElement("#spilhaus_sidebar");
      this.showElementFlex("#wgs_sidebar");
    }
  }

  // ---- sidebar footer: About Area / About Palace / Back ------------------

  _bindSidebarFooter() {
    const { signal } = this.app;
    const on = (sel, fn) =>
      $(sel)?.addEventListener(
        "click",
        (e) => {
          e.preventDefault();
          fn();
        },
        { signal },
      );

    on("#about_area", () => this.handleAboutAreaClick());
    on("#about_palace", () => this.handleAboutPalaceClick());
    on("#back", () =>
      this.app.mapManager.activate(
        "spilhaus",
        this.app.mapManager.spilhausStart,
      ),
    );
  }

  _setFooterLabels(areaOpen) {
    const area = $("#about_area");
    const palace = $("#about_palace");
    if (area) area.textContent = `About Area ${areaOpen ? "+" : "-"}`;
    if (palace) palace.textContent = `About Palace ${areaOpen ? "-" : "+"}`;
  }

  handleAboutAreaClick() {
    this._setFooterLabels(true);
    this.hideElement("#spilhaus_sidebar");
    this.showElementFlex("#wgs_sidebar");
    this.showElement("#area_info");
    this.hideElement("#data_query_window");
  }

  handleAboutPalaceClick() {
    this._setFooterLabels(false);
    this.hideElement("#spilhaus_sidebar");
    this.showElementFlex("#wgs_sidebar");
    this.hideElement("#area_info");
    this.showElement("#data_query_window");
  }

  async showAreaInfo(key) {
    await this.app.dataManager.ready.areaInfo; // usually already resolved
    if (this.getCountry() !== key) return; // user moved on meanwhile
    const info = this.app.dataManager.areaInfo[key];
    const target = $("#area_info");
    if (!target) return;
    if (!info) {
      console.warn("No area info found for country:", key);
      return;
    }
    // NOTE: info.image exists in area_info.json but the images are still
    // placeholders, so the container is intentionally left empty (as in v1).
    target.innerHTML = `
      <h3>${info.title ?? ""}</h3>
      <p>${info.description ?? ""}</p>
      <div class="image-container"></div>
    `;
  }

  // ---- palace detail -----------------------------------------------------

  openPalaceDetail(properties) {
    this.sidebar?.open("home"); // in case it's collapsed
    this.handleAboutPalaceClick();
    const win = $("#data_query_window");
    if (win) win.innerHTML = this.generatePointMsg(properties);
  }

  /** Event delegation on the persistent container: bound once. */
  _bindDetailPanel() {
    const root = $("#data_query_window");
    if (!root) return;

    root.addEventListener(
      "click",
      (e) => {
        const dot = e.target.closest(".dot");
        if (dot) {
          const key = dot.closest(".dots").dataset.target;
          this.showCarouselImage(root, key, Number(dot.dataset.idx));
          return;
        }

        const arrow = e.target.closest(".carousel-arrow");
        if (arrow) {
          this.shiftCarouselImage(
            root,
            arrow.dataset.carousel,
            arrow.dataset.dir,
          );
          return;
        }

        const shareBtn = e.target.closest(".share-btn");
        if (shareBtn) this.copyShareLink(shareBtn.dataset.slug, shareBtn);
      },
      { signal: this.app.signal },
    );
  }

  _getCarousel(root, key) {
    return root.querySelector(`.carousel[data-carousel="${CSS.escape(key)}"]`);
  }

  showCarouselImage(root, key, idx) {
    const carousel = this._getCarousel(root, key);
    if (!carousel) return;
    const images = JSON.parse(carousel.dataset.images || "[]");
    if (!images[idx]) return;

    carousel.querySelector(".img").src = images[idx];
    carousel.dataset.index = String(idx);
    carousel.querySelectorAll(".dot").forEach((d) => {
      d.classList.toggle("active", Number(d.dataset.idx) === idx);
    });
  }

  shiftCarouselImage(root, key, dir) {
    const carousel = this._getCarousel(root, key);
    if (!carousel) return;
    const count = JSON.parse(carousel.dataset.images || "[]").length;
    if (count === 0) return;
    // track the index explicitly instead of matching img.src (which the
    // browser normalises and can differ from the stored URL)
    const current = Number(carousel.dataset.index || 0);
    const step = dir === "next" ? 1 : dir === "prev" ? -1 : 0;
    this.showCarouselImage(root, key, (current + step + count) % count);
  }

  copyShareLink(slug, buttonEl) {
    if (!slug) return;
    if (!navigator.clipboard) {
      console.warn("Clipboard API unavailable");
      return;
    }
    navigator.clipboard
      .writeText(buildCinemaShareUrl(slug))
      .then(() => {
        const icon = buttonEl.querySelector("i");
        const originalClass = icon?.className;
        if (icon) icon.className = "fa-solid fa-check";
        buttonEl.classList.add("copied");
        setTimeout(() => {
          if (icon) icon.className = originalClass;
          buttonEl.classList.remove("copied");
        }, 1500);
      })
      .catch((err) => console.warn("Clipboard write failed:", err));
  }

  parseCommaLinks(value) {
    if (!value) return [];
    return String(value)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  driveLinkToImage(shareUrl) {
    const m = shareUrl.match(/\/file\/d\/([^/]+)/);
    if (!m) throw new Error("Not a google drive file share link");
    return `https://lh3.googleusercontent.com/d/${m[1]}=w1200`;
  }

  generatePointMsg(data) {
    const imageUrls = [];
    for (const u of this.parseCommaLinks(String(data["Image Links"] || ""))) {
      try {
        imageUrls.push(this.driveLinkToImage(u));
      } catch {
        console.warn("invalid image link:", u);
      }
    }

    const safeId = String(data.airtable_id || data.Name || "item").replace(
      /\W+/g,
      "_",
    );

    const dotsHtml =
      imageUrls.length > 1
        ? `<div class="dots" data-target="${safeId}">
            ${imageUrls
              .map(
                (_, i) =>
                  `<button class="dot${i === 0 ? " active" : ""}" data-idx="${i}" aria-label="image ${i + 1}"></button>`,
              )
              .join("")}
          </div>`
        : "";

    const imageHtml = imageUrls.length
      ? `
        <div class="carousel" data-carousel="${safeId}" data-index="0" data-images="${escapeAttr(JSON.stringify(imageUrls))}">
          <button class="carousel-arrow left" data-dir="prev" data-carousel="${safeId}">&#10094;</button>
          <div class="img-wrapper">
            <img class="img" id="palace_img_${safeId}" src="${escapeAttr(imageUrls[0])}" alt="image" style="display:block; height:auto;" />
          </div>
          <button class="carousel-arrow right" data-dir="next" data-carousel="${safeId}">&#10095;</button>
          ${dotsHtml}
        </div>`
      : `<span class="no-image">/</span>`;

    return `
    <h3> ${data.Name || ""} </h3>
    <button class="share-btn" data-slug="${escapeAttr(data.Slug)}" aria-label="Copy link to this cinema" title="Copy link">
      <i class="fa-solid fa-share-nodes"></i>
    </button>
    <h4> ${data.City || ""},&nbsp; ${data.Country || ""}</h4>
    <h5> ${data.Creation || "/"} - ${data.Closure || "/"} </h5>
    <p> ${data.Condition || ""} </p>
    <div class="image-container">
      ${imageHtml}
    </div>
    <p> ${data["Website description"] || ""} </p>
    <p> ${data.Notes || ""} </p>
    <p> ${data["Additional resources"] || ""} </p>
    `;
  }

  // ---- filters -----------------------------------------------------------

  fillSelectOptions(id, items, label) {
    const sel = document.getElementById(id);
    if (!sel) return;
    sel.innerHTML =
      `<option value="all">${label}</option>` +
      items
        .map((i) => `<option value="${escapeAttr(i)}">${i}</option>`)
        .join("");
  }

  citiesFor(country) {
    return [...(this.countryCityMap[country] || [])]
      .filter((c) => c && c !== "undefined" && c !== "null")
      .sort();
  }

  populateDropdowns(geojson) {
    const features = geojson.features || [];

    const countryCityMap = {};
    for (const { properties: p } of features) {
      if (!p.Country) continue;
      const set = (countryCityMap[p.Country] ??= new Set());
      toArray(p.City).forEach((c) => c && set.add(c));
    }
    this.countryCityMap = countryCityMap;

    const unique = (field) =>
      [
        ...new Set(
          features.flatMap((f) => toArray(f.properties[field]).filter(Boolean)),
        ),
      ].sort();

    // keep the current selection if this is a refresh (cache -> network)
    const countrySel = document.getElementById("filter-country");
    const citySel = document.getElementById("filter-city");
    const prevCountry = countrySel?.value;
    const prevCity = citySel?.value;
    const keepCountry = prevCountry && prevCountry in countryCityMap;

    this.fillSelectOptions(
      "filter-country",
      Object.keys(countryCityMap).sort(),
      "country",
    );
    this.fillSelectOptions(
      "filter-city",
      keepCountry ? this.citiesFor(prevCountry) : [],
      "city",
    );
    if (keepCountry) {
      countrySel.value = prevCountry;
      if (this.citiesFor(prevCountry).includes(prevCity))
        citySel.value = prevCity;
    }
    this.fillCheckboxes("dropdown-condition", unique("Condition"));
    this.fillCheckboxes("dropdown-typology", unique("Typology"));
  }

  /** Only rewrites the options; may run again when fresh data arrives. */
  fillCheckboxes(id, items) {
    const container = document.getElementById(id);
    const menu = container?.querySelector(".dropdown-menu");
    if (!menu) return;

    // keep the user's unchecked boxes when the list is refreshed
    const unchecked = new Set(
      Array.from(
        menu.querySelectorAll('input[type="checkbox"]:not(:checked)'),
        (cb) => cb.value,
      ),
    );

    menu.innerHTML = items
      .map(
        (item) => `
        <label class="dropdown-item">
          <input type="checkbox" name="${id}" value="${escapeAttr(item)}" ${unchecked.has(String(item)) ? "" : "checked"}>
          ${item}
        </label>`,
      )
      .join("");
  }

  /** One-time listeners for the custom checkbox dropdowns. */
  _bindDropdowns() {
    const { signal } = this.app;

    ["dropdown-condition", "dropdown-typology"].forEach((id) => {
      const container = document.getElementById(id);
      const trigger = container?.querySelector(".dropdown-trigger");
      const menu = container?.querySelector(".dropdown-menu");
      if (!trigger || !menu) return;

      trigger.addEventListener(
        "click",
        (e) => {
          e.stopPropagation();
          document.querySelectorAll(".custom-dropdown").forEach((d) => {
            if (d !== container) d.classList.remove("open");
          });
          container.classList.toggle("open");
        },
        { signal },
      );

      menu.addEventListener("click", (e) => e.stopPropagation(), { signal });

      // "change" bubbles from the checkboxes to the container
      container.addEventListener(
        "change",
        () => {
          const anyChecked = [
            ...container.querySelectorAll('input[type="checkbox"]'),
          ].some((i) => i.checked);
          trigger.classList.toggle("has-selection", anyChecked);
        },
        { signal },
      );
    });

    // click outside closes every dropdown
    document.addEventListener(
      "click",
      () =>
        document
          .querySelectorAll(".custom-dropdown")
          .forEach((d) => d.classList.remove("open")),
      { signal: this.app.signal },
    );
  }

  _bindFilterEvents() {
    const { signal } = this.app;
    const reload = () => this.app.layerManager.loadPalacePoints();

    document.getElementById("filter-country")?.addEventListener(
      "change",
      (e) => {
        const selected = e.target.value;
        document.getElementById("filter-city")?.classList.remove("inactive");
        this.fillSelectOptions(
          "filter-city",
          selected === "all" ? [] : this.citiesFor(selected),
          "city",
        );
        reload();
        this.monitorCountryChoice(selected);
      },
      { signal },
    );

    ["filter-city", "dropdown-condition", "dropdown-typology"].forEach((id) => {
      document
        .getElementById(id)
        ?.addEventListener("change", reload, { signal });
    });

    document.getElementById("btn-clean-filter")?.addEventListener(
      "click",
      () => {
        this.resetFilter();
        reload();
        this.monitorCountryChoice("Whole");
      },
      { signal },
    );
  }

  resetFilter() {
    const country = document.getElementById("filter-country");
    if (country) country.selectedIndex = 0;

    const city = document.getElementById("filter-city");
    if (city) {
      this.fillSelectOptions("filter-city", [], "city");
      city.classList.add("inactive");
      city.selectedIndex = 0;
    }

    ["dropdown-condition", "dropdown-typology"].forEach((id) => {
      const container = document.getElementById(id);
      if (!container) return;
      container
        .querySelectorAll('input[type="checkbox"]')
        .forEach((cb) => (cb.checked = true));
      container
        .querySelector(".dropdown-trigger")
        ?.classList.add("has-selection");
    });
  }

  /** Pre-set the filters to match a feature (currently unused). */
  applyFiltersForProperties(props) {
    const countrySelect = document.getElementById("filter-country");
    if (countrySelect) countrySelect.value = props.Country;

    this.fillSelectOptions(
      "filter-city",
      this.citiesFor(props.Country),
      "city",
    );
    const citySelect = document.getElementById("filter-city");
    if (citySelect) {
      citySelect.classList.remove("inactive");
      citySelect.value = props.City;
    }

    const conditions = toArray(props.Condition);
    document
      .querySelectorAll('#dropdown-condition input[type="checkbox"]')
      .forEach((cb) => (cb.checked = conditions.includes(cb.value)));
    $("#dropdown-condition .dropdown-trigger")?.classList.add("has-selection");
  }

  monitorCountryChoice(selectcountry) {
    if (this.getProj() === "wgs") {
      this.app.layerManager.flyViewBasemapWGS(selectcountry);
    }
  }

  getUIFilters() {
    const checked = (name) =>
      Array.from(
        document.querySelectorAll(`input[name="${name}"]:checked`),
        (cb) => cb.value,
      );
    return {
      country: document.getElementById("filter-country")?.value || "all",
      city: document.getElementById("filter-city")?.value || "all",
      condition: checked("dropdown-condition"),
      typology: checked("dropdown-typology"),
    };
  }
}

// ---------------------------------------------------------------------------
// EventManager — WGS map controls
// ---------------------------------------------------------------------------
class EventManager {
  constructor(app) {
    this.app = app;
    this.zoomControl = null;
  }

  onProjectionChange(mode) {
    // the zoom control lives on the WGS map only; created once, kept
    if (mode === "wgs" && !this.zoomControl && this.app.mapManager.mapWgs) {
      this.zoomControl = L.control
        .zoom({ position: "topright" })
        .addTo(this.app.mapManager.mapWgs);
    }
  }
}

// ---------------------------------------------------------------------------
// TimelineManager — year slider
// ---------------------------------------------------------------------------
class TimelineManager {
  constructor(app) {
    this.app = app;
    this.year = "all";
  }

  init() {
    const control = document.getElementById("time-control");
    const slider = document.getElementById("timeSlider");
    if (!control || !slider || !document.getElementById("year-display")) {
      console.warn("Timeline UI elements not found!");
      return;
    }
    control.style.display = "flex";
    slider.addEventListener("input", (e) => this.onYearChange(e), {
      signal: this.app.signal,
    });
    this.setYear(YEAR_ALL);
  }

  setYear(value) {
    const slider = document.getElementById("timeSlider");
    if (slider) slider.value = value;
    this.year = value === YEAR_ALL ? "all" : value;
    const display = document.getElementById("year-display");
    if (display) {
      display.textContent = `Year: ${this.year === "all" ? "All" : value}`;
    }
  }

  onYearChange(e) {
    this.setYear(Number(e.target.value));
    this.app.layerManager.loadPalacePoints();
  }

  getTimeFilters() {
    return { yearChoose: this.year ?? "all" };
  }
}

// ---------------------------------------------------------------------------
// WgsStateManager — tracks WGS view state
// ---------------------------------------------------------------------------
class WgsStateManager {
  constructor(app) {
    this.app = app;
    this.current_zoom = null;
    this.current_center = null;
    this.current_country = null;
  }

  /** called exactly once, when the WGS map is created */
  bind(map) {
    this.current_zoom = map.getZoom();
    map.on("zoomend", () => {
      this.current_zoom = map.getZoom();
      this.app.layerManager.updatePalaceMarkerSize(this.current_zoom);
    });
  }

  getZoomLevel() {
    const map = this.app.mapManager.mapWgs;
    if (map) this.current_zoom = map.getZoom();
    return this.current_zoom;
  }

  getCenterPoint() {
    const map = this.app.mapManager.mapWgs;
    if (map) this.current_center = map.getCenter();
    return this.current_center;
  }

  getCurrentCountry() {
    this.current_country = this.app.mapManager.activeCountry;
    return this.current_country;
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
const app = new WebMapApp();
app
  .initialize()
  .catch((err) => console.error("[App] initialization failed", err));
