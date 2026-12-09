// Run after the DOM loads
$(function () {
  'use strict';

  // Create a map object
  var map = geo.map({
    node: '#map',
    zoom: 4,
    center: {x: -98.0, y: 39.5}
  });

  // Add an OSM layer with a WMS server as the source of its tiles.  The
  // tiles are semi-transparent, so lower zoom level tiles must not be kept
  // behind the current level (they would build up); 'fallback' instead shows
  // a cropped piece of an already-loaded coarser tile while a tile loads.
  var wms = map.createLayer('osm', {keepLower: 'fallback', attribution: null});

  var projection = 'EPSG:3857';

  wms.url(
    function (x, y, zoom) {
      // Compute the bounding box
      var bb = this.gcsTileBounds({x: x, y: y, level: zoom}, projection);
      var bbox_mercator = bb.left + ',' + bb.bottom + ',' + bb.right + ',' + bb.top;

      // Set the WMS server parameters
      var params = {
        SERVICE: 'WMS',
        VERSION: '1.3.0',
        REQUEST: 'GetMap',
        LAYERS: 'topp:states',  // US Population
        STYLES: '',
        BBOX: bbox_mercator,
        WIDTH: 256, //Use 256x256 tiles
        HEIGHT: 256,
        FORMAT: 'image/png',
        TRANSPARENT: true,
        SRS: projection,
        TILED: true
      };

      // OpenGeo Demo Web Map Service
      var baseUrl = 'https://ahocevar.com/geoserver/wms';
      return baseUrl + '?' + $.param(params);
    }
  );
});
