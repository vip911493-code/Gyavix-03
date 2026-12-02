/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "6f851b7f78fe0e54b17e15d817c2aba0"
  }, {
    "url": "pwa-512x512.png",
    "revision": "e6419b45dbaef883a17fe471f4bf9823"
  }, {
    "url": "pwa-192x192.png",
    "revision": "c6175f9793d682d4b097f72f6d3e3320"
  }, {
    "url": "index.html",
    "revision": "c70aad2e234e7ad489a4e351b71059d2"
  }, {
    "url": "icon.svg",
    "revision": "85a8f70db7b96424d5650463a03b2d55"
  }, {
    "url": "gravyx-logo.png",
    "revision": "0f2265c25af922e4381b187b16bbcf58"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "32d2d582168b4c2d5bef857f2c61b3e3"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/index-DPGJm6bL.css",
    "revision": null
  }, {
    "url": "assets/index-D4dvRHkS.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "32d2d582168b4c2d5bef857f2c61b3e3"
  }, {
    "url": "gravyx-logo.png",
    "revision": "0f2265c25af922e4381b187b16bbcf58"
  }, {
    "url": "icon.svg",
    "revision": "85a8f70db7b96424d5650463a03b2d55"
  }, {
    "url": "pwa-192x192.png",
    "revision": "c6175f9793d682d4b097f72f6d3e3320"
  }, {
    "url": "pwa-512x512.png",
    "revision": "e6419b45dbaef883a17fe471f4bf9823"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "6f851b7f78fe0e54b17e15d817c2aba0"
  }, {
    "url": "manifest.webmanifest",
    "revision": "2b9615c5299f64042c065bc830edd65f"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//, /^\/ws\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
