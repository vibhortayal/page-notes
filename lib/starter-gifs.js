// @ts-check
/* The GIF starter pack in the picker. Ids only: nothing here is a copy of a GIF. Page Notes loads each one from GIPHY
 * (media.giphy.com/media/<id>/...) the moment a person looks at it, and a placed GIF stores only its address.
 *
 * Each entry: { group, id, title, w, h }. w and h are the size of the 200-pixel-wide version (w is 200).
 * npm run check:gifs asks GIPHY whether every id still loads. See docs/ARCHITECTURE.md ("The GIF starter pack"). */
(function (root) {
  'use strict';

  var GROUPS = ['Yes', 'No', 'LOL', 'Wow', 'Thanks', 'Facepalm', 'Memes'];

  var GIFS = [
    // Yes
    { group: 'Yes', id: 'm745dTCAxerHa', title: 'Nerd Yes', w: 200, h: 271 },
    { group: 'Yes', id: 'GuDU8r5CnUoYtbS2CR', title: 'Cat Yes', w: 200, h: 200 },
    { group: 'Yes', id: 'J336VCs1JC42zGRhjH', title: 'Yes It Is', w: 200, h: 141 },
    { group: 'Yes', id: 'JE6xHkcUPtYs0', title: 'Yesssss Yes', w: 200, h: 244 },
    { group: 'Yes', id: 'yFs12GkGa4Cpq', title: 'Bill Hader Yes', w: 200, h: 265 },
    { group: 'Yes', id: 'DffShiJ47fPqM', title: 'Baby Yes', w: 200, h: 134 },
    { group: 'Yes', id: '3o7abKhOpu0NwenH3O', title: 'Spongebob Thumbs Up', w: 200, h: 112 },

    // No
    { group: 'No', id: 'fXnRObM8Q0RkOmR5nf', title: 'No Way Funny Meme', w: 200, h: 200 },
    { group: 'No', id: '1zSz5MVw4zKg0', title: 'No Way Stop', w: 200, h: 220 },
    { group: 'No', id: 'd2Z9y3eDoq2cxPpK', title: 'No', w: 200, h: 172 },
    { group: 'No', id: 'Qg6cn9VrzNNKg', title: 'Sad No Way', w: 200, h: 277 },
    { group: 'No', id: 'NpL4D3Oc2bJUMAXF9P', title: 'Office No', w: 200, h: 167 },
    { group: 'No', id: 'd2ZcfODrNWlA5Gg0', title: 'No Way', w: 200, h: 150 },
    { group: 'No', id: 'Sr9NHwRKlsD3unMK43', title: 'Donkey No Way', w: 200, h: 200 },

    // LOL
    { group: 'LOL', id: '3i7zenReaUuI0', title: 'Cracking Up Lol', w: 200, h: 200 },
    { group: 'LOL', id: 'ZqlvCTNHpqrio', title: 'Despicable Me Lol', w: 200, h: 108 },
    { group: 'LOL', id: 'KiaU2EUyxjQB2', title: 'Very Funny Lol', w: 200, h: 128 },
    { group: 'LOL', id: 'XHeLeuirRbwptHhSWd', title: 'Laugh Lol', w: 200, h: 150 },
    { group: 'LOL', id: 'GpyS1lJXJYupG', title: 'Canadian Lol', w: 200, h: 163 },
    { group: 'LOL', id: '12msOFU8oL1eww', title: 'The Office Lol', w: 200, h: 113 },
    { group: 'LOL', id: 'KOFd5hIrjU61q', title: 'Lol', w: 200, h: 200 },

    // Wow
    { group: 'Wow', id: 'oYtVHSxngR3lC', title: 'Chris Farley Wow', w: 200, h: 145 },
    { group: 'Wow', id: '3oz8xPIblfyMdZwM8w', title: 'Gigi Hadid Wow', w: 200, h: 105 },
    { group: 'Wow', id: '5VKbvrjxpVJCM', title: 'Parks And Recreation Wow', w: 200, h: 160 },
    { group: 'Wow', id: '3XR0chfiSTtAI', title: 'Disbelief Wow', w: 200, h: 152 },
    { group: 'Wow', id: 'dnMwfGJPdsqYEbmrD5', title: 'Surprise Wow', w: 200, h: 200 },
    { group: 'Wow', id: 'M33UV4NDvkTHa', title: 'Ted Wow', w: 200, h: 116 },
    { group: 'Wow', id: 'aWPGuTlDqq2yc', title: 'Friends Tv Wow', w: 200, h: 105 },

    // Thanks
    { group: 'Thanks', id: 'MF9wHplBBbqwYiTTEk', title: 'Thanks Thank You', w: 200, h: 142 },
    { group: 'Thanks', id: 'L9Q2rzzBHrfv4a1y4h', title: 'Thank U', w: 200, h: 169 },
    { group: 'Thanks', id: 'wU4D0FflO5gfwfbPDN', title: 'Sticker Thank You', w: 200, h: 200 },
    { group: 'Thanks', id: 'cCLWHH3fOA7Sw1HSFR', title: 'Thank You So Much', w: 200, h: 200 },
    { group: 'Thanks', id: 'BYoRqTmcgzHcL9TCy1', title: 'Mood Thank You', w: 200, h: 201 },
    { group: 'Thanks', id: 'PNwuDV9ut4h55AshNB', title: 'Schitts Creek Thank You', w: 200, h: 200 },

    // Facepalm
    { group: 'Facepalm', id: 'o14YPU6vooy0o', title: 'Star Trek Facepalm', w: 200, h: 153 },
    { group: 'Facepalm', id: '14aUO0Mf7dWDXW', title: 'Oh No Facepalm', w: 200, h: 200 },
    { group: 'Facepalm', id: 'vwI4mYEHP8k0w', title: 'Fozzie Bear Facepalm', w: 200, h: 152 },
    { group: 'Facepalm', id: 'JUMLTR3dHEGpW', title: 'Ryan Reynolds Facepalm', w: 200, h: 147 },
    { group: 'Facepalm', id: 'Wu4miEzGDb7YmKNu0M', title: 'Facepalm', w: 200, h: 200 },
    { group: 'Facepalm', id: 'xT0GqtpF1NWd9VbstO', title: 'Cat Facepalm', w: 200, h: 266 },

    // Memes
    { group: 'Memes', id: 'Z1BTGhofioRxK', title: 'This Is Fine', w: 200, h: 193 },
    { group: 'Memes', id: 'AVpE6BqnOvbzi', title: 'Kermit Sipping Tea', w: 200, h: 156 },
    { group: 'Memes', id: 'oedO9g15IzI08', title: 'Michael Jackson Popcorn', w: 200, h: 150 },
    { group: 'Memes', id: 'xfAgILDksDJJu', title: 'Homer Backing Into Bushes', w: 200, h: 150 },
    { group: 'Memes', id: 'g01ZnwAUvutuK8GIQn', title: 'Confused Travolta', w: 200, h: 112 },
    { group: 'Memes', id: 'OgvTLLzSZdX2zmm9hH', title: 'Roll Safe Think About It', w: 200, h: 112 },
    { group: 'Memes', id: 'yziuK6WtDFMly', title: 'Cheers', w: 200, h: 112 },
    { group: 'Memes', id: 'QUXYcgCwvCm4cKcrI3', title: 'Mocking Spongebob', w: 200, h: 200 },
    { group: 'Memes', id: '13hZhFPOC0Wxt6', title: 'Grumpy Cat', w: 200, h: 112 },
    { group: 'Memes', id: 'g7GKcSzwQfugw', title: 'Rick Astley', w: 200, h: 170 },
    { group: 'Memes', id: 'NJZMSqRY3rG9i', title: 'Picard Slow Clap', w: 200, h: 151 },
    { group: 'Memes', id: 'xaWgNxCJQNQjsX1lGJ', title: 'Hide The Pain Harold', w: 200, h: 200 },
    { group: 'Memes', id: 'uHox9Jm5TyTPa', title: 'Confused Nick Young', w: 200, h: 105 },
    { group: 'Memes', id: 'qrwthQPPQrtEk', title: 'Doge Deal With It', w: 200, h: 210 },
    { group: 'Memes', id: 'TdvgwNdoIY9Ncl2D4d', title: 'Stonks', w: 200, h: 112 },
    { group: 'Memes', id: 'gkWlSZvUNmi20adIre', title: 'Smudge Cat At Table', w: 200, h: 112 },
    { group: 'Memes', id: 'rhMGlQvPPdgDC', title: 'Futurama Fry Not Sure', w: 200, h: 150 },
    { group: 'Memes', id: '2sYcjGqDcZcODh7Ksp', title: 'This Is Fine Mrs Puff', w: 200, h: 150 },
    { group: 'Memes', id: 'xSm3sTZID21sjNUkqh', title: 'Side Eyeing Chloe', w: 200, h: 210 },
    { group: 'Memes', id: 'xRJZH4Ajr973y', title: 'Spongebob Imagination', w: 200, h: 148 },
    { group: 'Memes', id: '3kzJvEciJa94SMW3hN', title: 'Surprised Pikachu', w: 200, h: 174 },
    { group: 'Memes', id: 'm8mlrU2BM8KoyZIilu', title: 'Vibing Cat', w: 200, h: 241 },
    { group: 'Memes', id: 'lNMyVfxjfzIJO', title: 'Beaker Time To Freak Out', w: 200, h: 112 }
  ];

  /** The pack entries of one group, in the order they are shown. */
  function inGroup(name) { return GIFS.filter(function (g) { return g.group === name; }); }

  var api = { GROUPS: GROUPS, GIFS: GIFS, inGroup: inGroup };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PageNotesStarterGifs = api;
})(typeof self !== 'undefined' ? self : this);
