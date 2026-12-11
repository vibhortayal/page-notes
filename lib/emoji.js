// @ts-check
/* Page Notes emoji stickers: one list, shared by the page script (to check a pick) and the picker frame (to show it). */
(function (root) {
  'use strict';

  /** [emoji, search words] */
  var EMOJI = [
    ['🌍', 'globe world earth map'], ['🔥', 'fire hot'], ['👀', 'eyes look'], ['✅', 'check done yes'], ['❗', 'important bang'], ['❓', 'question'],
    ['💡', 'idea bulb'], ['🎯', 'target goal'], ['👏', 'clap'], ['😂', 'laugh joy'], ['🤯', 'mind blown'], ['😍', 'love eyes'],
    ['🤔', 'think hmm'], ['😬', 'grimace oops'], ['🙌', 'hooray hands'], ['👍', 'thumbs up yes'], ['👎', 'thumbs down no'], ['🚀', 'rocket launch'],
    ['⭐', 'star'], ['❤️', 'heart love'], ['💯', 'hundred'], ['⚠️', 'warning'], ['📌', 'pin'], ['🧠', 'brain smart'],
    ['🎉', 'party tada'], ['😴', 'sleep boring'], ['💰', 'money'], ['📈', 'chart up growth'], ['📉', 'chart down'], ['⏰', 'time clock'],
    ['🙈', 'see no'], ['😎', 'cool'], ['🤝', 'deal handshake'], ['👉', 'point right'], ['👈', 'point left'], ['☝️', 'point up'],
    ['👇', 'point down'], ['🔍', 'search look'], ['📝', 'note memo'], ['🐛', 'bug'], ['✨', 'sparkle new'], ['❌', 'cross no wrong']
  ];

  var api = { EMOJI: EMOJI, isEmoji: function (ch) { return typeof ch === 'string' && EMOJI.some(function (e) { return e[0] === ch; }); } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PageNotesEmoji = api;
})(typeof self !== 'undefined' ? self : this);
