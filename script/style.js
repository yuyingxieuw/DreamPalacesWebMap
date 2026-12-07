window.dreamPalaceStyle = function (P) {
  const paintRules = [
    // earth/*not land use
    {
      dataLayer: "earth",
      symbolizer: new P.PolygonSymbolizer({ fill: "#000" }),
    },
    // water
    {
      dataLayer: "water",
      symbolizer: new P.PolygonSymbolizer({ fill: "#1a1f28" }),
    },
    // roads
    {
      dataLayer: "roads",
      symbolizer: new P.LineSymbolizer({
        color: "#848485",
        width: (z) => (z < 6 ? 0.2 : z < 8 ? 0.3 : z < 10 ? 0.35 : 0.4),
      }),
      filter: (z, f) => z > 5, //
    },
    // county, locality, small scale boundary
    {
      dataLayer: "boundaries",
      symbolizer: new P.LineSymbolizer({ color: "#3a4250", width: 0.4 }),
      filter: (z, f) => ["county", "locality"].includes(f.prop.kind),
      filter: (z, f) => z > 10,
    },
    // region boundary
    {
      dataLayer: "boundaries",
      symbolizer: new P.LineSymbolizer({
        color: "#3a4250",
        width: 0.6,
      }),
      filter: (z, f) => f.prop.kind === "region",
      filter: (z, f) => z == 5,
    },
    // country boundary
    {
      dataLayer: "boundaries",
      symbolizer: new P.LineSymbolizer({ color: "#3a4250", width: 0.8 }),
      filter: (z, f) => f.props.kind === "country",
    },
    // buildings
    {
      dataLayer: "buildings",
      symbolizer: new P.PolygonSymbolizer({ fill: "#4b5361" }),
    },
  ];
  const labelRules = [
    // 21 key country - label
    {
      dataLayer: "places",
      filter: (zoom, feature) =>
        feature.props.kind === "country" &&
        [
          "United States",
          "Brazil",
          "Mauritania",
          "Senegal",
          "Niger",
          "Mali",
          "Burkina Faso",
          "Côte d'Ivoire",
          "Togo",
          "Nigeria",
          "Benin",
          "Cameroon",
          "Gabon",
          "Chad",
          "Sudan",
          "Democratic Republic of the Congo",
          "United Kingdom",
          "Zimbabwe",
          "South Africa",
          "Mozambique",
          "Ghana",
        ].includes(feature.props["name:en"]),

      symbolizer: new protomapsL.CenteredTextSymbolizer({
        labelProps: ["name:en"],
        fill: "#c8ccd4",
        halo: "#0a0e14",
        haloRadius: 1.5,
        fontWeight: 400,
        fontSize: 15,
        maxLineChars: 100,
        maxLineChars: 100,
      }),
    },
    // other country name show up when zoom level > 6
    {
      dataLayer: "places",
      filter: (zoom, feature) => zoom > 4 && feature.props.kind === "country",
      symbolizer: new protomapsL.CenteredTextSymbolizer({
        labelProps: ["name:en"],
        fill: "#c8ccd4",
        halo: "#0a0e14",
        haloRadius: 1.5,
        fontFamily: "Epilogue, sans-serif",
        fontWeight: 400,
        fontSize: 15,
        maxLineChars: 100,
      }),
    },
    // places name
    {
      dataLayer: "places",
      filter: (zoom, feature) => zoom == 5 && feature.props.kind === "region",
      symbolizer: new protomapsL.CenteredTextSymbolizer({
        labelProps: ["name:en"],
        fill: "#c8ccd4",
        halo: "#0a0e14",
        haloRadius: 1.5,
        fontFamily: "Epilogue, sans-serif",
        fontWeight: 400,
        fontSize: 12,
        maxLineChars: 100,
      }),
    },
    {
      dataLayer: "places",
      filter: (zoom, feature) => zoom > 5 && feature.props.kind === "locality",
      symbolizer: new protomapsL.CenteredTextSymbolizer({
        labelProps: ["name:en"],
        fill: "#c8ccd4",
        halo: "#0a0e14",
        haloRadius: 1.5,
        fontFamily: "Epilogue, sans-serif",
        fontWeight: 400,
        fontSize: 10,
        maxLineChars: 100,
      }),
    },
    {
      dataLayer: "places",
      filter: (zoom, feature) => zoom > 6 && feature.props.kind === "macrohood",
      symbolizer: new protomapsL.CenteredTextSymbolizer({
        labelProps: ["name:en"],
        fill: "#c8ccd4",
        halo: "#0a0e14",
        haloRadius: 1.5,
        fontFamily: "Epilogue, sans-serif",
        fontWeight: 400,
        fontSize: 8,
        maxLineChars: 100,
      }),
    },
    {
      dataLayer: "places",
      filter: (zoom, feature) =>
        zoom > 7 && feature.props.kind === "neighbourhood",
      symbolizer: new protomapsL.CenteredTextSymbolizer({
        labelProps: ["name:en"],
        fill: "#c8ccd4",
        halo: "#0a0e14",
        haloRadius: 1.5,
        fontFamily: "Epilogue, sans-serif",
        fontWeight: 400,
        fontSize: 12,
        maxLineChars: 100,
      }),
    },
    {
      dataLayer: "roads",
      filter: (zoom, feature) =>
        zoom > 7 && feature.props.kind_detail === "residential",
      symbolizer: new protomapsL.CenteredTextSymbolizer({
        labelProps: ["name"],
        fill: "#c8ccd4",
        halo: "#0a0e14",
        haloRadius: 1.5,
        fontFamily: "Epilogue, sans-serif",
        fontWeight: 400,
        fontSize: 8,
        maxLineChars: 100,
      }),
    },
    {
      dataLayer: "pois",
      filter: (zoom, feature) => zoom > 17,
      symbolizer: new protomapsL.CenteredTextSymbolizer({
        labelProps: ["name"],
        fill: "#c8ccd4",
        halo: "#0a0e14",
        haloRadius: 1.5,
        fontFamily: "Epilogue, sans-serif",
        fontWeight: 400,
        fontSize: 8,
        maxLineChars: 100,
      }),
    },
  ];
  return { paintRules, labelRules };
};
