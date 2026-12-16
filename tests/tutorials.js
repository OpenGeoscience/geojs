/* Find all tutorials. */
var tutorials = require.context('../tutorials', true, /\/tutorial.json$/);

describe('tutorials', function () {
  'use strict';

  var $ = require('jquery');

  var imageTest = require('./image-test');

  beforeEach(function () {
    imageTest.prepareIframeTest();
  });

  /* Test each tutorial */
  tutorials.keys().forEach(function (tutorialPath) {
    var tutorialName = tutorialPath.split('/')[1];
    describe('Test ' + tutorialName, function () {
      /* Load the tutorial in the test iframe */
      beforeEach(function (done) {
        sinon.stub(console, 'warn').callsFake(function () {});
        $('#map').one('load', function () { window.setTimeout(done, 1); });
        $('#map').attr('src', '/tutorials/' + tutorialName + '/index.html');
      }, 150000);
      afterEach(function () {
        console.warn.restore();
      });
      it('Run tutorial tests', function (done) {
        var base$, tests;

        base$ = $('iframe#map')[0].contentWindow.jQuery;
        /* Never complain if there are no explicit expect statements */
        expect().nothing();
        /* If a codeblock test requires html video and the current browser
         * doesn't support video, skip the test. */
        if (!$('iframe#map')[0].contentWindow.HTMLVideoElement && base$('.codeblock[htmlvideo]').length) {
          done();
          return;
        }
        /* Find all codeblock_tests.  We chain them together and end on the
         * function's done callback, so reverse them so that they run in the
         * order written. */
        tests = base$(base$('.codeblock_test').get().reverse());
        tests.each(function (testIdx) {
          var test = base$(this),
              codeblock = test.prevAll('.codeblock').eq(0),
              target = base$('#' + codeblock.attr('target')),
              testDefer = $.Deferred();
          testDefer.then(done);
          done = function () {
            /* When the codeblock's target has run, handle the results */
            var onCodeLoaded = function () {
              var targetWindow = target[0].contentWindow,
                  tut$ = targetWindow.$,
                  deferreds = [];
              /* Description of the current tutorial and test. */
              var desc = $('iframe#map')[0].contentWindow.document.title + ' - ' + test.data('description');
              /* Evaluate and wait for each idle function and promises. */
              test.data('idlefuncs').forEach(function (idleFunc) {
                var defer = tut$.Deferred();
                deferreds.push(defer);
                var idle = targetWindow.eval(idleFunc);
                if (typeof idle !== 'function') {
                  idle = idle.then || idle.done;
                }
                idle(function () {
                  defer.resolve();
                });
              });
              /* When all idle functions have resolved, evaluate each test in
               * the test list. */
              tut$.when.apply(tut$, deferreds).fail(function () {
                fail(desc + ' -> idle functions were rejected');
              }).then(function () {
                var subtestDeferreds = [];
                test.data('tests').forEach(function (testExp) {
                  /* The test expression can return a value or a promise.  We
                   * use jQuery's when to generically get the results in a
                   * resolution function.  A rejection is a failure. */
                  try {
                    var testResult = targetWindow.eval(testExp);
                  } catch (err) {
                    fail(desc + ' -> raised an error: ' + err);
                    return;
                  }
                  var subtestDefer = tut$.when(testResult).done(function (result) {
                    /* If the result isn't truthy, make sure our expect has a
                     * description telling which test block and specific test
                     * failed. */
                    expect(result).toBeTruthy(desc + ' -> ' + testExp);
                  }).fail(function () {
                    fail(desc + ' promise failed -> ' + testExp);
                  });
                  subtestDeferreds.push(subtestDefer);
                });
                tut$.when.apply(tut$, subtestDeferreds).then(function () {
                  testDefer.resolve();
                });
              });
            };
            /* If we have already run the specific codeblock, don't run it
             * again.  If not, click run and wait for the results.  On the
             * first test (which will be the last added), always force the code
             * block to run, as it ensures that we catch the load event. */
            if (codeblock.is(base$('.codeblock.active:last')) && testIdx !== tests.length - 1) {
              onCodeLoaded();
            } else {
              target.one('load', onCodeLoaded);
              if (testIdx !== tests.length - 1) {
                codeblock.find('.codeblock_run').click();
              } else {
                var evt = base$.Event('click');
                evt.shiftKey = true;
                codeblock.find('.codeblock_run').trigger(evt);
              }
            }
          };
        });
        /* Call the first step in the chained tests */
        done();
      }, 150000);
    });
  });

  /* Shared editor links store the code in the url; make sure an existing link
   * still decodes and that the editor encodes the code it runs. */
  describe('Editor url source', function () {
    var pako = require('pako');
    /* The code below as encoded by the editor.  This is a fixed string so that
     * links made by earlier versions of the editor keep working. */
    var encoded = 'HczNDYIwGIfxe6f4Bw9AgsVvTAkbeHOCN.CqRNqS0hiRMIVXF3AON3ESg9cnT35piuOFHFfgqvbWoanNFZ47r1DS6fPG9.UUN3LQ1KLAma3U1EaDAIytWCGYaWqDRAAlG89OYbgrzLO1zHYJeoXNSu634zQ8rNUKy4UY4.xvNtSzQzHZsnRMng9TiULb6TDOfw__';
    var code = [
      '// Shared editor link test: café ✓',
      'var map = geo.map({',
      '  node: "#map",',
      '  center: {x: -73.76, y: 42.85},',
      '  zoom: 10',
      '});',
      "var layer = map.createLayer('osm');"
    ].join('\n');

    beforeEach(function (done) {
      sinon.stub(console, 'warn').callsFake(function () {});
      $('#map').one('load', function () { window.setTimeout(done, 1); });
      $('#map').attr('src', '/tutorials/editor/index.html?src=' + encoded);
    }, 150000);
    afterEach(function () {
      console.warn.restore();
    });
    it('decodes and encodes the src parameter', function (done) {
      var tutWindow = $('iframe#map')[0].contentWindow;
      var editor = tutWindow.jQuery('.codeblock .CodeMirror')[0].CodeMirror;
      expect(editor.getValue()).toBe(code);
      /* Running changed code updates the url; decode it the way the editor
       * does. */
      var newCode = code + '\n// édité';
      editor.setValue(newCode);
      tutWindow.jQuery('.codeblock .codeblock_run').click();
      var src = new URLSearchParams(tutWindow.location.search).get('src');
      expect(src).not.toBe(encoded);
      src = src.replace(/\./g, '/').replace(/-/g, '+').replace(/_/g, '=');
      src = new Uint8Array(atob(src).split('').map((c) => c.charCodeAt(0)));
      expect(new TextDecoder().decode(pako.inflate(src, {raw: true}))).toBe(newCode);
      done();
    }, 150000);
  });
});
