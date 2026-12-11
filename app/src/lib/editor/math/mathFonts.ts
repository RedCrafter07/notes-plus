// Side-effect module, imported before the glyph files (see typeset.ts): the
// mhchem glyphs for `\ce` arrows are static data, so they ship in the bundle.
import { MathJaxNewcmFont } from "@mathjax/mathjax-newcm-font/mjs/svg.js";
import { MathJaxMhchemFontExtension } from "@mathjax/mathjax-mhchem-font-extension/mjs/svg.js";

MathJaxNewcmFont.addExtension(MathJaxMhchemFontExtension);
