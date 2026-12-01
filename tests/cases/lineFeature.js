// Test geo.lineFeature, geo.svg.lineFeature, geo.canvas.lineFeature, and
// geo.gl.lineFeature

var $ = require('jquery');
var mockAnimationFrame = require('../test-utils').mockAnimationFrame;
var stepAnimationFrame = require('../test-utils').stepAnimationFrame;
var unmockAnimationFrame = require('../test-utils').unmockAnimationFrame;
var geo = require('../test-utils').geo;
var createMap = require('../test-utils').createMap;
var destroyMap = require('../test-utils').destroyMap;
var mockWebglRenderer = geo.util.mockWebglRenderer;
var restoreWebglRenderer = geo.util.restoreWebglRenderer;
var vgl = require('../test-utils').vgl;
var waitForIt = require('../test-utils').waitForIt;
var logCanvas2D = require('../test-utils').logCanvas2D;

describe('geo.lineFeature', function () {
  'use strict';

  var testLines = [
    {
      coord: [{x: 20, y: 10}, {x: 25, y: 10}],
      closed: true
    }, {
      coord: [{x: 30, y: 10}, {x: 35, y: 12}, {x: 32, y: 15}],
      closed: true
    }, {
      coord: [{x: 30, y: 20}, {x: 35, y: 22}, {x: 32, y: 25}]
    }, {
      coord: [{x: 30, y: 30}, {x: 35, y: 32}, {x: 32, y: 35}, {x: 30, y: 30}],
      closed: true
    }, {
      coord: [
        {x: 40, y: 20, width: 10},
        {x: 42, y: 20, width: 5},
        {x: 44, y: 20, width: 2},
        {x: 46, y: 20, width: 2}
      ]
    }, {
      coord: [{x: 50, y: 10}, {x: 50, y: 10}]
    }, {
      coord: [{x: 60, y: 10}]
    }, {
      coord: [{x: 70, y: 10}, {x: 75, y: 12}, {x: 72, y: 15}, {x: 70, y: 15}],
      closed: true
    }, {
      coord: [{x: 60, y: 20, width: 0}, {x: 65, y: 22, width: 0}, {x: 62, y: 25}]
    }
  ];

  describe('create', function () {
    it('create function', function () {
      var map, layer, line;
      map = createMap();
      layer = map.createLayer('feature', {renderer: 'svg'});
      line = geo.lineFeature.create(layer);
      expect(line instanceof geo.lineFeature).toBe(true);
    });
  });

  describe('Check class accessors', function () {
    var map, layer, line;
    var pos = [[[0, 0], [10, 5], [5, 10]]];
    it('position', function () {
      map = createMap();
      layer = map.createLayer('feature', {renderer: null});
      line = geo.lineFeature({layer: layer});
      expect(line.position()('a')).toBe('a');
      line.position(pos);
      expect(line.position()).toEqual(pos);
      line.position(function () { return 'b'; });
      expect(line.position()('a')).toEqual('b');

      line = geo.lineFeature({layer: layer, position: pos});
      expect(line.position()).toEqual(pos);
    });

    it('line', function () {
      map = createMap();
      layer = map.createLayer('feature', {renderer: null});
      line = geo.lineFeature({layer: layer});
      expect(line.line()('a')).toBe('a');
      line.line(pos);
      expect(line.line()).toEqual(pos);
      line.line(function () { return 'b'; });
      expect(line.line()('a')).toEqual('b');

      line = geo.lineFeature({layer: layer, line: pos});
      expect(line.line()).toEqual(pos);
    });
  });

  describe('Public utility methods', function () {
    it('pointSearch', function () {
      var map, layer, line, pt, p, data = testLines;
      map = createMap();
      layer = map.createLayer('feature', {renderer: 'svg'});
      line = layer.createFeature('line', {selectionAPI: true});
      line.data(data)
          .line(function (item) {
            return item.coord;
          })
          .style({
            strokeWidth: function (d) {
              return d.width !== undefined ? d.width : 5;
            },
            closed: function (item) {
              return item.closed;
            }
          });
      pt = line.pointSearch({x: 22, y: 10});
      expect(pt.index).toEqual([0]);
      expect(pt.found.length).toBe(1);
      expect(pt.found[0].coord[0]).toEqual(data[0].coord[0]);
      p = line.featureGcsToDisplay({x: 22, y: 10});
      /* We should land on the line if we are near the specified width.  The
       * search is generous -- ceil(w / 2) + 2 from the center line. */
      pt = line.pointSearch(map.displayToGcs({x: p.x, y: p.y}));
      expect(pt.found.length).toBe(1);
      pt = line.pointSearch(map.displayToGcs({x: p.x, y: p.y + 4.95}));
      expect(pt.found.length).toBe(1);
      pt = line.pointSearch(map.displayToGcs({x: p.x, y: p.y + 5.05}));
      expect(pt.found.length).toBe(0);
      /* We should find a point between the last and first points on a closed
       * line, but not on an open line */
      pt = line.pointSearch({x: 31, y: 12.5});
      expect(pt.found.length).toBe(1);
      expect(pt.extra[1]).toBe(2);
      pt = line.pointSearch({x: 31, y: 22.5});
      expect(pt.found.length).toBe(0);
      pt = line.pointSearch({x: 31, y: 32.5});
      expect(pt.found.length).toBe(1);
      expect(pt.extra[3]).toBe(2);
      /* On a closed line, we should find a point between the first and last
       * point, but not between the first and a point that isn't the second or
       * last. */
      pt = line.pointSearch({x: 70, y: 12.5});
      expect(pt.found.length).toBe(1);
      pt = line.pointSearch({x: 71, y: 12.5});
      expect(pt.found.length).toBe(0);
      /* Variable width should match the widest of either end point */
      p = line.featureGcsToDisplay({x: 40, y: 20});
      pt = line.pointSearch(map.displayToGcs({x: p.x, y: p.y + 6.95}));
      expect(pt.found.length).toBe(1);
      pt = line.pointSearch(map.displayToGcs({x: p.x, y: p.y + 7.05}));
      expect(pt.found.length).toBe(0);
      p = line.featureGcsToDisplay({x: 42, y: 20});
      pt = line.pointSearch(map.displayToGcs({x: p.x, y: p.y + 6.95}));
      expect(pt.found.length).toBe(1);
      pt = line.pointSearch(map.displayToGcs({x: p.x, y: p.y + 7.05}));
      expect(pt.found.length).toBe(0);
      p = line.featureGcsToDisplay({x: 44, y: 20});
      pt = line.pointSearch(map.displayToGcs({x: p.x, y: p.y + 4.95}));
      expect(pt.found.length).toBe(1);
      pt = line.pointSearch(map.displayToGcs({x: p.x, y: p.y + 5.05}));
      expect(pt.found.length).toBe(0);
      p = line.featureGcsToDisplay({x: 46, y: 20});
      pt = line.pointSearch(map.displayToGcs({x: p.x, y: p.y + 2.95}));
      expect(pt.found.length).toBe(1);
      pt = line.pointSearch(map.displayToGcs({x: p.x, y: p.y + 3.05}));
      expect(pt.found.length).toBe(0);
      /* We should have match line that is two duplicate points */
      pt = line.pointSearch({x: 50, y: 10});
      expect(pt.found.length).toBe(1);
      /* If we have zero-length data, we get no matches */
      line.data([]);
      pt = line.pointSearch({x: 22, y: 10});
      expect(pt.found.length).toBe(0);
      /* Exceptions will be returned properly */
      line.data(data).style('strokeWidth', function (d, idx) {
        throw new Error('no width');
      });
      expect(function () {
        line.pointSearch({x: 22, y: 10});
      }).toThrow(new Error('no width'));
      /* Stop throwing the exception */
      line.style('strokeWidth', 5);
      /* Lines that are transparent shouldn't result in a hit. */
      line.style('strokeOpacity', function (p, j, d, i) { return i === 3 ? 0 : 1; });
      pt = line.pointSearch({x: 31, y: 12.5});
      expect(pt.found.length).toBe(1);
      pt = line.pointSearch({x: 31, y: 32.5});
      expect(pt.found.length).toBe(0);
    });
    it('pointSearch with strokeOffset', function () {
      var map, layer, line, pt, p;
      mockWebglRenderer();
      map = createMap();
      layer = map.createLayer('feature', {renderer: 'webgl'});
      line = layer.createFeature('line', {selectionAPI: true});
      /* A line heading east and a closed square traversed counterclockwise.
       * Positive offsets are to the right of the direction of travel. */
      line.data([
        [{x: 0, y: 0}, {x: 10, y: 0}],
        [{x: 20, y: 0}, {x: 30, y: 0}, {x: 30, y: 10}, {x: 20, y: 10}]
      ]).style({strokeWidth: 10, closed: function (d, i) { return i === 1; }});
      function found(x, y, dx, dy) {
        p = line.featureGcsToDisplay({x: x, y: y});
        pt = line.pointSearch(map.displayToGcs({x: p.x + dx, y: p.y + dy}));
        return pt.found.length;
      }
      /* centered; display y is down, so +dy is to the right of an eastward
       * line */
      expect(found(5, 0, 0, 6.95)).toBe(1);
      expect(found(5, 0, 0, 7.05)).toBe(0);
      expect(found(5, 0, 0, -6.95)).toBe(1);
      expect(found(5, 0, 0, -7.05)).toBe(0);
      expect(line._updatePointSearchInfo().hasOffset).toBe(false);
      line.style('strokeOffset', 1);
      expect(line._updatePointSearchInfo().hasOffset).toBe(true);
      // the map gcs has y up, so it is mirrored compared to the display
      expect(line._updatePointSearchInfo().rightSign).toBe(-1);
      expect(found(5, 0, 0, 11.95)).toBe(1);
      expect(found(5, 0, 0, 12.05)).toBe(0);
      expect(found(5, 0, 0, -1.95)).toBe(1);
      expect(found(5, 0, 0, -2.05)).toBe(0);
      /* the closing segment of the square heads south, so right is west */
      expect(found(20, 5, -11.95, 0)).toBe(1);
      expect(found(20, 5, -12.05, 0)).toBe(0);
      expect(found(20, 5, 1.95, 0)).toBe(1);
      expect(found(20, 5, 2.05, 0)).toBe(0);
      /* the first segment of the square heads east, so right is south */
      expect(found(25, 0, 0, 11.95)).toBe(1);
      expect(found(25, 0, 0, -2.05)).toBe(0);
      line.style('strokeOffset', function (p, j, d, i) { return i === 0 ? -0.5 : 0; });
      expect(found(5, 0, 0, 4.95)).toBe(1);
      expect(found(5, 0, 0, 5.05)).toBe(0);
      expect(found(5, 0, 0, -9.95)).toBe(1);
      expect(found(5, 0, 0, -10.05)).toBe(0);
      expect(found(20, 5, -7.05, 0)).toBe(0);
      expect(found(20, 5, 7.05, 0)).toBe(0);
      destroyMap();
      restoreWebglRenderer();
      /* svg and canvas don't render stroke offsets, so searches ignore them */
      ['svg', 'canvas'].forEach(function (renderer) {
        map = createMap();
        layer = map.createLayer('feature', {renderer: renderer});
        line = layer.createFeature('line', {selectionAPI: true});
        line.data([[{x: 0, y: 0}, {x: 10, y: 0}]]).style({strokeWidth: 10, strokeOffset: 1});
        expect(line._updatePointSearchInfo().hasOffset).toBe(false);
        expect(found(5, 0, 0, 6.95)).toBe(1);
        expect(found(5, 0, 0, 7.05)).toBe(0);
        expect(found(5, 0, 0, -6.95)).toBe(1);
        expect(found(5, 0, 0, -7.05)).toBe(0);
        destroyMap();
      });
    });
    it('_updatePointSearchInfo caching', function () {
      var map, layer, line, info, data = testLines;
      map = createMap();
      layer = map.createLayer('feature', {renderer: 'svg'});
      line = layer.createFeature('line', {selectionAPI: true});
      line.data(data)
          .line(function (item) {
            return item.coord;
          })
          .style({strokeWidth: 5, closed: true, uniformLine: true});
      info = line._updatePointSearchInfo();
      expect(line._updatePointSearchInfo()).toBe(info);
      // by default, modifying the feature recomputes the record
      line.modified();
      expect(line._updatePointSearchInfo()).not.toBe(info);
      line._geometryOnlyChangesWithData = true;
      info = line._updatePointSearchInfo();
      // styles that don't affect the search don't invalidate the cache
      line.style('strokeColor', 'red');
      line.modified();
      expect(line._updatePointSearchInfo()).toBe(info);
      // styles that do affect the search invalidate it
      line.style('strokeWidth', 6);
      expect(line._updatePointSearchInfo()).not.toBe(info);
      info = line._updatePointSearchInfo();
      line.style('closed', false);
      expect(line._updatePointSearchInfo()).not.toBe(info);
      info = line._updatePointSearchInfo();
      // svg doesn't render stroke offsets, so they don't affect the search
      line.style('strokeOffset', 0.5);
      expect(line._updatePointSearchInfo()).toBe(info);
      // changing data invalidates it
      line.data(data.slice());
      expect(line._updatePointSearchInfo()).not.toBe(info);
      info = line._updatePointSearchInfo();
      // function styles that affect the search are recomputed when modified
      line.style('strokeWidth', function () { return 5; });
      info = line._updatePointSearchInfo();
      expect(line._updatePointSearchInfo()).toBe(info);
      line.modified();
      expect(line._updatePointSearchInfo()).not.toBe(info);
      destroyMap();
    });
    it('boxSearch', function () {
      var map, layer, line, idx;
      map = createMap();
      layer = map.createLayer('feature', {renderer: 'svg'});
      line = layer.createFeature('line', {selectionAPI: true});
      line.data(testLines)
          .line(function (item, itemIdx) {
            return item.coord;
          });
      idx = line.boxSearch({x: 19, y: 9}, {x: 26, y: 11}).index;
      expect(idx).toEqual([0]);
      idx = line.boxSearch({x: 19, y: 9}, {x: 24, y: 11}).index;
      expect(idx.length).toBe(0);
      idx = line.boxSearch({x: 29, y: 9}, {x: 36, y: 22}).index;
      expect(idx).toEqual([1]);
      idx = line.boxSearch({x: 29, y: 9}, {x: 36, y: 26}).index;
      expect(idx).toEqual([1, 2]);
    });
    it('polygonSearch', function () {
      var map, layer, line, result;
      map = createMap();
      layer = map.createLayer('feature', {renderer: 'svg'});
      line = layer.createFeature('line', {selectionAPI: true});
      line.data(testLines)
          .line(function (item, itemIdx) {
            return item.coord;
          })
          .style({
            strokeWidth: function (d) {
              return d.width !== undefined ? d.width : 1;
            },
            closed: function (item) {
              return item.closed;
            }
          });
      result = line.polygonSearch([{x: 16, y: 9}, {x: 36, y: 9}, {x: 36, y: 25}]);
      expect(result.index).toEqual([0, 1]);
      result = line.polygonSearch([{x: 16, y: 9}, {x: 36, y: 9}, {x: 36, y: 25}], {partial: true});
      expect(result.index).toEqual([0, 1, 2]);
      result = line.polygonSearch([{x: 31, y: 31}, {x: 34, y: 32}, {x: 32, y: 34}]);
      expect(result.index).toEqual([]);
      result = line.polygonSearch([{x: 29, y: 29}, {x: 36, y: 32}, {x: 32, y: 36}]);
      expect(result.index).toEqual([3]);
      result = line.polygonSearch({outer: [{x: 29, y: 29}, {x: 36, y: 32}, {x: 32, y: 36}], inner: [[{x: 31, y: 31}, {x: 34, y: 32}, {x: 32, y: 34}]]});
      expect(result.index).toEqual([3]);
      result = line.polygonSearch({outer: [{x: 29, y: 29}, {x: 36, y: 32}, {x: 32, y: 36}], inner: [[{x: 31, y: 31}, {x: 34, y: 32}, {x: 32, y: 35.5}]]});
      expect(result.index).toEqual([]);
      result = line.polygonSearch({outer: [{x: 29, y: 29}, {x: 36, y: 32}, {x: 32, y: 36}], inner: [[{x: 31, y: 31}, {x: 34, y: 32}, {x: 32, y: 35.5}]]}, {partial: true});
      expect(result.index).toEqual([3]);
      result = line.polygonSearch([{x: 29, y: 29}, {x: 36, y: 32}]);
      expect(result.index).toEqual([]);
      result = line.polygonSearch([{x: 46, y: 9}, {x: 36, y: 9}, {x: 36, y: 25}]);
      expect(result.index).toEqual([]);
      result = line.polygonSearch([{x: 22, y: 9}, {x: 24, y: 9}, {x: 23, y: 11}], {partial: true});
      expect(result.index).toEqual([0]);
      result = line.polygonSearch([{x: 30, y: 13}, {x: 35, y: 13}, {x: 32, y: 16}], {partial: true});
      expect(result.index).toEqual([1]);
      result = line.polygonSearch({outer: [{x: 25, y: 5}, {x: 40, y: 5}, {x: 32, y: 20}], inner: [[{x: 30, y: 13}, {x: 35, y: 13}, {x: 32, y: 16}]]}, {partial: true});
      expect(result.index).toEqual([1]);
      result = line.polygonSearch([{x: 59, y: 19}, {x: 66, y: 22}, {x: 62, y: 26}]);
      expect(result.index).toEqual([8]);
      // test that lines with zero width aren't returned
      result = line.polygonSearch([{x: 59, y: 19}, {x: 60, y: 21}, {x: 61, y: 19}], {partial: true});
      expect(result.index).toEqual([]);
      line.style({strokeWidth: 1});
      result = line.polygonSearch([{x: 59, y: 19}, {x: 60, y: 21}, {x: 61, y: 19}], {partial: true});
      expect(result.index).toEqual([8]);
      /* A line whose first vertex is inside the polygon but within the search
       * distance of its edge is partial. */
      line.data([[{x: 0, y: 0}, {x: 5, y: 0}]]).line(function (item) {
        return item;
      }).style({strokeWidth: 5, closed: false});
      var p = line.featureGcsToDisplay({x: 0, y: 0});
      var poly = [
        map.displayToGcs({x: p.x - 3, y: p.y - 100}),
        map.displayToGcs({x: p.x + 500, y: p.y - 100}),
        map.displayToGcs({x: p.x + 500, y: p.y + 100}),
        map.displayToGcs({x: p.x - 3, y: p.y + 100})];
      result = line.polygonSearch(poly);
      expect(result.index).toEqual([]);
      result = line.polygonSearch(poly, {partial: true});
      expect(result.index).toEqual([0]);
      expect(result.extra[0].partial).toBe(true);
    });

    describe('rdpSimplifyData', function () {
      function countLines(data) {
        var counts = {
          lines: data.length,
          vertices: 0
        };
        data.forEach(function (line) {
          if (Array.isArray(line) || !line.coord) {
            counts.vertices += line.length;
          } else {
            counts.vertices += line.coord.length;
          }
        });
        return counts;
      }

      function lineFunc(item, itemIdx) {
        return item.coord;
      }

      it('basic usage', function () {
        var map, layer, line, counts;

        map = createMap();
        layer = map.createLayer('feature', {renderer: 'webgl'});
        line = geo.lineFeature({layer: layer});
        line._init();
        line.data(testLines).line(lineFunc);
        counts = countLines(line.data().map(line.style.get('line')));
        expect(counts).toEqual({lines: 9, vertices: 26});
        line.rdpSimplifyData(testLines, undefined, undefined, lineFunc);
        counts = countLines(line.data().map(line.style.get('line')));
        expect(counts).toEqual({lines: 9, vertices: 21});

        // use pixel space for ease of picking tolerance values in tests
        map.gcs('+proj=longlat +axis=enu');
        map.ingcs('+proj=longlat +axis=esu');
        line.rdpSimplifyData(testLines, 2, undefined, lineFunc);
        counts = countLines(line.data().map(line.style.get('line')));
        expect(counts).toEqual({lines: 9, vertices: 20});
        line.rdpSimplifyData(testLines, 5.01, undefined, lineFunc);
        counts = countLines(line.data().map(line.style.get('line')));
        expect(counts).toEqual({lines: 9, vertices: 11});
        line.rdpSimplifyData(testLines, 20, undefined, lineFunc);
        counts = countLines(line.data().map(line.style.get('line')));
        expect(counts).toEqual({lines: 9, vertices: 0});
        line.rdpSimplifyData(testLines, 0.4, function (d) {
          return {x: d.x * 0.2, y: d.y * 0.2};
        }, lineFunc);
        counts = countLines(line.data().map(line.style.get('line')));
        expect(counts).toEqual({lines: 9, vertices: 20});
      });
    });
  });

  /* This is a basic integration test of geo.svg.lineFeature. */
  describe('geo.svg.lineFeature', function () {
    var map, layer, line;
    it('basic usage', function () {
      mockAnimationFrame();
      map = createMap();
      layer = map.createLayer('feature', {renderer: 'svg'});
      line = layer.createFeature('line', {
        line: function (item) {
          return item.coord;
        },
        style: {
          strokeWidth: function (d) {
            return d.width !== undefined ? d.width : 5;
          },
          lineCap: function (d, i, line, idx) {
            return ['butt', 'round', 'square'][idx % 3];
          },
          lineJoin: function (d, i, line, idx) {
            return ['miter', 'bevel', 'round'][idx % 3];
          },
          miterLimit: 5,
          closed: function (item) {
            return item.closed;
          }
        }
      }).data(testLines);
      line.draw();
      stepAnimationFrame();
      expect(layer.node().find('path').length).toBe(9);
      var paths = layer.node().find('path');
      expect(paths.eq(0).css('stroke-linecap')).toBe('butt');
      expect(paths.eq(1).css('stroke-linecap')).toBe('round');
      expect(paths.eq(2).css('stroke-linecap')).toBe('square');
      expect(paths.eq(0).css('stroke-linejoin')).toBe('miter');
      expect(paths.eq(1).css('stroke-linejoin')).toBe('bevel');
      expect(paths.eq(2).css('stroke-linejoin')).toBe('round');
      expect(paths.eq(0).css('stroke-miterlimit')).toBe('5');
      line.visible(false);
      line.draw();
      stepAnimationFrame();
      expect(layer.node().find('path').length).toBe(9);
      expect(layer.node().find('path').attr('visibility')).toBe('hidden');
      unmockAnimationFrame();
    });
  });

  /* This is a basic integration test of geo.canvas.lineFeature. */
  describe('geo.canvas.lineFeature', function () {
    var map, layer, line;
    it('basic usage', function () {
      mockAnimationFrame();
      logCanvas2D();
      map = createMap();
      layer = map.createLayer('feature', {renderer: 'canvas'});
      line = layer.createFeature('line', {
        line: function (item) {
          return item.coord;
        },
        style: {
          strokeWidth: function (d) {
            return d.width !== undefined ? d.width : 5;
          },
          lineCap: function (d, i, line, idx) {
            return ['butt', 'round', 'square'][idx % 3];
          },
          lineJoin: function (d, i, line, idx) {
            return ['miter', 'bevel', 'round'][idx % 3];
          },
          miterLimit: 5,
          closed: function (item) {
            return item.closed;
          }
        }
      }).data(testLines);
      line.draw();
      stepAnimationFrame();
      var counts = $.extend({}, window._canvasLog.counts);
      expect(counts.beginPath).not.toBeLessThan(6);
      expect(counts.moveTo).not.toBeLessThan(6);
      expect(counts.lineTo).not.toBeLessThan(15);
      expect(counts.stroke).not.toBeLessThan(6);
      unmockAnimationFrame();
    });
  });

  /* This is a basic integration test of geo.webgl.lineFeature. */
  describe('geo.webgl.lineFeature', function () {
    var map, layer, line, glCounts;
    it('basic usage', function () {

      mockWebglRenderer();
      map = createMap();
      layer = map.createLayer('feature', {renderer: 'webgl'});
      line = layer.createFeature('line', {
        line: function (item) {
          return item.coord;
        },
        style: {
          strokeWidth: function (d) {
            return d.width !== undefined ? d.width : 5;
          },
          lineCap: function (d, i, line, idx) {
            return ['butt', 'round', 'square'][idx % 3];
          },
          lineJoin: function (d, i, line, idx) {
            return ['miter', 'bevel', 'round'][idx % 3];
          },
          strokeOffset: function (d, i, line, idx) {
            return idx === 2 ? -0.5 : 0;
          },
          miterLimit: 5,
          closed: function (item) {
            return item.closed;
          }
        }
      }).data(testLines);
      line.draw();
      expect(line.verticesPerFeature()).toBe(6);
      glCounts = $.extend({}, vgl.mockCounts());
    });
    waitForIt('next render gl A', function () {
      return vgl.mockCounts().createProgram >= (glCounts.createProgram || 0) + 1;
    });
    it('style update', function () {
      glCounts = $.extend({}, vgl.mockCounts());
      line.style('strokeOpacity', 1).draw();
    });
    waitForIt('next render gl B', function () {
      return vgl.mockCounts().bufferSubData === (glCounts.bufferSubData || 0) + 4;
    });
    it('_exit', function () {
      expect(line.actors().length).toBe(1);
      layer.deleteFeature(line);
      expect(line.actors().length).toBe(0);
      line.data(testLines);
      map.draw();
      destroyMap();
      restoreWebglRenderer();
    });
    it('style-only updates of uniform lines', function () {
      var hover = 0, colorCalls = 0;
      mockWebglRenderer();
      map = createMap();
      layer = map.createLayer('feature', {renderer: 'webgl'});
      function makeLine() {
        return layer.createFeature('line', {
          line: function (item) {
            return item.coord;
          },
          style: {
            strokeWidth: function (d, i, line, idx) {
              return idx === hover ? 4 : (d.width !== undefined ? d.width : 2);
            },
            strokeColor: function (d, i, line, idx) {
              colorCalls += 1;
              return idx === hover ? 'red' : 'black';
            },
            strokeOpacity: function (d, i, line, idx) {
              return idx === hover ? 1 : 0.5;
            },
            uniformLine: function (line, idx) {
              return idx !== 4;
            },
            closed: function (item) {
              return item.closed;
            }
          }
        }).data(testLines);
      }
      function buffers(feature) {
        var geom = feature.actors()[0].mapper().geometryData(), result = {};
        ['pos', 'flags', 'strokeWidth', 'strokeColor', 'strokeOpacity'].forEach(function (key) {
          result[key] = Array.from(geom.sourceByName(key).data());
        });
        return result;
      }
      line = makeLine();
      line._update();
      hover = 3;
      colorCalls = 0;
      line.modified();
      line._update();
      /* the uniform lines only compute their color once, while the
       * non-uniform line (index 4) computes it for each vertex. */
      expect(colorCalls).toBe(7 + 4);
      var fresh = makeLine();
      fresh._update();
      expect(buffers(line)).toEqual(buffers(fresh));
      hover = 4;
      line.modified();
      line._update();
      layer.deleteFeature(fresh);
      fresh = makeLine();
      fresh._update();
      expect(buffers(line)).toEqual(buffers(fresh));
      /* unchanged uniform lines aren't rewritten */
      var widthBuf = line.actors()[0].mapper().geometryData().sourceByName('strokeWidth').data();
      widthBuf[0] = 99;
      line.modified();
      line._update();
      expect(widthBuf[0]).toBe(99);
      /* but are if the geometry is rebuilt */
      line.dataTime().modified();
      line._update();
      expect(widthBuf[0]).toBe(2);
      destroyMap();
      restoreWebglRenderer();
    });
    it('style-only updates only upload changed vertices', function () {
      var hover = -1;
      mockWebglRenderer();
      map = createMap();
      layer = map.createLayer('feature', {renderer: 'webgl'});
      line = layer.createFeature('line', {
        line: function (item) {
          return item.coord;
        },
        style: {
          strokeColor: function (d, i, line, idx) {
            return idx === hover ? 'red' : 'black';
          },
          uniformLine: true,
          closed: function (item) {
            return item.closed;
          }
        }
      }).data(testLines);
      line._update();
      layer.renderer()._renderFrame();
      var ctx = layer.renderer()._glContext(),
          spy = sinon.spy(ctx, 'bufferSubData'),
          geom = line.actors()[0].mapper().geometryData();
      /* Each call is [buffer name, start vertex, vertex count].  The lines
       * start at vertices 0, 6, 24, 36, 54, 72, (none), 78, and 102. */
      function uploads() {
        var names = ['strokeWidth', 'strokeOpacity', 'strokeColor'],
            components = [1, 1, 3];
        var result = spy.args.map(function (args, idx) {
          var name = names[Math.floor(idx / (spy.args.length / 3))],
              comp = components[names.indexOf(name)],
              data = geom.sourceByName(name).data(),
              start = args[1] / 4;
          expect(Array.from(args[2])).toEqual(Array.from(data.subarray(start, start + args[2].length)));
          return [name, start / comp, args[2].length / comp];
        });
        spy.resetHistory();
        return result;
      }
      hover = 3;
      line.modified();
      line._update();
      expect(uploads()).toEqual([
        ['strokeWidth', 36, 18], ['strokeOpacity', 36, 18], ['strokeColor', 36, 18]]);
      hover = 7;
      line.modified();
      line._update();
      expect(uploads()).toEqual([
        ['strokeWidth', 36, 18], ['strokeWidth', 78, 24],
        ['strokeOpacity', 36, 18], ['strokeOpacity', 78, 24],
        ['strokeColor', 36, 18], ['strokeColor', 78, 24]]);
      // adjacent lines are combined
      hover = 8;
      line.modified();
      line._update();
      expect(uploads()).toEqual([
        ['strokeWidth', 78, 36], ['strokeOpacity', 78, 36], ['strokeColor', 78, 36]]);
      // too many ranges are combined into one
      var maxRanges = vgl.mapper.maxUpdateRanges;
      vgl.mapper.maxUpdateRanges = 1;
      hover = 1;
      line.modified();
      line._update();
      expect(uploads()).toEqual([
        ['strokeWidth', 6, 108], ['strokeOpacity', 6, 108], ['strokeColor', 6, 108]]);
      vgl.mapper.maxUpdateRanges = maxRanges;
      // no changes, no uploads
      line.modified();
      line._update();
      expect(uploads()).toEqual([]);
      spy.restore();
      destroyMap();
      restoreWebglRenderer();
    });
    it('style-only updates of lines with dropped segments', function () {
      var hover = 0, dropIdx = 1;
      mockWebglRenderer();
      map = createMap();
      layer = map.createLayer('feature', {renderer: 'webgl'});
      var dupLines = [
        [{x: 0, y: 0}, {x: 1, y: 0}, {x: 1, y: 0}, {x: 2, y: 1}, {x: 2, y: 1}, {x: 3, y: 0}],
        [{x: 0, y: 5}, {x: 1, y: 5}, {x: 1, y: 5}, {x: 1, y: 5}, {x: 2, y: 6}, {x: 0, y: 5}],
        [{x: 0, y: 10}, {x: 1, y: 10}, {x: 2, y: 11}]
      ];
      function makeLine() {
        return layer.createFeature('line', {
          style: {
            strokeColor: function (d, i, line, idx) {
              return idx === hover ? 'red' : 'black';
            },
            uniformLine: function (line, idx) {
              return idx === dropIdx || idx === 2 ? 'drop' : true;
            },
            closed: function (line, idx) {
              return idx === 1;
            }
          }
        }).data(dupLines);
      }
      function buffers(feature) {
        var geom = feature.actors()[0].mapper().geometryData(), result = {};
        var opacity = geom.sourceByName('strokeOpacity').data();
        ['pos', 'prev', 'next', 'far', 'flags', 'strokeWidth', 'strokeColor', 'strokeOpacity'].forEach(function (key) {
          var data = Array.from(geom.sourceByName(key).data()),
              per = data.length / opacity.length;
          /* vertices with negative opacity aren't rendered, so their other
           * values don't matter */
          result[key] = data.map(function (val, idx) {
            return opacity[Math.floor(idx / per)] < 0 && key !== 'strokeOpacity' ? 0 : val;
          });
        });
        return result;
      }
      function compare() {
        var fresh = makeLine();
        fresh._update();
        expect(buffers(line)).toEqual(buffers(fresh));
        layer.deleteFeature(fresh);
      }
      line = makeLine();
      line._update();
      // change the style of a line with dropped segments
      hover = 1;
      line.modified();
      line._update();
      compare();
      // change which line drops segments
      dropIdx = 0;
      line.modified();
      line._update();
      compare();
      destroyMap();
      restoreWebglRenderer();
    });
  });
});
