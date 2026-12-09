var registerLayerAdjustment = require('../registry').registerLayerAdjustment;
var tileLayer = require('../tileLayer');

var webgl_tileLayer = function () {
  'use strict';

  var geo_event = require('../event');

  var m_this = this,
      s_init = this._init,
      s_exit = this._exit,
      s_update = this._update,
      s_visible = this.visible,
      s_zIndex = this.zIndex,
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
   * @memberof geo.webgl.tileLayer
   */
  this._beginTileBatch = function () {
    m_batching = true;
  };

  /**
   * Stop deferring quad rebuilds and perform one if any were deferred.
   *
   * @memberof geo.webgl.tileLayer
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

  /**
   * Compute a zOffset per layer and level.  This ensures all tile levels in
   * all tile layers are sorted with the earlier layers and lower levels on
   * the bottom.  Ideally, don't change the z values, since the z-buffer may
   * be expected to have the correct values, but by shifting each layer a
   * small offset, the levels will appear in the correct order and avoid
   * z-fighting.  The zOffset is applied *after* matrix transformations, and
   * is in the webgl clip space of [0-1] with the resolution of the
   * DEPTH_BITS.
   *
   * @private
   * @param {number} level The tile zoom level.
   * @returns {number} The clip-space zOffset value.
   */
  function computeZOffset(level) {
    var keepAll = m_this._options.keepLower && m_this._options.keepLower !== 'fallback',
        offset = keepAll ? m_this._options.maxLevel - level + 1 : 1,
        depthBits = m_this.renderer().contextRenderer().m_depthBits || 16,
        upperTileLayers = m_this.map().listSceneObjects().filter(function (object) {
          return object instanceof tileLayer;
        });
    upperTileLayers = upperTileLayers.slice(upperTileLayers.indexOf(m_this) + 1);
    upperTileLayers.forEach(function (object) {
      var objKeepAll = object._options.keepLower && object._options.keepLower !== 'fallback';
      offset += objKeepAll ? object._options.maxLevel - object._options.minLevel + 1 : 1;
    });
    /* See the definition of `_zOffsetMultiple` for more details. */
    return offset * Math.pow(2, -depthBits) * tileLayer._zOffsetMultiple;
  }

  /**
   * Add a tile to the list of quads.
   *
   * @param {geo.tile} tile The tile to add and draw.
   * @memberof geo.webgl.tileLayer
   */
  this._drawTile = function (tile) {
    if (!m_quadFeature) {
      return;
    }
    var bounds = m_this._tileBounds(tile),
        level = tile.index.level || 0,
        to = m_this._tileOffset(level),
        crop = m_this.tileCropFromBounds(tile),
        quad = {},
        z = 0;  // this will change if tileLayers have topography

    if (crop) {
      quad.crop = {
        x: crop.x / m_this._options.tileWidth,
        y: crop.y / m_this._options.tileHeight
      };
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
    quad.ul.z = quad.ll.z = quad.ur.z = quad.lr.z = z;

    quad.zOffset = computeZOffset(level);

    m_nextTileId += 1;
    quad.id = m_nextTileId;
    tile.quadId = quad.id;
    quad.image = tile.image;
    m_tiles.push(quad);
    updateQuads();
  };

  /**
   * Remove a tile from the list of quads.   The quadFeature is redrawn.
   *
   * @param {geo.tile} tile The tile to remove.
   */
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
   * @memberof geo.webgl.tileLayer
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
          /* WebGL textures are uploaded with UNPACK_FLIP_Y_WEBGL = true and
           * quadFeatureImage.vert maps textureCoord.t = 0 (ll) to cropsource.t
           * and textureCoord.t = 1 (ul) to cropsource.q, so top/bottom are
           * measured from the bottom of the image. */
          crop: {
            left: geom.src.left,
            top: geom.height - geom.src.bottom,
            right: geom.src.right,
            bottom: geom.height - geom.src.top
          }
        },
        z = 0;
    quad.ul.z = quad.ll.z = quad.ur.z = quad.lr.z = z;
    quad.zOffset = computeZOffset(level);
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
   * @memberof geo.webgl.tileLayer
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
   * Get/Set visibility of the layer.
   *
   * @param {boolean} [val] If specified, change the visibility, otherwise
   *    return it.
   * @returns {boolean|this} The current visibility or the layer.
   * @memberof geo.webgl.tileLayer
   */
  this.visible = function (val) {
    if (val === undefined) {
      return s_visible();
    }
    if (m_this.visible() !== val) {
      s_visible(val);
      if (m_quadFeature) {
        m_quadFeature.visible(m_quadFeature.visible(undefined, true), true);
      }
    }
    return m_this;
  };

  /**
   * Get or set the z-index of the layer.  The z-index controls the display
   * order of the layers in much the same way as the CSS z-index property.
   *
   * @param {number} [zIndex] The new z-index, or undefined to return the
   *    current z-index.
   * @param {boolean} [allowDuplicate] When setting the z index, if this is
   *    truthy, allow other layers to have the same z-index.  Otherwise,
   *    ensure that other layers have distinct z-indices from this one.
   * @returns {number|this}
   * @memberof geo.webgl.tileLayer
   */
  this.zIndex = function (zIndex, allowDuplicate) {
    if (zIndex !== undefined) {
      m_this._clearQuads();
    }
    return s_zIndex.apply(m_this, arguments);
  };

  /**
   * If the z-index has changed or layers are added or removed, clear the quads
   * so they are composited in the correct order.
   *
   * @param {geo.event} [evt] If specified, the layer add or remove event that
   *    triggered this.  If `undefined`, clear the quads but don't redraw.
   * @memberof geo.webgl.tileLayer
   */
  this._clearQuads = function (evt) {
    if (evt && (!evt.layer || !(evt.layer instanceof tileLayer) || !evt.layer.autoshareRenderer() || (
      (evt.event === geo_event.layerAdd || evt.event === geo_event.layerRemove) &&
      m_this.map().layers().every(l => l === evt.layer || evt.layer.zIndex() > l.zIndex())
    ))) {
      return;
    }
    m_this.clear();
    if (m_quadFeature) {
      m_quadFeature.modified();
    }
    if (evt) {
      m_this.draw();
    }
  };

  /**
   * Update layer.
   *
   * @param {object} request A value to pass to the parent class.
   * @returns {this}
   * @memberof geo.webgl.tileLayer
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
   * Cleanup.  This purges the texture and tile cache.
   * @memberof geo.webgl.tileLayer
   */
  this._cleanup = function () {
    var tile;
    if (m_this.cache && m_this.cache._cache) {
      for (var hash in m_this.cache._cache) {
        tile = m_this.cache._cache[hash];
        if (tile._image && tile._image._texture) {
          delete tile._image._texture;
        }
      }
      m_this.cache.clear();
    }
    m_this.clear();
  };

  /**
   * Destroy.
   * @memberof geo.webgl.tileLayer
   */
  this._exit = function () {
    var map = m_this.map();
    map.geoOff(geo_event.layerAdd, m_this._clearQuads);
    map.geoOff(geo_event.layerRemove, m_this._clearQuads);
    m_this._cleanup();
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
   * @memberof geo.webgl.tileLayer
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

    var map = m_this.map();
    map.geoOn(geo_event.layerAdd, m_this._clearQuads);
    map.geoOn(geo_event.layerRemove, m_this._clearQuads);

    m_this.geoOn(geo_event.unhidden, () => {
      m_this.map().scheduleAnimationFrame(() => {
        m_this._clearQuads();
        m_this.map().draw();
      });
    });
  };

  /* These functions don't need to do anything. */
  this._getSubLayer = function () {};
  this._updateSubLayers = undefined;
};

/* Use a multiple of the minimum z delta provided by DEPTH_BITS so that
 * rounding won't accidentally merge two levels.  This may need to be higher
 * if the tile layer is not flat to the camera. */
tileLayer._zOffsetMultiple = 2;

registerLayerAdjustment('webgl', 'tile', webgl_tileLayer);

module.exports = webgl_tileLayer;
