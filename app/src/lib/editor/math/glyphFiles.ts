// Side-effect module: the MathJax glyph files that notes actually request
// (blackboard, fraktur, script, sans-serif, accented Latin, Greek, Cyrillic,
// Hebrew, monospace and calligraphic). MathJax would otherwise import them
// at run time by a computed path, which the bundler cannot follow and which
// would be a network fetch. A formula that needs another file fails with
// MathJax's "asynchronous action" error instead of loading it.
import "@mathjax/mathjax-newcm-font/mjs/svg/dynamic/calligraphic.js";
import "@mathjax/mathjax-newcm-font/mjs/svg/dynamic/cyrillic.js";
import "@mathjax/mathjax-newcm-font/mjs/svg/dynamic/double-struck.js";
import "@mathjax/mathjax-newcm-font/mjs/svg/dynamic/fraktur.js";
import "@mathjax/mathjax-newcm-font/mjs/svg/dynamic/greek.js";
import "@mathjax/mathjax-newcm-font/mjs/svg/dynamic/hebrew.js";
import "@mathjax/mathjax-newcm-font/mjs/svg/dynamic/latin.js";
import "@mathjax/mathjax-newcm-font/mjs/svg/dynamic/monospace.js";
import "@mathjax/mathjax-newcm-font/mjs/svg/dynamic/sans-serif.js";
import "@mathjax/mathjax-newcm-font/mjs/svg/dynamic/script.js";
