/* global Zotero, Services, Components, APP_SHUTDOWN */
"use strict";

var chromeHandle = null;

function log(msg) {
  Zotero.debug("[Paper IELTS Reader] " + msg);
}

function install() {}

async function startup({ id, version, rootURI }) {
  log("startup v" + version);

  // Register chrome://paper-ielts-reader/content/ so full-tab exam.html loads cleanly in Zotero 7–10
  var aomStartup = Components.classes[
    "@mozilla.org/addons/addon-manager-startup;1"
  ].getService(Components.interfaces.amIAddonManagerStartup);
  var manifestURI = Services.io.newURI(rootURI + "manifest.json");
  chromeHandle = aomStartup.registerChrome(manifestURI, [
    ["content", "paper-ielts-reader", rootURI + "content/"],
  ]);

  Services.scriptloader.loadSubScript(rootURI + "content/paper-ielts-reader.js");
  if (Zotero.PaperIELTSReader) {
    await Zotero.PaperIELTSReader.startup({ id, version, rootURI });
  }
}

function onMainWindowLoad({ window }) {
  if (Zotero.PaperIELTSReader) {
    Zotero.PaperIELTSReader.onMainWindowLoad(window);
  }
}

function onMainWindowUnload({ window }) {
  if (Zotero.PaperIELTSReader) {
    Zotero.PaperIELTSReader.onMainWindowUnload(window);
  }
}

function shutdown({ id, version, rootURI }, reason) {
  if (reason === APP_SHUTDOWN) {
    return;
  }
  log("shutdown");
  if (Zotero.PaperIELTSReader) {
    Zotero.PaperIELTSReader.shutdown();
    delete Zotero.PaperIELTSReader;
  }
  if (chromeHandle) {
    chromeHandle.destruct();
    chromeHandle = null;
  }
}

function uninstall() {}
