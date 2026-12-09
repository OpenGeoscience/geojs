var registerLayerAdjustment = require('../registry').registerLayerAdjustment;

var canvas_tileLayer = function () {
  'use strict';
  var m_this = this,
      s_init = this._init,
      s_exit = this._exit,
      s_update = this._update,
      m_quadFeature,
      m_nextTileId = 0,
      m_tiles = [],
      m_fallbackQuads = {},
      m_batching = false,
      m_batchDirty = false;

  /**
   * Rebuild the quad feature from the current list of tile quads and redraw.
   * If a tile batch is in progress, defer this until the batch ends so that
   * adding or removing many tiles at once only rebuilds the quads once.
   *
   * @private
   */
  function updateQuads() {
    if (m_batching) {
      m_batchDirty = true;
      return;
    }
    m_quadFeature.data(m_tiles);
    m_quadFeature._update();
    m_this.draw();
  }

  /**
   * Start deferring quad rebuilds until `_endTileBatch` is called.
   *
   * @memberof geo.canvas.tileLayer
   */
  this._beginTileBatch = function () {
    m_batching = true;
  };

  /**
   * Stop deferring quad rebuilds and perform one if any were deferred.
   *
   * @memberof geo.canvas.tileLayer
   */
  this._endTileBatch = function () {
    m_batching = false;
    if (m_batchDirty) {
      m_batchDirty = false;
      if (m_quadFeature) {
        updateQuads();
      }
    }
  };

  /* Add a tile to the list of quads */
  this._drawTile = function (tile) {
    if (!m_quadFeature) {
      return;
    }
    var bounds = m_this._tileBounds(tile),
        level = tile.index.level || 0,
        to = m_this._tileOffset(level),
        crop = m_this.tileCropFromBounds(tile),
        quad = {};
    if (crop) {
      quad.crop = crop;
    }
    quad.ul = m_this.fromLocal(m_this.fromLevel({
      x: bounds.left - to.x, y: bounds.top - to.y
    }, level), 0);
    quad.ll = m_this.fromLocal(m_this.fromLevel({
      x: bounds.left - to.x, y: bounds.bottom - to.y
    }, level), 0);
    quad.ur = m_this.fromLocal(m_this.fromLevel({
      x: bounds.right - to.x, y: bounds.top - to.y
    }, level), 0);
    quad.lr = m_this.fromLocal(m_this.fromLevel({
      x: bounds.right - to.x, y: bounds.bottom - to.y
    }, level), 0);
    quad.ul.z = quad.ll.z = quad.ur.z = quad.lr.z = level;
    m_nextTileId += 1;
    quad.id = m_nextTileId;
    tile.quadId = quad.id;
    quad.image = tile.image;
    m_tiles.push(quad);
    updateQuads();
  };

  /* Remove the tile feature. */
  this._remove = function (tile) {
    if (tile.quadId !== undefined && m_quadFeature) {
      for (var i = 0; i < m_tiles.length; i += 1) {
        if (m_tiles[i].id === tile.quadId) {
          m_tiles.splice(i, 1);
          break;
        }
      }
      updateQuads();
    }
  };

  /**
   * Draw a transient cropped fallback quad for a pending tile using a cached
   * coarser ancestor's image.
   *
   * @param {geo.tile} tile The pending tile.
   * @param {geo.tile} ancestor The fetched coarser ancestor tile.
   * @returns {boolean} True if a fallback quad was added.
   * @memberof geo.canvas.tileLayer
   */
  this._drawFallbackTile = function (tile, ancestor) {
    if (!m_quadFeature) {
      return false;
    }
    var geom = m_this._fallbackTileGeometry(tile, ancestor);
    if (!geom) {
      return false;
    }
    var level = tile.index.level || 0,
        quad = {
          ul: geom.ul,
          ll: geom.ll,
          ur: geom.ur,
          lr: geom.lr,
          crop: {
            left: geom.src.left,
            top: geom.src.top,
            right: geom.src.right,
            bottom: geom.src.bottom
          }
        };
    quad.ul.z = quad.ll.z = quad.ur.z = quad.lr.z = level;
    m_nextTileId += 1;
    quad.id = m_nextTileId;
    quad.image = ancestor.image;
    m_fallbackQuads[tile.toString()] = quad.id;
    m_tiles.push(quad);
    updateQuads();
    return true;
  };

  /**
   * Remove a transient fallback quad for a tile.
   *
   * @param {geo.tile|string} tile The tile or its hash string.
   * @memberof geo.canvas.tileLayer
   */
  this._removeFallbackTile = function (tile) {
    var hash = typeof tile === 'string' ? tile : tile.toString(),
        quadId = m_fallbackQuads[hash];
    if (quadId === undefined) {
      return;
    }
    delete m_fallbackQuads[hash];
    if (m_quadFeature) {
      for (var i = 0; i < m_tiles.length; i += 1) {
        if (m_tiles[i].id === quadId) {
          m_tiles.splice(i, 1);
          break;
        }
      }
      updateQuads();
    }
  };

  /**
   * Update layer.
   *
   * @param {object} request A value to pass to the parent class.
   * @returns {this}
   */
  this._update = function (request) {
    s_update.call(m_this, request);
    if (m_quadFeature && m_quadFeature.nearestPixel) {
      m_quadFeature.nearestPixel(m_this.nearestPixel());
    }
    m_this._addBaseQuadToTiles(m_quadFeature, m_tiles);
    return m_this;
  };

  /**
   * Clean up the layer.
   */
  this._exit = function () {
    m_this.deleteFeature(m_quadFeature);
    m_quadFeature = null;
    m_tiles = [];
    m_fallbackQuads = {};
    m_batching = false;
    m_batchDirty = false;
    s_exit.apply(m_this, arguments);
  };

  /**
   * Initialize after the layer is added to the map.
   */
  this._init = function () {
    s_init.apply(m_this, arguments);
    m_quadFeature = m_this.createFeature('quad', {
      previewColor: m_this._options.previewColor,
      previewImage: m_this._options.previewImage
    });
    m_quadFeature.geoTrigger = undefined;
    m_quadFeature.gcs(m_this._options.gcs || m_this.map().gcs());
    m_quadFeature.data(m_tiles);
    m_quadFeature._update();
  };

  /* These functions don't need to do anything. */
  this._getSubLayer = function () {};
  this._updateSubLayers = undefined;
};

registerLayerAdjustment('canvas', 'tile', canvas_tileLayer);
module.exports = canvas_tileLayer;
