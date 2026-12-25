/* ============================================================
   i18n.js — Client-side translation helper
   - Lit window.__I18N__ (injecté par LocalizationHelper côté serveur)
   - Fallback sur window.__I18N_BUNDLES__ (dictionnaires locaux Vite)
   - Expose t(key, params), setLanguage(code), applyTranslations()
   - Émet "i18n:changed" sur window pour la réactivité Vue
   ============================================================ */
(function () {
    "use strict";

    var STORAGE_KEY = "qrcollect_lang";
    var DEFAULT_LANG = "fr";

    function getBundles() {
        return window.__I18N_BUNDLES__ || null;
    }

    function supportedLangs() {
        var bundles = getBundles();
        if (bundles) return Object.keys(bundles);
        if (window.__I18N__) return [window.__I18N_LANG__ || DEFAULT_LANG];
        return [DEFAULT_LANG];
    }

    function resolveLang() {
        var supported = supportedLangs();
        if (window.__I18N_LANG__ && supported.indexOf(window.__I18N_LANG__) !== -1) {
            return window.__I18N_LANG__;
        }
        try {
            var q = new URL(window.location.href).searchParams.get("lang");
            if (q && supported.indexOf(q) !== -1) return q;
        } catch (e) {}
        try {
            var saved = localStorage.getItem(STORAGE_KEY);
            if (saved && supported.indexOf(saved) !== -1) return saved;
        } catch (e) {}
        return supported[0] || DEFAULT_LANG;
    }

    var lang = resolveLang();
    var bundles = getBundles();
    var dict = (bundles && bundles[lang]) || window.__I18N__ || {};

    var DEV_MODE = (
        window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1"
    );

    function t(key, params) {
        if (!key) return "";
        var value = dict[key];
        if (value === undefined || value === null) {
            if (bundles) {
                var fallback = bundles[DEFAULT_LANG] || bundles[Object.keys(bundles)[0]] || {};
                value = fallback[key];
            }
        }
        if (value === undefined || value === null) {
            if (DEV_MODE) console.warn("[i18n] Clé manquante :", key);
            return key;
        }
        if (params && typeof params === "object") {
            value = value.replace(/\{(\w+)\}/g, function (m, name) {
                return params.hasOwnProperty(name) ? params[name] : m;
            });
        }
        return value;
    }

    function applyTranslations(root) {
        root = root || document;
        var nodes = root.querySelectorAll("[data-i18n]");
        for (var i = 0; i < nodes.length; i++) {
            var el = nodes[i];
            var key = el.getAttribute("data-i18n");
            var val = t(key);
            if (val !== key) el.textContent = val;
        }
        var attrNodes = root.querySelectorAll("[data-i18n-attr]");
        for (var j = 0; j < attrNodes.length; j++) {
            var el2 = attrNodes[j];
            var spec = el2.getAttribute("data-i18n-attr") || "";
            spec.split(";").forEach(function (pair) {
                var parts = pair.split(":");
                if (parts.length !== 2) return;
                var attr = parts[0].trim();
                var k = parts[1].trim();
                var v = t(k);
                if (v !== k) el2.setAttribute(attr, v);
            });
        }
    }

    function setLanguage(code) {
        if (!code) return;
        var bundlesNow = getBundles();
        if (bundlesNow && bundlesNow[code]) {
            lang = code;
            bundles = bundlesNow;
            dict = bundlesNow[code];
            window.__I18N_LANG__ = code;
            window.__I18N__ = dict;
            try { localStorage.setItem(STORAGE_KEY, code); } catch (e) {}
            try {
                var url = new URL(window.location.href);
                url.searchParams.set("lang", code);
                window.history.replaceState({}, "", url.toString());
            } catch (e) {}
            applyTranslations();
            window.dispatchEvent(new CustomEvent("i18n:changed", { detail: { lang: code } }));
            return;
        }
        // Fallback serveur : rechargement avec ?lang=
        try {
            var url2 = new URL(window.location.href);
            url2.searchParams.set("lang", code);
            window.location.href = url2.toString();
        } catch (e) {
            window.location.href = window.location.pathname + "?lang=" + encodeURIComponent(code);
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function () { applyTranslations(); });
    } else {
        applyTranslations();
    }

    window.t = t;
    window.applyTranslations = applyTranslations;
    window.setLanguage = setLanguage;
    window.i18n = {
        get lang() { return lang; },
        get dict() { return dict; },
        get supported() { return supportedLangs(); },
        t: t,
        apply: applyTranslations,
        setLanguage: setLanguage
    };
})();
