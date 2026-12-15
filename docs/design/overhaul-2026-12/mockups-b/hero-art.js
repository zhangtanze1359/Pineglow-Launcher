/* 自绘 SVG 主视觉「松夜微光 / Grove at Night」
   设计稿专用：层叠远山 + 松林剪影 + 满月光晕 + 几粒松光萤火。
   不引用任何外链资源，随 HTML 文件离线可打开。 */
(function (root) {
  'use strict';

  var stars = [
    [430, 34, 1.1, 0.55], [468, 62, 0.8, 0.35], [506, 26, 1.3, 0.5], [548, 72, 0.9, 0.4],
    [588, 40, 1.0, 0.55], [632, 86, 1.2, 0.42], [668, 30, 0.8, 0.5], [704, 58, 1.4, 0.62],
    [748, 36, 0.9, 0.45], [776, 96, 1.0, 0.35], [812, 52, 1.2, 0.55], [842, 28, 0.8, 0.4],
    [936, 42, 1.1, 0.6], [962, 98, 0.9, 0.4], [996, 34, 1.3, 0.55], [1016, 74, 0.8, 0.45],
    [1052, 46, 1.1, 0.55], [1082, 88, 0.9, 0.4], [1118, 38, 1.2, 0.5], [1136, 120, 0.8, 0.35],
    [470, 112, 0.7, 0.3], [664, 122, 0.8, 0.32], [720, 132, 0.7, 0.3], [120, 58, 0.8, 0.25],
    [210, 84, 0.7, 0.22], [300, 44, 0.9, 0.25]
  ];

  function usePt(x, y, s, fill, opacity) {
    return '<use href="#pgPt" transform="translate(' + x + ' ' + y + ') scale(' + s + ')" fill="' + fill + '"' + (opacity ? ' opacity="' + opacity + '"' : '') + '/>';
  }

  var farTrees = [
    [512, 208, 0.34], [540, 202, 0.42], [568, 209, 0.36], [596, 204, 0.46], [626, 210, 0.38],
    [654, 201, 0.44], [682, 207, 0.36], [710, 199, 0.48], [738, 205, 0.4], [766, 197, 0.44],
    [794, 202, 0.36], [822, 194, 0.5], [852, 198, 0.42], [882, 190, 0.46], [912, 186, 0.4],
    [940, 190, 0.5], [970, 184, 0.44], [1000, 186, 0.4], [1032, 180, 0.52], [1062, 182, 0.44],
    [1094, 176, 0.48], [1122, 180, 0.4]
  ];

  var midTrees = [
    [456, 234, 0.62], [494, 228, 0.74], [538, 232, 0.68], [580, 226, 0.82], [624, 230, 0.72],
    [668, 224, 0.88], [714, 228, 0.76], [758, 222, 0.9], [802, 226, 0.78], [846, 220, 0.92],
    [888, 224, 0.8], [928, 220, 0.96], [970, 224, 0.84], [1010, 228, 0.78]
  ];

  var fireflies = [
    [690, 176, 2.0, 0.9], [742, 154, 1.5, 0.75], [800, 178, 1.3, 0.65], [824, 138, 1.8, 0.85],
    [946, 132, 1.6, 0.7], [984, 168, 1.3, 0.6], [1040, 142, 1.9, 0.85], [1088, 196, 1.4, 0.65],
    [1106, 152, 1.2, 0.55], [634, 208, 1.3, 0.55]
  ];

  var svg = ''
    + '<svg viewBox="0 0 1144 244" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">'
    + '<defs>'
    + '<linearGradient id="pgSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a1312"/><stop offset="0.55" stop-color="#0f1e1b"/><stop offset="1" stop-color="#152b24"/></linearGradient>'
    + '<radialGradient id="pgHalo" cx="0.78" cy="0.34" r="0.58"><stop offset="0" stop-color="#c8fbe8" stop-opacity="0.32"/><stop offset="0.38" stop-color="#7ce8c2" stop-opacity="0.11"/><stop offset="1" stop-color="#4dd8a8" stop-opacity="0"/></radialGradient>'
    + '<radialGradient id="pgMoon" cx="0.4" cy="0.36" r="0.72"><stop offset="0" stop-color="#f6fffb"/><stop offset="0.58" stop-color="#d6f7e8"/><stop offset="1" stop-color="#9fe8cf"/></radialGradient>'
    + '<linearGradient id="pgMist" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9bf4d6" stop-opacity="0"/><stop offset="0.5" stop-color="#9bf4d6" stop-opacity="0.12"/><stop offset="1" stop-color="#9bf4d6" stop-opacity="0"/></linearGradient>'
    + '<linearGradient id="pgRidgeFar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#163029"/><stop offset="1" stop-color="#0e1e1a"/></linearGradient>'
    + '<g id="pgPt"><path d="M0 -100 L14 -70 L5 -70 L24 -38 L10 -38 L34 -4 L4.5 -4 L4.5 10 L-4.5 10 L-4.5 -4 L-34 -4 L-10 -38 L-24 -38 L-5 -70 L-14 -70 Z"/></g>'
    + '</defs>'
    + '<rect width="1144" height="244" fill="url(#pgSky)"/>'
    + '<rect width="1144" height="244" fill="url(#pgHalo)"/>'
    + stars.map(function (s) { return '<circle cx="' + s[0] + '" cy="' + s[1] + '" r="' + s[2] + '" fill="#dff8ee" opacity="' + s[3] + '"/>'; }).join('')
    + '<circle cx="888" cy="84" r="112" fill="#9bf4d6" opacity="0.05"/>'
    + '<circle cx="888" cy="84" r="62" fill="#9bf4d6" opacity="0.07"/>'
    + '<circle cx="888" cy="84" r="38" fill="#c8fbe8" opacity="0.10"/>'
    + '<circle cx="888" cy="84" r="25" fill="url(#pgMoon)" opacity="0.96"/>'
    + '<circle cx="880" cy="78" r="5" fill="#b7ecd9" opacity="0.55"/>'
    + '<circle cx="896" cy="92" r="3.4" fill="#b7ecd9" opacity="0.45"/>'
    + '<circle cx="893" cy="74" r="2.2" fill="#b7ecd9" opacity="0.4"/>'
    /* 月旁金色松光星芒（品牌记忆点，只此一处） */
    + '<path transform="translate(956 54)" d="M0 -8 L1.7 -1.7 L8 0 L1.7 1.7 L0 8 L-1.7 1.7 L-8 0 L-1.7 -1.7 Z" fill="#e9d3a0" opacity="0.9"/>'
    + '<circle cx="778" cy="66" r="1.3" fill="#e9d3a0" opacity="0.8"/>'
    /* 远山与远松 */
    + '<path d="M400 204 C 486 183 560 190 642 199 C 720 166 806 148 890 166 C 974 182 1050 164 1144 146 L1144 244 L400 244 Z" fill="url(#pgRidgeFar)" opacity="0.9"/>'
    + farTrees.map(function (t) { return usePt(t[0], t[1], t[2], '#11231f', 0.92); }).join('')
    + '<rect x="0" y="188" width="1144" height="56" fill="url(#pgMist)"/>'
    /* 中景山脊与松林 */
    + '<path d="M330 218 C 444 200 544 208 640 214 C 734 198 804 190 884 200 C 974 208 1052 196 1144 186 L1144 244 L330 244 Z" fill="#0c1917"/>'
    + midTrees.map(function (t) { return usePt(t[0], t[1], t[2], '#0a1614', 1); }).join('')
    /* 近景松林：右侧框景 + 左侧压边 */
    + usePt(944, 246, 1.02, '#06100f')
    + usePt(992, 250, 1.18, '#06100f')
    + usePt(1046, 254, 1.46, '#06100f')
    + usePt(1098, 258, 1.78, '#06100f')
    + usePt(1140, 250, 1.36, '#06100f')
    + usePt(36, 258, 1.24, '#06100f')
    + usePt(84, 254, 0.94, '#06100f')
    + '<rect x="0" y="233" width="1144" height="11" fill="#071110"/>'
    + '<rect x="0" y="200" width="1144" height="44" fill="url(#pgMist)" opacity="0.6"/>'
    /* 松光萤火 */
    + fireflies.map(function (f) {
        return '<circle cx="' + f[0] + '" cy="' + f[1] + '" r="' + (f[2] * 3.2) + '" fill="#9bf4d6" opacity="0.10"/>'
          + '<circle cx="' + f[0] + '" cy="' + f[1] + '" r="' + f[2] + '" fill="#b7f7dd" opacity="' + f[3] + '"/>';
      }).join('')
    + '</svg>';

  root.SGB_ART = { grove: svg };
})(typeof window !== 'undefined' ? window : this);
