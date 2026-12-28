// The way in for a phone that could still join: a QR code in the corner of the menu that the cards leave
// free, with the room code and the address in it. Both the page that the app serves (shell.js) and the
// one on the web (online/public/js/room.js) show it. The latter has it in a game too, small in the other corner.
(function () {
  'use strict';
  var PS = window.PS = window.PS || {};

  PS.makeInvite = function () {
    var box = document.createElement('div'), drawn = '', parts = {};
    box.id = 'room';
    box.hidden = true;
    box.innerHTML = '<div id="room-qr"></div><div><div id="room-how"></div><div id="room-code"></div><div id="room-where"></div></div>';
    document.body.appendChild(box);
    ['qr', 'how', 'code', 'where'].forEach(function (name) { parts[name] = document.getElementById('room-' + name); });

    return {
      // `pad` is the address of the page for phones, `code` the six digits that go with it.
      draw: function (pad, code) {
        var address = pad + '#' + code;
        if (drawn === address) return;
        drawn = address;
        parts.code.textContent = PS.spokenCode(code);
        parts.where.textContent = pad.replace(/^https?:\/\//, '');
        var qr = window.qrcode(0, 'M');
        qr.addData(address);
        qr.make();
        parts.qr.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
      },
      show: function (on, how, small) {
        if (box.hidden === on) box.hidden = !on;
        if (box.className !== (small ? 'small' : '')) box.className = small ? 'small' : '';
        if (on && parts.how.textContent !== how) parts.how.textContent = how;
      }
    };
  };

  PS.spokenCode = function (code) { return code.slice(0, 3) + ' ' + code.slice(3); };
})();
