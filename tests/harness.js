// The test page: a pretend Home Assistant and the card, as a dashboard would show it.
(function () {
  'use strict';
  const params = new URLSearchParams(location.search);
  if (params.has('dark')) document.documentElement.classList.add('dark');
  const kit = window.FakeHAKit;
  const s = kit.scenario();
  window.kit = {
    s, ha: s.ha,
    pair: (entry, device, entities) => kit.pair(s.ha, s[entry] || entry, device, entities),
    localThings: (appliance, entities) => kit.localThings(s.ha, appliance, entities),
  };
  const hass = s.ha.hass();
  hass.language = params.get('lang') || 'en-GB'; // a home in the UK
  hass.locale = { language: hass.language };
  if (params.get('ha')) hass.config = { version: params.get('ha') };
  if (params.has('user')) hass.user = { id: 'u2', name: 'Guest', is_admin: false };
  window.kit.hass = hass;
  customElements.whenDefined('done-with-smartthings-card').then(() => {
    const card = document.createElement('done-with-smartthings-card');
    card.setConfig({ type: 'custom:done-with-smartthings-card' });
    document.getElementById('board').appendChild(card);
    card.hass = hass;
    window.kit.card = card;
  });
})();
