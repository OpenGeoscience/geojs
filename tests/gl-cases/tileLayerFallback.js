/* globals Image */

describe('webgl tileLayer keepLower: "fallback"', function () {
  var $ = require('jquery');
  var geo = require('../test-utils').geo;
  var imageTest = require('../image-test');

  var myMap;

  function makeFourQuadrantImage(cb) {
    var canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    var ctx = canvas.getContext('2d');
    // Top-left = red, top-right = green, bottom-left = blue, bottom-right = yellow
    ctx.fillStyle = 'rgb(255, 0, 0)';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = 'rgb(0, 255, 0)';
    ctx.fillRect(128, 0, 128, 128);
    ctx.fillStyle = 'rgb(0, 0, 255)';
    ctx.fillRect(0, 128, 128, 128);
    ctx.fillStyle = 'rgb(255, 255, 0)';
    ctx.fillRect(128, 128, 128, 128);
    var img = new Image(256, 256);
    img.onload = function () { cb(img); };
    img.src = canvas.toDataURL('image/png');
  }

  function makeSolidImage(fillStyle, cb) {
    var canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    ctx.fillStyle = fillStyle;
    ctx.fillRect(0, 0, 256, 256);
    var img = new Image(256, 256);
    img.onload = function () { cb(img); };
    img.src = canvas.toDataURL('image/png');
  }

  function makeDeferredTile(index) {
    var t = geo.tile({
      index: index,
      size: {x: 256, y: 256},
      url: ''
    });
    var defer = $.Deferred();
    t._image = null;
    Object.defineProperty(t, 'image', {
      get: function () { return t._image; },
      set: function (img) { t._image = img; }
    });
    t.fetch = function () {
      defer.promise(t);
      return t;
    };
    t.resolveTile = function (img) {
      t._image = img;
      t._fetched = true;
      defer.resolve(t);
    };
    return t;
  }

  function readDisplayPixel(layer, x, y) {
    var renderer = layer.renderer();
    var gl = renderer._glContext();
    var canvas = renderer.canvas().get(0);
    var pixel = new Uint8Array(4);
    renderer._renderFrame();
    gl.readPixels(x, canvas.height - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return Array.prototype.slice.call(pixel);
  }

  beforeEach(function () {
    imageTest.prepareImageTest();
    $('#map').css({width: '256px', height: '256px'});
  });

  afterEach(function () {
    if (myMap) {
      myMap.exit();
      myMap = null;
    }
  });

  it('samples exact 4-quadrant WebGL crops and removes fallback without halo on resolve', function (done) {
    makeFourQuadrantImage(function (ancestorImg) {
      makeSolidImage('rgba(0, 255, 255, 0.5)', function (cyanImg) {
        myMap = geo.map({
          node: '#map',
          gcs: '+proj=longlat +axis=enu',
          ingcs: '+proj=longlat +axis=esu',
          unitsPerPixel: 1,
          center: {x: 128, y: 128},
          zoom: 0,
          clampBoundsX: false,
          clampBoundsY: false,
          clampZoom: false
        });
        var createdTiles = {};
        var layer = myMap.createLayer('osm', {
          renderer: 'webgl',
          keepLower: 'fallback',
          minLevel: 0,
          maxLevel: 2,
          wrapX: false,
          wrapY: false,
          topDown: false,
          nearestPixel: true,
          tileOffset: function () { return {x: 0, y: 0}; },
          url: function (x, y, z) { return z + '/' + x + '/' + y; }
        });
        layer._getTile = function (index) {
          var key = index.level + '_' + index.x + '_' + index.y;
          var t = makeDeferredTile(index);
          createdTiles[key] = t;
          return t;
        };
        layer.reset();

        // Load zoom 0 tile
        layer._update();
        createdTiles['0_0_0'].resolveTile(ancestorImg);
        myMap.draw();

        // Confirm level 0 rendered the 4 quadrants as expected
        expect(readDisplayPixel(layer, 64, 64)).toEqual([255, 0, 0, 255]);
        expect(readDisplayPixel(layer, 192, 64)).toEqual([0, 255, 0, 255]);
        expect(readDisplayPixel(layer, 64, 192)).toEqual([0, 0, 255, 255]);
        expect(readDisplayPixel(layer, 192, 192)).toEqual([255, 255, 0, 255]);

        // Zoom to level 1 (all 4 children pending -> 4 cropped fallbacks from ancestorImg)
        myMap.zoom(1);
        myMap.center({x: 128, y: 128});
        layer._update();

        expect(Object.keys(layer._fallbackTiles).length).toBe(4);
        expect(Object.keys(layer.activeTiles).length).toBe(0);

        // Verify WebGL bottom-up crop orientation on a real WebGL context:
        // TL = red, TR = green, BL = blue, BR = yellow
        expect(readDisplayPixel(layer, 64, 64)).toEqual([255, 0, 0, 255]);
        expect(readDisplayPixel(layer, 192, 64)).toEqual([0, 255, 0, 255]);
        expect(readDisplayPixel(layer, 64, 192)).toEqual([0, 0, 255, 255]);
        expect(readDisplayPixel(layer, 192, 192)).toEqual([255, 255, 0, 255]);

        // Resolve TL tile (1,0,0) with semi-transparent cyan -> RED fallback must be
        // completely removed so there is zero red bleed-through!
        createdTiles['1_0_0'].resolveTile(cyanImg);
        var tl = readDisplayPixel(layer, 64, 64);
        expect(tl[0]).toBe(0);
        expect(tl[1]).toBeGreaterThan(100);
        expect(tl[2]).toBeGreaterThan(100);
        expect(tl[3]).toBeGreaterThan(100);
        expect(tl[3]).toBeLessThan(160);

        // Remaining 3 pending tiles still show their exact cropped fallback quadrants
        expect(readDisplayPixel(layer, 192, 64)).toEqual([0, 255, 0, 255]);
        expect(readDisplayPixel(layer, 64, 192)).toEqual([0, 0, 255, 255]);
        expect(readDisplayPixel(layer, 192, 192)).toEqual([255, 255, 0, 255]);

        done();
      });
    });
  });

  it('respects tilesMaxBounds edge cropping in WebGL without crop/cropsource conflict', function (done) {
    makeFourQuadrantImage(function (ancestorImg) {
      makeSolidImage('rgb(255, 0, 255)', function (magentaImg) {
        myMap = geo.map({
          node: '#map',
          gcs: '+proj=longlat +axis=enu',
          ingcs: '+proj=longlat +axis=esu',
          unitsPerPixel: 1,
          center: {x: 128, y: 128},
          zoom: 0,
          clampBoundsX: false,
          clampBoundsY: false,
          clampZoom: false
        });
        var createdTiles = {};
        var layer = myMap.createLayer('osm', {
          renderer: 'webgl',
          keepLower: 'fallback',
          minLevel: 0,
          maxLevel: 1,
          wrapX: false,
          wrapY: false,
          topDown: false,
          nearestPixel: true,
          tileOffset: function () { return {x: 0, y: 0}; },
          tilesMaxBounds: function (level) {
            return level === 1 ? {x: 384, y: 192} : {x: 192, y: 96};
          },
          url: function (x, y, z) { return z + '/' + x + '/' + y; }
        });
        layer._getTile = function (index) {
          var key = index.level + '_' + index.x + '_' + index.y;
          var t = makeDeferredTile(index);
          createdTiles[key] = t;
          return t;
        };
        layer.reset();

        layer._update();
        createdTiles['0_0_0'].resolveTile(ancestorImg);

        // Zoom to level 1 centered at (128, 128) -> displays level-1 [128..384] x [128..384].
        // Valid area ends at y=192 (display y=64).
        myMap.zoom(1);
        myMap.center({x: 128, y: 128});
        layer._update();

        // Valid TL region -> RED; valid TR edge-cropped region -> GREEN;
        // below y=192 (display y=128) -> transparent!
        expect(readDisplayPixel(layer, 32, 32)).toEqual([255, 0, 0, 255]);
        expect(readDisplayPixel(layer, 160, 32)).toEqual([0, 255, 0, 255]);
        expect(readDisplayPixel(layer, 160, 128)).toEqual([0, 0, 0, 0]);

        // Resolve the real edge-cropped tile (1, 1, 0) while (1, 0, 0) is still a fallback:
        // verifies mixing real crop.{x,y} quads with fallback crop.{left,top,right,bottom} quads!
        createdTiles['1_1_0'].resolveTile(magentaImg);
        expect(readDisplayPixel(layer, 32, 32)).toEqual([255, 0, 0, 255]);
        expect(readDisplayPixel(layer, 160, 32)).toEqual([255, 0, 255, 255]);
        expect(readDisplayPixel(layer, 160, 128)).toEqual([0, 0, 0, 0]);

        done();
      });
    });
  });

  it('does not double semi-transparent content while zooming out', function (done) {
    makeSolidImage('rgba(0, 255, 255, 0.5)', function (cyanImg) {
      myMap = geo.map({
        node: '#map',
        gcs: '+proj=longlat +axis=enu',
        ingcs: '+proj=longlat +axis=esu',
        unitsPerPixel: 1,
        center: {x: 128, y: 128},
        zoom: 2,
        clampBoundsX: false,
        clampBoundsY: false,
        clampZoom: false
      });
      var createdTiles = {};
      var layer = myMap.createLayer('osm', {
        renderer: 'webgl',
        keepLower: 'fallback',
        minLevel: 0,
        maxLevel: 3,
        wrapX: false,
        wrapY: false,
        topDown: false,
        nearestPixel: true,
        tileOffset: function () { return {x: 0, y: 0}; },
        url: function (x, y, z) { return z + '/' + x + '/' + y; }
      });
      layer._getTile = function (index) {
        var key = index.level + '_' + index.x + '_' + index.y;
        var t = makeDeferredTile(index);
        createdTiles[key] = t;
        return t;
      };
      layer.reset();

      // Load the four level-2 tiles in view
      layer._update();
      ['2_1_1', '2_1_2', '2_2_1', '2_2_2'].forEach(function (key) {
        createdTiles[key].resolveTile(cyanImg);
      });
      expect(readDisplayPixel(layer, 64, 64)).toEqual([0, 128, 128, 128]);

      // Zoom out; the finer tiles remain until the coarser tile covering
      // them arrives, at which point they are removed immediately so the
      // alpha never doubles.
      myMap.zoom(1);
      myMap.center({x: 128, y: 128});
      layer._update();
      expect(readDisplayPixel(layer, 64, 64)).toEqual([0, 128, 128, 128]);
      createdTiles['1_0_0'].resolveTile(cyanImg);
      expect(readDisplayPixel(layer, 64, 64)).toEqual([0, 128, 128, 128]);
      expect(Object.keys(layer.activeTiles).length).toBe(4);
      // The other quadrants are still shown by the finer tiles.
      expect(readDisplayPixel(layer, 192, 192)).toEqual([0, 128, 128, 128]);

      done();
    });
  });
});
