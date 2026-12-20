// Painted miniatures for the command tray. At 36px the roofline and strong
// light/dark faces distinguish a house from a city even without colour.
const marks = {
  road: `
    <path fill="#977047" d="M3 44Q8 32 30 25T31 6l14-1Q61 22 44 30T30 47Z"/>
    <path fill="#e6bc7b" d="M4 41Q10 30 30 24T31 6l14-1Q61 20 43 28T29 44Z"/>
    <path fill="#79674f" d="M10 42Q14 31 32 25T36 6l6-.5Q58 20 40 27T24 43Z"/>
    <path stroke="#f3daab" fill="none" d="m13 36 13 1m-6-6 11 1m-3-5 9 2m-2-5 10 1m-3-6h8m-9-6h7"/>
    <path fill="#bb8439" d="M45 42V18l4-2 3 2v24Z"/>
    <path fill="#ffdb89" d="M32 21h22v9H32l-6-5Z"/>
    <path stroke="#976131" d="M34 25h16m-2 6v8"/>
    <path fill="#76aa70" d="m36 44-2-8 7 6 2-9 3 9 12-6-5 9Z"/> `,
  settlement: `
    <path fill="#698049" d="m3 39 32-11 25 11-25 10Z"/>
    <path fill="#c38b50" d="M31 25h20v16l-20 5Z"/>
    <path fill="#ffdfa1" d="m8 25 12-15 13 15v21L8 40Z"/>
    <path fill="#9b3921" d="M3 27 19 6l19 23-6 2-13-17L9 28Z"/>
    <path fill="#e56c38" d="m19 6 21-3 17 21-21 5Z"/>
    <path stroke="#ffb661" d="M23 10 42 7M27 15l19-4m-15 9 19-4m-15 9 18-4"/>
    <path fill="#713e28" d="M16 41V31q4-6 8 1v11Zm21-8 5-1v6l-5 1zm9-2 4-1v6l-4 1z"/>
    <path fill="#f3ce93" d="M34 10V2h6v14Z"/>
    <path stroke="#97582d" d="M10 28v12m19-11v15M12 24l15 3m-8-10v8"/>
    <path fill="#f9bd65" d="M50 40 49 27h5v13Z"/>
    <path fill="#79953e" d="M46 29q-1-9 6-16 8 9 6 16l-5 4Z"/> `,
  city: `
    <path fill="#977451" d="M3 43 31 32l28 8-27 10Z"/>
    <path fill="#efcd8b" d="M20 18h22v23H20Z"/>
    <path fill="#55a5ae" d="M16 19 29 3l16 16Z"/>
    <path fill="#234e6a" d="m29 3 16 16h-9Z"/>
    <path stroke="#ffda79" d="M29 5V1h11l-5 4Z"/>
    <path fill="#c08b4e" d="M10 26h42v14l-20 6-22-6Z"/>
    <path fill="#f5db9e" d="M7 39V22l-3-4v-6h5v4h4v-5h5v5h4v-4h5v6l-4 5v20Zm31 5V24l-4-4v-6h5v4h4v-5h5v5h4v-4h5v6l-4 5v15Z"/>
    <path fill="#ae7950" d="m17 24 6-1v20l-6-2Zm30 1h6v15l-6 2Z"/>
    <path fill="#513427" d="M12 26h3v7h-3Zm30 1h3v7h-3Zm-16 18V35q5-8 9 0v10l-4 2Z"/>
    <path d="M5 20h20m11 2h19M9 37l13 3m18 0 11-3" fill="none" stroke="#a26d3e"/> `,
  dev: `
    <path fill="#ac6b31" d="m7 13 33-9c8-2 11 7 9 14l-29 9Z"/>
    <path fill="#ffdf98" d="M14 11 45 4q-2 8 3 17l8 16-34 9Z"/>
    <path fill="#e7b56d" d="M19 40Q8 49 22 48l31-9q8-1 3-10l-33 8Q21 43 19 40ZM8 12q-5 1-1 10l10-2q0-11-9-8Z"/>
    <path d="m22 17 17-4m-15 9 13-3m-10 8 8-2" stroke="#955b35"/>
    <path fill="#b93224" d="M37 30v16l5-6 6 3-2-15Z"/>
    <circle cx="41" cy="28" r="7" fill="#e34b2b"/><circle cx="41" cy="28" r="4" stroke="#ffb24d" fill="#a52e1b"/> `,
  trade: `
    <path d="m17 12-12 17h21Zm28 0L35 29h21Z" fill="none" stroke="#ffe5a0" stroke-width="2"/>
    <path fill="#e3aa56" d="M3 28h25Q16 45 3 28Zm30 0h25Q46 45 33 28ZM28 12h5l2 29H26Z"/>
    <path fill="#ffda8c" d="M12 17Q8 8 17 9l14 2 14-2q8-1 5 8l-6-4-13 3-14-3ZM16 45l5-5h19l5 5Z"/>
    <circle fill="#5fcebe" cx="31" cy="11" r="5" stroke="#ffdc93"/>
    <path stroke="#fff6bf" d="M6 29h18m13 0h18M22 41h16"/> `,
  roll: `
    <g transform="rotate(12 38 18)">
      <rect fill="#ad4531" x="27" y="4" width="28" height="28" rx="6"/>
      <path stroke="#fff4ca" stroke-width="5" d="M34 11h.1M48 25h.1M48 11h.1M34 25h.1M41 18h.1"/>
    </g>
    <g transform="rotate(-12 22 31)">
      <rect fill="#ffe7b8" x="6" y="16" width="31" height="31" rx="6"/>
      <path stroke-width="5" d="M14 24h.1M29 39h.1M22 31h.1"/>
    </g>`,
  end: `
    <path d="M6 26h43m-15-15 16 15-16 15M55 10v32" fill="none" stroke="currentColor" stroke-width="4.2"/>
    <path fill="currentColor" stroke="none" d="M7 20 21 26 7 32Z"/>`,
};

export function actionEmblem(key) {
  return `<svg class="emblem" viewBox="0 0 61 51" aria-hidden="true" stroke="#472e1c" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round">${marks[key === 'endRB' ? 'end' : key]}</svg>`;
}
