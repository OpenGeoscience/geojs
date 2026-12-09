/* globals Image */

describe('quadFeature crop source rectangle', function () {
  var $ = require('jquery');
  var geo = require('../test-utils').geo;
  var imageTest = require('../image-test');

  var myMap;

  /* A 256x256 sprite sheet with four 128x128 cells.  Each cell has a solid
   * color in its top-left 128x96 pixels and black padding below, the way
   * large_image's tile_frames endpoint lays out frames.  Cells are red,
   * green (top row), blue, yellow (bottom row). */
  function makeSheet(cb) {
    var canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgb(0, 0, 0)';
    ctx.fillRect(0, 0, 256, 256);
    var colors = ['rgb(255, 0, 0)', 'rgb(0, 255, 0)', 'rgb(0, 0, 255)', 'rgb(255, 255, 0)'];
    for (var f = 0; f < 4; f += 1) {
      ctx.fillStyle = colors[f];
      ctx.fillRect((f % 2) * 128, Math.floor(f / 2) * 128, 128, 96);
    }
    var img = new Image(256, 256);
    img.onload = function () { cb(img); };
    img.src = canvas.toDataURL('image/png');
  }

  /* Crop for frame f: columns from the left, rows measured up from the
   * bottom of the sheet. */
  function frameCrop(f) {
    var fw = 128, fh = 128, usedw = 128, usedh = 96, across = 2, rows = 2;
    return {
      left: (f % across) * fw,
      right: (f % across) * fw + usedw,
      top: (rows - Math.floor(f / across)) * fh - usedh,
      bottom: (rows - Math.floor(f / across)) * fh
    };
  }

  var expected = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 255, 0, 255]];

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

  function makeMap(renderer) {
    myMap = geo.map({
      node: '#map',
      gcs: '+proj=longlat +axis=enu',
      ingcs: '+proj=longlat +axis=enu',
      unitsPerPixel: 1,
      center: {x: 128, y: -128},
      zoom: 0,
      clampBoundsX: false,
      clampBoundsY: false,
      clampZoom: false
    });
    return myMap.createLayer('feature', {renderer: renderer});
  }

  it('selects the same rows on the webgl renderer', function (done) {
    makeSheet(function (sheet) {
      var layer = makeMap('webgl');
      var quad = layer.createFeature('quad');
      var gl = layer.renderer()._glContext();
      var canvas = layer.renderer().canvas().get(0);
      function readPixel(x, y) {
        var pixel = new Uint8Array(4);
        layer.renderer()._renderFrame();
        gl.readPixels(x, canvas.height - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return Array.prototype.slice.call(pixel);
      }
      for (var f = 0; f < 4; f += 1) {
        quad.data([{ul: {x: 0, y: 0}, lr: {x: 256, y: -256}, image: sheet, crop: frameCrop(f)}]);
        myMap.draw();
        // the whole quad shows the frame; none of the padding is visible
        expect(readPixel(128, 8)).toEqual(expected[f]);
        expect(readPixel(128, 128)).toEqual(expected[f]);
        expect(readPixel(128, 248)).toEqual(expected[f]);
      }
      done();
    });
  });

  it('selects the same rows on the canvas renderer', function (done) {
    makeSheet(function (sheet) {
      var layer = makeMap('canvas');
      var quad = layer.createFeature('quad');
      function readPixel(x, y) {
        var ctx = layer.canvas().get(0).getContext('2d');
        return Array.prototype.slice.call(ctx.getImageData(x, y, 1, 1).data);
      }
      var f = 0;
      function step() {
        quad.data([{ul: {x: 0, y: 0}, lr: {x: 256, y: -256}, image: sheet, crop: frameCrop(f)}]);
        quad.draw();
        myMap.draw();
        layer.renderer()._renderFrame();
        window.setTimeout(function () {
          expect(readPixel(128, 8)).toEqual(expected[f]);
          expect(readPixel(128, 128)).toEqual(expected[f]);
          expect(readPixel(128, 248)).toEqual(expected[f]);
          f += 1;
          if (f < 4) {
            step();
          } else {
            done();
          }
        }, 50);
      }
      step();
    });
  });
});
