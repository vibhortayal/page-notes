/* Page Notes frames: the extension side of the private port (see lib/ports.js and docs/ARCHITECTURE.md).
 * A frame's address ends in "#<token>". The page script posts one "init" with that token and a port. The frame
 * takes the first init that matches and then talks over the port only: nothing else on the page can reach it. */
(function () {
  'use strict';
  var P = self.PageNotesPorts;

  /** Call onInit(port, data) once, for the first matching init from the parent window. */
  function connect(onInit) {
    var token = P.tokenFromHash(location.hash);
    if (!token) return false;
    function onMessage(e) {
      if (e.source !== parent || !P.checkInit(e.data, e.ports, token)) return;
      removeEventListener('message', onMessage);
      try { history.replaceState(null, '', location.pathname); } catch (err) { console.debug('could not hide the token', err); }
      onInit(e.ports[0], e.data);
    }
    addEventListener('message', onMessage);
    return true;
  }

  /**
   * Run fn when Escape is released (or soon after the press, if the release never comes). The frame must not be removed
   * between the press and the release of a key, or the browser waits forever for the release of a key it sent to a frame
   * that is gone.
   */
  function onEscape(fn) {
    var armed = false, timer = null;
    function fire() { if (!armed) return; armed = false; clearTimeout(timer); fn(); }
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (armed) return;
      armed = true;
      timer = setTimeout(fire, 400);
    });
    document.addEventListener('keyup', function (e) { if (e.key === 'Escape') fire(); });
  }

  self.PageNotesFrame = { connect: connect, onEscape: onEscape };
})();
