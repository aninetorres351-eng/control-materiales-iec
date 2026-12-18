/**
 * Cliente compatible con Topaz Systems SigWeb SDK (1.7.x)
 * Envía los comandos HTTP reales a https://localhost:47290/SigWeb/ (o respaldo en puerto 47289)
 * e implementa SetTabletState(1, ctx, 50) consultando GetNumberOfStrokes / NumberOfTabletPoints
 * y GetSigImageB64 en tiempo real para dibujar sobre el <canvas>.
 */
(function (global) {
  'use strict';

  if (typeof global.SetTabletState === 'function' && !global.__TOPAZ_SIGWEB_SHIM__) {
    return;
  }

  var state = {
    baseUrl: global.__SIGWEB_BASE_URL__ || 'https://localhost:47290/SigWeb',
    version: '',
    lastStrokes: 0,
    lastPoints: 0,
    displayX: 640,
    displayY: 210,
    imageX: 640,
    imageY: 210,
    penWidth: 5,
    justifyMode: 5,
    activeTimer: null,
    activeCtx: null,
    inFlight: false,
    lastError: null,
    lastImageDataUrl: null,
  };

  function getBaseUrl() {
    return (
      global.__SIGWEB_BASE_URL__ ||
      state.baseUrl ||
      'https://localhost:47290/SigWeb'
    ).replace(/\/+$/, '');
  }

  function sigFetch(path, method) {
    var url = getBaseUrl() + '/' + path.replace(/^\/+/, '');
    var controller =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timeoutId = controller
      ? global.setTimeout(function () {
          controller.abort();
        }, 1600)
      : null;

    var opts = {
      method: method || 'GET',
      mode: 'cors',
      cache: 'no-store',
    };
    if (controller) {
      opts.signal = controller.signal;
    }

    return fetch(url, opts).finally(function () {
      if (timeoutId !== null) {
        global.clearTimeout(timeoutId);
      }
    });
  }

  function sendCommand(primaryPath, fallbackPath) {
    return sigFetch(primaryPath, 'POST')
      .then(function (res) {
        if (res.ok) return res.text();
        return sigFetch(primaryPath, 'GET').then(function (resGet) {
          if (resGet.ok) return resGet.text();
          if (fallbackPath) {
            return sigFetch(fallbackPath, 'POST').then(function (resFb) {
              if (resFb.ok) return resFb.text();
              return sigFetch(fallbackPath, 'GET').then(function (resFbGet) {
                if (!resFbGet.ok) {
                  throw new Error('HTTP ' + resFbGet.status + ' en ' + primaryPath);
                }
                return resFbGet.text();
              });
            });
          }
          throw new Error('HTTP ' + resGet.status + ' en ' + primaryPath);
        });
      });
  }

  function normalizeBase64Image(raw) {
    if (!raw) return null;
    var cleaned = String(raw).replace(/^["'\s]+|["'\s]+$/g, '').trim();
    if (
      !cleaned ||
      cleaned === '0' ||
      cleaned.toLowerCase() === 'error' ||
      cleaned.length < 32
    ) {
      return null;
    }
    if (cleaned.indexOf('data:image/') === 0) {
      return cleaned;
    }
    if (cleaned.indexOf('/9j/') === 0) {
      return 'data:image/jpeg;base64,' + cleaned;
    }
    if (cleaned.indexOf('Qk0') === 0) {
      return 'data:image/bmp;base64,' + cleaned;
    }
    return 'data:image/png;base64,' + cleaned;
  }

  function drawBase64OnContext(ctx, dataUrl) {
    if (!ctx || !ctx.canvas || !dataUrl) return;
    var img = new Image();
    img.onload = function () {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.drawImage(img, 0, 0, ctx.canvas.width, ctx.canvas.height);
    };
    img.src = dataUrl;
  }

  function SetDisplayXSize(x) {
    state.displayX = Number(x) || 640;
    void sendCommand('SetDisplayXSize/' + state.displayX, 'DisplayXSize/' + state.displayX).catch(
      function () {}
    );
  }

  function SetDisplayYSize(y) {
    state.displayY = Number(y) || 210;
    void sendCommand('SetDisplayYSize/' + state.displayY, 'DisplayYSize/' + state.displayY).catch(
      function () {}
    );
  }

  function SetImageXSize(x) {
    state.imageX = Number(x) || 640;
    void sendCommand('SetImageXSize/' + state.imageX, 'ImageXSize/' + state.imageX).catch(
      function () {}
    );
  }

  function SetImageYSize(y) {
    state.imageY = Number(y) || 210;
    void sendCommand('SetImageYSize/' + state.imageY, 'ImageYSize/' + state.imageY).catch(
      function () {}
    );
  }

  function SetImagePenWidth(w) {
    state.penWidth = Number(w) || 5;
    void sendCommand(
      'SetImagePenWidth/' + state.penWidth,
      'ImagePenWidth/' + state.penWidth
    ).catch(function () {});
  }

  function SetJustifyMode(mode) {
    state.justifyMode = mode !== undefined ? Number(mode) : 5;
    void sendCommand(
      'SetJustifyMode/' + state.justifyMode,
      'JustifyMode/' + state.justifyMode
    ).catch(function () {});
  }

  function GetSigWebVersion() {
    return state.version;
  }

  function IsSigWebInstalled() {
    return Boolean(state.version);
  }

  function GetNumberOfStrokes() {
    return state.lastStrokes;
  }

  function NumberOfTabletPoints() {
    return state.lastPoints;
  }

  function ClearTablet() {
    state.lastStrokes = 0;
    state.lastPoints = 0;
    state.lastImageDataUrl = null;
    if (state.activeCtx && state.activeCtx.canvas) {
      state.activeCtx.fillStyle = '#ffffff';
      state.activeCtx.fillRect(
        0,
        0,
        state.activeCtx.canvas.width,
        state.activeCtx.canvas.height
      );
    }
    return sendCommand('ClearTablet', 'ClearSignature').catch(function () {});
  }

  function Reset() {
    state.lastStrokes = 0;
    state.lastPoints = 0;
    state.lastImageDataUrl = null;
    return sendCommand('Reset').catch(function () {});
  }

  function fetchSigImageRaw() {
    return sigFetch('GetSigImageB64', 'GET')
      .then(function (res) {
        if (res.ok) return res.text();
        return sigFetch('SigImage/1', 'GET').then(function (res1) {
          if (res1.ok) return res1.text();
          return sigFetch('SigImage/0', 'GET').then(function (res0) {
            return res0.ok ? res0.text() : '';
          });
        });
      })
      .then(function (raw) {
        return String(raw || '').replace(/^["'\s]+|["'\s]+$/g, '').trim();
      });
  }

  function GetSigImageB64(callback) {
    fetchSigImageRaw()
      .then(function (cleaned) {
        var dataUrl = normalizeBase64Image(cleaned);
        if (dataUrl) {
          state.lastImageDataUrl = dataUrl;
        }
        if (typeof callback === 'function') {
          callback(cleaned);
        }
      })
      .catch(function (err) {
        state.lastError =
          err && err.message ? err.message : 'Error al obtener GetSigImageB64';
        if (typeof callback === 'function') {
          callback('');
        }
      });
  }

  function SetTabletState(tabletState, ctxOrTimer, timeoutMs) {
    if (Number(tabletState) === 0) {
      var timerToStop =
        typeof timeoutMs === 'number'
          ? timeoutMs
          : typeof ctxOrTimer === 'number'
            ? ctxOrTimer
            : state.activeTimer;
      if (timerToStop !== null && timerToStop !== undefined) {
        global.clearInterval(timerToStop);
      }
      if (state.activeTimer !== null) {
        global.clearInterval(state.activeTimer);
        state.activeTimer = null;
      }
      state.activeCtx = null;
      state.inFlight = false;
      void sendCommand('SetTabletState/0', 'TabletState/0').catch(function () {});
      return 0;
    }

    if (state.activeTimer !== null) {
      global.clearInterval(state.activeTimer);
      state.activeTimer = null;
    }

    var ctx =
      ctxOrTimer && typeof ctxOrTimer.drawImage === 'function' ? ctxOrTimer : null;
    var intervalMs = Math.max(50, Math.min(100, Number(timeoutMs) || 75));
    state.activeCtx = ctx;
    state.lastStrokes = 0;
    state.lastPoints = 0;
    state.lastImageDataUrl = null;
    state.lastError = null;
    state.inFlight = false;

    void sendCommand('SetTabletState/1', 'TabletState/1').catch(function (err) {
      state.lastError =
        err && err.message ? err.message : 'No se pudo activar SetTabletState/1';
      if (typeof global.__SIGWEB_ERROR_HANDLER__ === 'function') {
        global.__SIGWEB_ERROR_HANDLER__(state.lastError);
      }
    });

    var timerId = global.setInterval(function () {
      if (state.inFlight) return;
      state.inFlight = true;

      Promise.all([
        sigFetch('GetNumberOfStrokes', 'GET')
          .then(function (r) {
            return r.ok ? r.text() : '0';
          })
          .catch(function () {
            return '0';
          }),
        sigFetch('NumberOfTabletPoints', 'GET')
          .then(function (r) {
            return r.ok ? r.text() : '0';
          })
          .catch(function () {
            return '0';
          }),
      ])
        .then(function (results) {
          var strokes = parseInt(String(results[0] || '').replace(/[^0-9]/g, ''), 10) || 0;
          var pts = parseInt(String(results[1] || '').replace(/[^0-9]/g, ''), 10) || 0;

          if (strokes !== state.lastStrokes || pts !== state.lastPoints) {
            state.lastStrokes = strokes;
            state.lastPoints = pts;
            if (strokes > 0 || pts > 0) {
              return fetchSigImageRaw().then(function (cleaned) {
                var dataUrl = normalizeBase64Image(cleaned);
                if (dataUrl) {
                  state.lastImageDataUrl = dataUrl;
                  if (ctx) {
                    drawBase64OnContext(ctx, dataUrl);
                  }
                }
              });
            }
          }
          return null;
        })
        .catch(function (err) {
          state.lastError =
            err && err.message ? err.message : 'Error de comunicación con SigWeb';
          if (typeof global.__SIGWEB_ERROR_HANDLER__ === 'function') {
            global.__SIGWEB_ERROR_HANDLER__(state.lastError);
          }
        })
        .finally(function () {
          state.inFlight = false;
        });
    }, intervalMs);

    state.activeTimer = timerId;
    return timerId;
  }

  global.__TOPAZ_SIGWEB_SHIM__ = true;
  global.__SIGWEB_STATE__ = state;
  global.SetDisplayXSize = SetDisplayXSize;
  global.SetDisplayYSize = SetDisplayYSize;
  global.SetImageXSize = SetImageXSize;
  global.SetImageYSize = SetImageYSize;
  global.SetImagePenWidth = SetImagePenWidth;
  global.SetJustifyMode = SetJustifyMode;
  global.GetSigWebVersion = GetSigWebVersion;
  global.IsSigWebInstalled = IsSigWebInstalled;
  global.GetNumberOfStrokes = GetNumberOfStrokes;
  global.NumberOfTabletPoints = NumberOfTabletPoints;
  global.ClearTablet = ClearTablet;
  global.Reset = Reset;
  global.GetSigImageB64 = GetSigImageB64;
  global.SetTabletState = SetTabletState;
})(window);
